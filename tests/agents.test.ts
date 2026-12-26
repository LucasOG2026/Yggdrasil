/** Yggdrasil: alcance entre agentes, hooks do Claude Code, transcript, rotinas, CLI e /agent-api. */
import { tmpDir, waitFor } from "./helpers"; // precisa vir primeiro (YGG_DATA_DIR)
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ActivityLog } from "../src/main/core/activity";
import { BadRequest, Forbidden, NotFound } from "../src/main/core/errors";
import { EventBus } from "../src/main/core/events";
import { AppServer } from "../src/main/core/http";
import { SESSION_TOKEN } from "../src/main/core/security";
import { registerAgentRoutes } from "../src/main/routes/agents";
import * as ag from "../src/main/services/agents";
import { attachAgents } from "../src/main/services/attach-agents";
import * as bf from "../src/main/services/workspaces";
import { Cli, CliError, split } from "../src/main/services/cli";
import * as code from "../src/main/services/code";
import { ItemStore } from "../src/main/services/items";

const uuid = () => crypto.randomUUID();

class FakeSession implements ag.AgentSession {
  status = "running";
  key = "k";
  turnBusy = false; hooksSeen = false; focused = false; attention = false;
  cols = 80; rows = 24;
  lastOutput = 0; lastDelivery = 0;
  pendingAsk: string | null = null;
  written: string[] = [];
  constructor(public id: string, public kind = "claude") {}
  write(d: string) { this.written.push(d); }
  scrollback() { return "tela"; }
  info() { return { busy: false }; }
}

class FakeTerms implements ag.AgentTerminals {
  sessions = new Map<string, FakeSession>();
  started: string[] = [];
  get(tid: string) { return this.sessions.get(tid); }
  start(tid: string) { this.started.push(tid); }
  remove(tid: string) { this.sessions.delete(tid); }
  statuses() {
    const out: Record<string, any> = {};
    for (const [tid] of this.sessions) out[tid] = { id: tid, busy: false };
    return out;
  }
}

interface Env { store: bf.WorkspaceStore; items: ItemStore; events: EventBus; terms: FakeTerms; hub: ag.AgentHub }
let env: Env;

beforeEach(() => {
  const root = tmpDir("ag");
  const store = new bf.WorkspaceStore(path.join(root, "ws"));
  const items = new ItemStore(path.join(root, "items"));
  const events = new EventBus();
  const terms = new FakeTerms();
  const hub = new ag.AgentHub(store, terms, items, events);
  env = { store, items, events, terms, hub };
});
afterEach(() => env.hub.stop());

function makeWs() {
  const { store, terms } = env;
  const doc = store.create("W").doc;
  const ids: Record<string, string> = {};
  for (const k of ["a", "b", "c", "n1", "n2", "lone"]) ids[k] = uuid();
  doc.nodes.push(
    { id: ids.a, type: "terminal", kind: "claude", title: "Ana", x: 0, y: 0, w: 400, h: 300 },
    { id: ids.b, type: "terminal", kind: "claude", title: "Bia", x: 500, y: 0, w: 400, h: 300 },
    { id: ids.c, type: "terminal", kind: "codex", title: "Caio", x: 1000, y: 0, w: 400, h: 300 },
    { id: ids.lone, type: "terminal", kind: "claude", title: "Solo", x: 0, y: 900, w: 400, h: 300 },
    { id: ids.n1, type: "note", title: "N1", text: "um", x: 0, y: 400, w: 200, h: 200 },
    { id: ids.n2, type: "note", title: "N2", text: "dois", x: 300, y: 400, w: 200, h: 200 },
  );
  doc.connections.push({ id: uuid(), a: ids.a, b: ids.b }, { id: uuid(), a: ids.n1, b: ids.a }, { id: uuid(), a: ids.n1, b: ids.n2 });
  store.save(doc.id, doc);
  for (const k of ["a", "b", "c", "lone"]) terms.sessions.set(ids[k], new FakeSession(ids[k], k === "c" ? "codex" : "claude"));
  return { doc: store.get(doc.id).doc, ids };
}

const node = (doc: bf.Doc, nid: string) => doc.nodes.find((n: bf.Node) => n.id === nid);
const titles = (ns: bf.Node[]) => new Set(ns.map((n) => n.title));

it("alcance: cordas, cadeias de notas e gestor", () => {
  const { store, hub } = env;
  const { doc, ids } = makeWs();
  const r = hub.reach(doc, node(doc, ids.a));
  expect(titles(r.agents)).toEqual(new Set(["Bia"]));
  expect(titles(r.notes)).toEqual(new Set(["N1", "N2"]));               // cadeia de notas
  expect(() => hub.resolve(doc, node(doc, ids.a), "Caio")).toThrow(NotFound); // sem corda
  const doc2 = store.mutate(doc.id, (d) => { node(d, ids.lone).isManager = true; });
  expect(titles(hub.reach(doc2, node(doc2, ids.lone)).agents)).toEqual(new Set(["Ana", "Bia", "Caio"])); // gestor alcança todos
});

it("bandas: membros se alcançam e cordas para a banda", () => {
  const { store, hub } = env;
  let { doc, ids } = makeWs();
  expect(hub.bandCreate(doc, node(doc, ids.b), "Time", ["Ana"], false)).toContain("criada");
  doc = store.get(doc.id).doc;
  const band = doc.nodes.find((n: bf.Node) => n.type === "band");
  expect(new Set(band.members)).toEqual(new Set([ids.a, ids.b]));
  // corda antiga entre membros some (a banda já liga os dois)
  expect(doc.connections.some((c: bf.Node) => new Set([c.a, c.b]).size === 2 && [c.a, c.b].includes(ids.a) && [c.a, c.b].includes(ids.b))).toBe(false);
  store.mutate(doc.id, (d) => { d.connections.push({ id: uuid(), a: band.id, b: ids.c }); });
  doc = store.get(doc.id).doc;
  expect(titles(hub.reach(doc, node(doc, ids.a)).agents)).toEqual(new Set(["Bia", "Caio"]));
  expect(titles(hub.reach(doc, node(doc, ids.c)).agents)).toEqual(new Set(["Ana", "Bia"]));
});

it("ask com hooks devolve a resposta do transcript", async () => {
  const { hub, terms } = env;
  const { doc, ids } = makeWs();
  const ask = hub.ask(doc, node(doc, ids.a), "Bia", "qual o status?");
  const target = terms.sessions.get(ids.b)!;
  const sent = target.written.join("");
  expect(sent).toContain(`(id ${ask.id})`);
  expect(sent).toContain("qual o status?");
  expect(sent.startsWith("\x1b[200~")).toBe(true);
  const transcript = path.join(tmpDir("tr"), "t.jsonl");
  fs.writeFileSync(transcript, [
    { type: "user", message: { content: "pergunta antiga" } },
    { type: "assistant", message: { content: [{ type: "text", text: "resposta antiga" }] } },
    { type: "user", message: { content: `[Yggdrasil] Mensagem de "Ana" (id ${ask.id}):\nqual o status?` } },
    { type: "assistant", message: { content: [{ type: "tool_use", name: "Bash" }] } },
    { type: "user", message: { content: [{ type: "tool_result", content: "ok" }] } },
    { type: "assistant", message: { content: [{ type: "text", text: "Tudo pronto, 3 testes passando." }] } },
  ].map((x) => JSON.stringify(x)).join("\n"), "utf-8");
  await hub.hook(doc, node(doc, ids.b), "UserPromptSubmit", { prompt: sent });
  expect(ask.status).toBe("running");
  expect(target.turnBusy).toBe(true);
  await hub.hook(doc, node(doc, ids.b), "Stop", { transcript_path: transcript });
  expect(ask.done).toBe(true);
  expect(ask.output).toBe("Tudo pronto, 3 testes passando.");
  expect(target.turnBusy).toBe(false);
});

it("pergunta de volta resolve a espera pendente", () => {
  const { hub, terms } = env;
  const { doc, ids } = makeWs();
  const first = hub.ask(doc, node(doc, ids.a), "Bia", "faça X e me avise");
  const back = hub.ask(doc, node(doc, ids.b), "Ana", "X feito: 12 arquivos");
  expect(first.done && first.output === "X feito: 12 arquivos").toBe(true);
  expect(back.done).toBe(true);
  expect(back.output).toContain("resposta");
  expect(terms.sessions.get(ids.a)!.written).toEqual([]); // não foi digitada no terminal de quem esperava
});

it("ask sem hooks termina no silêncio", async () => {
  const { store, hub, terms } = env;
  let { doc, ids } = makeWs();
  hub.QUIET_S = 0.3;
  store.mutate(doc.id, (d) => { d.connections.push({ id: uuid(), a: ids.a, b: ids.c }); });
  doc = store.get(doc.id).doc;
  const ask = hub.ask(doc, node(doc, ids.a), "Caio", "oi");
  terms.sessions.get(ids.c)!.lastOutput = ask.deliveredAt + 1; // saída real (o eco imediato da entrega é ignorado)
  expect(await ask.waitDone(5000)).toBe(true);
  expect(ask.output).toBe("tela");
});

it("contexto da sessão inclui o papel", async () => {
  const { store, items, hub } = env;
  let { doc, ids } = makeWs();
  const role = items.put("role", { name: "Revisor", prompt: "Revise tudo com cuidado." });
  doc = store.mutate(doc.id, (d) => { node(d, ids.a).roleId = role.id; });
  const out = await hub.hook(doc, node(doc, ids.a), "SessionStart", {});
  expect(out).toContain("ygg list");
  expect(out).toContain('"Ana"');
  expect(out).toContain("Revise tudo com cuidado.");
});

it("CLI: notas e permissões", async () => {
  const { store, items, events, hub } = env;
  let { doc, ids } = makeWs();
  const cli = new Cli(hub, new ag.RoutineScheduler(items, hub, events));
  const me = node(doc, ids.a);
  expect((await cli.run(doc, me, ["note", "read", "N1"])).output).not.toContain("2| ");
  expect((await cli.run(doc, me, ["note", "read", "N1"])).output).toBe("# N1 (1 linhas)\n1| um");
  const out = (await cli.run(doc, me, ["note", "edit", "N2", "dois", "# Dois\nlinha"])).output;
  expect(out).toContain('Novo nome: "Dois"');
  doc = store.get(doc.id).doc;
  await expect(cli.run(doc, me, ["routine", "list"])).rejects.toThrow(CliError); // só o gestor
  await expect(cli.run(doc, me, ["nao-existe"])).rejects.toThrow(CliError);
  expect(split(["x", "--color", "green", "--reminder"])).toEqual([["x"], { "--color": "green", "--reminder": true }]);
  const list = (await cli.run(doc, me, ["list"])).output!;
  expect(list.split("\n")[0]).toBe("Workspace: W");
  expect(list).toContain("  - Bia (Claude Code, ocioso)");
});

it("CLI: rotinas (gestor), criação, pausa e listagem", async () => {
  const { store, items, events, hub } = env;
  let { doc, ids } = makeWs();
  doc = store.mutate(doc.id, (d) => { node(d, ids.a).isManager = true; });
  const cli = new Cli(hub, new ag.RoutineScheduler(items, hub, events));
  const run = (...argv: string[]) => cli.run(store.get(doc.id).doc, node(store.get(doc.id).doc, ids.a), argv);
  const created = (await run("routine", "create", "Bom dia", "--command", "oi", "--daily", "09:00", "--reminder")).output!;
  expect(created).toMatch(/^Rotina criada:\n {2}\[[0-9a-f-]{6}\] Bom dia · diária 09:00 · lembrete · ativa · próxima: \d{4}-\d{2}-\d{2}T09:00$/);
  const paused = (await run("routine", "disable", "Bom dia")).output!;
  expect(paused).toContain("· pausada · próxima: —");
  expect(items.list("routine")[0].nextFireAt).toBeNull();
});

it("rotinas: matemática da agenda", () => {
  const r = ag.buildRoutine({ name: "R", command: "c", schedule: { type: "weekly", days: ["mon", "fri"], time: "09:00" } });
  expect(r.schedule.days).toEqual([0, 4]);
  expect(ag.nextFire(r, new Date(2026, 10, 16, 10, 0))).toEqual(new Date(2026, 10, 20, 9, 0)); // segunda 10h → sexta 9h
  const every = ag.buildRoutine({ name: "R", command: "c", schedule: { type: "every", every: "1h30m" } });
  expect(every.schedule.seconds).toBe(5400);
  expect(() => ag.buildRoutine({ name: "R", command: "c", schedule: { type: "weekly", days: [], time: "09:00" } })).toThrow(BadRequest);
  const once = ag.buildRoutine({ name: "R", command: "c", schedule: { type: "once", at: "2026-12-01 08:30" } });
  expect(ag.nextFire(once, new Date(2026, 10, 16))).toEqual(new Date(2026, 11, 1, 8, 30));
  expect(ag.parseInterval("5")).toBe(300);
  expect(ag.parseInterval("10s")).toBe(30);
});

it("rotinas desativadas (ex.: importadas) não disparam", async () => {
  const { items, events, hub } = env;
  const sched = new ag.RoutineScheduler(items, hub, events);
  const base = { command: "c", target: { kind: "reminder" }, schedule: { type: "daily", time: "09:00", days: [] }, nextFireAt: "2020-01-01T09:00" };
  const off = items.put("routine", { ...base, name: "Pausada", enabled: false });
  const on = items.put("routine", { ...base, name: "Ativa" });
  expect(sched.refreshNext({ ...off }).nextFireAt).toBeNull();
  await sched.tick(new Date());
  expect(items.get("routine", off.id).history).toBeUndefined();
  expect(items.get("routine", on.id).history[0].status).toBe("ok");
  expect(events.events.some((e) => e.kind === "toast" && e.text === "Lembrete: c")).toBe(true);
  // start/stop por timers
  sched.start();
  sched.stop();
});

it("decode_raw, transcript inexistente e tela via xterm", async () => {
  expect(ag.decodeRaw(String.raw`2\n\e[A\x03`)).toBe("2\r\x1b[A\x03");
  expect(ag.lastAssistantText(path.join(tmpDir("x"), "nao-existe.jsonl"))).toBe("");
  const screen = await ag.screenText("linha 1\r\nlinha 2\r\n\x1b[31mvermelho\x1b[0m\r\n\x1b[2J\x1b[Htopo", 80, 24);
  expect(screen).toBe("topo");
  expect(await ag.screenText("a\r\nb   \r\n", 40, 10)).toBe("a\nb");
});

it("CLI: fichários de notas", async () => {
  const { store, hub } = env;
  const doc = store.create("W2").doc;
  const me = uuid();
  doc.nodes.push({ id: me, type: "terminal", kind: "powershell", title: "Eu", x: 0, y: 0, w: 400, h: 300 });
  store.save(doc.id, doc);
  const cli = new Cli(hub, null);
  const run = (...a: string[]) => { const d = store.get(doc.id).doc; return cli.run(d, node(d, me), a); };
  expect((await run("note", "create", "# Ideia 1", "--stack", "Ideias")).output).toContain("Ideias");
  await run("note", "create", "# Ideia 2", "--stack", "Ideias");
  const st = store.get(doc.id).doc.nodes.filter((x: bf.Node) => x.type === "stack");
  expect(st.length).toBe(1);
  expect(st[0].members.length).toBe(2);
  expect((await run("list")).output).toContain('fichário "Ideias"'); // notas do fichário continuam alcançáveis
  await run("note", "unstack", "Ideia 1");
  expect(store.get(doc.id).doc.nodes.filter((x: bf.Node) => x.type === "stack")[0].members.length).toBe(1);
});

// ---------------------------------------------------------------------------
// CLI: andares
// ---------------------------------------------------------------------------
const sh = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf-8", windowsHide: true });

describe.runIf(process.platform === "win32")("CLI de andares", () => {
  it("floor list/create/status/land", async () => {
    const root = fs.realpathSync.native(tmpDir("floor"));
    code.setFloorsRoot(path.join(root, "floors"));
    const repo = path.join(root, "projeto");
    fs.mkdirSync(repo);
    sh(repo, "init", "-q", "-b", "main");
    sh(repo, "config", "user.email", "t@t");
    sh(repo, "config", "user.name", "Teste");
    sh(repo, "config", "core.autocrlf", "false");
    fs.writeFileSync(path.join(repo, "app.txt"), "linha 1\n");
    sh(repo, "add", ".");
    sh(repo, "commit", "-qm", "inicial");
    const store = new bf.WorkspaceStore(path.join(root, "ws"));
    const events = new EventBus();
    const fm = new code.FloorManager(store, { remove() { /* nada */ } } as any, events);
    const doc = store.create("Projeto", repo).doc;
    const hub = new ag.AgentHub(store, new FakeTerms(), new ItemStore(path.join(root, "items")), events, null, false);
    hub.floors = fm;
    const meId = uuid();
    const d = store.get(doc.id).doc;
    d.nodes.push({ id: meId, type: "terminal", kind: "powershell", title: "Chefe", x: 0, y: 0, w: 400, h: 300 });
    store.save(doc.id, d);
    const cli = new Cli(hub, null);
    const run = (...argv: string[]) => { const x = store.get(doc.id).doc; return cli.run(x, node(x, meId), argv); };
    await expect(run("floor", "create", "X")).rejects.toThrow(CliError); // não é o gestor
    expect((await run("floor", "list")).output).toContain("Térreo");
    store.mutate(doc.id, (x) => { node(x, meId).isManager = true; });
    expect((await run("floor", "create", "Tarefa CLI", "--branch", "tarefa-cli")).output).toContain("branch tarefa-cli");
    const fid = store.get(doc.id).doc.floors[0].id;
    await fm.seeding.get(fid);
    await waitFor(() => ["done", "error"].includes(store.get(doc.id).doc.floors[0]?.seed?.state), 20000);
    expect((await run("floor", "status", "Pronto", "--state", "review", "--floor", "Tarefa CLI")).output).toContain("review");
    expect((await run("floor", "list")).output).toContain("[review] Pronto");
    const fp = store.get(doc.id).doc.floors[0].path;
    fs.writeFileSync(path.join(fp, "cli.txt"), "ok\n");
    sh(fp, "add", ".");
    sh(fp, "commit", "-qm", "via cli");
    expect((await run("floor", "land", "Tarefa CLI", "--into", "main", "--delete-branch")).output).toContain("mesclada em main");
    expect(fs.existsSync(path.join(repo, "cli.txt"))).toBe(true);
    expect(fs.existsSync(fp)).toBe(false);
  }, 60000);
});

// ---------------------------------------------------------------------------
// /agent-api e rotas da
// ---------------------------------------------------------------------------
describe("API dos agentes", () => {
  const port = 20000 + Math.floor(Math.random() * 20000);
  const base = `http://127.0.0.1:${port}`;
  let server: AppServer;
  let host: ReturnType<typeof attachAgents<any>>;
  let terms: FakeTerms;
  let ids: Record<string, string>;
  let wid: string;

  beforeAll(async () => {
    const root = tmpDir("api");
    terms = new FakeTerms();
    host = attachAgents({ workspaces: new bf.WorkspaceStore(path.join(root, "ws")), terminals: terms, activity: new ActivityLog() },
      { itemsDir: path.join(root, "items") });
    server = new AppServer(port, path.join(root, "renderer"));
    registerAgentRoutes(server, host);
    await server.listen("127.0.0.1");
    const doc = host.workspaces.create("W").doc;
    wid = doc.id;
    ids = { a: uuid(), b: uuid() };
    doc.nodes.push({ id: ids.a, type: "terminal", kind: "claude", title: "Ana", x: 0, y: 0, w: 400, h: 300 },
      { id: ids.b, type: "terminal", kind: "claude", title: "Bia", x: 500, y: 0, w: 400, h: 300 });
    doc.connections.push({ id: uuid(), a: ids.a, b: ids.b });
    host.workspaces.save(doc.id, doc);
    terms.sessions.set(ids.a, new FakeSession(ids.a));
    terms.sessions.set(ids.b, new FakeSession(ids.b));
  });
  afterAll(async () => {
    host.agents.stop();
    await server.close();
  });

  const call = async (method: string, p: string, body?: unknown, headers: Record<string, string> = {}) => {
    const r = await fetch(base + p, { method, headers: { "Content-Type": "application/json", ...headers },
      body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: r.status, data: await r.json() as any };
  };
  const agent = (tid: string) => ({ "X-Ygg-Agent": `${tid}:k` });

  it("autenticação pela chave do terminal", async () => {
    expect((await call("POST", "/agent-api/cmd", { argv: ["list"] })).status).toBe(403);
    expect((await call("POST", "/agent-api/cmd", { argv: ["list"] }, { "X-Ygg-Agent": `${ids.a}:errada` })).status).toBe(403);
    const ok = await call("POST", "/agent-api/cmd", { argv: ["list"] }, agent(ids.a));
    expect(ok.status).toBe(200);
    expect(ok.data.output).toContain("Workspace: W");
    const nf = await call("POST", "/agent-api/cmd", { argv: ["check", "Ninguém"] }, agent(ids.a));
    expect(nf.status).toBe(404);
    expect(nf.data.detail).toMatch(/^Ninguém" não está conectado a você/);
    expect((await call("POST", "/agent-api/cmd", { argv: ["xyz"] }, agent(ids.a))).status).toBe(400);
  });

  it("ask + long-poll + hook Stop", async () => {
    const r = await call("POST", "/agent-api/cmd", { argv: ["ask", "Bia", "oi"] }, agent(ids.a));
    expect(r.data.asks[0].name).toBe("Bia");
    const askId = r.data.asks[0].id;
    const pending = call("GET", `/agent-api/ask/${askId}?wait=10`, undefined, agent(ids.a));
    await call("POST", "/agent-api/hook", { event: "UserPromptSubmit", payload: { prompt: `(id ${askId}):` } }, agent(ids.b));
    const hook = await call("POST", "/agent-api/hook", { event: "Stop", payload: {} }, agent(ids.b));
    expect(hook.data).toEqual({ output: "" });
    const done = await pending;
    expect(done.data).toMatchObject({ id: askId, status: "done", output: "tela" });
    expect((await call("GET", "/agent-api/ask/naoexiste?wait=0", undefined, agent(ids.a))).status).toBe(404);
  });

  it("poll, itens e rotinas pela API da interface", async () => {
    const tok = { "X-Ygg-Token": SESSION_TOKEN };
    const poll = await call("GET", "/api/ygg/poll?after=0", undefined, tok);
    expect(poll.data.terminals[ids.b]).toMatchObject({ turn_busy: false, busy: false, hooks: true });
    expect(poll.data.events.some((e: any) => e.kind === "ask")).toBe(true);
    const role = await call("PUT", "/api/ygg/items/role", { name: "Dev", prompt: "p" }, tok);
    expect(role.status).toBe(200);
    expect((await call("PUT", "/api/ygg/items/role", { name: " " }, tok)).data.detail).toBe("O papel precisa de um nome.");
    const rt = await call("PUT", "/api/ygg/items/routine", { name: "R", command: "c", workspaceId: wid,
      schedule: { type: "every", every: "1h" }, enabled: false }, tok);
    expect(rt.data.nextFireAt).toBeNull();
    const list = await call("GET", `/api/ygg/items/routine?workspace=${wid}`, undefined, tok);
    expect(list.data.items.length).toBe(1);
    const fired = await call("POST", `/api/ygg/routines/${rt.data.id}/run`, {}, tok);
    expect(fired.data).toEqual({ status: "ok", detail: "" }); // lembrete: disparo manual vale mesmo pausada
    expect((await call("POST", `/api/ygg/items/routine/${rt.data.id}/delete`, {}, tok)).data).toEqual({ ok: true });
    expect((await call("GET", "/api/ygg/items/xyz", undefined, tok)).status).toBe(400);
    const acc = await call("GET", "/api/ygg/accounts", undefined, tok);
    expect(acc.data.items.slice(0, 2).map((a: any) => a.id)).toEqual(["default-claude", "default-codex"]);
  });

  it("recusa chamadas de navegador", async () => {
    expect(() => host.agents.auth(undefined)).toThrow(Forbidden);
    const r = await call("GET", "/agent-api/ask/x", undefined, { ...agent(ids.a), Origin: `http://127.0.0.1:${port}` });
    expect(r.status).toBe(403);
  });
});
