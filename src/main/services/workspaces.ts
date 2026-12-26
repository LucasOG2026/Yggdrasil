/**
 * Yggdrasil: canvas espacial de agentes e terminais.
 *
 * Três partes:
 * - WorkspaceStore: documentos de workspace (nós, conexões, câmera) em JSON (<DATA_DIR>/workspaces/<id>.json).
 *   Cada arquivo guarda {"doc", "rev", "position"}.
 * - TerminalManager: pseudo-terminais reais (ConPTY via node-pty) que vivem no processo principal; o navegador
 *   só se conecta por WebSocket. Trocar de workspace ou recarregar a página não derruba o processo.
 *
 * - Não há threads: a leitura do PTY é por evento (onData/onExit do node-pty) e não existem locks (o Node é
 *   single-thread; todas as operações do store são síncronas e, portanto, atômicas).
 * - `taskkill /PID <pid> /T /F` serve para matar a árvore de processos (kill) e
 *   PowerShell `Get-CimInstance Win32_Process` filtrado por ParentProcessId para listar os filhos
 *   (processes, que por isso é assíncrono). `wmic` não existe mais no Windows 11 recente.
 * - CLI `ygg`: os terminais recebem YGG_NODE (process.execPath: o
 *   node.exe, ou o próprio Yggdrasil.exe quando em Electron) e YGG_CLI (<CLI_DIR>\ygg.js). Os wrappers
 *   ygg.cmd / ygg (bash) definem ELECTRON_RUN_AS_NODE=1 só para a execução da CLI; a variável NÃO é
 *   injetada no ambiente geral do terminal (quebraria outros apps Electron, como o VS Code, abertos dali).
 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import type * as NodePty from "node-pty";
import type { ActivityLog } from "../core/activity";
import { BadRequest, Conflict, NotFound, TooMany } from "../core/errors";
import { checkId, deepCopy, newId, nowIso, tokenUrlsafe } from "../core/ids";
import { YGG_DIR, CLI_DIR, HOOKS_FILE, SCROLLBACK_DIR, WS_DIR } from "../core/paths";

export type Doc = Record<string, any>;
export type Node = Record<string, any>;

export const NODE_TYPES = new Set(["terminal", "note", "text", "band", "files", "portal", "stack", "drawing"]);
export const WORKSPACE_COLORS = ["#1F4E79", "#9E2B25", "#365E32", "#7A5C86", "#8A5E3C", "#2F6F86", "#A8553A", "#4A5551"];
export const NOTE_COLORS = new Set(["yellow", "orange", "pink", "purple", "blue", "green", "gray"]);
export const MAX_DOC_BYTES = 8 * 1024 * 1024;

// ---------------------------------------------------------------------------
// Utilitários com a semântica (truthiness, str(), float(), fatias por code point)
// ---------------------------------------------------------------------------
/** `bool(v)`. */
export function truthy(v: unknown): boolean {
  if (v == null || v === false || v === 0 || v === "") return false;
  if (typeof v === "number" && Number.isNaN(v)) return true; // bool(float('nan')) é True
  if (Array.isArray(v)) return v.length > 0;
  if (typeof v === "object") return Object.keys(v as object).length > 0;
  return true;
}

/** `v or fallback`. */
function or<T>(v: unknown, fallback: T): any {
  return truthy(v) ? v : fallback;
}

/** `str(v)` (aproximado para objetos). */
function pyStr(v: unknown): string {
  if (typeof v === "string") return v;
  if (v === true) return "True";
  if (v === false) return "False";
  if (v == null) return "None";
  if (typeof v === "number") return String(v);
  try { return JSON.stringify(v); } catch { return String(v); }
}

/** `s[:n]` (conta code points, não unidades UTF-16). */
function clip(s: string, n: number): string {
  if (s.length <= n) return s;
  const cps = Array.from(s);
  return cps.length <= n ? s : cps.slice(0, n).join("");
}

const FLOAT_RE = /^[+-]?(?:\d[\d_]*\.?[\d_]*|\.\d[\d_]*)(?:e[+-]?\d+)?$/i;

/** `float(v)`; null quando não for número. */
function pyFloat(v: unknown): number | null {
  if (typeof v === "number") return v;
  if (typeof v === "boolean") return v ? 1 : 0;
  if (typeof v !== "string") return null;
  const s = v.trim().toLowerCase();
  if (["inf", "+inf", "infinity", "+infinity"].includes(s)) return Infinity;
  if (["-inf", "-infinity"].includes(s)) return -Infinity;
  if (["nan", "+nan", "-nan"].includes(s)) return NaN;
  if (!FLOAT_RE.test(s)) return null;
  return Number(s.replace(/_/g, ""));
}

/** `int(v)` para números/strings numéricas; erro 400 caso contrário. */
export function pyInt(v: unknown): number {
  if (typeof v === "string" && /^\s*[+-]?\d+\s*$/.test(v)) return parseInt(v, 10);
  const f = typeof v === "string" ? null : pyFloat(v);
  if (f == null || !Number.isFinite(f)) throw new BadRequest(`Valor inteiro inválido: ${pyStr(v)}`);
  return Math.trunc(f);
}

function num(v: unknown, def = 0.0, lo = -1e7, hi = 1e7): number {
  const f = pyFloat(v);
  if (f == null || Number.isNaN(f)) return def;
  return Math.max(lo, Math.min(hi, f));
}

function isObj(v: unknown): v is Record<string, any> {
  return v != null && typeof v === "object" && !Array.isArray(v);
}

function asList(v: unknown): any[] {
  return Array.isArray(v) ? v : [];
}

/** Lista sem repetidos, mantendo a primeira ocorrência e só itens aceitos. */
function uniqueIn(list: any[], allowed: Set<string>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const m of list) {
    if (typeof m === "string" && allowed.has(m) && !seen.has(m)) { seen.add(m); out.push(m); }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Agentes (presets de terminal)
// ---------------------------------------------------------------------------
/** `shutil.which` (Windows: testa as extensões de PATHEXT). */
export function which(...names: string[]): string | null {
  const isWin = process.platform === "win32";
  const exts = isWin ? (process.env.PATHEXT || ".COM;.EXE;.BAT;.CMD").split(";").filter(Boolean) : [""];
  const dirs = (process.env.PATH || process.env.Path || "").split(path.delimiter).filter(Boolean);
  const isFile = (p: string) => { try { return fs.statSync(p).isFile(); } catch { return false; } };
  for (const n of names) {
    const hasExt = isWin && exts.some((e) => n.toLowerCase().endsWith(e.toLowerCase()));
    const cands = hasExt ? [n] : isWin ? exts.map((e) => n + e) : [n];
    if (n.includes("/") || n.includes("\\")) {
      for (const c of cands) if (isFile(c)) return c;
      continue;
    }
    for (const d of dirs) {
      for (const c of cands) {
        const full = path.join(d.replace(/^"|"$/g, ""), c);
        if (isFile(full)) return full;
      }
    }
  }
  return null;
}

export interface AgentPreset {
  id: string; name: string; icon: string; command: string; available: boolean; resume: string | null; agent: boolean;
}

const PRESETS_CACHE: { at: number; items: AgentPreset[] | null } = { at: 0, items: null };

/** Tipos de terminal disponíveis nesta máquina (detecção real dos executáveis, guardada por 60 s). */
export function agentPresets(claudeExe = ""): AgentPreset[] {
  if (PRESETS_CACHE.items !== null && Date.now() / 1000 - PRESETS_CACHE.at < 60) return deepCopy(PRESETS_CACHE.items);
  const items = detectPresets(claudeExe);
  PRESETS_CACHE.at = Date.now() / 1000;
  PRESETS_CACHE.items = items;
  return deepCopy(items);
}

/** Esvazia o cache de presets (testes). */
export function clearPresetsCache(): void { PRESETS_CACHE.items = null; PRESETS_CACHE.at = 0; }

export const GIT_BASH = "C:\\Program Files\\Git\\bin\\bash.exe";

function detectPresets(claudeExe = ""): AgentPreset[] {
  const claude = claudeExe || which("claude");
  const gitBash = (() => { try { return fs.statSync(GIT_BASH).isFile(); } catch { return false; } })();
  return [
    { id: "claude", name: "Claude Code", icon: "claude", command: "claude", available: !!claude, resume: "claude --continue", agent: true },
    { id: "codex", name: "Codex", icon: "codex", command: "codex", available: !!which("codex"), resume: "codex resume --last", agent: true },
    { id: "gemini", name: "Gemini CLI", icon: "sparkle", command: "gemini", available: !!which("gemini"), resume: null, agent: true },
    { id: "opencode", name: "OpenCode", icon: "code", command: "opencode", available: !!which("opencode"), resume: null, agent: true },
    { id: "powershell", name: "PowerShell", icon: "terminal", command: "", available: true, resume: null, agent: false },
    { id: "pwsh", name: "PowerShell 7", icon: "terminal", command: "", available: !!which("pwsh"), resume: null, agent: false },
    { id: "cmd", name: "Prompt de Comando", icon: "terminal", command: "", available: true, resume: null, agent: false },
    { id: "wsl", name: "WSL", icon: "terminal", command: "", available: !!which("wsl"), resume: null, agent: false },
    { id: "gitbash", name: "Git Bash", icon: "terminal", command: "", available: gitBash, resume: null, agent: false },
  ];
}

/**
 * Nos PowerShell do Yggdrasil, `ygg` é uma função que chama o Node direto: via ygg.cmd o cmd.exe cortaria
 * argumentos com quebra de linha (notas e prompts de várias linhas). Como YGG_NODE pode ser o Yggdrasil.exe
 * (Electron), a função liga ELECTRON_RUN_AS_NODE só durante a chamada e restaura o valor anterior.
 */
export const PS_YGG = "function global:ygg { $__o = $env:ELECTRON_RUN_AS_NODE; $env:ELECTRON_RUN_AS_NODE = '1'; "
  + "try { & $env:YGG_NODE $env:YGG_CLI @args } finally { $env:ELECTRON_RUN_AS_NODE = $__o } }";

/**
 * Linha de comando do PTY. Agentes rodam dentro de um PowerShell que continua aberto quando o agente termina,
 * (o shell fica disponível para reiniciar ou inspecionar).
 */
export function buildArgv(kind: string, command = ""): string[] {
  const ps = which("powershell") || "powershell.exe";
  if (kind === "cmd") return [process.env.COMSPEC || "cmd.exe"];
  if (kind === "pwsh") return [which("pwsh") || "pwsh.exe", "-NoLogo", "-NoExit", "-Command", PS_YGG];
  if (kind === "wsl") return [which("wsl") || "wsl.exe"];
  if (kind === "gitbash") return [GIT_BASH, "--login", "-i"];
  const cmd = (command || "").trim();
  if (!cmd) return [ps, "-NoLogo", "-NoExit", "-Command", PS_YGG];
  return [ps, "-NoLogo", "-NoExit", "-Command", `${PS_YGG}; ${cmd}`];
}

// ---------------------------------------------------------------------------
// Documento de workspace
// ---------------------------------------------------------------------------
export function blankWorkspace(name: string, workingDirectory = "", color: string | null = null, icon = "folder"): Doc {
  return {
    id: newId(),
    name: clip((name || "Novo espaço").trim(), 80) || "Novo espaço",
    icon,
    color: color || WORKSPACE_COLORS[0],
    isPinned: false,
    workingDirectory,
    camera: { x: 0, y: 0, zoom: 1 },
    nodes: [],
    connections: [],
    createdAt: nowIso(),
    lastOpenedAt: nowIso(),
    source: "yggdrasil",
  };
}

/**
 * Valida a estrutura recebida do navegador. Campos desconhecidos dos nós são preservados (o frontend evolui por
 * fases), mas tipos e tamanhos dos campos estruturais são conferidos.
 */
export function sanitizeDoc(doc: unknown, wid: string): Doc {
  if (!isObj(doc)) throw new BadRequest("Documento inválido.");
  // O limite vale para o tamanho do JSON compacto.
  if (JSON.stringify(doc).length > MAX_DOC_BYTES) throw new TooMany("Workspace grande demais (limite de 8 MB).");
  const out: Doc = deepCopy(doc);
  out.id = wid;
  out.name = clip(pyStr(or(out.name, "Sem nome")), 80);
  out.color = clip(pyStr(or(out.color, WORKSPACE_COLORS[0])), 16);
  out.icon = clip(pyStr(or(out.icon, "folder")), 32);
  out.workingDirectory = clip(pyStr(or(out.workingDirectory, "")), 1024);
  const cam = isObj(out.camera) ? out.camera : {};
  out.camera = { x: num(cam.x), y: num(cam.y), zoom: num(cam.zoom, 1, 0.1, 4) };

  let nodes: Node[] = [];
  const seen = new Set<string>();
  for (const n of asList(out.nodes)) {
    if (!isObj(n) || !NODE_TYPES.has(n.type)) continue;
    const nid = checkId(pyStr(or(n.id, "")));
    if (seen.has(nid)) continue;
    seen.add(nid);
    n.x = num(n.x); n.y = num(n.y);
    n.w = num(n.w, 400, 40, 20000); n.h = num(n.h, 300, 24, 20000);
    n.z = Math.trunc(num(n.z, 1, 0, 1e6));
    n.title = clip(pyStr(or(n.title, "")), 120);
    if (n.type === "note") {
      n.text = pyStr(or(n.text, ""));
      if (!NOTE_COLORS.has(n.color)) n.color = "yellow";
    }
    nodes.push(n);
  }
  const terms = new Set(nodes.filter((n) => n.type === "terminal").map((n) => n.id as string));
  for (const n of nodes) if (n.type === "band") n.members = uniqueIn(asList(n.members), terms);
  nodes = nodes.filter((n) => n.type !== "band" || n.members.length >= 2);
  const noteIds = new Set(nodes.filter((n) => n.type === "note").map((n) => n.id as string));
  for (const n of nodes) {
    if (n.type === "stack") {
      n.members = uniqueIn(asList(n.members), noteIds);
      if (!n.members.includes(n.front)) n.front = n.members.length ? n.members[0] : null;
    } else if (n.type === "drawing") {
      n.strokes = asList(n.strokes).filter((s) => isObj(s) && Array.isArray(s.points)).slice(0, 500);
    } else if (n.type === "portal") {
      n.url = clip(pyStr(or(n.url, "")), 2000);
    }
  }
  const stackOf = new Map<string, string>();
  for (const s of nodes) if (s.type === "stack") for (const m of s.members) if (!stackOf.has(m)) stackOf.set(m, s.id);
  for (const n of nodes) {
    if (n.type !== "note") continue;
    if (stackOf.has(n.id)) n.stackId = stackOf.get(n.id);
    else delete n.stackId;
  }
  const ids = new Set(nodes.map((n) => n.id as string));
  out.nodes = nodes;
  const conns: Node[] = [];
  for (const c of asList(out.connections)) {
    if (isObj(c) && ids.has(c.a) && ids.has(c.b) && c.a !== c.b) {
      conns.push({ id: checkId(pyStr(or(c.id, newId()))), a: c.a, b: c.b, label: clip(pyStr(or(c.label, "")), 80) });
    }
  }
  out.connections = conns;
  return out;
}

export interface WorkspaceSummary {
  id: string; name: string | null; icon: string | null; color: string | null; isPinned: boolean;
  workingDirectory: string; terminals: string[]; notes: number; lastOpenedAt: string | null; source: string | null;
  floors: Record<string, unknown>[]; groundStatus: unknown;
}

export function summarize(doc: Doc): WorkspaceSummary {
  const nodes: Node[] = asList(doc.nodes);
  const floorKeys = ["id", "name", "kind", "branch", "status", "seed", "path"];
  return {
    id: doc.id, name: doc.name ?? null, icon: doc.icon ?? null, color: doc.color ?? null,
    isPinned: truthy(doc.isPinned), workingDirectory: or(doc.workingDirectory, ""),
    terminals: nodes.filter((n) => n?.type === "terminal").map((n) => n.id),
    notes: nodes.filter((n) => n?.type === "note").length,
    lastOpenedAt: doc.lastOpenedAt ?? null, source: doc.source ?? null,
    floors: asList(doc.floors).map((f) => Object.fromEntries(floorKeys.map((k) => [k, f?.[k] ?? null]))),
    groundStatus: doc.groundStatus ?? null,
  };
}

/** Gravação atômica: escreve em <arquivo>.tmp e renomeia (com novas tentativas se o antivírus segurar o arquivo). */
export function writeFileAtomic(file: string, text: string | Buffer): void {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, text, "utf-8");
  for (let i = 0; ; i++) {
    try { fs.renameSync(tmp, file); return; } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (i >= 5 || (code !== "EPERM" && code !== "EBUSY" && code !== "EACCES")) throw e;
      const until = Date.now() + 20 * (i + 1);
      while (Date.now() < until) { /* espera curta e síncrona, como o os.replace */ }
    }
  }
}

export class WorkspaceStore {
  docs = new Map<string, Doc>();
  order: string[] = [];
  revs = new Map<string, number>();
  /** Chamado depois de mutate() (avisa o EventBus: "doc"). */
  onChange: ((wid: string, rev: number) => void) | null = null;

  constructor(public dir: string = WS_DIR) {
    fs.mkdirSync(this.dir, { recursive: true });
    this.load();
  }

  // -- carga -----------------------------------------------------------
  load(): void {
    const files: { doc: Doc; rev?: unknown; position?: unknown }[] = [];
    for (const name of fs.readdirSync(this.dir)) {
      if (!name.toLowerCase().endsWith(".json")) continue;
      const p = path.join(this.dir, name);
      try {
        const data = JSON.parse(fs.readFileSync(p, "utf-8").replace(/^\uFEFF/, ""));
        if (isObj(data) && isObj(data.doc) && typeof data.doc.id === "string") files.push(data as any);
        else console.warn(`[yggdrasil] Espelho de workspace sem documento: ${p}`);
      } catch {
        console.warn(`[yggdrasil] Espelho de workspace ilegível: ${p}`);
      }
    }
    files.sort((a, b) => (Number(a.position) || 0) - (Number(b.position) || 0));
    this.docs = new Map(files.map((d) => [d.doc.id, d.doc]));
    this.order = [...new Set(files.map((d) => d.doc.id as string))];
    this.revs = new Map(files.map((d) => [d.doc.id, Math.trunc(Number(d.rev)) || 1]));
  }

  // -- persistência ----------------------------------------------------
  private file(wid: string): string { return path.join(this.dir, `${wid}.json`); }

  private persist(wid: string): void {
    const data = { doc: this.docs.get(wid), rev: this.revs.get(wid) ?? 1, position: this.order.indexOf(wid) };
    writeFileAtomic(this.file(wid), JSON.stringify(data));
  }

  // -- consultas -------------------------------------------------------
  list(): WorkspaceSummary[] {
    return this.order.filter((w) => this.docs.has(w)).map((w) => summarize(this.docs.get(w)!));
  }

  /** Documento vivo (não é cópia, como) e a revisão atual. */
  get(wid: string): { doc: Doc; rev: number } {
    const doc = this.docs.get(wid);
    if (!doc) throw new NotFound("Workspace não encontrado.");
    return { doc, rev: this.revs.get(wid) ?? 1 };
  }

  findTerminal(tid: string): [Doc, Node] | null {
    for (const doc of this.docs.values()) {
      for (const n of asList(doc.nodes)) if (n?.id === tid && n?.type === "terminal") return [doc, n];
    }
    return null;
  }

  // -- alterações ------------------------------------------------------
  create(name: string, workingDirectory = "", color: string | null = null, icon = "folder", doc: Doc | null = null): { doc: Doc; rev: number } {
    if (doc == null) {
      color = color || WORKSPACE_COLORS[this.order.length % WORKSPACE_COLORS.length];
      doc = blankWorkspace(name, workingDirectory, color, icon);
    }
    const clean = sanitizeDoc(doc, doc.id);
    this.docs.set(clean.id, clean);
    this.order.push(clean.id);
    this.revs.set(clean.id, 1);
    this.persist(clean.id);
    return { doc: clean, rev: 1 };
  }

  save(wid: string, doc: unknown, baseRev: unknown = null): { rev: number } {
    if (!this.docs.has(wid)) throw new NotFound("Workspace não encontrado.");
    const current = this.revs.get(wid) ?? 1;
    if (baseRev != null && pyInt(baseRev) !== current) {
      throw new Conflict(`O workspace mudou em outra janela (versão ${current}). Recarregue para continuar.`);
    }
    const clean = sanitizeDoc(doc, wid);
    clean.createdAt = this.docs.get(wid)!.createdAt ?? clean.createdAt;
    this.docs.set(wid, clean);
    this.revs.set(wid, current + 1);
    this.persist(wid);
    return { rev: current + 1 };
  }

  /** Alteração feita pelo servidor (CLI dos agentes, partituras): grava e avisa a interface. */
  mutate(wid: string, fn: (doc: Doc) => void): Doc {
    if (!this.docs.has(wid)) throw new NotFound("Workspace não encontrado.");
    const doc = deepCopy(this.docs.get(wid)!);
    fn(doc);
    const clean = sanitizeDoc(doc, wid);
    this.docs.set(wid, clean);
    const rev = (this.revs.get(wid) ?? 1) + 1;
    this.revs.set(wid, rev);
    this.persist(wid);
    if (this.onChange) this.onChange(wid, rev);
    return deepCopy(clean);
  }

  touch(wid: string): void {
    const doc = this.docs.get(wid);
    if (doc) { doc.lastOpenedAt = nowIso(); this.persist(wid); }
  }

  duplicate(wid: string): { doc: Doc; rev: number } {
    const src = deepCopy(this.get(wid).doc);
    const mapping = new Map<string, string>(asList(src.nodes).map((n) => [n.id, newId()]));
    for (const n of src.nodes) n.id = mapping.get(n.id);
    src.connections = asList(src.connections)
      .filter((c) => mapping.has(c.a) && mapping.has(c.b))
      .map((c) => ({ ...c, id: newId(), a: mapping.get(c.a), b: mapping.get(c.b) }));
    src.id = newId();
    src.name = clip(`${src.name} (cópia)`, 80);
    src.createdAt = nowIso();
    return this.create("", "", null, "folder", src);
  }

  delete(wid: string): Doc {
    const doc = this.get(wid).doc;
    this.docs.delete(wid);
    this.order = this.order.filter((w) => w !== wid);
    this.revs.delete(wid);
    try { fs.unlinkSync(this.file(wid)); } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    }
    for (const w of this.order) this.persist(w);
    return doc;
  }

  reorder(ids: string[]): void {
    const a = [...ids].sort();
    const b = [...this.order].sort();
    if (a.length !== b.length || a.some((x, i) => x !== b[i])) {
      throw new BadRequest("A nova ordem precisa conter exatamente os workspaces existentes.");
    }
    this.order = [...ids];
    for (const w of this.order) this.persist(w);
  }
}

// ---------------------------------------------------------------------------
// Terminais (PTY real)
// ---------------------------------------------------------------------------
const OSC_NOTIFY = /\x1b\](?:9|777);[^\x07\x1b]*(?:\x07|\x1b\\)/;
const OSC_ANY = /\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g;

/** Executável que roda a CLI `ygg.js`: node.exe, ou o próprio Yggdrasil.exe (Electron, com ELECTRON_RUN_AS_NODE=1). */
export function nodeExe(): string {
  return process.execPath;
}

export const CLI_JS = path.join(CLI_DIR, "ygg.js");
export const CLI_CMD = path.join(CLI_DIR, "ygg.cmd");
export const CLI_SH = path.join(CLI_DIR, "ygg").replace(/\\/g, "/");

/**
 * Configuração extra do Claude Code (via --settings) com os hooks do Yggdrasil. Não altera as configurações do
 * usuário: o arquivo só vale para os terminais abertos pelo Yggdrasil. O comando chama o wrapper ygg.cmd
 * (que liga ELECTRON_RUN_AS_NODE e executa ygg.js com YGG_NODE); aspas por causa de espaços no caminho.
 */
export function writeHooksFile(file: string = HOOKS_FILE): string {
  const h = (ev: string) => [{ hooks: [{ type: "command", command: `"${CLI_CMD}" hook ${ev}`, timeout: 15 }] }];
  const data = { hooks: Object.fromEntries(["SessionStart", "UserPromptSubmit", "Stop", "Notification", "SessionEnd"].map((ev) => [ev, h(ev)])) };
  fs.mkdirSync(path.dirname(file) || YGG_DIR, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2), "utf-8");
  return file;
}

/**
 * Terminais do Claude Code ganham `--settings` com os hooks do Yggdrasil (conclusão de turno exata, resposta
 * completa pelo transcript e papel injetado no início da sessão).
 */
export function withHooks(kind: string, command: string): string {
  const cmd = (command || "").trim();
  if (kind !== "claude" || !cmd) return command;
  const first = cmd.split(/\s+/)[0].toLowerCase();
  if ((first !== "claude" && first !== "claude.exe") || cmd.includes("--settings")) return command;
  const file = writeHooksFile();
  return `${cmd} --settings '${file}'`;
}

let ptyModule: typeof NodePty | null = null;
/** Import tardio do node-pty (módulo nativo): o store e o importador funcionam mesmo se ele não carregar. */
function loadPty(): typeof NodePty {
  if (!ptyModule) ptyModule = createRequire(__filename)("node-pty") as typeof NodePty;
  return ptyModule;
}

/** Item entregue aos assinantes: texto de saída (string) ou mensagem de controle ({"t": "exit", ...}). */
export type TermItem = string | Record<string, unknown>;
/** Assinante; se lançar exceção é removido. */
export type Subscriber = (item: TermItem) => void;

export interface TermInfo {
  id: string; workspace_id: string; kind: string; command: string; cwd: string; status: string;
  exit_code: number | null; pid: number | null; started_at: number; cols: number; rows: number;
  busy: boolean; attention: boolean; clients: number;
}

export interface ProcInfo { pid: number; name: string; cpu: number; rss: number; cmdline: string }

/** Ambiente com chaves únicas sem diferenciar maiúsculas (no Windows "Path" e "PATH" são a mesma variável). */
function setEnv(env: Record<string, string>, key: string, value: string): void {
  for (const k of Object.keys(env)) if (k !== key && k.toUpperCase() === key.toUpperCase()) delete env[k];
  env[key] = value;
}
function getEnv(env: Record<string, string>, key: string): string {
  const k = Object.keys(env).find((x) => x.toUpperCase() === key.toUpperCase());
  return k ? env[k] : "";
}

function isDir(p: string): boolean {
  try { return fs.statSync(p).isDirectory(); } catch { return false; }
}

export class TermSession {
  static SCROLLBACK_CHARS = 600_000;

  readonly id: string;
  workspaceId: string;
  kind: string;
  command: string;
  cwd: string;
  cols: number;
  rows: number;
  title: string;
  argv: string[];
  buffer: string[] = [];
  bufferLen = 0;
  subscribers = new Set<Subscriber>();
  status: "starting" | "running" | "exited" = "starting";
  exitCode: number | null = null;
  /** Segundos desde a época (time.time()). */
  startedAt = Date.now() / 1000;
  lastOutput = 0;
  lastInput = 0;
  attention = false;
  focused = false;
  pty: NodePty.IPty | null = null;
  /** Credencial da CLI `ygg` deste terminal. */
  key = tokenUrlsafe(24);
  // Estado usado pela (AgentHub): hooks do Claude Code, entregas e perguntas pendentes.
  turnBusy = false;
  hooksSeen = false;
  lastDelivery = 0;
  pendingAsk: string | null = null;
  baseUrl = "";
  extraEnv: Record<string, string> = {};
  /** Pasta onde o scrollback é salvo (o TerminalManager define a sua). */
  scrollbackDir: string = SCROLLBACK_DIR;
  /** Removida pelo TerminalManager.remove(): não regrava o scrollback ao sair. */
  removed = false;

  constructor(tid: string, workspaceId: string, kind: string, command: string, cwd: string, cols: number, rows: number,
              title = "") {
    this.id = tid;
    this.workspaceId = workspaceId;
    this.kind = kind;
    this.command = command;
    this.cwd = cwd;
    this.cols = cols;
    this.rows = rows;
    this.title = title;
    this.argv = buildArgv(kind, command);
  }

  // -- ciclo de vida ---------------------------------------------------
  buildEnv(): Record<string, string> {
    const env: Record<string, string> = {};
    for (const [k, v] of Object.entries(process.env)) if (v !== undefined) env[k] = v;
    // Se o próprio Yggdrasil foi aberto com ELECTRON_RUN_AS_NODE, não propaga para o terminal.
    for (const k of Object.keys(env)) if (k.toUpperCase() === "ELECTRON_RUN_AS_NODE") delete env[k];
    const node = nodeExe();
    const vars: Record<string, string> = {
      TERM: "xterm-256color", COLORTERM: "truecolor", YGG_TERMINAL_ID: this.id,
      YGG_WORKSPACE_ID: this.workspaceId, YGG_TERMINAL_NAME: this.title || "",
      YGG_AGENT_KEY: this.key, YGG_URL: this.baseUrl,
      YGG_NODE: node, YGG_CLI: CLI_JS, YGG_CLI_SH: CLI_SH,
      PYTHONIOENCODING: "utf-8",
    };
    for (const [k, v] of Object.entries(vars)) setEnv(env, k, v);
    setEnv(env, "PATH", CLI_DIR + path.delimiter + getEnv(env, "PATH"));
    for (const [k, v] of Object.entries(this.extraEnv || {})) setEnv(env, k, String(v));
    return env;
  }

  start(): void {
    const ptyLib = loadPty();
    const env = this.buildEnv();
    const cwd = this.cwd && isDir(this.cwd) ? this.cwd : os.homedir();
    this.cwd = cwd;
    const [file, ...args] = this.argv;
    const p = ptyLib.spawn(file, args, { name: "xterm-256color", cols: this.cols, rows: this.rows, cwd, env });
    this.pty = p;
    this.status = "running";
    this.startedAt = Date.now() / 1000;
    p.onData((data) => this.ingest(data));
    p.onExit(({ exitCode }) => this.onExit(p, exitCode));
  }

  private onExit(p: NodePty.IPty, code: number | undefined): void {
    if (this.pty !== p) return;
    this.exitCode = code ?? null;
    this.status = "exited";
    const msg = `\r\n\x1b[2m[processo encerrado${this.exitCode == null ? "" : ` com código ${this.exitCode}`}]\x1b[0m\r\n`;
    this.ingest(msg, false);
    this.broadcast({ t: "exit", code: this.exitCode });
    if (!this.removed) this.saveScrollback();
  }

  ingest(data: string, notify = true): void {
    this.buffer.push(data);
    this.bufferLen += data.length;
    if (this.bufferLen > TermSession.SCROLLBACK_CHARS * 1.25) {
      const joined = this.buffer.join("").slice(-TermSession.SCROLLBACK_CHARS);
      this.buffer = [joined];
      this.bufferLen = joined.length;
    }
    this.lastOutput = Date.now() / 1000;
    if (notify && !this.focused) {
      const stripped = data.replace(OSC_ANY, "");
      if (OSC_NOTIFY.test(data) || stripped.includes("\x07")) this.attention = true;
    }
    this.broadcast(data);
  }

  broadcast(item: TermItem): void {
    for (const sub of [...this.subscribers]) {
      try { sub(item); } catch { this.subscribers.delete(sub); }
    }
  }

  scrollback(): string {
    if (this.buffer.length > 1) this.buffer = [this.buffer.join("")];
    return this.buffer[0] ?? "";
  }

  write(data: string): void {
    if (this.pty && this.status === "running") {
      this.lastInput = Date.now() / 1000;
      this.attention = false;
      this.pty.write(data);
    }
  }

  resize(cols: unknown, rows: unknown): void {
    const c = Math.max(10, Math.min(500, pyInt(cols)));
    const r = Math.max(3, Math.min(300, pyInt(rows)));
    if (c === this.cols && r === this.rows) return;
    this.cols = c;
    this.rows = r;
    if (this.pty && this.status === "running") {
      try { this.pty.resize(c, r); } catch { /* PTY já fechando */ }
    }
  }

  /** Mata a árvore inteira (taskkill /T /F, no lugar do psutil) e fecha o PTY. Síncrono, como. */
  kill(): void {
    if (!this.pty) return;
    const pid = this.pid;
    if (pid && this.status === "running" && process.platform === "win32") {
      try {
        spawnSync("taskkill.exe", ["/PID", String(pid), "/T", "/F"], { windowsHide: true, timeout: 5000, stdio: "ignore" });
      } catch { /* processo já saiu */ }
    }
    try { this.pty.kill(); } catch { /* já encerrado */ }
  }

  get pid(): number | null {
    try { return this.pty ? this.pty.pid : null; } catch { return null; }
  }

  saveScrollback(dir: string = this.scrollbackDir): void {
    try {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, `${this.id}.log`), this.scrollback().slice(-200_000), "utf-8");
    } catch (e) {
      console.warn(`[yggdrasil] Não foi possível salvar o histórico do terminal ${this.id}: ${(e as Error).message}`);
    }
  }

  info(): TermInfo {
    const now = Date.now() / 1000;
    return {
      id: this.id, workspace_id: this.workspaceId, kind: this.kind, command: this.command,
      cwd: this.cwd, status: this.status, exit_code: this.exitCode, pid: this.pid,
      started_at: this.startedAt, cols: this.cols, rows: this.rows,
      busy: this.status === "running" && now - this.lastOutput < 1.5 && now - this.lastInput > 0.3,
      attention: this.attention, clients: this.subscribers.size,
    };
  }
}

export interface StartOptions { title?: string; restart?: boolean; extraEnv?: Record<string, string> | null }

/** Lista todos os processos do Windows (PowerShell CIM; substitui psutil). */
function listWinProcesses(): Promise<{ ProcessId: number; ParentProcessId: number; Name: string; WorkingSetSize: number; CommandLine: string | null }[]> {
  const script = "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-CimInstance Win32_Process | "
    + "Select-Object ProcessId,ParentProcessId,Name,WorkingSetSize,CommandLine | ConvertTo-Json -Compress";
  return new Promise((resolve) => {
    const ps = which("powershell") || "powershell.exe";
    const child = spawn(ps, ["-NoProfile", "-NonInteractive", "-Command", script], { windowsHide: true });
    const chunks: Buffer[] = [];
    const timer = setTimeout(() => child.kill(), 15000);
    child.stdout.on("data", (c: Buffer) => chunks.push(c));
    child.on("error", () => { clearTimeout(timer); resolve([]); });
    child.on("close", () => {
      clearTimeout(timer);
      try {
        const data = JSON.parse(Buffer.concat(chunks).toString("utf-8").trim() || "[]");
        resolve(Array.isArray(data) ? data : [data]);
      } catch { resolve([]); }
    });
  });
}

export class TerminalManager {
  static MAX_SESSIONS = 48;
  sessions = new Map<string, TermSession>();
  /** WebSockets abertos para um terminal que ainda não foi iniciado; entram na sessão quando ela começar. */
  waiters = new Map<string, Set<Subscriber>>();

  constructor(public activity: ActivityLog | null = null, public baseUrl = "", public scrollbackDir: string = SCROLLBACK_DIR) {}

  get(tid: string): TermSession | undefined {
    return this.sessions.get(tid);
  }

  start(tid: string, workspaceId: string, kind: string, command: string, cwd: string, cols = 100, rows = 30,
        opts: StartOptions = {}): TermSession {
    checkId(tid);
    const title = opts.title || "";
    const cur = this.sessions.get(tid);
    if (cur && cur.status === "running" && !opts.restart) return cur;
    let subs = new Set<Subscriber>();
    if (cur) {
      // Os clientes passam para a nova sessão; a antiga morre sem avisar ninguém.
      subs = cur.subscribers;
      cur.subscribers = new Set();
      if (cur.status === "running") cur.kill();
    }
    let alive = 0;
    for (const s of this.sessions.values()) if (s.status === "running") alive++;
    if (alive >= TerminalManager.MAX_SESSIONS) {
      throw new TooMany(`Limite de ${TerminalManager.MAX_SESSIONS} terminais simultâneos atingido.`);
    }
    const s = new TermSession(tid, workspaceId, kind, withHooks(kind, command), cwd, Math.max(10, cols), Math.max(3, rows), title);
    s.baseUrl = this.baseUrl;
    s.scrollbackDir = this.scrollbackDir;
    s.extraEnv = { ...(opts.extraEnv || {}) };
    s.subscribers = new Set([...subs, ...(this.waiters.get(tid) || [])]);
    s.start();
    this.sessions.set(tid, s);
    this.activity?.record("yggdrasil", "terminal_start", "ok", {
      message: `Terminal ${title || kind} iniciado`,
      details: { kind, cwd: s.cwd, command: (command || "").slice(0, 200) },
    });
    return s;
  }

  kill(tid: string): boolean {
    const s = this.sessions.get(tid);
    if (!s) return false;
    s.kill();
    return true;
  }

  remove(tid: string): void {
    const s = this.sessions.get(tid);
    this.sessions.delete(tid);
    if (s) { s.removed = true; s.kill(); }
    try { fs.unlinkSync(path.join(this.scrollbackDir, `${tid}.log`)); } catch { /* não existe */ }
  }

  savedScrollback(tid: string): string {
    try { return fs.readFileSync(path.join(this.scrollbackDir, `${checkId(tid)}.log`), "utf-8"); } catch { return ""; }
  }

  statuses(): Record<string, TermInfo> {
    const out: Record<string, TermInfo> = {};
    for (const [tid, s] of this.sessions) out[tid] = s.info();
    return out;
  }

  /** Processo raiz do terminal e descendentes. cpu é sempre 0.0 (como o cpu_percent(None) do psutil na 1ª leitura). */
  async processes(tid: string): Promise<ProcInfo[]> {
    const s = this.sessions.get(tid);
    if (!s || !s.pid || process.platform !== "win32") return [];
    const all = await listWinProcesses();
    const byParent = new Map<number, typeof all>();
    for (const p of all) {
      if (!byParent.has(p.ParentProcessId)) byParent.set(p.ParentProcessId, []);
      byParent.get(p.ParentProcessId)!.push(p);
    }
    const root = all.find((p) => p.ProcessId === s.pid);
    if (!root) return [];
    const out: ProcInfo[] = [];
    const seen = new Set<number>();
    const queue = [root];
    while (queue.length) {
      const p = queue.shift()!;
      if (seen.has(p.ProcessId)) continue;
      seen.add(p.ProcessId);
      out.push({ pid: p.ProcessId, name: p.Name || "", cpu: 0.0, rss: Number(p.WorkingSetSize) || 0,
        cmdline: (p.CommandLine || "").slice(0, 300) });
      for (const ch of byParent.get(p.ProcessId) || []) if (ch.ProcessId !== p.ProcessId) queue.push(ch);
    }
    return out;
  }

  shutdown(): void {
    for (const s of [...this.sessions.values()]) {
      if (s.status === "running") {
        s.saveScrollback();
        s.removed = true; // o onExit chegaria depois do kill e regravaria sem a linha de encerramento; não precisa
        s.kill();
      }
    }
  }
}

