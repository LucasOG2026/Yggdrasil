/** Segurança do servidor local: WebSocket, origem, links externos, portais, branches, andares de fork e pedidos entre agentes. */
import { tmpDir, waitFor, writeFile } from "./helpers"; // precisa vir primeiro (YGG_DATA_DIR)
import { execFileSync } from "node:child_process";
import { randomUUID as uuid } from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { ActivityLog } from "../src/main/core/activity";
import { BadRequest } from "../src/main/core/errors";
import { EventBus } from "../src/main/core/events";
import { AppServer } from "../src/main/core/http";
import { linkExterno, mesmaOrigem } from "../src/main/core/links";
import { SESSION_TOKEN } from "../src/main/core/security";
import { registerAgentRoutes } from "../src/main/routes/agents";
import { Ask } from "../src/main/services/agents";
import * as code from "../src/main/services/code";
import { enderecoPortal, PortalManager } from "../src/main/services/portal";
import { WorkspaceStore } from "../src/main/services/workspaces";

describe("servidor", () => {
  const port = 20000 + Math.floor(Math.random() * 20000), host = `127.0.0.1:${port}`, casa = `http://${host}`;
  const vistos: string[] = [], soltas: unknown[] = [], solta = (e: unknown) => { soltas.push(e); };
  let server: AppServer;

  beforeAll(async () => {
    process.on("uncaughtException", solta);
    server = new AppServer(port, tmpDir("renderer"));
    server.ws("/ws/eco/:id", (_ws, p) => { vistos.push(p.id); });
    server.get("/api/eco/:id", ({ params }) => params);
    server.post("/api/eco", () => ({ ok: true }));
    await server.listen("127.0.0.1");
  });
  afterAll(async () => { process.off("uncaughtException", solta); await server.close(); });

  /** Pedido cru: devolve o que o servidor respondeu até fechar (ou até 400 ms). */
  const cru = (texto: string) => new Promise<{ resposta: string; fechou: boolean }>((ok) => {
    let resposta = "", fechou = false;
    const s = net.connect(port, "127.0.0.1", () => s.write(texto)), fim = () => { clearTimeout(t); s.destroy(); ok({ resposta, fechou }); };
    const t = setTimeout(fim, 400);
    s.on("data", (d) => { resposta += d.toString("latin1"); }); s.on("error", () => {}); s.on("close", () => { fechou = true; fim(); });
  });
  const subir = (alvo: string, h = host, origem?: string) => cru(`GET ${alvo} HTTP/1.1\r\nHost: ${h}\r\n${origem === undefined ? "" : `Origin: ${origem}\r\n`}`
    + "Connection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n");
  const fecha = (alvo: string) => new Promise<number>((ok) => { const w = new WebSocket(`ws://${host}${alvo}`); w.on("error", () => {}); w.on("close", (c) => ok(c)); });
  const t = `token=${SESSION_TOKEN}`;

  it("WebSocket: Host ou Origin de fora derruba a conexão sem resposta, mesmo com token certo", async () => {
    for (const [h, o] of [["site.example", undefined], [host, "https://site.example"], [host, `https://${host}`], [host, `http://127.0.0.1:${port + 1}`], [host, "null"], [host, `x://y://${host}`]] as const)
      expect(await subir(`/ws/eco/abc?${t}`, h, o), `${h} ${o}`).toEqual({ resposta: "", fechou: true });
    expect(vistos).toEqual([]);
  });
  it("WebSocket: endereço malformado não derruba o servidor", async () => {
    for (const alvo of ["//", `//?${t}`, `/ws/eco/%E0%A4%A?${t}`]) expect(await subir(alvo, host, casa), alvo).toEqual({ resposta: "", fechou: true });
    expect(await subir("//", host, "https://site.example")).toEqual({ resposta: "", fechou: true });
    expect(soltas).toEqual([]); expect(vistos).toEqual([]);
  });
  it("WebSocket: token errado fecha com 4403 sem revelar se a rota existe; com token, 4404 ou entra", async () => {
    expect(await fecha("/ws/eco/abc?token=errado")).toBe(4403); expect(await fecha("/ws/nada?token=errado")).toBe(4403); expect(await fecha(`/ws/nada?${t}`)).toBe(4404);
    expect((await subir(`/ws/eco/a%20b?${t}`, host, casa)).resposta).toContain("101 Switching Protocols"); expect(vistos).toEqual(["a b"]);
  });
  it("WebSocket: quadro malformado encerra só aquela conexão", async () => {
    const s = net.connect(port, "127.0.0.1"); let fechou = false; s.on("error", () => {}); s.on("close", () => { fechou = true; });
    s.write(`GET /ws/eco/q?${t} HTTP/1.1\r\nHost: ${host}\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n`);
    s.once("data", () => s.write(Buffer.from([0xff, 0xff, 0xff, 0xff])));
    expect(await waitFor(() => fechou, 3000, 20)).toBe(true); expect(soltas).toEqual([]);
  });
  it("HTTP: alteração exige a origem inteira; endereço malformado é erro 400", async () => {
    const enviar = async (origem?: string) => (await fetch(`${casa}/api/eco`, { method: "POST", headers: { "X-Ygg-Token": SESSION_TOKEN, ...(origem ? { Origin: origem } : {}) } })).status;
    expect(await enviar()).toBe(200); expect(await enviar(casa)).toBe(200);
    for (const o of [`https://${host}`, "https://site.example", "null"]) expect(await enviar(o), o).toBe(403);
    expect((await fetch(`${casa}/api/eco/%E0%A4%A`, { headers: { "X-Ygg-Token": SESSION_TOKEN } })).status).toBe(400);
    expect((await fetch(`${casa}/static/%E0%A4%A`)).status).toBe(400);
    expect((await cru(`GET // HTTP/1.1\r\nHost: ${host}\r\nConnection: close\r\n\r\n`)).resposta).toContain("400 Bad Request");
  });
});

it("links externos: só http e https, e nunca a própria tela", () => {
  const app = "http://127.0.0.1:8740/";
  expect(linkExterno("https://example.com/a?b=1", app)).toBe("https://example.com/a?b=1"); expect(linkExterno("http://127.0.0.1:8741/", app)).toBe("http://127.0.0.1:8741/");
  for (const u of ["file:///C:/Windows/System32/calc.exe", "ms-settings:about", "javascript:alert(1)", "data:text/html,x", "\\\\servidor\\pasta", "", "lixo", `${app}static/x`]) expect(linkExterno(u, app), u).toBeNull();
  expect(mesmaOrigem(`${app}x`, app)).toBe(true); expect(mesmaOrigem("http://127.0.0.1:8740.site.example/", app)).toBe(false); expect(mesmaOrigem("lixo", app)).toBe(false);
});

it("portais: aceitam http, https e about:blank; recusam arquivos e outros esquemas", async () => {
  for (const [de, para] of [["example.com", "https://example.com"], ["localhost:5173/x", "http://localhost:5173/x"], ["127.0.0.1:3000", "http://127.0.0.1:3000"], ["example.com:8443", "https://example.com:8443"], [" http://a.b/ ", "http://a.b/"], ["about:blank", "about:blank"]])
    expect(enderecoPortal(de)).toBe(para);
  for (const u of ["file:///C:/x.html", "FILE:///C:/x", "file:/C:/x", "C:\\x.html", "C:/x.html", "\\\\servidor\\x", "javascript:alert(1)", "data:text/html,x", "view-source:file:///C:/x", "chrome://settings", "about:config", "", null]) expect(() => enderecoPortal(u), String(u)).toThrow(BadRequest);
  // A navegação do gerente passa pela mesma função, antes de falar com o navegador.
  const pm = new PortalManager(new EventBus(), null) as any, enviados: string[] = []; pm.cdp = { send: async (m: string) => { enviados.push(m); return {}; } };
  const p = { url: "", session: "s" };
  await expect(pm.navigate(p, "file:///C:/x.html")).rejects.toBeInstanceOf(BadRequest); expect(enviados).toEqual([]); expect(p.url).toBe("");
  await pm.navigate(p, "example.com"); expect(enviados).toEqual(["Page.navigate"]);
});

describe("git", () => {
  const sh = (cwd: string, ...a: string[]) => execFileSync("git", a, { cwd, encoding: "utf-8", windowsHide: true });
  let repo: string, store: WorkspaceStore, fm: code.FloorManager, wid: string;
  beforeAll(() => {
    const raiz = fs.realpathSync.native(tmpDir("git")); repo = path.join(raiz, "projeto"); fs.mkdirSync(repo); code.setFloorsRoot(path.join(raiz, "andares"));
    sh(repo, "init", "-q", "-b", "main"); sh(repo, "config", "user.email", "t@t"); sh(repo, "config", "user.name", "Teste");
    writeFile(path.join(repo, ".gitignore"), "node_modules/\n.env\n"); sh(repo, "add", "."); sh(repo, "commit", "-qm", "inicial");
    writeFile(path.join(repo, ".env"), "SEGREDO=1"); writeFile(path.join(repo, "solto.txt"), "sem git"); writeFile(path.join(repo, "node_modules", "x", "i.js"), "x");
    for (const b of ["pr-7", "pr-8", "pr-9", "pr-10", "correção/@a+b#1"]) sh(repo, "branch", b);
    store = new WorkspaceStore(path.join(raiz, "ws")); fm = new code.FloorManager(store, { remove() {} }, new EventBus()); wid = store.create("Projeto", repo).doc.id;
  });

  it("nomes de branch: recusa opções disfarçadas e nomes que o git não aceita", async () => {
    for (const b of ["main", "tarefa/x-1", "release/1.0", "correção/@a+b#1"]) expect(code.validarBranch(b)).toBe(b);
    for (const b of ["-f", "--output=x", "--detach", "", "/a", "a/", "a..b", "a b", "a~1", "a^", "a:b", "a@{1}", "@", ".a", "a/.b", "a.lock", "a\\b", "a\nb", "a*", null, 3]) expect(() => code.validarBranch(b), String(b)).toThrow(BadRequest);
    expect(() => code.validarBranch("correção", true)).toThrow(BadRequest);
    const doc = store.get(wid).doc;
    for (const op of ["checkout", "branch-create", "branch-delete"]) await expect(code.gitAction(doc, repo, op, { branch: "--detach" }), op).rejects.toBeInstanceOf(BadRequest);
    await expect(fm.create(wid, "Ruim", { branch: "--detach" })).rejects.toBeInstanceOf(BadRequest);
    await code.gitAction(doc, repo, "checkout", { branch: "correção/@a+b#1" }); await code.gitAction(doc, repo, "checkout", { branch: "main" });
    expect(sh(repo, "branch", "--show-current").trim()).toBe("main");
  });

  /** Andar de pull request sem chamar o GitHub: só a consulta é trocada. */
  const andar = async (num: number, cross: boolean | undefined, mode = "worktree") => {
    (fm as any).preparePr = async () => ({ kind: "pr", name: `#${num}`, branch: `pr-${num}`, pr: { number: num, cross } });
    const f = await fm.create(wid, "", { pullRequest: String(num), mode }); await fm.seeding.get(f.id);
    return { f: store.get(wid).doc.floors.find((x: any) => x.id === f.id), tem: (n: string) => fs.existsSync(path.join(f.checkout, n)) };
  };
  it("andar de pull request de fork não recebe .env, arquivos soltos nem dependências", async () => {
    for (const [n, cross, mode] of [[7, true, "worktree"], [8, true, "copy"], [9, undefined, "worktree"]] as const) {
      const { f, tem } = await andar(n, cross, mode); expect(f.seed.state).toBe("done"); expect(f.note).toContain("fork"); expect(tem(".gitignore")).toBe(true);
      for (const x of [".env", "solto.txt", "node_modules"]) expect(tem(x), `${n} ${x}`).toBe(false);
    }
  });
  it("andar de pull request do próprio repositório continua recebendo", async () => { const { f, tem } = await andar(10, false); expect(f.note).toBeUndefined(); for (const x of [".env", "solto.txt", "node_modules"]) expect(tem(x), x).toBe(true); });
  it("aterrissar recusa destino que o git leria como opção", async () => { const f = store.get(wid).doc.floors[0]; await expect(fm.landingPreview(wid, f.id, "--output=x")).rejects.toBeInstanceOf(BadRequest); });
});

it("só quem perguntou lê a resposta de um pedido entre agentes", async () => {
  const port = 20000 + Math.floor(Math.random() * 20000), server = new AppServer(port, tmpDir("r")), ask = new Ask("dono", "alvo", "oi", false); ask.finish("resposta reservada");
  registerAgentRoutes(server, { activity: new ActivityLog(), agents: { auth: (h: string) => [{}, { id: h.split(":")[0] }], asks: new Map([[ask.id, ask]]) } } as any);
  await server.listen("127.0.0.1");
  try {
    const ler = async (quem: string, id = ask.id) => { const r = await fetch(`http://127.0.0.1:${port}/agent-api/ask/${id}?wait=0`, { headers: { "X-Ygg-Agent": `${quem}:k` } }); return { status: r.status, corpo: await r.text() }; };
    expect((await ler("dono")).corpo).toContain("resposta reservada");
    const inexistente = await ler("dono", uuid());
    for (const q of ["outro", "alvo"]) expect(await ler(q)).toEqual(inexistente);
    expect(inexistente.status).toBe(404);
  } finally { await server.close(); }
});
