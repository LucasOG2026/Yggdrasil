/**
 * Rotas da API dos agentes (/agent-api/*),
 * eventos (poll), entrega de prompts, papéis, itens, rotinas, partituras, uso e contas.
 *
 * /agent-api/* não usa o X-Ygg-Token (o AppServer só o exige em /api/*): cada terminal se autentica com
 * X-Ygg-Agent "tid:chave" (AgentHub.auth). Requisições com Origin (navegador) são recusadas.
 */
import type { AppServer, Ctx } from "../core/http";
import { BadRequest, Forbidden, HttpError, NotFound } from "../core/errors";
import { checkId } from "../core/ids";
import { buildRoutine, decodeRaw, stripQuotes } from "../services/agents";
import type { AgentDeps } from "../services/attach-agents";
import { truthy, type Doc, type Node } from "../services/workspaces";
import { Cli } from "../services/cli";

const ITEM_KINDS = ["role", "prompt", "partitura", "routine"];

/** Booleano vindo da query. */
function qBool(v: string | null): boolean {
  if (v == null) return false;
  const s = v.trim().toLowerCase();
  if (["true", "1", "yes", "on", "y", "t"].includes(s)) return true;
  if (["false", "0", "no", "off", "n", "f", ""].includes(s)) return false;
  throw new HttpError(422, "Input should be a valid boolean");
}

function qNum(v: string | null, def: number, int = false): number {
  if (v == null) return def;
  const n = Number(v);
  if (!v.trim() || Number.isNaN(n) || (int && !Number.isInteger(n))) {
    throw new HttpError(422, int ? "Input should be a valid integer" : "Input should be a valid number");
  }
  return n;
}

function pick(body: Record<string, any>, keys: string[]): Record<string, any> {
  const out: Record<string, any> = {};
  for (const k of keys) if (k in body) out[k] = body[k];
  return out;
}

function pyFloat(v: unknown): number {
  const n = typeof v === "number" ? v : Number(String(v).trim());
  if (v === "" || v == null || Number.isNaN(n)) throw new BadRequest(`could not convert string to float: '${v}'`);
  return n;
}

export function registerAgentRoutes(server: AppServer, ctx: AgentDeps): void {
  let cli: Cli | null = null;
  const getCli = () => (cli ||= new Cli(ctx.agents, ctx.routines));

  const agentGuard = (c: Ctx): [Doc, Node] => {
    // A API dos agentes não usa o token da interface; cada terminal tem a própria chave.
    if (c.headers.origin) throw new Forbidden("A API dos agentes não aceita chamadas de navegador.");
    const h = c.headers["x-ygg-agent"];
    return ctx.agents.auth(Array.isArray(h) ? h[0] : h);
  };

  server.post("/agent-api/cmd", async (c) => {
    const [doc, me] = agentGuard(c);
    const argv = (Array.isArray(c.body?.argv) ? c.body.argv : []).map((a: unknown) => String(a));
    try {
      return await getCli().run(doc, me, argv);
    } catch (e) {
      if (e instanceof NotFound) throw new NotFound(stripQuotes(e.message)); // como str(KeyError).strip("'\"")
      throw e;
    }
  });

  // Long-poll assíncrono: não bloqueia o event loop.
  server.get("/agent-api/ask/:id", async (c) => {
    const [, me] = agentGuard(c);
    const ask = ctx.agents.asks.get(c.params.id);
    // Só quem perguntou lê a resposta. Pedido de outro responde igual a inexistente.
    if (!ask || ask.caller !== me.id) throw new NotFound("Pedido não encontrado (o Yggdrasil reiniciou?).");
    const wait = qNum(c.query.get("wait"), 20);
    const deadline = Date.now() + Math.max(0, Math.min(wait, 30)) * 1000;
    ask.lastPoll = Date.now() / 1000;
    while (!ask.done && Date.now() < deadline) {
      await ask.waitDone(Math.min(250, Math.max(0, deadline - Date.now())));
      ask.lastPoll = Date.now() / 1000;
    }
    return ask.toDict();
  });

  server.post("/agent-api/hook", async (c) => {
    const [doc, me] = agentGuard(c);
    const b = c.body || {};
    const payload = b.payload && typeof b.payload === "object" && !Array.isArray(b.payload) ? b.payload : {};
    return { output: await ctx.agents.hook(doc, me, String(b.event ?? ""), payload) };
  });

  server.get("/api/ygg/poll", ({ query }) => {
    const [seq, events] = ctx.events.since(qNum(query.get("after"), 0, true));
    const terms = ctx.terminals.statuses();
    for (const [tid, info] of Object.entries(terms)) {
      const s = ctx.terminals.get(tid);
      info.turn_busy = !!(s && s.turnBusy);
      info.busy = info.busy || info.turn_busy;
      info.hooks = !!(s && s.hooksSeen);
    }
    return { seq, events, terminals: terms };
  });

  server.post("/api/ygg/terminals/:tid/deliver", ({ params, body }) => {
    const text = String(body?.text || "");
    if (!text) throw new BadRequest("Texto vazio.");
    const raw = truthy(body?.raw);
    ctx.agents.deliver(checkId(params.tid), raw ? decodeRaw(text) : text, raw);
    return { ok: true };
  });

  server.post("/api/ygg/terminals/:tid/role", ({ params, body }) => {
    const found = ctx.workspaces.findTerminal(checkId(params.tid));
    if (!found) throw new NotFound("Terminal não encontrado.");
    const rid = body?.roleId;
    if (truthy(rid)) ctx.items.get("role", checkId(String(rid)));
    ctx.agents.roleAssign(found[0], params.tid, truthy(rid) ? rid : null);
    return { ok: true };
  });

  server.get("/api/ygg/items/:kind", ({ params, query }) => {
    const kind = params.kind;
    if (!ITEM_KINDS.includes(kind)) throw new BadRequest("Tipo inválido.");
    let items = ctx.items.list(kind);
    const workspace = query.get("workspace");
    if (workspace && kind === "role") items = items.filter((i) => !i.workspaceId || i.workspaceId === workspace);
    if (workspace && kind === "routine") items = items.filter((i) => i.workspaceId === workspace);
    const key = (i: Record<string, any>) => String(i.name ?? "").toLowerCase();
    items.sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
    return { items };
  });

  server.put("/api/ygg/items/:kind", ({ params, body }) => {
    const kind = params.kind;
    const b = body || {};
    if (kind === "routine") {
      const existing = truthy(b.id) ? ctx.items.get("routine", checkId(String(b.id))) : null;
      const r = buildRoutine(b, existing);
      if (truthy(b.id)) r.id = b.id;
      const out = ctx.items.put("routine", ctx.routines.refreshNext(r));
      ctx.events.emit("routines", { workspace: out.workspaceId ?? null });
      return out;
    }
    if (kind === "role") {
      if (!String(b.name ?? "").trim()) throw new BadRequest("O papel precisa de um nome.");
      let data = pick(b, ["id", "name", "prompt", "workspaceId", "color", "icon"]);
      if (truthy(data.id)) data = { ...ctx.items.get("role", checkId(String(data.id))), ...data };
      return ctx.items.put("role", data);
    }
    if (kind === "prompt") {
      if (!String(b.name ?? "").trim() || !String(b.text ?? "").trim()) throw new BadRequest("O prompt precisa de nome e texto.");
      return ctx.items.put("prompt", pick(b, ["id", "name", "text", "description"]));
    }
    if (kind === "partitura") {
      if (!truthy(b.nodes)) throw new BadRequest("Partitura vazia.");
      return ctx.items.put("partitura", pick(b, ["id", "name", "nodes", "connections"]));
    }
    throw new BadRequest("Tipo inválido.");
  });

  server.post("/api/ygg/items/:kind/:iid/delete", ({ params }) => {
    const kind = params.kind;
    if (!ITEM_KINDS.includes(kind)) throw new BadRequest("Tipo inválido.");
    const item = ctx.items.get(kind, checkId(params.iid));
    ctx.items.delete(kind, params.iid);
    if (kind === "routine") ctx.events.emit("routines", { workspace: item.workspaceId ?? null });
    ctx.activity.record("yggdrasil", `${kind}_delete`, "ok", { message: `${kind} "${item.name}" removido` });
    return { ok: true };
  });

  server.post("/api/ygg/routines/:rid/run", ({ params }) => ctx.routines.fire(checkId(params.rid)));

  server.post("/api/ygg/partituras/capture", ({ body }) => {
    const b = body || {};
    const doc = ctx.workspaces.get(checkId(String(b.workspaceId))).doc;
    const ids = new Set<string>((Array.isArray(b.nodeIds) ? b.nodeIds : []).map((i: unknown) => checkId(String(i))));
    // bandas selecionadas levam os membros junto
    for (const n of doc.nodes || []) {
      if (ids.has(n.id) && n.type === "band") for (const m of n.members || []) ids.add(m);
    }
    return ctx.agents.partituraCapture(doc, ids, String(b.name || "Partitura"));
  });

  server.post("/api/ygg/partituras/:pid/insert", ({ params, body }) => {
    const b = body || {};
    const wid = checkId(String(b.workspaceId));
    const at: [number, number] | null = b.x != null ? [pyFloat(b.x), pyFloat(b.y)] : null;
    const created = ctx.agents.partituraInsert(wid, checkId(params.pid), at);
    return { created: created.map((n) => n.id) };
  });

  // -- uso e contas ----------------------------------------
  server.get("/api/ygg/usage", ({ query }) => ctx.usage.snapshot(qBool(query.get("refresh"))));

  server.get("/api/ygg/usage/plan", ({ query }) => ctx.usage.plan(qBool(query.get("refresh"))));

  server.get("/api/ygg/accounts", () => ({ items: ctx.usage.accounts() }));

  server.post("/api/ygg/accounts", ({ body }) => ctx.usage.addAccount(String(body?.cli || ""), String(body?.name || "")));

  server.post("/api/ygg/accounts/:aid/delete", ({ params }) => {
    ctx.usage.removeAccount(checkId(params.aid));
    return { ok: true };
  });
}
