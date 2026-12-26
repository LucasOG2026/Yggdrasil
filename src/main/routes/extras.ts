/**
 * Rotas de portais, WebSocket do portal, backups e exportação/importação de workspaces.
 *
 * WebSocket /ws/ygg/portals/:pid
 *   servidor -> cliente: {"t":"nav", ...info}, {"t":"frame","d":<jpeg base64>,"w","h"}, {"t":"error","message"}
 *   cliente -> servidor: {"t":"mouse"|"wheel"|"key"|"text"|"resize"|"nav", ...} (ver PortalManager.input)
 *   Host, Origin e ?token= já são conferidos pelo AppServer (token errado fecha com 4403); id inválido fecha com 4400.
 */
import fs from "node:fs";
import { WebSocket } from "ws";
import type { ActivityLog } from "../core/activity";
import { PreconditionRequired } from "../core/errors";
import type { EventBus } from "../core/events";
import { Raw, type AppServer } from "../core/http";
import { checkId } from "../core/ids";
import { CONFIRMATIONS } from "../core/security";
import type { WorkspaceStore } from "../services/workspaces";
import * as data from "../services/data";
import { PortalManager, type PortalItem } from "../services/portal";

export interface ExtraDeps {
  workspaces: WorkspaceStore;
  activity: ActivityLog;
  items?: data.ItemsLike | null;
  events?: EventBus | null;
  portals?: PortalManager | null;
  agents?: { portals?: unknown } | null;
  mundo?: { restaurar(arquivos: Map<string, string>, substituir: boolean): boolean };
  imagens?: { restaurar(arquivos: Map<string, Buffer>, substituir: boolean): number };
}

/** Cria o PortalManager e pendura em ctx.portals (e ctx.agents.portals, se o AgentHub já existir). */
export function attachExtras(ctx: ExtraDeps): PortalManager {
  if (!ctx.portals) ctx.portals = new PortalManager(ctx.events ?? null, ctx.activity);
  if (ctx.agents) ctx.agents.portals = ctx.portals;
  return ctx.portals;
}

function requireConfirmation(nonce: unknown, action: string, target: string): void {
  if (!CONFIRMATIONS.consume(typeof nonce === "string" ? nonce : null, action, target)) {
    throw new PreconditionRequired("Confirmação explícita necessária ou expirada. Confirme a operação novamente.");
  }
}

/** repr() de um dict simples (para a mensagem do histórico ficar igual). */
function pyRepr(o: Record<string, number>): string {
  return `{${Object.entries(o).map(([k, v]) => `'${k}': ${v}`).join(", ")}}`;
}

/** Limite de bytes pendentes no socket antes de descartar quadros atrasados (só o mais recente importa). */
const FRAME_BACKLOG = 1024 * 1024;

export function registerExtraRoutes(server: AppServer, ctx: ExtraDeps): void {
  const pm = () => ctx.portals ?? attachExtras(ctx);
  const items = () => ctx.items ?? data.NO_ITEMS;

  // -- portais -----------------------------------------------------------------
  server.get("/api/ygg/portals/status", () => pm().available());

  server.post("/api/ygg/portals/:pid/open", ({ params, body }) =>
    pm().open(checkId(params.pid), body?.url ?? null, body?.w ?? null, body?.h ?? null));

  server.post("/api/ygg/portals/:pid/nav", ({ params, body }) =>
    pm().nav(checkId(params.pid), String(body?.op || "reload"), body?.url ?? null));

  server.post("/api/ygg/portals/:pid/close", async ({ params }) => {
    await pm().close(checkId(params.pid));
    return { ok: true };
  });

  server.ws("/ws/ygg/portals/:pid", (ws, params) => {
    const pid = params.pid;
    try { checkId(pid); } catch { ws.close(4400); return; }
    const portals = pm();
    const send = (item: unknown) => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(item)); };
    let closed = false;
    let pendingFrame: PortalItem | null = null;
    let flushTimer: NodeJS.Timeout | null = null;
    const flush = () => {
      flushTimer = null;
      if (closed || !pendingFrame) return;
      if (ws.bufferedAmount > FRAME_BACKLOG) { flushTimer = setTimeout(flush, 30); return; }
      const f = pendingFrame;
      pendingFrame = null;
      send(f);
    };
    const sub = (item: PortalItem) => {
      if (closed) return;
      if (item.t === "frame") {
        pendingFrame = item;               // descarta quadros atrasados: só o mais recente importa
        if (!flushTimer) flush();
        return;
      }
      send(item);
    };
    const ready = portals.subscribe(pid, sub).then((p) => {
      send({ t: "nav", ...p.info() });
      if (p.lastFrame) send(p.lastFrame);
      return true;
    }, (err) => {
      send({ t: "error", message: String((err as Error)?.message ?? err) });
      ws.close();
      return false;
    });
    let chain: Promise<unknown> = ready;
    ws.on("message", (raw) => {
      chain = chain.then(async (ok) => {
        if (!ok || closed) return ok;
        let msg: unknown;
        try { msg = JSON.parse(raw.toString()); } catch { return ok; }
        try { await portals.input(pid, msg); } catch (err) {
          send({ t: "error", message: String((err as Error)?.message ?? err).slice(0, 300) });
        }
        return ok;
      });
    });
    ws.on("close", () => {
      closed = true;
      if (flushTimer) clearTimeout(flushTimer);
      void ready.then((ok) => { if (ok) return portals.unsubscribe(pid, sub); }).catch(() => { /* ignora */ });
    });
  });

  // -- backups -----------------------------------------------------------------
  server.get("/api/ygg/backups", () => ({ items: data.listBackups(), dir: data.BACKUP_DIR, usage: data.usage() }));

  server.post("/api/ygg/backups", () => {
    const r = data.backup(ctx.workspaces, items(), "manual");
    ctx.activity.record("yggdrasil", "backup", "ok", { message: `Backup do Yggdrasil: ${r.name}` });
    return r;
  });

  server.get("/api/ygg/backups/:name", ({ params }) => {
    const p = data.backupPath(params.name);
    return new Raw(fs.readFileSync(p), "application/zip", 200,
      { "Content-Disposition": `attachment; filename="${params.name}"` });
  });

  server.post("/api/ygg/backups/:name/restore", ({ params, body }) => {
    const name = params.name;
    requireConfirmation(body?.nonce, "yggdrasil_restore", name);
    data.backup(ctx.workspaces, items(), "antes-de-restaurar");
    const r = data.restore(ctx.workspaces, items(), data.backupPath(name), !!body?.replace);
    ctx.mundo?.restaurar(data.mundoDoBackup(data.backupPath(name)), !!body?.replace);
    ctx.imagens?.restaurar(data.imagensDoBackup(data.backupPath(name)), !!body?.replace);
    ctx.activity.record("yggdrasil", "restore", "ok", { message: `Yggdrasil restaurado de ${name}: ${pyRepr(r as any)}` });
    ctx.events?.emit("doc", { workspace: "*", rev: 0 });
    return r;
  });

  server.post("/api/ygg/backups/:name/delete", ({ params }) => {
    fs.unlinkSync(data.backupPath(params.name));
    return { ok: true };
  });

  // -- exportar / importar -----------------------------------------------------
  server.get("/api/ygg/workspaces/:wid/export", ({ params }) => {
    const exp = data.exportWorkspace(ctx.workspaces, items(), checkId(params.wid));
    // Mesmo nome (re.sub(r"[^\w.-]+", "_")); caracteres fora do latin-1 viram "_" (cabeçalho HTTP).
    const name = String(exp.workspace.name ?? "").replace(/[^\p{L}\p{N}_.-]+/gu, "_").replace(/[^\x00-\xff]/g, "_").slice(0, 60) || "workspace";
    return new Raw(JSON.stringify(exp, null, 2), "application/json", 200,
      { "Content-Disposition": `attachment; filename="${name}.yggdrasil.json"` });
  });

  server.post("/api/ygg/workspaces/import", ({ body }) => {
    const r = data.importWorkspace(ctx.workspaces, items(), body);
    ctx.activity.record("yggdrasil", "workspace_import", "ok", { message: `Workspace "${r.name}" importado de arquivo` });
    return r;
  });
}
