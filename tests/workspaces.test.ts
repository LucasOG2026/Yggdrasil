/** Yggdrasil: persistência dos workspaces, validação, PTY real e API HTTP/WS. */
import { TEST_DATA_DIR, tmpDir, waitFor, writeFile } from "./helpers"; // precisa vir primeiro (YGG_DATA_DIR)
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { BadRequest, Conflict } from "../src/main/core/errors";
import { checkId } from "../src/main/core/ids";
import { DATA_DIR } from "../src/main/core/paths";
import { CONFIRMATIONS, SESSION_TOKEN } from "../src/main/core/security";
import * as bf from "../src/main/services/workspaces";

const uuid = () => crypto.randomUUID();
const store = () => new bf.WorkspaceStore(tmpDir("ws"));

it("usa a pasta de dados temporária", () => {
  expect(DATA_DIR).toBe(TEST_DATA_DIR);
});

it("cria, salva e recarrega do espelho em JSON", () => {
  const s = store();
  const r = s.create("Projeto X", "", "#FF0000");
  const doc = r.doc;
  const nid = uuid();
  doc.nodes.push({ id: nid, type: "note", text: "oi", x: 1, y: 2, w: 300, h: 200, color: "roxo" });
  doc.nodes.push({ id: "x", type: "virus" });                                  // tipo inválido é descartado
  doc.connections.push({ id: uuid(), a: nid, b: "inexistente" });            // corda órfã é descartada
  expect(s.save(doc.id, doc, r.rev).rev).toBe(2);
  const again = new bf.WorkspaceStore(s.dir);                                  // recarrega do espelho em JSON
  const d = again.get(doc.id).doc;
  expect(d.nodes.map((n: any) => n.type)).toEqual(["note"]);
  expect(d.nodes[0].color).toBe("yellow");
  expect(d.connections).toEqual([]);
  expect(again.get(doc.id).rev).toBe(2);
  expect(fs.readdirSync(s.dir).filter((f) => f.endsWith(".tmp"))).toEqual([]); // gravação atômica não deixa .tmp
});

it("lê o formato de arquivo com espaços e acentos", () => {
  const dir = tmpDir("py");
  const wid = uuid();
  const tid = uuid();
  const doc = { id: wid, name: "Do arquivo", icon: "folder", color: "#0A84FF", isPinned: false, workingDirectory: "",
    camera: { x: 0, y: 0, zoom: 1 }, nodes: [{ id: tid, type: "terminal", x: 0, y: 0, w: 400, h: 300, z: 1, title: "T", kind: "cmd" }],
    connections: [], createdAt: "2026-01-01T00:00:00Z", lastOpenedAt: "2026-01-01T00:00:00Z", source: "yggdrasil" };
  // json.dumps usa ", " e ": " como separadores e ensure_ascii=False
  fs.writeFileSync(path.join(dir, `${wid}.json`), `{"doc": ${JSON.stringify(doc, null, 0).replace(/,"/g, ', "')}, "rev": 7, "position": 0}`, "utf-8");
  const s = new bf.WorkspaceStore(dir);
  expect(s.get(wid).rev).toBe(7);
  expect(s.list()[0]).toMatchObject({ id: wid, name: "Do arquivo", terminals: [tid], notes: 0, floors: [], groundStatus: null });
  expect(s.findTerminal(tid)?.[1].kind).toBe("cmd");
});

it("rejeita revisão desatualizada", () => {
  const s = store();
  const r = s.create("A");
  s.save(r.doc.id, r.doc, 1);
  expect(() => s.save(r.doc.id, r.doc, 1)).toThrow(Conflict);
});

it("duplica remapeando ids, reordena e exclui", () => {
  const s = store();
  const r = s.create("A");
  const doc = r.doc;
  const a = uuid(), b = uuid();
  doc.nodes.push({ id: a, type: "text", text: "t" }, { id: b, type: "note", text: "n" });
  doc.connections.push({ id: uuid(), a, b });
  s.save(doc.id, doc);
  const dup = s.duplicate(doc.id).doc;
  const dupIds = new Set(dup.nodes.map((n: any) => n.id));
  expect(dupIds.has(a) || dupIds.has(b)).toBe(false);
  expect(dupIds.has(dup.connections[0].a)).toBe(true);
  expect(dup.name).toBe("A (cópia)");
  s.reorder([dup.id, doc.id]);
  expect(s.list().map((w) => w.id)).toEqual([dup.id, doc.id]);
  expect(() => s.reorder([doc.id])).toThrow(BadRequest);
  s.delete(doc.id);
  expect(s.list().map((w) => w.id)).toEqual([dup.id]);
  expect(fs.existsSync(path.join(s.dir, `${doc.id}.json`))).toBe(false);
  expect(new bf.WorkspaceStore(s.dir).list().map((w) => w.id)).toEqual([dup.id]);
});

it("mutate grava, sobe a revisão e avisa onChange", () => {
  const s = store();
  const r = s.create("M");
  const seen: [string, number][] = [];
  s.onChange = (wid, rev) => seen.push([wid, rev]);
  const out = s.mutate(r.doc.id, (d) => { d.name = "Mudado"; });
  expect(out.name).toBe("Mudado");
  expect(seen).toEqual([[r.doc.id, 2]]);
});

it("sanitize_doc confere bandas, pilhas, câmera e limites", () => {
  const t1 = uuid(), t2 = uuid(), n1 = uuid(), n2 = uuid(), band = uuid(), band2 = uuid(), stack = uuid();
  const out = bf.sanitizeDoc({
    name: "x".repeat(200), camera: { x: "12.5", y: null, zoom: 99 },
    nodes: [
      { id: t1, type: "terminal", w: 1, h: "abc", z: 3.7 }, { id: t2, type: "terminal" },
      { id: n1, type: "note", color: "pink" }, { id: n2, type: "note" },
      { id: band, type: "band", members: [t1, t1, t2, n1] }, { id: band2, type: "band", members: [t1] },
      { id: stack, type: "stack", members: [n1, n1, t1], front: "zzz" },
      { id: uuid(), type: "drawing", strokes: [{ points: [] }, { nope: 1 }, "x"] },
    ],
    connections: [{ a: t1, b: t1 }, { a: t1, b: t2, label: 5 }],
  }, "abcdef12");
  expect(out.id).toBe("abcdef12");
  expect(out.name.length).toBe(80);
  expect(out.camera).toEqual({ x: 12.5, y: 0, zoom: 4 });
  const byId = Object.fromEntries(out.nodes.map((n: any) => [n.id, n]));
  expect(byId[t1]).toMatchObject({ w: 40, h: 300, z: 3, title: "" });
  expect(byId[band].members).toEqual([t1, t2]);
  expect(byId[band2]).toBeUndefined();
  expect(byId[stack]).toMatchObject({ members: [n1], front: n1 });
  expect(byId[n1].stackId).toBe(stack);
  expect(byId[n2].stackId).toBeUndefined();
  expect(byId[n2].color).toBe("yellow");
  expect(out.nodes.find((n: any) => n.type === "drawing").strokes).toEqual([{ points: [] }]);
  expect(out.connections).toHaveLength(1);
  expect(out.connections[0]).toMatchObject({ a: t1, b: t2, label: "5" });
  expect(() => bf.sanitizeDoc({ nodes: [{ id: "../x", type: "note" }] }, "abcdef12")).toThrow(BadRequest);
  expect(() => bf.sanitizeDoc("nada", "abcdef12")).toThrow(BadRequest);
});

it("check_id bloqueia truques de caminho", () => {
  for (const bad of ["../../etc", "a", "x".repeat(80), "abc def12345"]) expect(() => checkId(bad)).toThrow(BadRequest);
});

it("argv mantém o shell aberto para agentes", () => {
  const argv = bf.buildArgv("claude", "claude");
  expect(argv.slice(-3, -1)).toEqual(["-NoExit", "-Command"]);
  expect(argv[argv.length - 1].endsWith("; claude")).toBe(true);
  expect(bf.buildArgv("powershell").at(-1)).toContain("function global:ygg");
  expect(bf.buildArgv("cmd")[0].toLowerCase().endsWith("cmd.exe")).toBe(true);
});

it("hooks do Claude usam o ygg.cmd e só valem para claude", () => {
  expect(bf.withHooks("powershell", "claude")).toBe("claude");
  expect(bf.withHooks("claude", "claude --settings x")).toBe("claude --settings x");
  const cmd = bf.withHooks("claude", "claude");
  expect(cmd).toMatch(/^claude --settings '.+claude-hooks\.json'$/);
  const hooks = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "claude-hooks.json"), "utf-8"));
  expect(Object.keys(hooks.hooks)).toEqual(["SessionStart", "UserPromptSubmit", "Stop", "Notification", "SessionEnd"]);
  expect(hooks.hooks.Stop[0].hooks[0].command).toBe(`"${bf.CLI_CMD}" hook Stop`);
});

it("presets detectam executáveis e ficam em cache", () => {
  bf.clearPresetsCache();
  const p = bf.agentPresets();
  expect(p.map((x) => x.id)).toContain("claude");
  expect(p.find((x) => x.id === "cmd")?.available).toBe(true);
  p[0].name = "alterado";
  expect(bf.agentPresets()[0].name).toBe("Claude Code"); // cópia, não o cache
});

describe.runIf(process.platform === "win32")("PTY real (node-pty / ConPTY)", () => {
  it("ida e volta pelo cmd.exe, variáveis YGG_* e processos", async () => {
    const sb = tmpDir("sb");
    const m = new bf.TerminalManager(null, "http://127.0.0.1:1", sb);
    const tid = uuid();
    const s = m.start(tid, "ws-teste-0001", "cmd", "", tmpDir("cwd"), 90, 25, { title: "teste", extraEnv: { YGG_X: "42" } });
    const got: bf.TermItem[] = [];
    s.subscribers.add((i) => got.push(i));
    try {
      await waitFor(() => s.scrollback().includes(">"), 10000);
      s.write("echo YGG_OK %YGG_TERMINAL_NAME% %YGG_X% %YGG_URL%\r");
      const after = () => s.scrollback().split("echo YGG_OK", 2)[1] || "";
      await waitFor(() => after().includes("YGG_OK teste 42 http://127.0.0.1:1"), 10000);
      expect(after()).toContain("YGG_OK teste 42 http://127.0.0.1:1");
      expect(m.statuses()[tid].status).toBe("running");
      expect(got.some((x) => typeof x === "string" && x.includes("YGG_OK"))).toBe(true);
      s.write("echo %PATH%\r");
      await waitFor(() => s.scrollback().includes(bf.CLI_JS.replace(/ygg\.js$/, "")), 5000);
      const procs = await m.processes(tid);
      expect(procs[0]?.pid).toBe(s.pid);
      expect(procs[0]?.name.toLowerCase()).toBe("cmd.exe");
      // atenção por BEL (sem foco)
      s.write("echo \x07\r");
      s.ingest("\x07");
      expect(s.attention).toBe(true);
      expect(m.kill(tid)).toBe(true);
      await waitFor(() => s.status === "exited", 10000);
      expect(s.status).toBe("exited");
      expect(got.some((x) => typeof x === "object" && (x as any).t === "exit")).toBe(true);
      await waitFor(() => fs.existsSync(path.join(sb, `${tid}.log`)), 3000);
      expect(m.savedScrollback(tid)).toContain("YGG_OK");
    } finally {
      m.remove(tid);
    }
    expect(fs.existsSync(path.join(sb, `${tid}.log`))).toBe(false);
  });
});

describe.runIf(process.platform === "win32")("API HTTP e WebSocket", () => {
  const port = 20000 + Math.floor(Math.random() * 20000);
  let app: import("../src/main/app").YggdrasilApp;
  const base = `http://127.0.0.1:${port}`;
  const api = async (method: string, p: string, body?: unknown) => {
    const r = await fetch(base + p, { method, headers: { "X-Ygg-Token": SESSION_TOKEN, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: r.status, data: await r.json() as any };
  };

  beforeAll(async () => {
    const { createApp } = await import("../src/main/app");
    app = createApp({ port, startBackground: false });
    await app.server.listen("127.0.0.1");
  });
  afterAll(async () => {
    app.ctx.shutdown();
    await app.server.close();
  });

  it("CRUD de workspaces, ordem, dirs e confirmação de exclusão", async () => {
    const st = await api("GET", "/api/ygg/state");
    expect(st.status).toBe(200);
    expect(Object.keys(st.data)).toEqual(["workspaces", "terminals", "presets", "home"]);
    expect((await api("POST", "/api/ygg/workspaces", { workingDirectory: "Z:\\nao\\existe\\mesmo" })).status).toBe(400);
    const a = (await api("POST", "/api/ygg/workspaces", { name: "A" })).data;
    const b = (await api("POST", "/api/ygg/workspaces", { name: "B" })).data;
    expect(a.rev).toBe(1);
    const got = await api("GET", `/api/ygg/workspaces/${a.doc.id}`);
    expect(got.data.doc.name).toBe("A");
    expect((await api("PUT", `/api/ygg/workspaces/${a.doc.id}`, { doc: got.data.doc, rev: 1 })).data).toEqual({ rev: 2 });
    expect((await api("PUT", `/api/ygg/workspaces/${a.doc.id}`, { doc: got.data.doc, rev: 1 })).status).toBe(409);
    expect((await api("GET", "/api/ygg/workspaces/nao-existe-123")).status).toBe(404);
    expect((await api("GET", "/api/ygg/workspaces/..%2F..%2Fx")).status).toBe(400);
    expect((await api("PUT", "/api/ygg/order", { ids: [b.doc.id, a.doc.id] })).data).toEqual({ ok: true });
    const dup = (await api("POST", `/api/ygg/workspaces/${a.doc.id}/duplicate`)).data;
    expect(dup.doc.name).toBe("A (cópia)");
    expect((await api("POST", `/api/ygg/workspaces/${b.doc.id}/delete`, {})).status).toBe(428);
    const nonce = CONFIRMATIONS.issue("yggdrasil_delete_workspace", b.doc.id);
    expect((await api("POST", `/api/ygg/workspaces/${b.doc.id}/delete`, { nonce })).data).toEqual({ deleted: b.doc.id });
    const dirs = await api("GET", `/api/ygg/dirs?path=${encodeURIComponent(TEST_DATA_DIR)}`);
    expect(dirs.data.exists).toBe(true);
    expect(dirs.data.items).toContain(path.join(TEST_DATA_DIR, "workspaces"));
    const imp = await api("GET", "/api/ygg/importar");
    expect(imp.status).toBe(200);
    expect((await api("POST", "/api/ygg/terminals/nao-existe-123/start", {})).status).toBe(404);
  });

  it("WebSocket do terminal: hello, entrada, saída agrupada e saída do processo", async () => {
    const created = (await api("POST", "/api/ygg/workspaces", { name: "Term", workingDirectory: TEST_DATA_DIR })).data;
    const tid = uuid();
    created.doc.nodes.push({ id: tid, type: "terminal", title: "Shell", kind: "cmd", command: "", x: 0, y: 0, w: 400, h: 300 });
    await api("PUT", `/api/ygg/workspaces/${created.doc.id}`, { doc: created.doc, rev: created.rev });

    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/ygg/terminals/${tid}?token=${SESSION_TOKEN}`);
    const msgs: any[] = [];
    ws.on("message", (m) => msgs.push(JSON.parse(m.toString())));
    await new Promise((r) => ws.once("open", r));
    await waitFor(() => msgs.length > 0, 5000);
    expect(msgs[0]).toMatchObject({ t: "hello", status: "stopped", scrollback: "" });

    // terminal iniciado depois da conexão: o WebSocket estava em "waiters" e passa a receber a saída
    const info = (await api("POST", `/api/ygg/terminals/${tid}/start`, { cols: 120, rows: 40 })).data;
    expect(info).toMatchObject({ id: tid, workspace_id: created.doc.id, kind: "cmd", status: "running", cols: 120, rows: 40 });
    const out = () => msgs.filter((m) => m.t === "o").map((m) => m.d).join("");
    await waitFor(() => out().includes(">"), 10000);
    ws.send(JSON.stringify({ t: "r", cols: 100, rows: 30 }));
    ws.send(JSON.stringify({ t: "focus", v: true }));
    ws.send(JSON.stringify({ t: "i", d: "echo WS_OK_123\r" }));
    await waitFor(() => (out().split("echo WS_OK_123")[1] || "").includes("WS_OK_123"), 10000);
    expect(out().split("echo WS_OK_123")[1]).toContain("WS_OK_123");
    const term = app.ctx.terminals.get(tid)!;
    expect(term.cols).toBe(100);
    expect(term.focused).toBe(true);
    expect(term.info().clients).toBe(1);

    // segunda conexão recebe o scrollback no hello
    const ws2 = new WebSocket(`ws://127.0.0.1:${port}/ws/ygg/terminals/${tid}?token=${SESSION_TOKEN}`);
    const hello2 = await new Promise<any>((r) => ws2.once("message", (m) => r(JSON.parse(m.toString()))));
    expect(hello2.t).toBe("hello");
    expect(hello2.status).toBe("running");
    expect(hello2.scrollback).toContain("WS_OK_123");
    expect(hello2.info.id).toBe(tid);
    ws2.close();

    expect((await api("POST", `/api/ygg/terminals/${tid}/seen`, { focused: false })).data).toEqual({ ok: true });
    expect(term.focused).toBe(false);
    const procs = (await api("GET", `/api/ygg/terminals/${tid}/processes`)).data;
    expect(procs.items[0].pid).toBe(term.pid);
    expect((await api("POST", `/api/ygg/terminals/${tid}/kill`)).data).toEqual({ killed: true });
    await waitFor(() => msgs.some((m) => m.t === "exit"), 10000);
    expect(msgs.some((m) => m.t === "exit")).toBe(true);
    expect((await api("GET", "/api/ygg/terminals")).data[tid].status).toBe("exited");
    expect((await api("POST", `/api/ygg/terminals/${tid}/forget`)).data).toEqual({ ok: true });
    ws.close();

    // token errado: 4403
    const bad = new WebSocket(`ws://127.0.0.1:${port}/ws/ygg/terminals/${tid}?token=errado`);
    const code = await new Promise<number>((r) => bad.once("close", (c) => r(c)));
    expect(code).toBe(4403);
  });
});
