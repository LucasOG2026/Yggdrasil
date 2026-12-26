/**
 * Rotas HTTP/WS de workspaces e terminais.
 *
 * WebSocket /ws/ygg/terminals/:tid
 *   servidor -> cliente: {"t":"hello","status","scrollback","info"?}, {"t":"o","d":"<saída>"}, {"t":"exit","code"}
 *   cliente -> servidor: {"t":"i","d"} (entrada), {"t":"r","cols","rows"} (tamanho), {"t":"focus","v"}
 *   Host, Origin e ?token= já são conferidos pelo AppServer (token errado fecha com 4403).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { WebSocket } from "ws";
import type { AppContext } from "../context";
import type { AppServer } from "../core/http";
import { BadRequest, NotFound, PreconditionRequired } from "../core/errors";
import { checkId } from "../core/ids";
import { CONFIRMATIONS } from "../core/security";
import { pyInt, truthy, type Subscriber, type TermItem } from "../services/workspaces";

/** Tamanho máximo (em caracteres) de saída agrupada numa única mensagem {"t":"o"}. */
export const WS_BATCH_CHARS = 256_000;

function requireConfirmation(nonce: unknown, action: string, target: string): void {
  if (!CONFIRMATIONS.consume(typeof nonce === "string" ? nonce : null, action, target)) {
    throw new PreconditionRequired("Confirmação explícita necessária ou expirada. Confirme a operação novamente.");
  }
}

function isDir(p: string): boolean {
  try { return fs.statSync(p).isDirectory(); } catch { return false; }
}

function expandUser(p: string): string {
  if (p === "~") return os.homedir();
  if (p.startsWith("~/") || p.startsWith("~\\")) return os.homedir() + p.slice(1);
  return p;
}

/** Junta pai e nome: só acrescenta "\" se o pai não terminar com separador. */
function juntarCaminho(parent: string, name: string): string {
  if (!parent || /[\\/:]$/.test(parent)) return parent + name;
  return parent + path.sep + name;
}

export function registerCoreRoutes(server: AppServer, ctx: AppContext): void {
  server.get("/api/ygg/state", () => ({
    workspaces: ctx.workspaces.list(), terminals: ctx.terminals.statuses(),
    presets: ctx.agentPresets(), home: os.homedir(),
  }));

  server.get("/api/ygg/terminals", () => ctx.terminals.statuses());

  server.post("/api/ygg/workspaces", ({ body }) => {
    const b = body || {};
    const wd = String(b.workingDirectory || "").trim();
    if (wd && !isDir(wd)) throw new BadRequest("A pasta de trabalho não existe.");
    const r = ctx.workspaces.create(String(b.name || ""), wd, b.color || null, String(b.icon || "folder"));
    ctx.activity.record("yggdrasil", "workspace_create", "ok", { message: `Workspace ${r.doc.name} criado` });
    return r;
  });

  server.get("/api/ygg/workspaces/:wid", ({ params }) => {
    ctx.workspaces.touch(checkId(params.wid));
    return ctx.workspaces.get(params.wid);
  });

  server.put("/api/ygg/workspaces/:wid", ({ params, body }) => {
    return ctx.workspaces.save(checkId(params.wid), body?.doc, body?.rev ?? null);
  });

  server.post("/api/ygg/workspaces/:wid/duplicate", ({ params }) => ctx.workspaces.duplicate(checkId(params.wid)));

  server.post("/api/ygg/workspaces/:wid/delete", ({ params, body }) => {
    const wid = checkId(params.wid);
    requireConfirmation(body?.nonce, "yggdrasil_delete_workspace", wid);
    const doc = ctx.workspaces.delete(wid);
    ctx.imagens.projetoExcluido(doc);
    for (const n of doc.nodes || []) if (n?.type === "terminal") ctx.terminals.remove(n.id);
    ctx.activity.record("yggdrasil", "workspace_delete", "ok", { message: `Workspace ${doc.name} excluído` });
    return { deleted: wid };
  });

  server.put("/api/ygg/order", ({ body }) => {
    const ids = Array.isArray(body?.ids) ? body.ids : [];
    ctx.workspaces.reorder(ids.map((i: unknown) => checkId(String(i))));
    return { ok: true };
  });

  server.post("/api/ygg/terminals/:tid/start", ({ params, body }) => {
    const b = body || {};
    const tid = checkId(params.tid);
    const found = ctx.workspaces.findTerminal(tid);
    if (!found) throw new NotFound("Terminal não encontrado em nenhum workspace. Salve o workspace antes de iniciar.");
    const [doc] = found;
    let [, node] = found;
    const command = String(b.command != null ? b.command : (node.command || ""));
    if (b.cwd != null) node = { ...node, cwd: String(b.cwd) };
    ctx.startNode(doc, node, command, truthy(b.restart));
    const s = ctx.terminals.get(tid)!;
    s.resize(pyInt(b.cols || 100), pyInt(b.rows || 30));
    return s.info();
  });

  server.post("/api/ygg/terminals/:tid/kill", ({ params }) => ({ killed: ctx.terminals.kill(checkId(params.tid)) }));

  server.post("/api/ygg/terminals/:tid/forget", ({ params }) => {
    ctx.terminals.remove(checkId(params.tid));
    return { ok: true };
  });

  server.post("/api/ygg/terminals/:tid/seen", ({ params, body }) => {
    const s = ctx.terminals.get(checkId(params.tid));
    if (s) {
      s.attention = false;
      if (body && typeof body === "object" && "focused" in body) s.focused = truthy(body.focused);
    }
    return { ok: true };
  });

  server.get("/api/ygg/terminals/:tid/processes", async ({ params }) => ({
    items: await ctx.terminals.processes(checkId(params.tid)),
  }));

  /** Sugestões de pasta para o seletor de diretório de trabalho (só nomes de subpastas). */
  server.get("/api/ygg/dirs", ({ query }) => {
    const base = expandUser((query.get("path") || "").trim() || "~");
    let parent: string;
    let prefix: string;
    if (isDir(base)) { parent = base; prefix = ""; } else { parent = path.dirname(base); prefix = path.basename(base).toLowerCase(); }
    const items: string[] = [];
    try {
      for (const e of fs.readdirSync(parent, { withFileTypes: true })) {
        if (e.name.startsWith(".") || !e.name.toLowerCase().startsWith(prefix)) continue;
        const full = juntarCaminho(parent, e.name);
        if (e.isDirectory() || (e.isSymbolicLink() && isDir(full))) items.push(full);
      }
    } catch { /* pasta ilegível */ }
    items.sort((a, b) => { const x = a.toLowerCase(), y = b.toLowerCase(); return x < y ? -1 : x > y ? 1 : 0; });
    return { base: parent, exists: isDir(base), items: items.slice(0, 60) };
  });

  // -- importar de outra pasta de dados compatível (só leitura na origem) ----------
  server.get("/api/ygg/importar", () => ctx.importador.disponivel());

  server.post("/api/ygg/importar", ({ body }) => {
    const r = ctx.importador.importar(Array.isArray(body?.ids) ? body.ids.map(String) : []);
    ctx.activity.record("yggdrasil", "importar", "ok", { message: `${r.criados.length} workspace(s), ${r.papeis} papel(éis) e ${r.rotinas} rotina(s) importados` });
    return r;
  });

  server.ws("/ws/ygg/terminals/:tid", (ws, params) => {
    const tid = params.tid;
    try { checkId(tid); } catch { ws.close(4400); return; }

    // Fila + envio agrupado: textos seguidos viram um único {"t":"o"}.
    let queue: TermItem[] = [];
    let scheduled = false;
    const flush = () => {
      scheduled = false;
      const items = queue;
      queue = [];
      if (ws.readyState !== WebSocket.OPEN) return;
      let i = 0;
      while (i < items.length) {
        const item = items[i++];
        if (typeof item !== "string") { ws.send(JSON.stringify(item)); continue; }
        const parts = [item];
        let size = item.length;
        while (i < items.length && size < WS_BATCH_CHARS && typeof items[i] === "string") {
          const nxt = items[i++] as string;
          parts.push(nxt);
          size += nxt.length;
        }
        ws.send(JSON.stringify({ t: "o", d: parts.join("") }));
      }
    };
    const sub: Subscriber = (item) => {
      if (ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) throw new Error("fechado");
      queue.push(item);
      if (!scheduled) { scheduled = true; setImmediate(flush); }
    };

    const s = ctx.terminals.get(tid);
    if (!s) {
      if (!ctx.terminals.waiters.has(tid)) ctx.terminals.waiters.set(tid, new Set());
      ctx.terminals.waiters.get(tid)!.add(sub);
      ws.send(JSON.stringify({ t: "hello", status: "stopped", scrollback: ctx.terminals.savedScrollback(tid) }));
    } else {
      s.subscribers.add(sub);
      ws.send(JSON.stringify({ t: "hello", status: s.status, scrollback: s.scrollback(), info: s.info() }));
    }

    const cleanup = () => {
      const w = ctx.terminals.waiters.get(tid);
      if (w) { w.delete(sub); if (!w.size) ctx.terminals.waiters.delete(tid); }
      ctx.terminals.get(tid)?.subscribers.delete(sub);
    };

    ws.on("message", (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        if (!msg || typeof msg !== "object" || Array.isArray(msg)) throw new Error("mensagem inválida");
        const cur = ctx.terminals.get(tid);
        if (!cur) return;
        if (!cur.subscribers.has(sub)) cur.subscribers.add(sub); // sessão iniciada (ou reiniciada) depois da conexão
        const t = msg.t;
        if (t === "i") cur.write(String(msg.d || ""));
        else if (t === "r") cur.resize(pyInt(msg.cols || 80), pyInt(msg.rows || 24));
        else if (t === "focus") {
          cur.focused = truthy(msg.v);
          if (cur.focused) cur.attention = false;
        }
      } catch {
        // Erro ao tratar a mensagem encerra a conexão.
        cleanup();
        try { ws.close(); } catch { /* já fechado */ }
      }
    });
    ws.on("close", cleanup);
    ws.on("error", cleanup);
  });
}
