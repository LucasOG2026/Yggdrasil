/** Yggdrasil: backups, exportação/importação, rotas HTTP e portais (navegador real, opcional). */
import { TEST_DATA_DIR, tmpDir, waitFor } from "./helpers"; // precisa vir primeiro (YGG_DATA_DIR)
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { BadRequest, NotFound } from "../src/main/core/errors";
import { EventBus } from "../src/main/core/events";
import { checkId, newId, nowIso } from "../src/main/core/ids";
import { CONFIRMATIONS, SESSION_TOKEN } from "../src/main/core/security";
import * as bf from "../src/main/services/workspaces";
import * as data from "../src/main/services/data";
import { findBrowser, isSelfUrl, PortalManager, SNAPSHOT_JS } from "../src/main/services/portal";
import { attachExtras, registerExtraRoutes } from "../src/main/routes/extras";

const uuid = () => crypto.randomUUID();

/** ItemStore em memória com a mesma semântica (put gera id/updatedAt/createdAt). */
class MemItems implements data.ItemsLike {
  items: Record<string, Record<string, any>> = Object.fromEntries(data.ITEM_KINDS.map((k) => [k, {}]));
  list(kind: string) { return Object.values(this.items[kind]).map((v) => structuredClone(v)); }
  put(kind: string, d: Record<string, any>) {
    if (!(kind in this.items)) throw new BadRequest("Tipo de item inválido.");
    const v = structuredClone(d);
    v.id = checkId(String(v.id || newId()));
    v.updatedAt = nowIso();
    v.createdAt ??= v.updatedAt;
    this.items[kind][v.id] = v;
    return structuredClone(v);
  }
}

function clearBackups() { fs.rmSync(data.BACKUP_DIR, { recursive: true, force: true }); }

it("zip: grava e lê de volta (deflate + CRC)", () => {
  const z = data.zipWrite([{ name: "a.json", data: '{"x":"ção"}' }, { name: "b/c.txt", data: Buffer.alloc(5000, 65) }]);
  const r = data.zipRead(z);
  expect(r.get("a.json")!.toString("utf-8")).toBe('{"x":"ção"}');
  expect(r.get("b/c.txt")!.length).toBe(5000);
  expect(() => data.zipRead(Buffer.from("nada"))).toThrow(data.BadZipFile);
});

it("backup e restauração (ida e volta), nome inválido e backup automático diário", () => {
  clearBackups();
  const store = new bf.WorkspaceStore(tmpDir("ws"));
  const items = new MemItems();
  const a = store.create("Alfa").doc;
  store.create("Beta");
  items.put("role", { name: "Revisor", prompt: "revise" });
  const r = data.backup(store, items);
  expect(r.workspaces).toBe(2);
  expect(data.listBackups()[0]).toMatchObject({ name: r.name, workspaces: 2, reason: "manual" });
  store.delete(a.id);
  items.items.role = {};
  const res = data.restore(store, items, data.backupPath(r.name));
  expect(res).toEqual({ added: 1, replaced: 0, skipped: 1 });
  expect(new Set(store.list().map((w) => w.name))).toEqual(new Set(["Alfa", "Beta"]));
  expect(items.list("role")[0].name).toBe("Revisor");
  expect(() => data.backupPath("../../etc/passwd")).toThrow(BadRequest);
  expect(() => data.backupPath("yggdrasil-nao-existe.zip")).toThrow(NotFound);
  expect(data.autoBackup(store, items)!.name.endsWith("-auto.zip")).toBe(true);
  expect(data.autoBackup(store, items)).toBeNull();            // só um por dia
  expect(data.usage().bytes).toBeGreaterThan(0);
});

it("restauração com replace substitui; zip danificado aparece como broken", () => {
  clearBackups();
  const store = new bf.WorkspaceStore(tmpDir("ws"));
  const items = new MemItems();
  const a = store.create("Alfa").doc;
  const r = data.backup(store, items, "teste");
  store.mutate(a.id, (d) => { d.name = "Mudou"; });
  expect(data.restore(store, items, data.backupPath(r.name), true)).toEqual({ added: 0, replaced: 1, skipped: 0 });
  expect(store.get(a.id).doc.name).toBe("Alfa");
  fs.writeFileSync(path.join(data.BACKUP_DIR, "yggdrasil-20000101-000000-ruim.zip"), "não é zip");
  expect(data.listBackups().find((b) => b.name.endsWith("ruim.zip"))?.broken).toBe(true);
});

it("retenção: mantém só os 20 backups automáticos mais recentes", () => {
  clearBackups();
  fs.mkdirSync(data.BACKUP_DIR, { recursive: true });
  for (let i = 0; i < 25; i++) fs.writeFileSync(path.join(data.BACKUP_DIR, `yggdrasil-2000010${i < 10 ? "0" : ""}${i}-000000-auto.zip`), "x");
  const store = new bf.WorkspaceStore(tmpDir("ws"));
  store.create("A");
  data.backup(store, new MemItems(), "auto");
  const autos = fs.readdirSync(data.BACKUP_DIR).filter((n) => n.includes("-auto"));
  expect(autos.length).toBe(data.KEEP_AUTO);
});

it("exporta e importa workspace (ids novos, papéis, rotina pausada)", () => {
  const store = new bf.WorkspaceStore(tmpDir("ws"));
  const items = new MemItems();
  const wd = tmpDir("wd");
  const doc = store.create("Projeto", wd).doc;
  const role = items.put("role", { name: "Dev", prompt: "p" });
  const t = uuid(), n = uuid();
  doc.nodes.push({ id: t, type: "terminal", kind: "claude", title: "Ana", roleId: role.id, x: 0, y: 0, w: 400, h: 300 },
    { id: n, type: "note", title: "N", text: "oi", x: 500, y: 0, w: 200, h: 200 });
  doc.connections.push({ id: uuid(), a: t, b: n });
  store.save(doc.id, doc);
  items.put("routine", { name: "R", command: "c", workspaceId: doc.id, target: { kind: "terminal", terminalId: t },
    schedule: { type: "daily", time: "09:00", days: [] } });
  const exp = JSON.parse(JSON.stringify(data.exportWorkspace(store, items, doc.id)));
  expect(exp.roles[0].name).toBe("Dev");
  const r = data.importWorkspace(store, items, exp);
  const nw = store.get(r.id).doc;
  expect(nw.name).toBe("Projeto (importado)");
  expect(nw.nodes.some((x: any) => x.id === t || x.id === n)).toBe(false);
  expect(nw.connections.length).toBe(1);
  const rt = items.list("routine").filter((x) => x.workspaceId === r.id)[0];
  expect(rt.enabled).toBe(false);
  expect(nw.nodes.map((x: any) => x.id)).toContain(rt.target.terminalId);
  expect(() => data.importWorkspace(store, items, { format: "outro" })).toThrow(BadRequest);
  // pasta inexistente vira nota
  exp.workspace.workingDirectory = "Z:\\nao\\existe\\mesmo";
  expect(data.importWorkspace(store, items, exp).note).toContain("não existe nesta máquina");
});

it("SNAPSHOT_JS é JavaScript válido", () => {
  expect(() => new Function(`return ${SNAPSHOT_JS}`)).not.toThrow();
  expect(SNAPSHOT_JS).toContain("`[${ref}] ${role} \"${name}\"${extra}`");
});

it("attachExtras pendura o PortalManager em ctx.portals e ctx.agents.portals", () => {
  const deps: any = { yggdrasil: new bf.WorkspaceStore(tmpDir("ws")), activity: { record() {} }, agents: {} };
  const pm = attachExtras(deps);
  expect(deps.portals).toBe(pm);
  expect(deps.agents.portals).toBe(pm);
  expect(attachExtras(deps)).toBe(pm);
});

describe("API HTTP", () => {
  const port = 20000 + Math.floor(Math.random() * 20000);
  let app: import("../src/main/app").YggdrasilApp;
  // Desde a integração, createApp já registra as rotas da com o ItemStore e o EventBus reais do contexto.
  let events: EventBus;
  const base = `http://127.0.0.1:${port}`;
  const raw = (method: string, p: string, body?: unknown) => fetch(base + p, { method,
    headers: { "X-Ygg-Token": SESSION_TOKEN, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body) });
  const api = async (method: string, p: string, body?: unknown) => {
    const r = await raw(method, p, body);
    return { status: r.status, data: await r.json() as any };
  };

  beforeAll(async () => {
    clearBackups();
    const { createApp } = await import("../src/main/app");
    app = createApp({ port, startBackground: false });
    events = app.ctx.events;
    await app.server.listen("127.0.0.1");
  });
  afterAll(async () => {
    app.ctx.shutdown();
    await app.server.close();
  });

  it("backups: criar, listar, baixar, restaurar com nonce, excluir", async () => {
    const w = (await api("POST", "/api/ygg/workspaces", { name: "Http" })).data.doc;
    const b = await api("POST", "/api/ygg/backups");
    expect(Object.keys(b.data)).toEqual(["name", "size", "workspaces"]);
    const list = await api("GET", "/api/ygg/backups");
    expect(Object.keys(list.data)).toEqual(["items", "dir", "usage"]);
    expect(list.data.items[0]).toMatchObject({ name: b.data.name, reason: "manual" });
    expect(list.data.usage.dataDir).toBe(TEST_DATA_DIR);
    const dl = await raw("GET", `/api/ygg/backups/${b.data.name}`);
    expect(dl.headers.get("content-type")).toBe("application/zip");
    expect(dl.headers.get("content-disposition")).toBe(`attachment; filename="${b.data.name}"`);
    expect(data.zipRead(Buffer.from(await dl.arrayBuffer())).has("manifest.json")).toBe(true);
    expect((await api("GET", "/api/ygg/backups/..%2Fx.zip")).status).toBe(400);

    expect((await api("POST", `/api/ygg/backups/${b.data.name}/restore`, {})).status).toBe(428);
    const nonce = CONFIRMATIONS.issue("yggdrasil_restore", b.data.name);
    app.ctx.workspaces.delete(w.id);
    const seq = events.seq;
    const r = await api("POST", `/api/ygg/backups/${b.data.name}/restore`, { nonce, replace: false });
    expect(r.data).toEqual({ added: 1, replaced: 0, skipped: 0 });
    expect(app.ctx.workspaces.get(w.id).doc.name).toBe("Http");
    expect(events.since(seq)[1]).toMatchObject([{ kind: "doc", workspace: "*", rev: 0 }]);
    expect(data.listBackups().some((x) => x.reason === "antes-de-restaurar")).toBe(true);
    expect((await api("POST", `/api/ygg/backups/${b.data.name}/delete`)).data).toEqual({ ok: true });
    expect((await api("POST", `/api/ygg/backups/${b.data.name}/delete`)).status).toBe(404);
  });

  it("exporta (download) e importa workspace", async () => {
    const w = (await api("POST", "/api/ygg/workspaces", { name: "Exp Ção" })).data.doc;
    const res = await raw("GET", `/api/ygg/workspaces/${w.id}/export`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-disposition")).toBe('attachment; filename="Exp_Ção.yggdrasil.json"');
    const exp = await res.json() as any;
    expect(exp.format).toBe("yggdrasil-workspace");
    const imp = await api("POST", "/api/ygg/workspaces/import", exp);
    expect(imp.data).toMatchObject({ name: "Exp Ção (importado)", note: null });
    expect((await api("POST", "/api/ygg/workspaces/import", { format: "x" })).status).toBe(400);
    expect((await api("GET", "/api/ygg/workspaces/nao-existe-123/export")).status).toBe(404);
  });

  it("portais: status, id inválido e WebSocket com id inválido", async () => {
    const st = await api("GET", "/api/ygg/portals/status");
    expect(Object.keys(st.data)).toEqual(["available", "browser", "running"]);
    expect((await api("POST", "/api/ygg/portals/..%2Fx/open", {})).status).toBe(400);
    expect((await api("POST", `/api/ygg/portals/${uuid()}/close`)).data).toEqual({ ok: true });
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/ygg/portals/x?token=${SESSION_TOKEN}`);
    const code = await new Promise((r) => ws.once("close", (c) => r(c)));
    expect(code).toBe(4400);
    const ws2 = new WebSocket(`ws://127.0.0.1:${port}/ws/ygg/portals/${uuid()}?token=errado`);
    expect(await new Promise((r) => ws2.once("close", (c) => r(c)))).toBe(4403);
  });
});

// -- navegador real (opcional) ---------------------------------------------------
const BROWSER = process.env.YGG_SKIP_BROWSER ? null : findBrowser();

describe.skipIf(!BROWSER)("portais com navegador real", () => {
  let site: http.Server;
  let siteUrl = "";
  const pm = new PortalManager(new EventBus(), null);
  const pid = uuid();

  beforeAll(async () => {
    site = http.createServer((req, res) => {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      if (req.url?.startsWith("/ok")) res.end("<title>Feito</title><h1>Enviado</h1>");
      else res.end(`<title>Teste</title><h1>Formulário</h1><form action="/ok"><input name="q" placeholder="Busca">
        <select name="s"><option>Um</option><option>Dois</option></select><button type="submit">Enviar</button></form>`);
    });
    await new Promise<void>((r) => site.listen(0, "127.0.0.1", () => r()));
    siteUrl = `http://127.0.0.1:${(site.address() as any).port}/`;
  }, 30000);
  afterAll(async () => {
    pm.shutdown();
    await new Promise((r) => site.close(r));
  });

  it("abre, snapshot, preenche, clica, captura e transmite quadros", async () => {
    const info = await pm.open(pid, siteUrl, 800, 600);
    expect(info).toMatchObject({ id: pid, width: 800, height: 600 });
    expect(pm.available().running).toBe(true);
    await waitFor(() => pm.portals.get(pid)!.loading === false, 10000);
    const snap = await pm.agent(pid, "snapshot");
    expect(snap).toContain("# Teste");
    expect(snap).toMatch(/\[e1\] input\[text\] "Busca"/);
    expect(await pm.agent(pid, "fill", "e1", "olá")).toBe("Preenchido e1.");
    expect(await pm.agent(pid, "fill", "e2", "Dois")).toBe("Preenchido e2.");
    await expect(pm.agent(pid, "fill", "e2", "Três")).rejects.toThrow("Essa opção não existe");
    expect(await pm.agent(pid, "snapshot")).toContain('= "olá"');
    await expect(pm.agent(pid, "click", "x1")).rejects.toThrow("Referência inválida");
    await pm.agent(pid, "click", "e3");
    await waitFor(() => pm.portals.get(pid)!.url.includes("/ok"), 10000);
    expect(await pm.agent(pid, "text")).toContain("Enviado");
    const shot = await pm.agent(pid, "screenshot");
    expect(fs.readFileSync(shot).subarray(1, 4).toString()).toBe("PNG");
    const back = await pm.nav(pid, "back");
    expect(back.id).toBe(pid);
    const frames: any[] = [];
    const sub = (m: any) => frames.push(m);
    await pm.subscribe(pid, sub);
    await pm.input(pid, { t: "resize", w: 640, h: 480, dsf: 1 });
    expect(await waitFor(() => frames.some((f) => f.t === "frame" && f.d), 10000)).toBe(true);
    await pm.unsubscribe(pid, sub);
    await pm.close(pid);
    expect(pm.portals.has(pid)).toBe(false);
  }, 90000);
});

describe("portal não abre o próprio Yggdrasil", () => {
  it("reconhece o endereço do próprio app", () => {
    for (const u of ["http://127.0.0.1:8720/", "http://localhost:8720", "http://LOCALHOST:8720/#x", "http://[::1]:8720/", "http://0.0.0.0:8720/api"]) {
      expect(isSelfUrl(u, 8720)).toBe(true);
    }
  });
  it("deixa passar outros endereços", () => {
    for (const u of ["http://127.0.0.1:8710/", "http://localhost:5173/", "https://example.com/", "about:blank", "file:///C:/x.html", "lixo"]) {
      expect(isSelfUrl(u, 8720)).toBe(false);
    }
  });
});
