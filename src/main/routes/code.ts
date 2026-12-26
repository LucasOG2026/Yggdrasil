/**
 * Rotas HTTP de código: arquivos, git, andares, PRs e IDEs.
 * Quem usa na tela: js/canvas/files.js e floors.js.
 */
import fs from "node:fs";
import path from "node:path";
import type { ActivityLog } from "../core/activity";
import { BadRequest, HttpError, PreconditionRequired } from "../core/errors";
import { Raw, type AppServer } from "../core/http";
import { checkId } from "../core/ids";
import { CONFIRMATIONS } from "../core/security";
import { pyInt, type WorkspaceStore } from "../services/workspaces";
import * as code from "../services/code";

export interface CodeDeps { workspaces: WorkspaceStore; floors: code.FloorManager; activity: ActivityLog }

function requireConfirmation(nonce: unknown, action: string, target: string): void {
  if (!CONFIRMATIONS.consume(typeof nonce === "string" ? nonce : null, action, target)) {
    throw new PreconditionRequired("Confirmação explícita necessária ou expirada. Confirme a operação novamente.");
  }
}

/** Parâmetro de query obrigatório (responde 422 quando falta). */
function req(q: URLSearchParams, name: string): string {
  const v = q.get(name);
  if (v == null) throw new HttpError(422, `Parâmetro obrigatório ausente: ${name}`);
  return v;
}

/** Booleano vindo da query. */
function qbool(q: URLSearchParams, name: string, def = false): boolean {
  const v = q.get(name);
  if (v == null) return def;
  const s = v.trim().toLowerCase();
  if (["true", "1", "yes", "on", "y", "t"].includes(s)) return true;
  if (["false", "0", "no", "off", "n", "f"].includes(s)) return false;
  throw new HttpError(422, `Valor booleano inválido em ${name}.`);
}

/** str(v) para ids vindos do corpo (None -> "None", que falha no checkId). */
const pyS = (v: unknown) => (v == null ? "None" : String(v));
const orNull = (v: unknown) => (v == null || v === "" || v === false || v === 0 ? null : v);

const RAW_MIME: Record<string, string> = {
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp",
  ".bmp": "image/bmp", ".ico": "image/x-icon", ".svg": "image/svg+xml", ".avif": "image/avif", ".pdf": "application/pdf",
  ".mp4": "video/mp4", ".webm": "video/webm", ".mov": "video/quicktime", ".mp3": "audio/mpeg", ".wav": "audio/wav",
  ".ogg": "audio/ogg", ".m4a": "audio/mp4", ".txt": "text/plain; charset=utf-8", ".html": "text/html; charset=utf-8",
  ".htm": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".json": "application/json", ".xml": "application/xml", ".csv": "text/csv; charset=utf-8", ".md": "text/markdown; charset=utf-8",
  ".zip": "application/zip", ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf",
};

export function registerCodeRoutes(server: AppServer, ctx: CodeDeps): void {
  const wsDoc = (wid: unknown) => ctx.workspaces.get(checkId(pyS(wid))).doc;

  server.get("/api/ygg/fs/list", ({ query }) => code.listDir(wsDoc(req(query, "ws")), req(query, "path"), qbool(query, "hidden")));

  server.get("/api/ygg/fs/read", ({ query }) => code.readFile(wsDoc(req(query, "ws")), req(query, "path")));

  server.get("/api/ygg/fs/raw", ({ query }) => {
    const p = code.guard(wsDoc(req(query, "ws")), req(query, "path"));
    let st: fs.Stats | null = null;
    try { st = fs.statSync(p); } catch { /* inexistente */ }
    if (!st || !st.isFile() || st.size > code.MAX_RAW) throw new BadRequest("Arquivo indisponível para visualização.");
    const type = RAW_MIME[path.extname(p).toLowerCase()] || "application/octet-stream";
    return new Raw(fs.readFileSync(p), type, 200, { "Content-Length": String(st.size), "Last-Modified": st.mtime.toUTCString() });
  });

  server.post("/api/ygg/fs/write", ({ body }) => {
    const b = body || {};
    return code.writeFile(wsDoc(b.ws), String(b.path || ""), String(b.text || ""), b.mtime ?? null,
      String(b.encoding || "utf-8"), String(b.eol || "\n"));
  });

  server.post("/api/ygg/fs/op", ({ body }) => {
    const b = body || {};
    return code.fileOp(wsDoc(b.ws), String(b.op || ""), String(b.path || ""), b.to ?? null);
  });

  server.get("/api/ygg/fs/search", ({ query }) => code.search(wsDoc(req(query, "ws")), req(query, "root"), req(query, "q"),
    query.get("mode") === "content" ? "content" : "name"));

  server.get("/api/ygg/git/state", ({ query }) => code.gitState(wsDoc(req(query, "ws")), req(query, "path")));

  server.get("/api/ygg/git/diff", ({ query }) => code.gitDiff(wsDoc(req(query, "ws")), req(query, "path"), req(query, "file"),
    qbool(query, "staged"), qbool(query, "untracked")));

  server.get("/api/ygg/git/log", ({ query }) => code.gitLog(wsDoc(req(query, "ws")), req(query, "path"),
    query.get("n") == null ? 80 : pyInt(query.get("n"))));

  server.get("/api/ygg/git/show", ({ query }) => code.gitShow(wsDoc(req(query, "ws")), req(query, "path"), req(query, "commit")));

  server.get("/api/ygg/git/branches", ({ query }) => code.gitBranches(wsDoc(req(query, "ws")), req(query, "path")));

  server.post("/api/ygg/git/action", async ({ body }) => {
    const b = body || {};
    const op = String(b.op || "");
    const doc = wsDoc(b.ws);
    if (op === "discard" || op === "branch-delete") requireConfirmation(b.nonce, "yggdrasil_git", `${doc.id}:${op}`);
    const kw: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(b)) if (!["ws", "path", "op", "nonce"].includes(k)) kw[k] = v;
    const r = await code.gitAction(doc, String(b.path || ""), op, kw);
    if (["commit", "push", "pull", "checkout", "branch-create", "discard", "merge-abort"].includes(op)) {
      ctx.activity.record("yggdrasil", `git_${op}`, "ok", { message: `git ${op} em ${b.path ?? "None"}` });
    }
    return r;
  });

  server.post("/api/ygg/workspaces/:wid/floors", ({ params, body }) => {
    const b = body || {};
    return ctx.floors.create(checkId(params.wid), String(b.name || ""), {
      mode: String(b.mode || "worktree"), branch: orNull(b.branch) as string | null, existing: !!b.existingBranch,
      fromPath: orNull(b.from) as string | null, directory: orNull(b.dir) as string | null,
      pullRequest: orNull(b.pullRequest) as string | null, copyGround: !!b.copyGround, copyDeps: b.copyDeps !== false,
    });
  });

  server.put("/api/ygg/workspaces/:wid/floors/:fid/status", ({ params, body }) => {
    const b = body || {};
    return ctx.floors.setStatus(checkId(params.wid), params.fid, b.text ?? null, String(b.state || "working"),
      b.progress ?? null, !!b.clear);
  });

  server.get("/api/ygg/workspaces/:wid/floors/:fid/landing", async ({ params, query }) => {
    const pv = await ctx.floors.landingPreview(checkId(params.wid), checkId(params.fid), query.get("into") || null);
    delete pv.srcRef;
    return pv;
  });

  server.post("/api/ygg/workspaces/:wid/floors/:fid/land", ({ params, body }) => {
    const b = body || {};
    requireConfirmation(b.nonce, "yggdrasil_floor", `${params.wid}:${params.fid}:land`);
    return ctx.floors.land(checkId(params.wid), checkId(params.fid), (orNull(b.into) as string | null), !!b.deleteBranch, !!b.keepFloor);
  });

  server.post("/api/ygg/workspaces/:wid/floors/:fid/delete", ({ params, body }) => {
    const b = body || {};
    requireConfirmation(b.nonce, "yggdrasil_floor", `${params.wid}:${params.fid}:delete`);
    return ctx.floors.delete(checkId(params.wid), checkId(params.fid), !!b.keepBranch, !!b.keepFolder, !!b.force);
  });

  server.get("/api/ygg/workspaces/:wid/floors/:fid/pr", ({ params }) => ctx.floors.prInfo(checkId(params.wid), params.fid));

  server.post("/api/ygg/workspaces/:wid/floors/:fid/pr", ({ params, body }) => {
    const b = body || {};
    const op = String(b.op || "");
    if (op === "merge") requireConfirmation(b.nonce, "yggdrasil_floor", `${params.wid}:${params.fid}:pr-merge`);
    return ctx.floors.prAction(checkId(params.wid), params.fid, op, String(b.method || "merge"), String(b.title || ""), String(b.body || ""));
  });

  server.get("/api/ygg/ides", () => code.listIdes());

  server.post("/api/ygg/open", ({ body }) => {
    const b = body || {};
    return code.openIn(wsDoc(b.ws), String(b.path || ""), String(b.ide || "explorer"));
  });
}
