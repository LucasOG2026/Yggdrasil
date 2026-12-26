/**
 * Yggdrasil: código.
 *
 * - Arquivos: listagem, leitura, escrita (com checagem de conflito), operações e busca — sempre dentro das
 *   raízes do workspace (pasta de trabalho, andares e raízes dos nós de arquivos).
 * - Git: status, diff, stage/unstage/discard, commit, branches, pull/push/fetch, stash, histórico.
 * - Andares (floors): worktree git isolado por tarefa (ou cópia/clone, pasta comum, pasta existente, pull request),
 *   com preparação (cópia de arquivos não versionados e dependências), status, aterrissagem (merge de volta,
 *   com detecção de conflito por `git merge-tree` antes de tocar em qualquer coisa) e exclusão.
 *
 * git/gh rodam com child_process.spawn (sem shell) de forma assíncrona, para não travar o servidor HTTP; a preparação
 * do andar roda como promessa em segundo plano.
 *
 *   ValueError -> BadRequest   PermissionError -> Forbidden   KeyError/FileNotFoundError -> NotFound
 *   RuntimeError/GitError -> Conflict (409)
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { ActivityLog } from "../core/activity";
import { BadRequest, Conflict, Forbidden, NotFound } from "../core/errors";
import type { EventBus } from "../core/events";
import { newId, nowIso } from "../core/ids";
import { DATA_DIR } from "../core/paths";
import { which, type Doc, type WorkspaceStore } from "./workspaces";

// ---------------------------------------------------------------------------
// Constantes
// ---------------------------------------------------------------------------
function defaultFloorsRoot(): string {
  if (process.env.YGG_FLOORS_ROOT) return process.env.YGG_FLOORS_ROOT;
  return path.join(DATA_DIR, "floors");
}

/** Raiz das pastas de andar (worktrees/clones). Mutável para os testes (setFloorsRoot). */
export let FLOORS_ROOT = defaultFloorsRoot();
export function setFloorsRoot(p: string): void { FLOORS_ROOT = p; }

export const MAX_READ = 3 * 1024 * 1024;
export const MAX_RAW = 60 * 1024 * 1024;
const BUILD_DIRS = new Set(["dist", "build", "out", ".next", ".nuxt", "target", "coverage", ".cache", "__pycache__",
  ".pytest_cache", ".turbo", ".parcel-cache", ".venv", "venv", "env", ".tox", ".mypy_cache"]);
const DEP_DIRS = new Set(["node_modules", "vendor", "bower_components"]);
const SKIP_WALK = new Set([".git", "node_modules", ".venv", "venv", "__pycache__", "dist", "build", ".next", "target"]);
const BRANCH_RE = /^[\w./-]+$/;

/**
 * Nome de branch que pode ir para a linha de comando do git (regras do git check-ref-format). O principal é não começar
 * com "-", que o git leria como opção. Branch que já existe pode ter acento, "@", "+" ou "#"; para criar, vale também BRANCH_RE.
 */
export function validarBranch(nome: unknown, nova = false): string {
  const b = typeof nome === "string" ? nome.trim() : "";
  if (!b || b.length > 250 || /^[-/]|[/.]$|\.\.|\/\/|@\{|[\s\x00-\x1f\x7f~^:?*[\\]/.test(b) || b === "@"
    || b.split("/").some((p) => p.startsWith(".") || p.endsWith(".lock")) || (nova && !BRANCH_RE.test(b))) {
    throw new BadRequest("Nome de branch inválido.");
  }
  return b;
}

/** RuntimeError do git (409). */
export class GitError extends Conflict {}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------------------
// Processos (git / gh), sem shell
// ---------------------------------------------------------------------------
export interface Proc { code: number; stdout: string; stderr: string }

interface RunOpts { cwd: string; timeout?: number; input?: string | null; env?: Record<string, string | undefined> }

/** Roda um executável. Rejeita com {code:"ENOENT"} se não existir e com {timedOut:true} se estourar o prazo. */
function run(cmd: string, args: string[], o: RunOpts): Promise<Proc> {
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn(cmd, args, { cwd: o.cwd, env: o.env as NodeJS.ProcessEnv, windowsHide: true, shell: false });
    } catch (e) { reject(e); return; }
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    let timedOut = false;
    const timer = o.timeout ? setTimeout(() => { timedOut = true; child.kill(); }, o.timeout * 1000) : null;
    child.stdout.on("data", (c: Buffer) => out.push(c));
    child.stderr.on("data", (c: Buffer) => err.push(c));
    child.on("error", (e) => { if (timer) clearTimeout(timer); reject(e); });
    child.on("close", (code) => {
      if (timer) clearTimeout(timer);
      if (timedOut) { reject(Object.assign(new Error("timeout"), { timedOut: true })); return; }
      resolve({ code: code ?? -1, stdout: Buffer.concat(out).toString("utf-8"), stderr: Buffer.concat(err).toString("utf-8") });
    });
    child.stdin.on("error", () => { /* processo saiu antes de ler a entrada */ });
    if (o.input != null) child.stdin.end(o.input, "utf-8");
    else child.stdin.end();
  });
}

function isDirSync(p: string): boolean { try { return fs.statSync(p).isDirectory(); } catch { return false; } }
function existsSync(p: string): boolean { try { fs.lstatSync(p); return true; } catch { return false; } }

export interface GitOpts { timeout?: number; check?: boolean; input?: string | null }

export async function git(cwd: string, args: string[], o: GitOpts = {}): Promise<Proc> {
  const env = { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_OPTIONAL_LOCKS: "0", LC_ALL: "C.UTF-8" };
  let p: Proc;
  try {
    p = await run("git", ["-c", "core.quotepath=off", ...args], { cwd, env, timeout: o.timeout ?? 60, input: o.input });
  } catch (e) {
    const err = e as NodeJS.ErrnoException & { timedOut?: boolean };
    if (err.timedOut) throw new GitError(`git ${args[0]} demorou demais e foi interrompido.`);
    // ENOENT também ocorre quando a pasta (cwd) não existe.
    if (err.code === "ENOENT" && isDirSync(cwd)) throw new GitError("git não encontrado no PATH.");
    throw new GitError(err.message || String(e));
  }
  if ((o.check ?? true) && p.code !== 0) {
    const lines = (p.stderr || p.stdout).trim().split(/\r?\n/).filter((x) => x !== "");
    throw new GitError(lines.slice(-3).join(" ") || `git ${args[0]} falhou (${p.code}).`);
  }
  return p;
}

export async function gh(cwd: string, args: string[], timeout = 60): Promise<string> {
  let p: Proc;
  try {
    p = await run("gh", args, { cwd, timeout, env: { ...process.env, GH_PROMPT_DISABLED: "1" } });
  } catch (e) {
    const err = e as NodeJS.ErrnoException & { timedOut?: boolean };
    if (err.timedOut) throw new GitError(`gh ${args[0]} demorou demais e foi interrompido.`);
    if (err.code === "ENOENT") throw new GitError("GitHub CLI (gh) não está instalado.");
    throw new GitError(err.message || String(e));
  }
  if (p.code !== 0) throw new GitError((p.stderr || p.stdout).trim().slice(-400) || "gh falhou.");
  return p.stdout;
}

// ---------------------------------------------------------------------------
// Caminhos (semântica de os.path no Windows)
// ---------------------------------------------------------------------------
/** os.path.normcase do Windows: minúsculas e "\". */
export function normcase(p: string): string {
  return process.platform === "win32" ? p.replace(/\//g, "\\").toLowerCase() : p;
}

/** os.path.realpath (não estrito): resolve o que existir e acrescenta o resto. */
export function realpathLoose(p: string): string {
  const abs = path.resolve(p);
  try { return fs.realpathSync.native(abs); } catch { /* não existe */ }
  const parent = path.dirname(abs);
  if (parent === abs) return abs;
  return path.join(realpathLoose(parent), path.basename(abs));
}

export function isInside(child: string | null | undefined, parent: string | null | undefined): boolean {
  if (!child || !parent) return false;
  try {
    const c = normcase(realpathLoose(child));
    const p = normcase(realpathLoose(parent)).replace(/[\\/]+$/, "");
    return c === p || c.startsWith(p + path.sep);
  } catch { return false; }
}

function samePath(a: string, b: string): boolean {
  return normcase(realpathLoose(a)) === normcase(realpathLoose(b));
}

export function slugify(text: string): string {
  const s = text.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return s.slice(0, 48) || "andar";
}

export async function repoRoot(p: string): Promise<string | null> {
  if (!isDirSync(p)) return null;
  try {
    const out = (await git(p, ["rev-parse", "--show-toplevel"], { timeout: 10 })).stdout.trim();
    return out ? path.normalize(out) : null;
  } catch { return null; }
}

/** zlib.crc32 (mesmo valor), sem depender da versão do Node. */
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
export function crc32(buf: Buffer): number {
  let c = 0xFFFFFFFF;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

// ---------------------------------------------------------------------------
// Raízes permitidas
// ---------------------------------------------------------------------------
export type Floor = Record<string, any>;

export function groundFloor(doc: Doc): Floor {
  return { id: "ground", name: "Térreo", kind: "ground", path: doc.workingDirectory || "" };
}

export function floorsOf(doc: Doc): Floor[] {
  return [groundFloor(doc), ...(Array.isArray(doc.floors) ? doc.floors : [])];
}

export function floorBy(doc: Doc, ref: string): Floor {
  const key = (ref || "").trim().toLowerCase();
  for (const f of floorsOf(doc)) {
    if (f.id === ref || String(f.name || "").toLowerCase() === key
      || (["ground", "térreo", "terreo"].includes(key) && f.id === "ground")) return f;
  }
  throw new NotFound(`Andar "${ref}" não existe. Andares: ` + floorsOf(doc).map((f) => `"${f.name}"`).join(", "));
}

export function allowedRoots(doc: Doc): string[] {
  const roots: unknown[] = floorsOf(doc).map((f) => f.path);
  for (const n of doc.nodes || []) if (n?.type === "files") roots.push(n.root);
  return roots.filter((r): r is string => typeof r === "string" && !!r && isDirSync(r));
}

export function guard(doc: Doc, p: string): string {
  if (!p) throw new BadRequest("Caminho vazio.");
  const abs = process.platform === "win32" ? /^([a-zA-Z]:[\\/]|[\\/]{2})/.test(p) : path.isAbsolute(p);
  if (!abs) {
    throw new BadRequest("Use um caminho absoluto.");
  }
  if (p.includes("\0")) throw new BadRequest("Caminho inválido.");
  for (const r of allowedRoots(doc)) if (isInside(p, r)) return path.normalize(p);
  throw new Forbidden("Fora das pastas deste workspace (pasta de trabalho, andares e raízes de arquivos).");
}

// ---------------------------------------------------------------------------
// Codificação cp1252 (o Node não tem codec nativo de escrita)
// ---------------------------------------------------------------------------
const CP1252_HIGH: Record<number, number> = {
  0x80: 0x20AC, 0x82: 0x201A, 0x83: 0x0192, 0x84: 0x201E, 0x85: 0x2026, 0x86: 0x2020, 0x87: 0x2021, 0x88: 0x02C6,
  0x89: 0x2030, 0x8A: 0x0160, 0x8B: 0x2039, 0x8C: 0x0152, 0x8E: 0x017D, 0x91: 0x2018, 0x92: 0x2019, 0x93: 0x201C,
  0x94: 0x201D, 0x95: 0x2022, 0x96: 0x2013, 0x97: 0x2014, 0x98: 0x02DC, 0x99: 0x2122, 0x9A: 0x0161, 0x9B: 0x203A,
  0x9C: 0x0153, 0x9E: 0x017E, 0x9F: 0x0178,
};
const CP1252_REV = new Map(Object.entries(CP1252_HIGH).map(([b, c]) => [c, Number(b)]));

function decodeCp1252(buf: Buffer): string {
  let s = "";
  for (const b of buf) {
    if (b < 0x80 || b >= 0xA0) s += String.fromCharCode(b);
    else s += String.fromCharCode(CP1252_HIGH[b] ?? 0xFFFD);
  }
  return s;
}

function encodeCp1252(text: string): Buffer {
  const out: number[] = [];
  for (const ch of text) {
    const c = ch.codePointAt(0)!;
    if (c < 0x80 || (c >= 0xA0 && c <= 0xFF)) out.push(c);
    else out.push(CP1252_REV.get(c) ?? 0x3F); // errors="replace" -> "?"
  }
  return Buffer.from(out);
}

// ---------------------------------------------------------------------------
// Arquivos
// ---------------------------------------------------------------------------
/** Status git por caminho absoluto em normcase (arquivos e, por agregação, pastas). */
export async function gitStatusMap(root: string): Promise<Record<string, string>> {
  const top = await repoRoot(root);
  if (!top) return {};
  let out: string;
  try {
    out = (await git(top, ["status", "--porcelain=v1", "-z", "--untracked-files=all"], { timeout: 20 })).stdout;
  } catch { return {}; }
  const res: Record<string, string> = {};
  const parts = out.split("\0");
  const topN = normcase(top);
  let i = 0;
  while (i < parts.length) {
    const entry = parts[i++];
    if (entry.length < 4) continue;
    const xy = entry.slice(0, 2);
    const rel = entry.slice(3);
    if ("RC".includes(xy[0])) i++; // caminho de origem do rename
    let st: string;
    if (xy.includes("U") || xy === "AA" || xy === "DD") st = "conflicted";
    else if (xy === "??") st = "untracked";
    else if (xy.includes("D")) st = "deleted";
    else if (xy.includes("A")) st = "added";
    else if (xy.includes("R")) st = "renamed";
    else st = "modified";
    const full = normcase(path.join(top, rel)).replace(/\\+$/, "");
    res[full] = st;
    let d = path.dirname(full);
    while (d.length > topN.length) {
      if (!(d in res)) res[d] = st !== "untracked" ? "modified" : "untracked";
      d = path.dirname(d);
    }
  }
  return res;
}

export async function listDir(doc: Doc, p0: string, showHidden = false) {
  const p = guard(doc, p0);
  if (!isDirSync(p)) throw new NotFound(`Não encontrado: ${p}`);
  const status = await gitStatusMap(p);
  const items: Record<string, unknown>[] = [];
  for (const e of fs.readdirSync(p, { withFileTypes: true })) {
    if (!showHidden && e.name === ".git") continue;
    const full = path.join(p, e.name);
    let st: fs.Stats;
    try { st = fs.statSync(full); } catch { continue; }
    const dir = st.isDirectory();
    items.push({ name: e.name, path: full, dir, size: dir ? null : st.size, mtime: st.mtimeMs / 1000,
      git: status[normcase(full)] ?? null });
  }
  items.sort((a, b) => (Number(!a.dir) - Number(!b.dir))
    || (String(a.name).toLowerCase() < String(b.name).toLowerCase() ? -1 : String(a.name).toLowerCase() > String(b.name).toLowerCase() ? 1 : 0));
  return { path: p, items };
}

export function readFile(doc: Doc, p0: string) {
  const p = guard(doc, p0);
  const st = fs.statSync(p);
  const mtime = st.mtimeMs / 1000;
  if (st.size > MAX_READ) return { path: p, binary: true, tooLarge: true, size: st.size, mtime };
  const data = fs.readFileSync(p);
  if (data.subarray(0, 8000).includes(0)) return { path: p, binary: true, size: st.size, mtime };
  let text: string;
  let enc: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(data);
    enc = "utf-8";
  } catch {
    text = decodeCp1252(data);
    enc = "cp1252";
  }
  if (text.startsWith("\ufeff")) { text = text.slice(1); enc = "utf-8-sig"; }
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  return { path: p, text: text.replace(/\r\n/g, "\n"), encoding: enc, eol, size: st.size, mtime };
}

export function writeFile(doc: Doc, p0: string, text: string, mtime: unknown = null, encoding = "utf-8", eol = "\n") {
  const p = guard(doc, p0);
  if (mtime != null && existsSync(p)) {
    const m = Number(mtime);
    if (!Number.isFinite(m)) throw new BadRequest("mtime inválido.");
    if (Math.abs(fs.statSync(p).mtimeMs / 1000 - m) > 0.001) {
      throw new Conflict("O arquivo mudou no disco depois que você abriu (outro agente ou editor). Recarregue antes de salvar.");
    }
  }
  if (!["utf-8", "utf-8-sig", "cp1252"].includes(encoding)) encoding = "utf-8";
  let body = text.replace(/\r\n/g, "\n");
  if (eol === "\r\n") body = body.replace(/\n/g, "\r\n");
  const bytes = encoding === "cp1252" ? encodeCp1252(body)
    : encoding === "utf-8-sig" ? Buffer.concat([Buffer.from([0xEF, 0xBB, 0xBF]), Buffer.from(body, "utf-8")])
      : Buffer.from(body, "utf-8");
  const tmp = path.join(path.dirname(p), `.${path.basename(p)}.yggdrasil-tmp`);
  fs.writeFileSync(tmp, bytes);
  fs.renameSync(tmp, p);
  const st = fs.statSync(p);
  return { path: p, mtime: st.mtimeMs / 1000, size: st.size };
}

/** Exclusão vai para a Lixeira do Windows (reversível). */
export async function recycle(p: string): Promise<void> {
  const kind = isDirSync(p) ? "DeleteDirectory" : "DeleteFile";
  const ps = `Add-Type -AssemblyName Microsoft.VisualBasic; [Microsoft.VisualBasic.FileIO.FileSystem]::${kind}(`
    + "$env:BF_TARGET, 'OnlyErrorDialogs', 'SendToRecycleBin')";
  let r: Proc;
  try {
    r = await run("powershell", ["-NoLogo", "-NoProfile", "-Command", ps],
      { cwd: os.homedir(), timeout: 60, env: { ...process.env, BF_TARGET: p } });
  } catch (e) {
    throw new Conflict(`Não foi possível enviar à Lixeira: ${(e as Error).message}`);
  }
  if (r.code !== 0 || existsSync(p)) throw new Conflict(`Não foi possível enviar à Lixeira: ${r.stderr.trim().slice(-200)}`);
}

export async function fileOp(doc: Doc, op: string, p0: string, to: unknown = null) {
  const p = guard(doc, p0);
  if (op === "mkdir") {
    if (existsSync(p)) throw new Conflict(`Já existe: ${path.basename(p)}`);
    fs.mkdirSync(p);
  } else if (op === "touch") {
    if (existsSync(p)) throw new Conflict(`Já existe: ${path.basename(p)}`);
    fs.writeFileSync(p, "", "utf-8");
  } else if (op === "rename") {
    const dst = guard(doc, typeof to === "string" ? to : "");
    if (existsSync(dst)) throw new Conflict(`Já existe: ${path.basename(dst)}`);
    fs.renameSync(p, dst);
    return { path: dst };
  } else if (op === "trash") {
    if (allowedRoots(doc).some((r) => normcase(p) === normcase(realpathLoose(r)))) {
      throw new Forbidden("Não é possível excluir a raiz do workspace ou de um andar por aqui.");
    }
    if (!existsSync(p)) throw new NotFound(`Não encontrado: ${p}`);
    await recycle(p);
  } else if (op === "duplicate") {
    const st = fs.statSync(p);
    const base = path.basename(p);
    const suf = path.extname(base);
    const stem = suf ? base.slice(0, -suf.length) : base;
    let dst = path.join(path.dirname(p), `${stem} (cópia)${suf}`);
    for (let i = 2; existsSync(dst); i++) dst = path.join(path.dirname(p), `${stem} (cópia ${i})${suf}`);
    if (st.isDirectory()) fs.cpSync(p, dst, { recursive: true, dereference: true, preserveTimestamps: true, errorOnExist: true, force: false });
    else fs.copyFileSync(p, dst, fs.constants.COPYFILE_EXCL);
    if (!st.isDirectory()) fs.utimesSync(dst, st.atime, st.mtime);
    return { path: dst };
  } else {
    throw new BadRequest("Operação desconhecida.");
  }
  return { path: p };
}

/** fnmatch.translate (sem diferenciar maiúsculas; o chamador já passa tudo em minúsculas). */
function fnmatchRe(pat: string): RegExp {
  let re = "";
  for (let i = 0; i < pat.length; i++) {
    const c = pat[i];
    if (c === "*") re += ".*";
    else if (c === "?") re += ".";
    else if (c === "[") {
      let j = i + 1;
      if (pat[j] === "!") j++;
      if (pat[j] === "]") j++;
      while (j < pat.length && pat[j] !== "]") j++;
      if (j >= pat.length) re += "\\[";
      else {
        let stuff = pat.slice(i + 1, j).replace(/\\/g, "\\\\");
        if (stuff.startsWith("!")) stuff = "^" + stuff.slice(1);
        else if (stuff.startsWith("^")) stuff = "\\" + stuff;
        re += `[${stuff}]`;
        i = j;
      }
    } else re += c.replace(/[.+^${}()|\\/\]]/g, "\\$&");
  }
  return new RegExp(`^${re}$`, "s");
}

/** os.walk de cima para baixo, pulando SKIP_WALK; cb devolve true para parar. */
function walk(root: string, cb: (dir: string, dirs: string[], files: string[]) => boolean): void {
  const stack = [root];
  while (stack.length) {
    const dir = stack.shift()!;
    let ents: fs.Dirent[];
    try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    const dirs: string[] = [];
    const files: string[] = [];
    for (const e of ents) {
      let isDir = e.isDirectory();
      if (e.isSymbolicLink()) isDir = isDirSync(path.join(dir, e.name));
      (isDir ? dirs : files).push(e.name);
    }
    const keep = dirs.filter((d) => !SKIP_WALK.has(d));
    if (cb(dir, keep, files)) return;
    // os.walk(followlinks=False): lista links para pastas, mas não entra neles; ordem de cima para baixo.
    const sub = keep.filter((d) => { try { return !fs.lstatSync(path.join(dir, d)).isSymbolicLink(); } catch { return false; } })
      .map((d) => path.join(dir, d));
    stack.unshift(...sub);
  }
}

export async function search(doc: Doc, root: string, query: string, mode = "name", limit = 300) {
  const r = guard(doc, root);
  const q = (query || "").trim();
  if (!q) return { items: [] };
  const items: Record<string, unknown>[] = [];
  if (mode === "content") {
    const top = await repoRoot(r);
    if (top) {
      const p = await git(r, ["grep", "-n", "-I", "-i", "--untracked", "--full-name", "-e", q, "--", "."], { timeout: 30, check: false });
      const lines = p.stdout.split(/\r?\n/);
      if (lines.length && lines[lines.length - 1] === "") lines.pop();
      for (const line of lines.slice(0, limit)) {
        const m = /^(.*?):(\d+):(.*)$/s.exec(line);
        if (m) items.push({ path: path.join(top, m[1]), line: parseInt(m[2], 10), text: Array.from(m[3]).slice(0, 300).join("") });
      }
      return { items, truncated: lines.length > limit };
    }
    const ql = q.toLowerCase();
    let truncated = false;
    walk(r, (dir, _dirs, files) => {
      for (const f of files) {
        const fp = path.join(dir, f);
        try {
          if (fs.statSync(fp).size > 1_000_000) continue;
          const text = new TextDecoder("utf-8").decode(fs.readFileSync(fp)).replace(/\uFFFD/g, "");
          const lines = text.split(/\r\n|\r|\n/);
          for (let i = 0; i < lines.length; i++) {
            if (lines[i].toLowerCase().includes(ql)) {
              items.push({ path: fp, line: i + 1, text: Array.from(lines[i].trim()).slice(0, 300).join("") });
              if (items.length >= limit) { truncated = true; return true; }
            }
          }
        } catch { continue; }
      }
      return false;
    });
    return truncated ? { items, truncated: true } : { items };
  }
  const pattern = /[*?[]/.test(q) ? q : `*${q}*`;
  const re = fnmatchRe(pattern.toLowerCase());
  let truncated = false;
  walk(r, (dir, dirs, files) => {
    for (const f of [...files, ...dirs]) {
      if (re.test(f.toLowerCase())) {
        items.push({ path: path.join(dir, f), dir: dirs.includes(f) });
        if (items.length >= limit) { truncated = true; return true; }
      }
    }
    return false;
  });
  return truncated ? { items, truncated: true } : { items };
}

// ---------------------------------------------------------------------------
// Git
// ---------------------------------------------------------------------------
export async function gitState(doc: Doc, p0: string): Promise<Record<string, any>> {
  const p = guard(doc, p0);
  const top = await repoRoot(p);
  if (!top) return { repo: false, path: p };
  const head = (await git(top, ["status", "--porcelain=v2", "--branch", "-z", "--untracked-files=all"], { timeout: 20 })).stdout;
  const info: Record<string, any> = { repo: true, root: top, branch: null, upstream: null, ahead: 0, behind: 0,
    staged: [], unstaged: [], untracked: [], conflicts: [] };
  const parts = head.split("\0");
  let i = 0;
  while (i < parts.length) {
    const e = parts[i++];
    if (e.startsWith("# branch.head ")) {
      info.branch = e.slice(14) !== "(detached)" ? e.slice(14) : null;
    } else if (e.startsWith("# branch.upstream ")) {
      info.upstream = e.slice(18);
    } else if (e.startsWith("# branch.ab ")) {
      const m = /^# branch\.ab \+(\d+) -(\d+)/.exec(e);
      if (m) { info.ahead = parseInt(m[1], 10); info.behind = parseInt(m[2], 10); }
    } else if (e.startsWith("1 ") || e.startsWith("2 ")) {
      const f = e.split(" ");
      const xy = f[1];
      const rel = e.startsWith("1 ") ? f.slice(8).join(" ") : f.slice(9).join(" ");
      if (e.startsWith("2 ")) i++; // origem do rename
      if (xy[0] !== ".") info.staged.push({ path: rel, code: xy[0] });
      if (xy[1] !== ".") info.unstaged.push({ path: rel, code: xy[1] });
    } else if (e.startsWith("u ")) {
      info.conflicts.push({ path: e.split(" ").slice(10).join(" "), code: "U" });
    } else if (e.startsWith("? ")) {
      info.untracked.push({ path: e.slice(2), code: "?" });
    }
  }
  try {
    info.stashes = (await git(top, ["stash", "list", "--format=%gd|%s|%cr"], { timeout: 10 })).stdout.split(/\r?\n/).filter((l) => l !== "");
  } catch { info.stashes = []; }
  info.merging = isDirSync(path.join(top, ".git")) ? existsSync(path.join(top, ".git", "MERGE_HEAD")) : false;
  return info;
}

export async function gitDiff(doc: Doc, p0: string, file: string, staged = false, untracked = false) {
  const top = await repoRoot(guard(doc, p0));
  if (!top) throw new GitError("Não é um repositório git.");
  const target = guard(doc, path.join(top, file));
  let p: Proc;
  if (untracked) {
    const devnull = process.platform === "win32" ? "nul" : "/dev/null";
    p = await git(top, ["diff", "--no-index", "--no-color", "--", devnull, target], { check: false, timeout: 20 });
  } else {
    p = await git(top, ["diff", "--no-color", "-M", ...(staged ? ["--cached"] : []), "--", file], { timeout: 20 });
  }
  return { diff: p.stdout.slice(0, 400_000) };
}

function kwStr(kw: Record<string, any>, key: string): string {
  if (!(key in kw)) throw new NotFound(key);
  const v = kw[key];
  return v == null ? "None" : String(v);
}

export async function gitAction(doc: Doc, p0: string, op: string, kw: Record<string, any> = {}) {
  const top = await repoRoot(guard(doc, p0));
  if (!top) throw new GitError("Não é um repositório git.");
  const files = (Array.isArray(kw.files) ? kw.files : []).map((f: unknown) => String(f));
  for (const f of files) guard(doc, path.join(top, f));
  let out = "";
  if (op === "stage") {
    await git(top, ["add", "-A", "--", ...(files.length ? files : ["."])]);
  } else if (op === "unstage") {
    await git(top, ["restore", "--staged", "--", ...(files.length ? files : ["."])]);
  } else if (op === "discard") {
    if (!files.length) throw new BadRequest("Escolha os arquivos a descartar.");
    const tracked = kw.untracked ? [] : files;
    if (kw.untracked) for (const f of files) await recycle(path.join(top, f));
    if (tracked.length) await git(top, ["restore", "--worktree", "--", ...tracked]);
  } else if (op === "commit") {
    const msg = String(kw.message ?? "").trim();
    if (!msg) throw new BadRequest("Escreva a mensagem do commit.");
    const args = ["commit", "-F", "-"];
    if (kw.amend) args.push("--amend");
    if (kw.all) args.push("-a");
    out = (await git(top, args, { input: msg, timeout: 120 })).stdout;
  } else if (op === "checkout") {
    out = (await git(top, ["switch", validarBranch(kwStr(kw, "branch"))], { timeout: 60 })).stdout;
  } else if (op === "branch-create") {
    const name = validarBranch(kwStr(kw, "branch"), true);
    out = (await git(top, ["switch", "-c", name], { timeout: 60 })).stdout;
  } else if (op === "branch-delete") {
    out = (await git(top, ["branch", kw.force ? "-D" : "-d", validarBranch(kwStr(kw, "branch"))])).stdout;
  } else if (op === "pull" || op === "push" || op === "fetch") {
    let args = { pull: ["pull", "--ff-only"], push: ["push"], fetch: ["fetch", "--all", "--prune"] }[op];
    if (op === "push") {
      const st = await gitState(doc, top);
      if (st.branch && !st.upstream) args = ["push", "-u", "origin", st.branch];
    }
    const p = await git(top, args, { timeout: 300 });
    out = (p.stdout + p.stderr).trim();
  } else if (op === "stash") {
    const args = ["stash", "push", "-u"];
    if (kw.message) args.push("-m", String(kw.message));
    out = (await git(top, args)).stdout;
  } else if (op === "stash-pop" || op === "stash-apply" || op === "stash-drop") {
    const ref = String(kw.ref || "stash@{0}");
    if (!/^stash@\{\d+\}$/.test(ref)) throw new BadRequest("Stash inválido.");
    out = (await git(top, ["stash", op.split("-")[1], ref])).stdout;
  } else if (op === "merge-abort") {
    out = (await git(top, ["merge", "--abort"])).stdout;
  } else {
    throw new BadRequest("Ação git desconhecida.");
  }
  return { ok: true, output: out.trim().slice(-2000) };
}

export async function gitLog(doc: Doc, p0: string, n = 80, ref: string | null = null) {
  const top = await repoRoot(guard(doc, p0));
  if (!top) return { items: [] };
  const args = ["log", `-n${Math.max(1, Math.min(n, 500))}`, "--format=%H%x1f%h%x1f%an%x1f%ar%x1f%s%x1f%D"];
  if (ref) args.push(ref);
  const p = await git(top, args, { check: false, timeout: 20 });
  const items: Record<string, string>[] = [];
  for (const line of p.stdout.split(/\r?\n/)) {
    const f = line.split("\x1f");
    if (f.length >= 6) items.push({ hash: f[0], short: f[1], author: f[2], when: f[3], subject: f[4], refs: f[5] });
  }
  return { items };
}

export async function gitShow(doc: Doc, p0: string, commit: string) {
  const top = await repoRoot(guard(doc, p0));
  if (!/^[0-9a-f]{4,40}$/.test(commit || "")) throw new BadRequest("Commit inválido.");
  if (!top) throw new GitError("Não é um repositório git.");
  return { diff: (await git(top, ["show", "--stat", "--patch", "--no-color", commit], { timeout: 20 })).stdout.slice(0, 400_000) };
}

async function branchesAt(top: string) {
  const out = (await git(top, ["branch", "-a", "--format=%(refname:short)|%(HEAD)|%(upstream:short)|%(committerdate:relative)"],
    { timeout: 20 })).stdout;
  const items: Record<string, unknown>[] = [];
  for (const line of out.split(/\r?\n/)) {
    const f = line.split("|");
    if (f.length >= 4 && !f[0].endsWith("/HEAD")) {
      items.push({ name: f[0], current: f[1] === "*", upstream: f[2], when: f[3], remote: f[0].startsWith("origin/") });
    }
  }
  return items;
}

export async function gitBranches(doc: Doc, p0: string) {
  const top = await repoRoot(guard(doc, p0));
  if (!top) return { items: [] };
  return { items: await branchesAt(top) };
}

// ---------------------------------------------------------------------------
// IDEs
// ---------------------------------------------------------------------------
const IDES: [string, string, string][] = [["code", "VS Code", "code"], ["cursor", "Cursor", "cursor"], ["explorer", "Explorador de Arquivos", "explorer"]];

export function listIdes() {
  return { items: IDES.filter(([id, , exe]) => id === "explorer" || which(exe)).map(([id, name]) => ({ id, name })) };
}

/**
 * Executável GUI da IDE. `code`/`cursor` no PATH são .cmd, que o Node não executa sem shell (CVE-2024-27980);
 * para não usar shell, abrimos direto o .exe que o .cmd chamaria.
 */
export function ideExe(ide: string): string | null {
  const found = which(ide);
  if (!found) return null;
  if (/\.exe$/i.test(found)) return found;
  const dir = path.dirname(found);
  const cands = ide === "code"
    ? [path.resolve(dir, "..", "Code.exe")]
    : [path.resolve(dir, "..", "..", "..", "Cursor.exe"), path.resolve(dir, "..", "Cursor.exe")];
  return cands.find((c) => { try { return fs.statSync(c).isFile(); } catch { return false; } }) ?? null;
}

export function openIn(doc: Doc, p0: string, ide = "explorer") {
  const p = guard(doc, p0);
  let isFile = false;
  try { isFile = fs.statSync(p).isFile(); } catch { /* inexistente */ }
  let child;
  if (ide === "explorer") {
    child = spawn("explorer", isFile ? ["/select," + p] : [p], { detached: true, stdio: "ignore" });
  } else if (ide === "code" || ide === "cursor") {
    const exe = ideExe(ide);
    if (!exe) throw new BadRequest("Editor indisponível.");
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    child = spawn(exe, [p], { detached: true, stdio: "ignore", env });
  } else {
    throw new BadRequest("Editor indisponível.");
  }
  child.on("error", (e) => console.error("[yggdrasil] falha ao abrir", ide, e.message));
  child.unref();
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Andares
// ---------------------------------------------------------------------------
export interface TerminalsLike { remove(tid: string): void }

export interface CreateFloorOptions {
  mode?: string; branch?: string | null; existing?: boolean; fromPath?: string | null; directory?: string | null;
  pullRequest?: string | null; copyGround?: boolean; copyDeps?: boolean;
}

export class FloorManager {
  /** Preparações em andamento (os testes esperam por elas; eram threads daemon). */
  seeding = new Map<string, Promise<void>>();

  constructor(public store: WorkspaceStore, public terminals: TerminalsLike, public events: EventBus,
              public activity: ActivityLog | null = null) {}

  private log(action: string, msg: string, status = "ok"): void {
    this.activity?.record("yggdrasil", action, status, { message: msg });
  }

  floorPath(repo: string, slug: string): string {
    const h = String(crc32(Buffer.from(normcase(repo), "utf-8")) % 1_000_000).padStart(6, "0");
    const base = path.join(FLOORS_ROOT, `${path.basename(repo)}-${h}`);
    let p = path.join(base, slug);
    for (let i = 2; existsSync(p); i++) p = path.join(base, `${slug}-${i}`);
    return p;
  }

  /** Leva um caminho do térreo para o checkout do andar (mesmo caminho relativo). */
  mapPath(doc: Doc, floor: Floor, p: string): string {
    const base = floor.basePath || doc.workingDirectory || "";
    if (!p || !floor.path || floor.id === "ground") return p || floor.path || "";
    if (base && isInside(p, base)) {
      const rel = path.relative(realpathLoose(base), realpathLoose(p));
      return rel && rel !== "." ? path.join(floor.path, rel) : floor.path;
    }
    return floor.path;
  }

  private async branch(p: string): Promise<string | null> {
    try {
      const b = (await git(p, ["rev-parse", "--abbrev-ref", "HEAD"], { timeout: 10 })).stdout.trim();
      return b === "HEAD" ? null : b;
    } catch { return null; }
  }

  // -- criação ---------------------------------------------------------
  async create(wid: string, name0: string, o: CreateFloorOptions = {}): Promise<Floor> {
    const mode = o.mode || "worktree";
    let existing = !!o.existing;
    const copyDeps = o.copyDeps ?? true;
    const doc = this.store.get(wid).doc;
    const name = (name0 || "").trim().slice(0, 60);
    if (!name && !o.pullRequest) throw new BadRequest("Dê um nome ao andar.");
    if (name && floorsOf(doc).some((f) => String(f.name).toLowerCase() === name.toLowerCase())) {
      throw new BadRequest(`Já existe um andar "${name}".`);
    }
    const groundDir: string = doc.workingDirectory || "";
    let base: string = o.fromPath || groundDir;
    if (base && !path.isAbsolute(base)) base = path.join(groundDir, base);
    const floor: Floor = { id: newId(), name, createdAt: nowIso(), status: null, basePath: base };
    let seedArgs: [string, string] | null = null;
    if (o.directory) {
      const d = path.isAbsolute(o.directory) ? o.directory : path.join(groundDir, o.directory);
      if (!isDirSync(d)) throw new NotFound(`Não encontrado: Pasta inexistente: ${d}`);
      if (floorsOf(doc).some((f) => f.path && (isInside(d, f.path) || isInside(f.path, d)))) {
        throw new BadRequest("A pasta coincide com a do workspace ou de outro andar.");
      }
      const top = await repoRoot(d);
      Object.assign(floor, { kind: "dir", path: d, branch: top ? await this.branch(d) : null, repo: top, keepFolder: true });
    } else if (mode === "plain" || !base || !(await repoRoot(base))) {
      if (mode !== "plain" && base) floor.note = "A pasta não é um repositório git: andar comum, compartilhando a pasta do térreo.";
      Object.assign(floor, { kind: "plain", path: base, branch: null });
    } else {
      const repo = (await repoRoot(base))!;
      let br: string;
      if (o.pullRequest) {
        Object.assign(floor, await this.preparePr(repo, o.pullRequest, doc));
        floor.name = name || floor.name;
        if (floorsOf(doc).some((f) => String(f.name).toLowerCase() === String(floor.name).toLowerCase())) {
          floor.name = `${floor.name} (${floor.id.slice(0, 4)})`;
        }
        br = floor.branch;
        existing = true;
      } else {
        br = validarBranch(o.branch || slugify(name), !existing);
      }
      const fpath = this.floorPath(repo, slugify(floor.name));
      fs.mkdirSync(path.dirname(fpath), { recursive: true });
      const hasBranch = (await git(repo, ["rev-parse", "--verify", "--quiet", `refs/heads/${br}`], { check: false })).code === 0;
      if (mode === "copy") {
        await git(repo, ["clone", "--local", "--no-checkout", repo, fpath], { timeout: 600 });
        const origin = (await git(repo, ["remote", "get-url", "origin"], { check: false })).stdout.trim();
        await git(fpath, ["remote", "set-url", "origin", origin || repo]);
        await git(fpath, ["remote", "add", "ground", repo], { check: false });
        if (hasBranch || existing) await git(fpath, ["checkout", br], { timeout: 300 });
        else await git(fpath, ["checkout", "-b", br], { timeout: 300 });
        floor.kind = "copy";
      } else {
        if (existing) {
          if (!hasBranch) throw new BadRequest(`A branch "${br}" não existe.`);
          await git(repo, ["worktree", "add", fpath, br], { timeout: 600 });
        } else {
          if (hasBranch) throw new BadRequest(`A branch "${br}" já existe. Use "branch existente" ou outro nome.`);
          await git(repo, ["worktree", "add", "-b", br, fpath], { timeout: 600 });
        }
        if (floor.kind !== "pr") floor.kind = "worktree";
      }
      Object.assign(floor, {
        path: samePath(repo, base) ? fpath : path.join(fpath, path.relative(realpathLoose(repo), realpathLoose(base))),
        checkout: fpath, repo, branch: br, baseBranch: await this.branch(repo),
      });
      if (floor.pr && floor.pr.cross !== false) {
        // Pull request de fork: o código é de outra pessoa. Nada que esteja fora do git (.env, chaves, dependências) vai junto.
        floor.seed = { state: "done", done: 0, total: 0 };
        floor.note = "Pull request de um fork: os arquivos fora do git (.env, configurações locais e dependências) não foram copiados.";
      } else {
        floor.seed = { state: "copying", done: 0, total: 0 };
        seedArgs = [repo, fpath];
      }
    }

    this.store.mutate(wid, (d) => {
      (d.floors ||= []).push(floor);
      if (o.copyGround) {
        const mapping: Record<string, string> = {};
        for (const n of [...d.nodes].filter((x: any) => (x.floor || "ground") === "ground")) {
          const c: Record<string, any> = { ...structuredClone(n), id: newId(), floor: floor.id };
          mapping[n.id] = c.id;
          if (c.type === "terminal") {
            c.cwd = this.mapPath(d, floor, n.cwd || d.workingDirectory || "");
            delete c.resumeCommand;
          }
          if (c.type === "files") c.root = this.mapPath(d, floor, n.root || "");
          d.nodes.push(c);
        }
        for (const c of [...d.connections]) {
          if (c.a in mapping && c.b in mapping) d.connections.push({ id: newId(), a: mapping[c.a], b: mapping[c.b] });
        }
        for (const n of d.nodes) {
          if (n.type === "band" && n.floor === floor.id) n.members = (n.members || []).map((m: string) => mapping[m] ?? m);
        }
      }
    });
    if (seedArgs) {
      const fid = floor.id;
      const pr = this.seed(wid, fid, seedArgs[0], seedArgs[1], copyDeps).finally(() => this.seeding.delete(fid));
      this.seeding.set(fid, pr);
    }
    this.log("floor_create", `Andar "${floor.name}" criado (${floor.kind}${floor.branch ? ", branch " + floor.branch : ""})`);
    return floor;
  }

  private async preparePr(repo: string, pr: string, doc: Doc): Promise<Floor> {
    const m = /(\d+)\s*$/.exec(String(pr).trim().replace(/\/+$/, ""));
    if (!m) throw new BadRequest("Informe o número ou o link do pull request.");
    const num = m[1];
    const data = JSON.parse(await gh(repo, ["pr", "view", num, "--json", "number,title,state,url,headRefName,isCrossRepository,baseRefName"]));
    if (data.state !== "OPEN") throw new BadRequest(`O pull request #${num} não está aberto (${data.state}).`);
    for (const f of doc.floors || []) {
      if ((f.pr || {}).number === data.number) throw new BadRequest(`O pull request #${num} já está no andar "${f.name}".`);
    }
    let br: string;
    if (data.isCrossRepository) {
      br = `pr-${num}`;
      await git(repo, ["fetch", "origin", `pull/${num}/head:${br}`], { timeout: 300 });
    } else {
      br = validarBranch(data.headRefName);
      if ((await git(repo, ["rev-parse", "--verify", "--quiet", `refs/heads/${br}`], { check: false })).code !== 0) {
        await git(repo, ["fetch", "origin", `${br}:${br}`], { timeout: 300 });
        await git(repo, ["branch", `--set-upstream-to=origin/${br}`, br], { check: false });
      }
    }
    return { kind: "pr", name: Array.from(`#${num} ${data.title}`).slice(0, 60).join(""), branch: br,
      pr: { number: data.number, url: data.url, title: data.title, cross: data.isCrossRepository, base: data.baseRefName } };
  }

  /** Prepara o andar: copia do térreo os arquivos não versionados (incluindo .env e configurações locais)
   *  e, se pedido, as dependências; saídas de build ficam de fora. Nunca é chamado para pull request de fork. */
  private async seed(wid: string, fid: string, repo: string, checkout: string, copyDeps: boolean): Promise<void> {
    let state: Record<string, unknown> = { state: "done", done: 0, total: 0 };
    try {
      const out = (await git(repo, ["ls-files", "--others", "--exclude-standard", "-z"], { timeout: 120 })).stdout.split("\0");
      const ign = (await git(repo, ["ls-files", "--others", "--ignored", "--exclude-standard", "--directory", "-z"], { timeout: 120 })).stdout.split("\0");
      const todo: string[] = [];
      for (const rel of [...out, ...ign].filter(Boolean)) {
        const clean = rel.replace(/\/+$/, "");
        const parts = clean.split(/[\\/]/);
        if (parts.some((p) => BUILD_DIRS.has(p))) continue;
        if (!copyDeps && parts.some((p) => DEP_DIRS.has(p))) continue;
        todo.push(clean);
      }
      state.total = todo.length;
      let last = 0;
      for (let i = 1; i <= todo.length; i++) {
        const rel = todo[i - 1];
        const src = path.join(repo, rel);
        const dst = path.join(checkout, rel);
        try {
          const st = await fsp.stat(src).catch(() => null);
          if (st?.isDirectory()) {
            await fsp.cp(src, dst, { recursive: true, force: true, verbatimSymlinks: true,
              filter: (s) => s === src || !BUILD_DIRS.has(path.basename(s)) });
          } else if (st?.isFile() && !existsSync(dst)) {
            await fsp.mkdir(path.dirname(dst), { recursive: true });
            await fsp.copyFile(src, dst);
            await fsp.utimes(dst, st.atime, st.mtime);
          }
        } catch (e) {
          console.warn(`[yggdrasil] Andar: não copiei ${rel}: ${(e as Error).message}`);
        }
        state.done = i;
        if (Date.now() - last > 1000) {
          last = Date.now();
          this.setSeed(wid, fid, { state: "copying", done: i, total: todo.length });
        }
      }
    } catch (e) {
      state = { state: "error", error: String((e as Error).message || e).slice(0, 300) };
    }
    this.setSeed(wid, fid, state);
  }

  private setSeed(wid: string, fid: string, seed: Record<string, unknown>): void {
    try {
      this.store.mutate(wid, (d) => { for (const f of d.floors || []) if (f.id === fid) f.seed = seed; });
    } catch { /* workspace excluído */ }
  }

  // -- status ------------------------------------------------------------
  setStatus(wid: string, fid: string, text: unknown, state = "working", progress: unknown = null, clear = false): Record<string, any> {
    if (!["working", "blocked", "review", "done"].includes(state)) throw new BadRequest("Estado inválido (working, blocked, review, done).");
    let changed = false;
    floorBy(this.store.get(wid).doc, fid); // KeyError -> 404 antes de mexer
    const doc = this.store.mutate(wid, (d) => {
      let holder: Record<string, any>;
      let key: string;
      if (fid === "ground") { holder = d; key = "groundStatus"; }
      else {
        const tgt = (d.floors || []).find((f: Floor) => f.id === fid);
        if (!tgt) throw new NotFound(`Andar "${fid}" não existe.`);
        holder = tgt; key = "status";
      }
      const old = holder[key] || {};
      if (clear) { holder[key] = null; return; }
      const t = (text ? String(text) : "") || old.text || "";
      holder[key] = { text: Array.from(String(t)).slice(0, 120).join(""), state, progress: progress ?? null, at: nowIso() };
      changed = old.state !== state;
    });
    const fl = floorBy(doc, fid);
    const st = (fid === "ground" ? doc.groundStatus : fl.status) || {};
    if (changed && ["blocked", "review", "done"].includes(state)) {
      const label = ({ blocked: "precisa de você", review: "pronto para revisão", done: "concluído" } as Record<string, string>)[state];
      this.events.emit("toast", { text: `Andar "${fl.name}" ${label}: ${st.text ?? ""}`, workspace: wid, notify: true });
    }
    return st;
  }

  // -- aterrissagem ---------------------------------------------------------
  async landingPreview(wid: string, fid: string, into: string | null = null): Promise<Record<string, any>> {
    const doc = this.store.get(wid).doc;
    const f = structuredClone(floorBy(doc, fid));
    if (f.id === "ground" || f.kind === "plain" || f.kind == null) throw new BadRequest("Este andar não tem branch própria para aterrissar.");
    const repo: string = f.repo || "";
    const br: string = f.branch;
    const checkout: string = f.checkout || f.path;
    const groundBranch = await this.branch(repo);
    const target = into ? validarBranch(into) : groundBranch;
    const res: Record<string, any> = { floor: f, branch: br, groundBranch, target, kind: f.kind };
    let srcRef: string;
    if (f.kind === "copy") {
      // traz os commits do clone para o repositório antes de comparar
      await git(repo, ["fetch", checkout, `+${br}:refs/yggdrasil/floors/${f.id}`], { timeout: 300 });
      srcRef = `refs/yggdrasil/floors/${f.id}`;
    } else srcRef = br;
    res.srcRef = srcRef;
    const lines = (s: string) => s.split(/\r?\n/).filter((l) => l);
    res.floorDirty = lines((await git(checkout, ["status", "--porcelain"], { timeout: 30 })).stdout).slice(0, 50);
    res.groundDirty = lines((await git(repo, ["status", "--porcelain", "--untracked-files=no"], { timeout: 30 })).stdout).slice(0, 50);
    res.commits = target
      ? lines((await git(repo, ["log", "--format=%h %s (%an, %ar)", `${target}..${srcRef}`], { check: false, timeout: 30 })).stdout).slice(0, 100)
      : [];
    res.files = target ? (await git(repo, ["diff", "--stat", `${target}...${srcRef}`], { check: false, timeout: 30 })).stdout.slice(-6000) : "";
    res.conflicts = [];
    if (target && res.commits.length) {
      const p = await git(repo, ["merge-tree", "--write-tree", "--name-only", "--no-messages", target, srcRef], { check: false, timeout: 60 });
      if (p.code === 1) res.conflicts = p.stdout.split(/\r?\n/).slice(1).filter((l) => l.trim());
      else if (p.code > 1) res.mergeError = (p.stderr || p.stdout).trim().slice(-300);
    }
    res.branches = (await branchesAt(repo)).filter((b) => !b.remote).map((b) => b.name);
    res.canLand = !res.floorDirty.length && !res.conflicts.length && !res.mergeError;
    if (into && into === groundBranch && res.groundDirty.length) res.canLand = false;
    return res;
  }

  async land(wid: string, fid: string, into: string | null = null, deleteBranch = false, keepFloor = false) {
    const pv = await this.landingPreview(wid, fid, into);
    const f = pv.floor;
    if (pv.floorDirty.length) throw new Conflict("O andar tem trabalho não commitado. Peça ao agente para commitar (ou faça stash) antes de aterrissar.");
    const repo: string = f.repo;
    const br: string = f.branch;
    const src: string = pv.srcRef;
    let merged = false;
    const msgs: string[] = [];
    if (f.kind === "copy") {
      // a branch do clone passa a existir no projeto
      if (pv.groundBranch === br) {
        if (pv.groundDirty.length) throw new Conflict("O térreo tem alterações não commitadas na mesma branch. Commit ou stash antes.");
        await git(repo, ["merge", "--ff-only", src], { timeout: 120 });
        msgs.push(`Térreo avançado até o trabalho do andar (branch ${br}).`);
      } else {
        await git(repo, ["branch", "-f", br, src]);
        msgs.push(`Branch ${br} atualizada no projeto.`);
      }
    }
    if (into) {
      if (pv.conflicts.length) throw new Conflict("A mesclagem teria conflitos em: " + pv.conflicts.slice(0, 10).join(", "));
      if (!pv.commits.length) {
        msgs.push(`Nada novo para mesclar em ${into}.`);
      } else if (into === pv.groundBranch) {
        if (pv.groundDirty.length) throw new Conflict("O térreo tem alterações não commitadas. Commit ou stash antes de mesclar.");
        await git(repo, ["merge", "--no-ff", "--no-edit", "-m", `Aterrissa o andar ${f.name} (${br})`, f.kind !== "copy" ? br : src], { timeout: 180 });
        merged = true;
      } else {
        const tree = (await git(repo, ["merge-tree", "--write-tree", into, src], { timeout: 60 })).stdout.split(/\r?\n/)[0].trim();
        const old = (await git(repo, ["rev-parse", into])).stdout.trim();
        const head = (await git(repo, ["rev-parse", src])).stdout.trim();
        const commit = (await git(repo, ["commit-tree", tree, "-p", old, "-p", head, "-m", `Aterrissa o andar ${f.name} (${br})`])).stdout.trim();
        await git(repo, ["update-ref", `refs/heads/${into}`, commit, old]);
        merged = true;
      }
      if (merged) msgs.push(`Branch ${br} mesclada em ${into}.`);
    }
    if (!keepFloor) {
      await this.delete(wid, fid, !(deleteBranch && merged), false, false, true);
      msgs.push(!(deleteBranch && merged) ? "Andar removido; a branch continua no projeto." : "Andar e branch removidos.");
    }
    if (f.kind === "copy") await git(repo, ["update-ref", "-d", src], { check: false });
    this.log("floor_land", `Andar "${f.name}" aterrissado: ` + msgs.join(" "));
    this.events.emit("toast", { text: `Andar "${f.name}" aterrissado. ` + msgs.join(" "), workspace: wid });
    return { ok: true, messages: msgs };
  }

  async delete(wid: string, fid: string, keepBranch = false, keepFolder = false, force = false, landing = false) {
    const doc = this.store.get(wid).doc;
    const f = structuredClone(floorBy(doc, fid));
    if (f.id === "ground") throw new BadRequest("O térreo não pode ser excluído.");
    const nodes: any[] = doc.nodes || [];
    const msgs: string[] = [];
    const checkout: string | undefined = f.checkout;
    if (checkout && !keepFolder && ["worktree", "pr", "copy"].includes(f.kind)) {
      if (!isInside(checkout, FLOORS_ROOT)) throw new Forbidden("Por segurança, só apago pastas de andar criadas pelo Yggdrasil.");
      for (const n of nodes) if (n.floor === fid && n.type === "terminal") this.terminals.remove(n.id);
      await sleep(500);
      try {
        if (f.kind === "copy") await fsp.rm(checkout, { recursive: true, maxRetries: 3 });
        else await git(f.repo, ["worktree", "remove", "--force", checkout], { timeout: 300 });
        msgs.push("Pasta do andar removida.");
      } catch (e) {
        const m = (e as Error).message;
        if (!force) throw new Conflict(`Não consegui remover a pasta do andar (${m}). Feche programas usando a pasta ou use 'forçar'.`);
        msgs.push(`Pasta não removida: ${m}`);
      }
      await git(f.repo, ["worktree", "prune"], { check: false }).catch(() => null);
      const parent = path.dirname(checkout);
      try {
        if (isInside(parent, FLOORS_ROOT) && !samePath(parent, FLOORS_ROOT) && fs.readdirSync(parent).length === 0) fs.rmdirSync(parent);
      } catch { /* ignora */ }
    }
    if (f.branch && !keepBranch && ["worktree", "copy", "pr"].includes(f.kind) && f.repo) {
      const p = await git(f.repo, ["branch", "-D", f.branch], { check: false }).catch((e) => ({ code: 1, stdout: "", stderr: String(e.message) }));
      msgs.push(p.code === 0 ? `Branch ${f.branch} removida.` : `Branch ${f.branch} mantida (${p.stderr.trim().slice(0, 120)}).`);
    }
    const ids = new Set(nodes.filter((n) => n.floor === fid).map((n) => n.id as string));
    for (const n of nodes) if (ids.has(n.id) && n.type === "terminal") this.terminals.remove(n.id);
    this.store.mutate(wid, (d) => {
      d.floors = (d.floors || []).filter((x: Floor) => x.id !== fid);
      d.nodes = d.nodes.filter((n: any) => !ids.has(n.id));
      d.connections = d.connections.filter((c: any) => !ids.has(c.a) && !ids.has(c.b));
    });
    if (!landing) this.log("floor_delete", `Andar "${f.name}" excluído. ` + msgs.join(" "));
    return { ok: true, messages: msgs };
  }

  async prInfo(wid: string, fid: string) {
    const doc = this.store.get(wid).doc;
    const f = floorBy(doc, fid);
    const cwd = f.checkout || f.path || doc.workingDirectory;
    const fields = "number,title,state,url,reviewDecision,mergeable,statusCheckRollup,isDraft,baseRefName";
    let data: Record<string, any>;
    try {
      data = JSON.parse(f.pr
        ? await gh(cwd, ["pr", "view", String(f.pr.number), "--json", fields])
        : await gh(cwd, ["pr", "view", "--json", fields]));
    } catch (e) {
      if (e instanceof GitError) return { pr: null, error: e.message };
      throw e;
    }
    data.checks = (data.statusCheckRollup || []).map((c: any) => ({ name: c.name || c.context, state: c.conclusion || c.state || c.status }));
    delete data.statusCheckRollup;
    return { pr: data };
  }

  async prAction(wid: string, fid: string, op: string, method = "merge", title = "", body = "") {
    const doc = this.store.get(wid).doc;
    const f = floorBy(doc, fid);
    const cwd = f.checkout || f.path || doc.workingDirectory;
    let out: string;
    if (op === "create") {
      out = await gh(cwd, ["pr", "create", ...(title ? ["--title", title, "--body", body] : ["--fill"])], 180);
    } else if (op === "merge") {
      if (!["merge", "squash", "rebase"].includes(method)) throw new BadRequest("Método inválido.");
      const num = String((f.pr || {}).number || "");
      out = await gh(cwd, ["pr", "merge", ...(num ? [num] : []), `--${method}`], 180);
    } else {
      throw new BadRequest("Ação desconhecida.");
    }
    this.log("pr_" + op, `PR (${f.name}): ${out.trim().slice(0, 200)}`);
    return { ok: true, output: out.trim().slice(-1500) };
  }
}

// ---------------------------------------------------------------------------
// Ligação com o AppContext
// ---------------------------------------------------------------------------
export interface CodeAttachable {
  workspaces: WorkspaceStore; terminals: TerminalsLike; activity: ActivityLog; events: EventBus;
  floors?: FloorManager; agents?: { floors?: unknown } | null;
}

/** Cria o FloorManager e pendura em ctx.floors (e em ctx.agents.floors, se o AgentHub já existir). */
export function attachCode<T extends CodeAttachable>(ctx: T): FloorManager {
  const fm = new FloorManager(ctx.workspaces, ctx.terminals, ctx.events, ctx.activity);
  (ctx as CodeAttachable).floors = fm;
  if (ctx.agents) ctx.agents.floors = fm;
  return fm;
}
