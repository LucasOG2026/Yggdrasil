/**
 * Yggdrasil: orquestração de agentes.
 *
 * - AgentHub: a CLI `ygg` dos agentes (list, ask, check, note, recruit, role, band, partitura, routine…).
 *   A conclusão de um turno do Claude Code vem dos hooks (UserPromptSubmit/Stop); nos demais agentes, do
 *   silêncio da saída. A resposta do Claude é lida do transcript; nos demais, da tela (@xterm/headless).
 * - RoutineScheduler: rotinas agendadas que disparam comandos/prompts em terminais ou lembretes.
 * - ItemStore fica em items.ts; EventBus em core/events.ts.
 *
 * - Sem threads: o vigia de turnos e o agendador são setInterval (unref); esperas são Promises.
 * - screenText é assíncrono (o parser do xterm processa a escrita de forma assíncrona); por isso hook(),
 *   wait(), fire() e o `check` da CLI também são assíncronos.
 * - Ask.done é um booleano; a espera é Ask.waitDone(ms).
 * - Exceções viram as classes de core/errors.ts: KeyError -> NotFound, ValueError -> BadRequest,
 */
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import type { ActivityLog } from "../core/activity";
import { BadRequest, Conflict, Forbidden, NotFound } from "../core/errors";
import type { EventBus } from "../core/events";
import { checkId, deepCopy, newId, nowIso } from "../core/ids";
import { agentPresets as defaultPresets, truthy, which, type AgentPreset, type Doc, type Node, type StartOptions, type WorkspaceStore } from "./workspaces";
import type { Item, ItemStore } from "./items";

const now = () => Date.now() / 1000;
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** `s[:n]` (code points). */
export function clip(s: string, n: number): string {
  if (s.length <= n) return s;
  const cps = Array.from(s);
  return cps.length <= n ? s : cps.slice(0, n).join("");
}

/** `str.splitlines()`. */
export function splitlines(s: string): string[] {
  if (!s) return [];
  const parts = s.split(/\r\n|[\n\r\v\f\x1c\x1d\x1e\x85\u2028\u2029]/);
  if (parts.length && parts[parts.length - 1] === "") parts.pop();
  return parts;
}

/** Remove aspas das pontas como `str(KeyError(msg)).strip("'\"")`. */
export function stripQuotes(s: string): string {
  return s.replace(/^['"]+|['"]+$/g, "");
}

/** round() (meio para o par). */
export function pyRound(x: number): number {
  const f = Math.floor(x);
  const d = x - f;
  if (d > 0.5) return f + 1;
  if (d < 0.5) return f;
  return f % 2 === 0 ? f : f + 1;
}

/** datetime.isoformat(timespec=...) de uma data local ingênua. */
export function localIso(d: Date, spec: "minutes" | "seconds" = "minutes"): string {
  const p = (n: number) => String(n).padStart(2, "0");
  const base = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
  return spec === "seconds" ? `${base}:${p(d.getSeconds())}` : base;
}

/** datetime.fromisoformat de uma data local sem fuso ("2026-11-20T09:00[:05]"). */
export function parseLocalIso(s: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?$/.exec(String(s));
  if (!m) {
    const d = new Date(s);
    if (Number.isNaN(d.getTime())) throw new BadRequest(`Invalid isoformat string: '${s}'`);
    return d;
  }
  return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
}

// ---------------------------------------------------------------------------
// Texto da tela (@xterm/headless) e do transcript do Claude
// ---------------------------------------------------------------------------
type XtermCtor = new (opts: Record<string, unknown>) => any;
let xtermCtor: XtermCtor | null | undefined;
function loadXterm(): XtermCtor | null {
  if (xtermCtor === undefined) {
    try {
      // CJS explícito: o campo "module" do pacote aponta para um arquivo que não vem no headless.
      xtermCtor = (createRequire(__filename)("@xterm/headless") as { Terminal: XtermCtor }).Terminal;
    } catch {
      xtermCtor = null;
    }
  }
  return xtermCtor;
}

/** Tela atual do terminal (linhas visíveis), reconstruída a partir do scrollback. */
export async function screenText(scrollback: string, cols: number, rows: number): Promise<string> {
  const Terminal = loadXterm();
  if (!Terminal) {
    return scrollback.slice(-6000).replace(/\x1b\[[0-9;?]*[A-Za-z]|\x1b\][^\x07]*\x07/g, "");
  }
  const term = new Terminal({ cols: Math.max(20, cols), rows: Math.max(5, rows), scrollback: 0, allowProposedApi: true });
  try {
    await new Promise<void>((resolve) => {
      try { term.write(scrollback.slice(-300_000), () => resolve()); } catch { resolve(); }
    });
    const buf = term.buffer.active;
    const lines: string[] = [];
    for (let i = 0; i < term.rows; i++) {
      const line = buf.getLine(buf.viewportY + i);
      lines.push(line ? String(line.translateToString(true)).replace(/\s+$/, "") : "");
    }
    while (lines.length && !lines[lines.length - 1]) lines.pop();
    return lines.join("\n");
  } catch {
    return "";
  } finally {
    try { term.dispose(); } catch { /* ignora */ }
  }
}

/** Última resposta do assistente no transcript JSONL do Claude Code (texto completo, sem a moldura da TUI). */
export function lastAssistantText(transcriptPath: string): string {
  let raw: string[];
  try {
    raw = splitlines(fs.readFileSync(transcriptPath, "utf-8"));
  } catch {
    return "";
  }
  const chunks: string[] = [];
  for (let i = raw.length - 1; i >= 0; i--) {
    let entry: any;
    try { entry = JSON.parse(raw[i]); } catch { continue; }
    if (!entry || typeof entry !== "object") continue;
    const kind = entry.type;
    const msg = (entry.message && typeof entry.message === "object") ? entry.message : {};
    if (kind === "user") {
      const content = msg.content;
      const isToolResult = Array.isArray(content) && content.some((c: any) => c && typeof c === "object" && c.type === "tool_result");
      if (!isToolResult) break; // chegou ao prompt que iniciou o turno
      continue;
    }
    if (kind === "assistant") {
      const content = msg.content;
      if (typeof content === "string") chunks.push(content);
      else if (Array.isArray(content)) {
        const texts = content.filter((c: any) => c && typeof c === "object" && c.type === "text").map((c: any) => String(c.text ?? ""));
        if (texts.length) chunks.push(texts.join("\n"));
      }
    }
  }
  if (!chunks.length) return "";
  // O turno pode ter vários blocos de texto entre ferramentas; o último é a resposta final.
  return chunks[0].trim();
}

/** Teclas cruas: \n Enter (\r), \t Tab, \e ESC, \\ barra, \xNN byte. */
export function decodeRaw(s: string): string {
  const out: string[] = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === "\\" && i + 1 < s.length) {
      const n = s[i + 1];
      if (n === "n") { out.push("\r"); i += 2; continue; }
      if (n === "t") { out.push("\t"); i += 2; continue; }
      if (n === "e") { out.push("\x1b"); i += 2; continue; }
      if (n === "\\") { out.push("\\"); i += 2; continue; }
      if (n === "x" && /^[0-9a-fA-F]{2}/.test(s.slice(i + 2, i + 4))) {
        out.push(String.fromCharCode(parseInt(s.slice(i + 2, i + 4), 16))); i += 4; continue;
      }
    }
    out.push(c);
    i += 1;
  }
  return out.join("");
}

export const YGG_GUIDE = [
  "Você está rodando dentro do Yggdrasil, um canvas de agentes de IA. Use a CLI `ygg` (já no PATH; se não achar, use \"$YGG_CLI_SH\") para colaborar:",
  "- `ygg list` — seus agentes, notas e bandas conectados (rode primeiro; use os nomes exatos)",
  "- `ygg ask \"Nome\" \"prompt\"` — envia um prompt a um agente conectado e espera a resposta. `--batch '{\"A\":\"...\",\"B\":\"...\"}'` pergunta a vários em paralelo; `--raw \"texto\\n\"` envia teclas cruas (\\n Enter, \\e ESC, \\x03 Ctrl-C)",
  "- Você conversa livremente com os colegas do seu projeto. Agentes de outros projetos também são alcançáveis, mas só procure um deles quando o assunto pede uma especialidade que o seu projeto não tem: `ygg especialista \"assunto\"` mostra quem é mais qualificado e `ygg ask \"Nome@Projeto\" \"prompt\" --porque \"especialidade que falta aqui\"` envia. Se foi o usuário quem mandou falar com alguém de fora, use `--a-pedido`.",
  "- `ygg check \"Nome\"` — lê a tela atual do agente sem enviar nada",
  "- `ygg note create [\"conteúdo\"] [--name N] [--color C]`, `note read \"Nota\" [linha] [qtd]`, `note write`, `note edit \"Nota\" \"antigo\" \"novo\"`, `note delete` (só se o usuário pedir)",
  "- `ygg recruit \"Codinome\" [--preset P] [--role R] [--dir D]`, `ygg dismiss \"Nome\"`, `ygg connect \"A\" \"B\"`",
  "- `ygg floor status \"texto\" [--state working|blocked|review|done] [--progress 2/5]` — mantenha o status do seu andar em dia ao trabalhar numa tarefa; `ygg floor list`. O gestor também cria, aterrissa e exclui andares (`floor create|land|delete`), só quando o usuário pedir.",
  "- `ygg portal snapshot|click|fill|type|press|screenshot|navigate \"Portal\" ...` — pilote um navegador ligado a você (o snapshot lista elementos [eN] para clicar/preencher; a captura de tela devolve o caminho de um PNG)",
  "- `ygg role list|show|create|write|edit|assign`, `ygg preset list`, `ygg band create|add|remove|dissolve`, `ygg partitura list|insert|create|delete`, `ygg routine ...` (só gestor), `ygg arrange`, `ygg notify \"msg\"`, `ygg debug`",
  "Ao delegar uma tarefa longa, termine o pedido com a linha de retorno: peça que o agente responda com `ygg ask \"<seu nome>\" \"<resultado>\"` quando terminar. Se o `ask` estourar o tempo, não reenvie: use `ygg check`. Não interrompa agentes trabalhando.",
].join("\n");

// ---------------------------------------------------------------------------
// Interfaces mínimas (serviços de outras fases e terminais falsos dos testes)
// ---------------------------------------------------------------------------
/** O que o AgentHub usa de uma TermSession. */
export interface AgentSession {
  id: string; kind: string; status: string; key: string;
  turnBusy: boolean; hooksSeen: boolean; focused: boolean; attention: boolean;
  cols: number; rows: number; lastOutput: number; lastDelivery: number; pendingAsk: string | null;
  write(data: string): void;
  scrollback(): string;
  info(): { busy: boolean };
}

/** O que o AgentHub usa do TerminalManager. */
export interface AgentTerminals {
  get(tid: string): AgentSession | undefined;
  start(tid: string, workspaceId: string, kind: string, command: string, cwd: string, cols?: number, rows?: number,
        opts?: StartOptions): unknown;
  remove(tid: string): void;
}

/** O que a CLI usa do FloorManager (code.ts). */
export interface FloorsLike {
  mapPath(doc: Doc, floor: Node, p: string): string;
  setStatus(wid: string, fid: string, text: unknown, state?: string, progress?: unknown, clear?: boolean): Record<string, any>;
  create(wid: string, name: string, o?: { mode?: string; branch?: string | null; existing?: boolean; fromPath?: string | null;
    directory?: string | null; pullRequest?: string | null; copyGround?: boolean; copyDeps?: boolean }): Promise<Node>;
  land(wid: string, fid: string, into?: string | null, deleteBranch?: boolean, keepFloor?: boolean): Promise<{ messages: string[] } & Record<string, any>>;
  delete(wid: string, fid: string, keepBranch?: boolean, keepFolder?: boolean, force?: boolean): Promise<{ messages: string[] } & Record<string, any>>;
}

/** O que a CLI usa do PortalManager. */
export interface PortalsLike {
  open(pid: string, url: string | null, w?: number, h?: number): Promise<unknown>;
  agent(pid: string, op: string, ...args: string[]): Promise<string>;
  shutdown?(): unknown;
}

/** UsageService (contas por CLI). */
export interface UsageLike {
  accounts(): Item[];
  envFor(accountId: string | null | undefined, kind: string): Record<string, string>;
}

// ---------------------------------------------------------------------------
// Pedidos (ask)
// ---------------------------------------------------------------------------
export class Ask {
  readonly id = crypto.randomBytes(4).toString("hex");
  status = "queued"; // queued → delivered → running → done | error
  output = "";
  error = "";
  readonly created = now();
  deliveredAt = 0;
  lastPoll = now();
  done = false;
  private waiters: (() => void)[] = [];

  constructor(public caller: string, public target: string, public prompt: string, public raw: boolean) {}

  finish(output = "", error = ""): void {
    if (this.done) return;
    this.output = output;
    this.error = error;
    this.status = error ? "error" : "done";
    this.done = true;
    const w = this.waiters;
    this.waiters = [];
    for (const f of w) f();
  }

  /** Espera a conclusão por até `ms`; devolve se terminou. */
  waitDone(ms: number): Promise<boolean> {
    if (this.done) return Promise.resolve(true);
    return new Promise((resolve) => {
      let timer: NodeJS.Timeout | null = null;
      const f = () => { if (timer) clearTimeout(timer); resolve(true); };
      this.waiters.push(f);
      timer = setTimeout(() => {
        this.waiters = this.waiters.filter((x) => x !== f);
        resolve(this.done);
      }, Math.max(0, ms));
    });
  }

  toDict() {
    return { id: this.id, status: this.status, output: this.output, error: this.error, target: this.target };
  }
}

const NOTE_COLOR_SET = new Set(["yellow", "orange", "pink", "purple", "blue", "green", "gray"]);

function maxZ(nodes: Node[]): number {
  return Math.max(1, ...nodes.map((n) => Number(n.z ?? 1) || 0)) + 1;
}

function uniqueTitle(taken: Set<unknown>, title: string): string {
  const base = title;
  let i = 2;
  while (taken.has(title)) { title = `${base} (${i})`; i += 1; }
  return title;
}

function isDir(p: string): boolean {
  try { return fs.statSync(p).isDirectory(); } catch { return false; }
}

// ---------------------------------------------------------------------------
// Hub de agentes
// ---------------------------------------------------------------------------
export interface Reach { agents: Node[]; notes: Node[]; bands: Node[]; portals: Node[] }

/** O mundo 3D escuta o que acontece nos terminais (services/mundo). Falha dele nunca pode derrubar um agente. */
export interface MundoLike {
  turnoInicio(node: Node, payload: Record<string, any>, ask: Ask | null): void;
  turnoFim(doc: Doc, node: Node, final: string): void;
  terminalCaiu(id: string): void;
  aviso(node: Node, msg: string): void;
  colega(de: string, para: string, texto: string): void;
  contexto(node: Node): string;
  comando(node: Node, cmd: string): string;
  reunir(ids: string[], tema: string, por: string): { id: string };
  /** Alguém do projeto que sabe mais do assunto do que o agente de fora, se houver. */
  melhorDaCasa(doc: Doc, foraId: string, assunto: string): Node | null;
  especialistas(doc: Doc, me: Node, assunto: string): string;
}
/** Por que um agente procura alguém de outro projeto. */
export interface Motivo { porque?: string; aPedido?: boolean }
/** Últimos 512 KB de um arquivo de texto ("" se não existir). */
function finalDoArquivo(arq: string): string {
  try {
    const fd = fs.openSync(arq, "r");
    try {
      const t = fs.fstatSync(fd).size, n = Math.min(t, 512 * 1024), b = Buffer.alloc(n);
      fs.readSync(fd, b, 0, n, t - n);
      return b.toString("utf-8");
    } finally { fs.closeSync(fd); }
  } catch { return ""; }
}
function semCair<T>(f: () => T, padrao: T): T {
  try { return f(); } catch (e) { console.error("[mundo]", e); return padrao; }
}

export class AgentHub {
  QUIET_S = 4.0;          // silêncio que encerra um turno sem hooks
  HOOK_SAFETY_S = 180.0;  // com hooks: silêncio longo também encerra (hook perdido)
  START_GRACE_S = 25.0;   // sem nenhuma saída depois da entrega: encerra com a tela atual

  asks = new Map<string, Ask>();
  floors: FloorsLike | null = null;   // FloorManager, ligado pelo AppContext
  usage: UsageLike | null = null;     // UsageService (contas por CLI)
  portals: PortalsLike | null = null; // PortalManager
  mundo: MundoLike | null = null;     // mundo 3D (services/mundo)
  /** Presets de agente (no contexto: () => ctx.agentPresets(), que usa o claude.exe configurado). */
  presets: () => AgentPreset[] = () => defaultPresets();
  private timer: NodeJS.Timeout | null = null;
  private watching = false;
  private docCache: Doc | null = null;

  constructor(public store: WorkspaceStore, public terminals: AgentTerminals, public items: ItemStore,
              public events: EventBus, public activity: ActivityLog | null = null, watch = true) {
    if (watch) {
      this.timer = setInterval(() => { void this.watch(); }, 500);
      this.timer.unref?.();
    }
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private isAgentKind(kind: string | undefined | null): boolean {
    return this.presets().some((p) => p.id === kind && p.agent);
  }

  // -- identidade ------------------------------------------------------
  /** Valida 'tid:chave' enviado pela CLI e devolve [doc, nó] do terminal que chamou. */
  auth(header: string | null | undefined): [Doc, Node] {
    if (!header || !header.includes(":")) {
      throw new Forbidden("Credencial da CLI ausente. A CLI só funciona dentro de um terminal do Yggdrasil.");
    }
    const i = header.indexOf(":");
    const tid = header.slice(0, i);
    const key = header.slice(i + 1);
    const s = this.terminals.get(tid);
    const a = Buffer.from(String(s?.key ?? ""), "utf-8");
    const b = Buffer.from(key, "utf-8");
    if (!s || a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      throw new Forbidden("Credencial da CLI inválida (o terminal foi reiniciado?).");
    }
    const found = this.store.findTerminal(tid);
    if (!found) throw new NotFound("Este terminal não está mais no canvas.");
    return found;
  }

  // -- grafo -------------------------------------------------------------
  static bandsOf(doc: Doc, tid: string): Node[] {
    return (doc.nodes || []).filter((n: Node) => n.type === "band" && (n.members || []).includes(tid));
  }

  /** O que o terminal `me` alcança: agentes, notas e bandas (cordas, bandas e cadeias de notas). */
  reach(doc: Doc, me: Node): Reach {
    const nodes = new Map<string, Node>((doc.nodes || []).map((n: Node) => [n.id, n]));
    const adj = new Map<string, Set<string>>();
    const link = (x: string, y: string) => { if (!adj.has(x)) adj.set(x, new Set()); adj.get(x)!.add(y); };
    for (const c of doc.connections || []) { link(c.a, c.b); link(c.b, c.a); }
    const agents = new Set<string>();
    const notes = new Set<string>();
    const bands = new Set<string>();
    const portals = new Set<string>();

    const addNeighbor = (nid: string, viaBand = false): void => {
      const n = nodes.get(nid);
      if (!n) return;
      if (n.type === "terminal") agents.add(nid);
      else if (n.type === "note") notes.add(nid);
      else if (n.type === "stack") for (const m of n.members || []) notes.add(m);
      else if (n.type === "portal") portals.add(nid);
      else if (n.type === "band" && !viaBand && !bands.has(nid)) {
        bands.add(nid);
        for (const m of n.members || []) agents.add(m);
        for (const x of adj.get(nid) || []) { // tudo ligado à banda alcança os membros e vice-versa
          if (x !== me.id) addNeighbor(x, true);
        }
      }
    };

    if (me.isManager) {
      const by: Record<string, Set<string>> = { terminal: agents, note: notes, band: bands, portal: portals };
      for (const n of doc.nodes || []) if (n.id !== me.id && by[n.type]) by[n.type].add(n.id);
    }
    for (const nid of adj.get(me.id) || []) addNeighbor(nid);
    for (const b of AgentHub.bandsOf(doc, me.id)) addNeighbor(b.id);
    // cadeias de notas
    const frontier = [...notes];
    while (frontier.length) {
      const cur = frontier.pop()!;
      for (const x of adj.get(cur) || []) {
        if (nodes.get(x)?.type === "note" && !notes.has(x)) { notes.add(x); frontier.push(x); }
      }
    }
    agents.delete(me.id);
    const pick = (s: Set<string>) => [...s].filter((i) => nodes.has(i)).map((i) => nodes.get(i)!);
    return { agents: pick(agents), notes: pick(notes), bands: pick(bands), portals: pick(portals) };
  }

  resolve(doc: Doc, me: Node, name: string, kinds: string[] = ["terminal"], allowSelf = false): Node {
    const key = name.trim().toLowerCase();
    if (allowSelf && String(me.title ?? "").toLowerCase() === key) return me;
    const r = this.reach(doc, me);
    const pool: Node[] = [];
    if (kinds.includes("terminal")) pool.push(...r.agents);
    if (kinds.includes("note")) pool.push(...r.notes);
    if (kinds.includes("band")) pool.push(...r.bands);
    if (kinds.includes("portal")) pool.push(...r.portals);
    for (const n of pool) if (String(n.title ?? "").trim().toLowerCase() === key) return n;
    const names = pool.map((n) => `"${n.title}"`).join(", ") || "nenhum";
    throw new NotFound(`"${name}" não está conectado a você. Alcançáveis: ${names}. Rode \`ygg list\`.`);
  }

  // -- conversa entre projetos ----------------------------------------------
  private contatos = new Set<string>(); // "de>para": quem recebeu mensagem pode responder sem justificar

  /**
   * Acha um agente para conversar. Colega de projeto: livre, com ou sem corda. Outro projeto: precisa dizer qual
   * especialidade falta em casa, e a mensagem não sai se alguém acordado do próprio projeto souber mais do assunto.
   * Só vale para conversa: teclas cruas, tela, dispensar e conectar continuam presos ao alcance do canvas.
   */
  resolverColega(doc: Doc, me: Node, name: string, motivo: Motivo | null): { doc: Doc; node: Node; fora: boolean } {
    const key = name.trim().toLowerCase(), igual = (n: Node, t: string) => String(n.title ?? "").trim().toLowerCase() === t;
    const perto = this.reach(doc, me).agents.find((n) => igual(n, key));
    if (perto) return { doc, node: perto, fora: false };
    const agentes = (d: Doc) => (d.nodes || []).filter((n: Node) => n.type === "terminal" && n.id !== me.id && this.isAgentKind(n.kind));
    const casa = agentes(doc).find((n: Node) => igual(n, key));
    if (casa) return { doc, node: casa, fora: false };
    const k = key.lastIndexOf("@"), nome = k > 0 ? key.slice(0, k).trim() : key, projeto = k > 0 ? key.slice(k + 1).trim() : "";
    const achados: { doc: Doc; node: Node }[] = [];
    for (const d of this.store.docs.values()) {
      if (projeto && String(d.name ?? "").trim().toLowerCase() !== projeto) continue;
      for (const n of agentes(d)) if (igual(n, nome) || (d !== doc && !projeto && igual(n, key))) achados.push({ doc: d, node: n });
    }
    if (!achados.length) this.resolve(doc, me, name); // mesmo erro de sempre, com a lista de alcançáveis
    const conhecido = achados.filter((a) => this.contatos.has(`${a.node.id}>${me.id}`));
    const lista = conhecido.length === 1 ? conhecido : achados;
    if (lista.length > 1) throw new Conflict(`Há mais de um "${nome}". Use: ${lista.map((a) => `"${a.node.title}@${a.doc.name}"`).join(", ")}.`);
    const alvo = lista[0];
    if (alvo.doc.id === doc.id) return { ...alvo, fora: false };
    if (motivo && !conhecido.length && !motivo.aPedido) {
      const assunto = motivo.porque?.trim() ?? "";
      if (!assunto) throw new Conflict(`"${alvo.node.title}" é do projeto "${alvo.doc.name}". Primeiro veja se alguém do seu projeto resolve (\`ygg especialista "assunto"\`). Se faltar essa especialidade aqui, repita com --porque "especialidade que falta". Se o usuário pediu, use --a-pedido.`);
      const melhor = semCair(() => this.mundo?.melhorDaCasa(doc, alvo.node.id, assunto) ?? null, null);
      if (melhor?.id === me.id) throw new Conflict(`Pelo seu papel, você é mais qualificado nisso do que "${alvo.node.title}". Se o usuário pediu, use --a-pedido.`);
      if (melhor) throw new Conflict(`"${melhor.title}", do seu projeto, é mais qualificado nisso do que "${alvo.node.title}". Fale com ele primeiro. Se o usuário pediu, use --a-pedido.`);
    }
    return { ...alvo, fora: true };
  }

  // -- list --------------------------------------------------------------
  roleName(node: Node): string {
    const rid = node.roleId;
    if (!rid) return "";
    try { return this.items.get("role", rid).name || ""; } catch { return ""; }
  }

  agentState(tid: string): string {
    const s = this.terminals.get(tid);
    if (!s || s.status !== "running") return "parado";
    if (s.turnBusy || s.info().busy) return "trabalhando";
    return "ocioso";
  }

  describe(node: Node, doc: Doc | null = null): string {
    const preset = this.presets().find((p) => p.id === node.kind)?.name ?? (node.kind || "terminal");
    const bits = [preset];
    const role = this.roleName(node);
    if (role) bits.push(`papel: ${role}`);
    if (node.isManager) bits.push("gestor");
    bits.push(this.agentState(node.id));
    const fid = node.floor || "ground";
    if (fid !== "ground") {
      const fl = ((doc || this.docCache || {}).floors || []).find((f: Node) => f.id === fid);
      bits.push(`andar: ${fl ? fl.name : "?"}`);
    }
    return `${node.title} (${bits.join(", ")})`;
  }

  cmdList(doc: Doc, me: Node): string {
    this.docCache = doc;
    const r = this.reach(doc, me);
    const lines = [`Workspace: ${doc.name}`, `You: ${this.describe(me, doc)}`];
    const myBands = AgentHub.bandsOf(doc, me.id);
    if (myBands.length) lines.push("Sua banda: " + myBands.map((b) => b.title || "Grupo").join(", "));
    lines.push("");
    lines.push(r.agents.length ? "Agentes conectados:" : "Agentes conectados: nenhum");
    const sorted = [...r.agents].sort((a, b) => { const x = String(a.title ?? ""), y = String(b.title ?? ""); return x < y ? -1 : x > y ? 1 : 0; });
    for (const a of sorted) lines.push(`  - ${this.describe(a, doc)}`);
    const vistos = new Set([me.id, ...r.agents.map((a) => a.id)]);
    const soltos = (doc.nodes || []).filter((n: Node) => n.type === "terminal" && !vistos.has(n.id) && this.isAgentKind(n.kind));
    if (soltos.length) { lines.push("Colegas do projeto (dá para conversar, sem corda no canvas):"); for (const a of soltos) lines.push(`  - ${this.describe(a, doc)}`); }
    const fora = [...this.store.docs.values()].filter((d) => d.id !== doc.id).reduce((s, d) => s + (d.nodes || []).filter((n: Node) => n.type === "terminal" && this.isAgentKind(n.kind)).length, 0);
    if (fora) lines.push(`Outros projetos: ${fora} agentes. Só quando faltar especialidade aqui: ygg especialista "assunto"`);
    if (r.bands.length) {
      lines.push("Bandas:");
      for (const b of r.bands) {
        const members = (doc.nodes || []).filter((n: Node) => (b.members || []).includes(n.id)).map((n: Node) => n.title);
        lines.push(`  - ${b.title || "Grupo"}: ${members.join(", ")}`);
      }
    }
    if (r.portals.length) {
      lines.push("Portais conectados:");
      for (const p of r.portals) lines.push(`  - ${p.title || "Portal"}: ${p.url || "(vazio)"}`);
    }
    lines.push(r.notes.length ? "Notas conectadas:" : "Notas conectadas: nenhuma");
    for (const n of r.notes) {
      const text = n.text || "";
      const lock = n.locked ? ", locked: true" : "";
      const stack = (doc.nodes || []).find((s: Node) => s.type === "stack" && (s.members || []).includes(n.id));
      const where = stack ? `, fichário "${stack.title}"` : "";
      lines.push(`  - ${n.title} (${splitlines(text).length} linhas${lock}${where})`);
    }
    return lines.join("\n");
  }

  // -- entrega de prompts -------------------------------------------------
  deliver(tid: string, text: string, raw = false): void {
    const s = this.terminals.get(tid);
    if (!s || s.status !== "running") throw new Conflict("O terminal de destino não está em execução.");
    if (raw) { s.write(text); return; }
    const body = text.replace(/\r\n/g, "\n");
    if (this.isAgentKind(s.kind)) {
      // Colagem entre colchetes: a TUI recebe o texto inteiro (com quebras) como um único prompt.
      s.write("\x1b[200~" + body + "\x1b[201~");
      setTimeout(() => s.write("\r"), 350);
    } else {
      s.write(body.replace(/\n/g, "\r") + "\r");
    }
    s.lastDelivery = now();
  }

  private pendingFrom(caller: string, target: string): Ask | null {
    for (const a of this.asks.values()) if (a.caller === caller && a.target === target && !a.done) return a;
    return null;
  }

  ask(doc: Doc, me: Node, name: string, prompt: string, raw = false, motivo: Motivo = {}): Ask {
    const achado = raw ? { doc, node: this.resolve(doc, me, name), fora: false } : this.resolverColega(doc, me, name, motivo);
    const target = achado.node;
    const ask = new Ask(me.id, target.id, prompt, raw);
    this.asks.set(ask.id, ask);
    // Pergunta de volta: o alvo está esperando uma resposta de quem chama → resolve aquela espera.
    const back = this.pendingFrom(target.id, me.id);
    if (back && !raw && now() - back.lastPoll < 40) {
      back.finish(prompt);
      ask.finish(`Entregue a "${target.title}" como resposta ao pedido que ele aguardava.`);
      return ask;
    }
    const s = this.terminals.get(target.id);
    if (!s || s.status !== "running") {
      ask.finish("", `"${target.title}" está parado. Peça ao usuário para iniciá-lo no canvas.`);
      return ask;
    }
    if (raw) {
      this.deliver(target.id, decodeRaw(prompt), true);
      ask.status = "delivered";
      ask.deliveredAt = now();
      setTimeout(() => { void screenText(s.scrollback(), s.cols, s.rows).then((t) => ask.finish(t)); }, 1200);
      return ask;
    }
    if (this.isAgentKind(s.kind)) {
      const eu = achado.fora ? `${me.title}@${doc.name}` : me.title;
      const header = `[Yggdrasil] Mensagem de "${eu}" (id ${ask.id}):`;
      const porque = motivo.porque?.replace(/\s+/g, " ").trim();
      const origem = achado.fora ? ` Quem escreve é um agente do projeto "${doc.name}"${porque ? `, que procurou você por: ${clip(porque, 200)}` : ""}. Ajude com a sua especialidade, seguindo as regras do seu próprio projeto.` : "";
      const footer = `\n\n(Responda normalmente; para mandar algo de volta mais tarde: ygg ask "${eu}" "...".${origem})`;
      this.deliver(target.id, `${header}\n${prompt}${footer}`);
    } else {
      this.deliver(target.id, prompt); // shell: o prompt é o próprio comando
    }
    ask.status = "delivered";
    ask.deliveredAt = now();
    s.pendingAsk = ask.id;
    if (achado.fora) this.contatos.add(`${me.id}>${target.id}`);
    this.events.emit("ask", { source: me.title, target: target.title, workspace: doc.id });
    semCair(() => this.mundo?.colega(me.id, target.id, prompt), undefined);
    return ask;
  }

  /** Pergunta feita pela pessoa dentro do mundo 3D: mesma entrega e mesma espera de um `ygg ask`. */
  perguntarDoMundo(tid: string, texto: string): Ask {
    const s = this.terminals.get(tid);
    const ask = new Ask("voce", tid, texto, false);
    this.asks.set(ask.id, ask);
    if (!s || s.status !== "running") { ask.finish("", "O terminal está parado."); return ask; }
    this.deliver(tid, `[Yggdrasil] Conversa ao vivo (id ${ask.id}):\n${texto}`);
    ask.status = "delivered";
    ask.deliveredAt = now();
    s.pendingAsk = ask.id;
    return ask;
  }

  async wait(askId: string, seconds: number): Promise<ReturnType<Ask["toDict"]>> {
    const ask = this.asks.get(askId);
    if (!ask) throw new NotFound("Pedido não encontrado (o servidor reiniciou?).");
    ask.lastPoll = now();
    await ask.waitDone(Math.max(0, Math.min(seconds, 30)) * 1000);
    ask.lastPoll = now();
    return ask.toDict();
  }

  // -- hooks do Claude Code ---------------------------------------------
  async hook(doc: Doc, me: Node, event: string, payload: Record<string, any>): Promise<string> {
    const s = this.terminals.get(me.id);
    if (!s) return "";
    if (event === "SessionEnd") { // o Claude fechou e sobrou só o shell: nada deve ser digitado ali como conversa
      s.hooksSeen = false; s.turnBusy = false;
      semCair(() => this.mundo?.terminalCaiu(me.id), undefined);
      return "";
    }
    s.hooksSeen = true;
    if (event === "SessionStart") return this.sessionContext(doc, me);
    if (event === "UserPromptSubmit") {
      s.turnBusy = true;
      const prompt = String(payload.prompt ?? "");
      const m = /\(id ([0-9a-f]{8})\):/.exec(prompt);
      const ask = m ? this.asks.get(m[1]) ?? null : null;
      if (ask) ask.status = "running";
      semCair(() => this.mundo?.turnoInicio(me, payload, ask), undefined);
      return "";
    }
    if (event === "Stop") {
      s.turnBusy = false;
      // A mensagem final vem no próprio aviso; o transcript pode ser gravado um instante depois.
      const text = String(payload.last_assistant_message ?? "").trim() || lastAssistantText(String(payload.transcript_path ?? ""));
      // Mensagem que chegou no meio de um turno entra na conversa sem novo UserPromptSubmit: vale como respondida se o id já está no transcript.
      const naFila = [...this.asks.values()].filter((a) => a.target === me.id && a.status === "delivered" && !a.raw);
      if (naFila.length) {
        const fim = finalDoArquivo(String(payload.transcript_path ?? ""));
        for (const a of naFila) if (fim.includes(`(id ${a.id})`)) a.status = "running";
      }
      const running = [...this.asks.values()].filter((a) => a.target === me.id && a.status === "running");
      if (running.length) {
        const out = text || await screenText(s.scrollback(), s.cols, s.rows);
        for (const a of running) a.finish(out);
      }
      semCair(() => this.mundo?.turnoFim(doc, me, String(payload.last_assistant_message ?? "")), undefined);
      if (!s.focused) s.attention = true;
      return "";
    }
    if (event === "Notification") {
      semCair(() => this.mundo?.aviso(me, String(payload.message ?? "")), undefined);
      s.attention = true;
      const msg = String(payload.message ?? "");
      if (msg) this.events.emit("toast", { text: `${me.title}: ${msg}`, workspace: doc.id, level: "info" });
      return "";
    }
    return "";
  }

  sessionContext(doc: Doc, me: Node): string {
    const parts = [YGG_GUIDE, `\nSeu nome no canvas é "${me.title}" (workspace "${doc.name}").`];
    if (me.isManager) parts.push("Você é o gestor (Maestro) deste workspace: alcança todos os agentes e pode gerenciar rotinas.");
    const rid = me.roleId;
    if (rid) {
      try {
        const role = this.items.get("role", rid);
        parts.push(`\n<your_assigned_role name="${role.name}">\n${role.prompt ?? ""}\n</your_assigned_role>`);
      } catch { /* papel removido */ }
    }
    if (this.mundo) parts.push(semCair(() => this.mundo!.contexto(me), ""));
    return parts.join("\n");
  }

  /** Agentes sem hooks (Codex, Gemini…): o papel vai como primeiro prompt, quando a TUI sossegar. */
  roleBootstrap(tid: string, delays = { first: 4000, quiet: 3, step: 500, limit: 60 }): Promise<void> {
    const run = async () => {
      const s = this.terminals.get(tid);
      const found = this.store.findTerminal(tid);
      if (!s || !found) return;
      const [doc, me] = found;
      const deadline = now() + delays.limit;
      await sleep(delays.first);
      while (now() < deadline && s.status === "running" && now() - s.lastOutput < delays.quiet) await sleep(delays.step);
      if (s.status === "running" && !s.hooksSeen) {
        try { this.deliver(tid, this.sessionContext(doc, me)); } catch { /* parou */ }
      }
    };
    return run().catch(() => undefined);
  }

  // -- vigia de turnos sem hooks ------------------------------------------
  async watch(): Promise<void> {
    if (this.watching) return;
    this.watching = true;
    try {
      const t = now();
      const pending = [...this.asks.values()].filter((a) => !a.done && (a.status === "delivered" || a.status === "running"));
      for (const [k, a] of [...this.asks]) if (a.done && t - a.created > 3600) this.asks.delete(k); // limpeza
      for (const a of pending) {
        const s = this.terminals.get(a.target);
        if (!s || s.status !== "running") { a.finish("", "O agente de destino parou antes de responder."); continue; }
        const quiet = t - s.lastOutput;
        const started = s.lastOutput > a.deliveredAt + 0.5;
        let finish = false;
        if (s.hooksSeen) finish = quiet > this.HOOK_SAFETY_S && started;
        else if (started && quiet >= this.QUIET_S) finish = true;
        else if (!started && t - a.deliveredAt > this.START_GRACE_S) finish = true;
        if (finish) a.finish(await screenText(s.scrollback(), s.cols, s.rows));
      }
    } finally {
      this.watching = false;
    }
  }

  // -- notas -------------------------------------------------------------
  static titleFromText(text: string): string {
    const first = splitlines(text).find((ln) => ln.trim()) ?? "Nota";
    return clip(first.replace(/^#+\s*/, "").trim(), 60) || "Nota";
  }

  noteCreate(doc: Doc, me: Node, content: string, name: string | null | undefined, color: string | null | undefined): string {
    const taken = new Set((doc.nodes || []).map((n: Node) => n.title));
    const title = uniqueTitle(taken, clip((name || AgentHub.titleFromText(content || "Nota")).trim(), 60));
    const nid = newId();
    this.store.mutate(doc.id, (d) => {
      const m = d.nodes.find((n: Node) => n.id === me.id);
      let x = m.x - 420;
      let y = m.y;
      for (let k = 0; k < 40; k++) { // desce até achar espaço livre à esquerda do terminal
        const hit = d.nodes.some((n: Node) => n.type !== "band"
          && x < n.x + n.w && x + 380 > n.x && y < n.y + n.h && y + 320 > n.y);
        if (!hit) break;
        y += 340;
      }
      d.nodes.push({ id: nid, type: "note", title, text: content || "", named: !!name,
        color: color && NOTE_COLOR_SET.has(color) ? color : "yellow",
        x, y, w: 380, h: 320, z: maxZ(d.nodes), preview: true });
      d.connections.push({ id: newId(), a: nid, b: me.id });
    });
    return title;
  }

  noteUpdate(doc: Doc, note: Node, newText: string): string {
    if (note.locked) throw new Forbidden(`A nota "${note.title}" está travada (locked: true).`);
    let renamed = "";
    this.store.mutate(doc.id, (d) => {
      const n = d.nodes.find((x: Node) => x.id === note.id);
      n.text = newText;
      if (!n.named) {
        const t = AgentHub.titleFromText(newText);
        if (t !== n.title) { n.title = t; renamed = t; }
      }
    });
    return renamed ? `Nota salva. Novo nome: "${renamed}"` : "Nota salva.";
  }

  // -- recrutar / dispensar / conectar -----------------------------------
  recruit(doc: Doc, me: Node, name: string, preset: string | null | undefined, role: string | null | undefined,
          directory: string | null | undefined, command: string | null | undefined, color: string | null | undefined,
          floor: Node | null = null, account: string | null = null): Node {
    const presets = this.presets();
    let p: AgentPreset | undefined;
    if (preset) {
      p = presets.find((x) => x.name.toLowerCase() === preset.toLowerCase() || x.id === preset.toLowerCase());
      if (!p) throw new NotFound(`Preset "${preset}" não existe. Rode \`ygg preset list\`.`);
      if (!p.available) throw new Conflict(`O preset "${p.name}" não está instalado nesta máquina.`);
    } else {
      p = presets.find((x) => x.id === me.kind) ?? presets[0];
    }
    let roleItem: Item | null = null;
    if (role) {
      roleItem = this.items.findByName("role", role, doc.id);
      if (!roleItem) throw new NotFound(`Papel "${role}" não existe. Rode \`ygg role list\`.`);
    }
    let accountId: string | null = null;
    if (account && !["default", "padrão", "padrao"].includes(account.toLowerCase()) && this.usage) {
      const accs = this.usage.accounts();
      const acc = accs.find((a) => String(a.name).toLowerCase() === account.toLowerCase() && a.cli === p!.id);
      if (!acc) {
        throw new NotFound(`Conta "${account}" não existe para ${p.name}. Contas: `
          + accs.filter((a) => a.cli === p!.id).map((a) => a.name).join(", "));
      }
      accountId = acc.id;
    }
    if (directory && !isDir(directory)) throw new BadRequest(`Pasta inexistente: ${directory}`);
    const taken = new Set((doc.nodes || []).map((n: Node) => n.title));
    const title = uniqueTitle(taken, clip((name || p.name).trim(), 60));
    const nid = newId();
    const myBands = AgentHub.bandsOf(doc, me.id);
    const pp = p;
    const newDoc = this.store.mutate(doc.id, (d) => {
      const m = d.nodes.find((n: Node) => n.id === me.id);
      const x = m.x + m.w + 80;
      let y = m.y;
      const hit = (px: number, py: number) => d.nodes.some((n: Node) => n.type !== "band"
        && px < n.x + n.w + 20 && px + 760 + 20 > n.x && py < n.y + n.h + 20 && py + 460 + 20 > n.y);
      for (let k = 0; k < 30; k++) { if (!hit(x, y)) break; y += 500; }
      const fid = floor ? floor.id : (m.floor || "ground");
      let cwd = directory || m.cwd || d.workingDirectory || "";
      if (floor && !directory && this.floors) cwd = this.floors.mapPath(d, floor, m.cwd || d.workingDirectory || "");
      d.nodes.push({ id: nid, type: "terminal", kind: pp.id, command: command != null ? command : (pp.command || ""),
        title, cwd, floor: fid, x, y, w: 760, h: 460, z: maxZ(d.nodes),
        color: color || m.color || "#1F4E79", fontSize: 15,
        roleId: roleItem ? roleItem.id : null, recruitedBy: me.id,
        account: accountId || (pp.id === me.kind ? (me.account ?? null) : null) });
      if (myBands.length && fid === (m.floor || "ground")) {
        const b = d.nodes.find((n: Node) => n.id === myBands[0].id);
        b.members = [...(b.members || []), nid];
      } else {
        d.connections.push({ id: newId(), a: me.id, b: nid });
      }
    });
    const node = newDoc.nodes.find((n: Node) => n.id === nid);
    this.startNode(newDoc, node);
    return node;
  }

  nodeCwd(doc: Doc, node: Node): string {
    if (node.cwd) return node.cwd;
    const fid = node.floor || "ground";
    if (fid !== "ground") {
      const f = (doc.floors || []).find((x: Node) => x.id === fid);
      if (f?.path) return f.path;
    }
    return doc.workingDirectory || "";
  }

  /** Inicia o terminal de um nó (substitui o startNode provisório do AppContext). */
  startNode(doc: Doc, node: Node, command: string | null = null, restart = false): void {
    const cmd = command == null ? (node.command || "") : command;
    if (restart || this.terminals.get(node.id)?.status !== "running") semCair(() => this.mundo?.terminalCaiu(node.id), undefined);
    this.terminals.start(node.id, doc.id, node.kind || "powershell",
      this.mundo ? semCair(() => this.mundo!.comando(node, cmd), cmd) : cmd,
      this.nodeCwd(doc, node), 100, 30,
      { title: node.title || "", restart, extraEnv: this.usage ? this.usage.envFor(node.account, node.kind || "") : null });
    if (node.roleId && node.kind !== "claude" && this.isAgentKind(node.kind)) void this.roleBootstrap(node.id);
  }

  dismiss(doc: Doc, me: Node, name: string): string {
    const target = this.resolve(doc, me, name);
    const tid = target.id;
    this.store.mutate(doc.id, (d) => {
      d.nodes = d.nodes.filter((n: Node) => n.id !== tid);
      d.connections = d.connections.filter((c: Node) => c.a !== tid && c.b !== tid);
      for (const b of d.nodes) if (b.type === "band") b.members = (b.members || []).filter((m: string) => m !== tid);
    });
    this.terminals.remove(tid);
    return `"${target.title}" dispensado: processo encerrado e terminal removido do canvas.`;
  }

  connect(doc: Doc, me: Node, a: string, b: string): string {
    const na = this.resolve(doc, me, a, ["terminal", "note", "band"], true);
    const nb = this.resolve(doc, me, b, ["terminal", "note", "band"], true);
    if (na.id === nb.id) throw new BadRequest("Não dá para conectar um nó a ele mesmo.");
    if ((doc.connections || []).some((c: Node) => (c.a === na.id && c.b === nb.id) || (c.a === nb.id && c.b === na.id))) {
      return "Já estavam conectados.";
    }
    this.store.mutate(doc.id, (d) => { d.connections.push({ id: newId(), a: na.id, b: nb.id }); });
    return `Conectado: "${na.title}" ↔ "${nb.title}".`;
  }

  // -- bandas --------------------------------------------------------------
  bandCreate(doc: Doc, me: Node, name: string, agents: string[], withoutMe: boolean, color: string | null = null): string {
    let members = agents.length ? agents.map((a) => this.resolve(doc, me, a).id) : this.reach(doc, me).agents.map((n) => n.id);
    if (!withoutMe) members = [me.id, ...members];
    const inBand = new Set<string>();
    for (const b of doc.nodes || []) if (b.type === "band") for (const m of b.members || []) inBand.add(m);
    members = members.filter((m, i) => !members.slice(0, i).includes(m) && !inBand.has(m));
    if (members.length < 2) throw new BadRequest("Uma banda precisa de pelo menos dois agentes que ainda não estejam em outra banda.");
    const bid = newId();
    this.store.mutate(doc.id, (d) => {
      d.nodes.push({ id: bid, type: "band", title: clip(name, 60) || "Grupo", members, color: color || "#7A5C86",
        x: 0, y: 0, w: 100, h: 100, z: 0 });
      const ms = new Set(members);
      d.connections = d.connections.filter((c: Node) => !(ms.has(c.a) && ms.has(c.b)));
    });
    return `Banda "${name}" criada com ${members.length} agentes.`;
  }

  bandChange(doc: Doc, me: Node, band: string, op: string, agent: string | null = null): string {
    const b = this.resolve(doc, me, band, ["band"]);
    if (op === "dissolve") {
      this.store.mutate(doc.id, (d) => { d.nodes = d.nodes.filter((n: Node) => n.id !== b.id); });
      return `Banda "${b.title}" dissolvida; os membros continuam no canvas.`;
    }
    const a = this.resolve(doc, me, agent || "", ["terminal"], true);
    this.store.mutate(doc.id, (d) => {
      const bn = d.nodes.find((n: Node) => n.id === b.id);
      let ms: string[] = [...(bn.members || [])];
      if (op === "add" && !ms.includes(a.id)) ms.push(a.id);
      if (op === "remove") ms = ms.filter((m) => m !== a.id);
      if (ms.length < 2) d.nodes = d.nodes.filter((n: Node) => n.id !== b.id);
      else bn.members = ms;
    });
    return "Banda atualizada.";
  }

  // -- partituras ----------------------------------------------------------
  partituraCapture(doc: Doc, nodeIds: Set<string>, name: string): Item {
    const nodes: Node[] = (doc.nodes || []).filter((n: Node) => nodeIds.has(n.id)).map((n: Node) => deepCopy(n));
    for (const n of nodes) if (n.type === "band") n.members = (n.members || []).filter((m: string) => nodeIds.has(m));
    const conns = (doc.connections || []).filter((c: Node) => nodeIds.has(c.a) && nodeIds.has(c.b)).map((c: Node) => deepCopy(c));
    if (!nodes.length) throw new BadRequest("Nada para salvar.");
    const solid = nodes.filter((n) => n.type !== "band");
    if (!solid.length) throw new BadRequest("min() arg is an empty sequence");
    const minx = Math.min(...solid.map((n) => n.x));
    const miny = Math.min(...solid.map((n) => n.y));
    for (const n of nodes) { n.x -= minx; n.y -= miny; delete n.resumeCommand; }
    return this.items.put("partitura", { name: clip(name, 80), nodes, connections: conns });
  }

  partituraInsert(wid: string, pid: string, at: [number, number] | null = null, connectTo: string | null = null,
                  floor: Node | null = null): Node[] {
    const part = this.items.get("partitura", pid);
    const created: Node[] = [];
    const newDoc = this.store.mutate(wid, (d) => {
      const mapping = new Map<string, string>((part.nodes || []).map((n: Node) => [n.id, newId()]));
      let ox: number, oy: number;
      if (at == null) {
        const solid = d.nodes.filter((n: Node) => n.type !== "band");
        ox = Math.max(0, ...solid.map((n: Node) => n.x + n.w)) + 160;
        oy = Math.min(0, ...solid.map((n: Node) => n.y));
      } else {
        [ox, oy] = at;
      }
      let z = maxZ(d.nodes);
      const taken = new Set<unknown>(d.nodes.map((n: Node) => n.title));
      for (const n of part.nodes || []) {
        const c = deepCopy(n);
        c.id = mapping.get(n.id);
        c.x += ox;
        c.y += oy;
        c.z = z;
        z += 1;
        c.floor = floor ? floor.id : (c.floor || "ground");
        if (floor && c.type === "terminal") c.cwd = floor.path || c.cwd;
        if (c.type === "band") c.members = (c.members || []).filter((m: string) => mapping.has(m)).map((m: string) => mapping.get(m));
        if (c.title && taken.has(c.title) && c.type !== "band") {
          const base = c.title;
          let i = 2;
          while (taken.has(`${base} (${i})`)) i += 1;
          c.title = `${base} (${i})`;
        }
        taken.add(c.title);
        d.nodes.push(c);
        created.push(c);
      }
      for (const cn of part.connections || []) {
        if (mapping.has(cn.a) && mapping.has(cn.b)) d.connections.push({ id: newId(), a: mapping.get(cn.a), b: mapping.get(cn.b) });
      }
      if (connectTo) {
        const managers = created.filter((c) => c.type === "terminal" && c.isManager);
        for (const c of managers.length ? managers : created.filter((x) => x.type === "terminal")) {
          d.connections.push({ id: newId(), a: connectTo, b: c.id });
        }
      }
    });
    for (const c of created) {
      if (c.type !== "terminal") continue;
      try {
        this.startNode(newDoc, newDoc.nodes.find((n: Node) => n.id === c.id));
      } catch (e) {
        console.warn(`[yggdrasil] Partitura: terminal ${c.title} não iniciou: ${(e as Error).message}`);
      }
    }
    return created;
  }

  // -- papéis --------------------------------------------------------------
  rolesVisible(wid: string | null): Item[] {
    return this.items.list("role").filter((r) => !r.workspaceId || r.workspaceId === wid);
  }

  roleAssign(doc: Doc, nodeId: string, roleId: string | null): void {
    this.store.mutate(doc.id, (d) => {
      const n = d.nodes.find((x: Node) => x.id === nodeId);
      if (!n) throw new NotFound("Terminal não encontrado.");
      n.roleId = roleId;
    });
    const s = this.terminals.get(nodeId);
    if (s && s.status === "running") {
      const found = this.store.findTerminal(nodeId);
      if (found) this.startNode(found[0], found[1], null, true);
    }
  }
}

// ---------------------------------------------------------------------------
// Rotinas
// ---------------------------------------------------------------------------
export const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

export function parseInterval(s: string): number {
  s = s.trim().toLowerCase();
  if (/^\d+$/.test(s)) return parseInt(s, 10) * 60;
  let total = 0;
  const units: Record<string, number> = { h: 3600, m: 60, s: 1 };
  for (const m of s.matchAll(/(\d+)\s*([hms])/g)) total += parseInt(m[1], 10) * units[m[2]];
  if (total <= 0) throw new BadRequest(`Intervalo inválido: ${s}`);
  return Math.max(30, total);
}

/** Converte "AAAA-MM-DD HH:MM" (strptime "%Y-%m-%d %H:%M") em data local. */
export function parseOnce(s: unknown): Date {
  const str = String(s);
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2}) (\d{1,2}):(\d{1,2})$/.exec(str);
  const d = m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) : null;
  if (!m || !d || d.getMonth() !== +m[2] - 1 || d.getDate() !== +m[3] || +m[4] > 23 || +m[5] > 59) {
    throw new BadRequest(`time data '${str}' does not match format '%Y-%m-%d %H:%M'`);
  }
  return d;
}

/** weekday(): segunda = 0. */
function weekday(d: Date): number { return (d.getDay() + 6) % 7; }

export function nextFire(r: Item, after: Date): Date | null {
  const sch = r.schedule || {};
  const t = sch.type;
  if (t === "every") {
    const base = r.lastFiredAt ? parseLocalIso(r.lastFiredAt) : after;
    const nxt = new Date(base.getTime() + (parseInt(sch.seconds, 10) || 3600) * 1000);
    return nxt > after ? nxt : new Date(after.getTime() + 1000);
  }
  if (t === "daily" || t === "weekly") {
    const [hh, mm] = String(sch.time || "09:00").split(":").map((x) => parseInt(x, 10));
    const days: number[] = sch.days && sch.days.length ? sch.days : [0, 1, 2, 3, 4, 5, 6];
    for (let i = 0; i < 8; i++) {
      const cand = new Date(after.getFullYear(), after.getMonth(), after.getDate() + i, hh, mm);
      if (cand > after && (t === "daily" || days.includes(weekday(cand)))) return cand;
    }
    return null;
  }
  if (t === "once") {
    const at = parseOnce(sch.at);
    return !truthy(r.fired) ? at : null;
  }
  return null;
}

/** Rotina ativa? Igual a `r.get("enabled", True)`: só ausência conta como ativa. */
export function routineEnabled(r: Item): boolean {
  return !("enabled" in r) || truthy(r.enabled);
}

export interface RoutineFireResult { status: string; detail: string }

/** Executa o script de pré-execução (PowerShell) e devolve [código, stdout, stderr]. */
function runPreRun(script: string, cwd: string | null, env: Record<string, string>): Promise<[number | null, string, string]> {
  return new Promise((resolve, reject) => {
    const ps = which("powershell") || "powershell.exe";
    const child = spawn(ps, ["-NoLogo", "-NoProfile", "-Command", script], {
      cwd: cwd && isDir(cwd) ? cwd : undefined, env, windowsHide: true,
    });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    const timer = setTimeout(() => { child.kill(); reject(new Error("pré-execução excedeu 300 s")); }, 300_000);
    child.stdout.on("data", (c: Buffer) => out.push(c));
    child.stderr.on("data", (c: Buffer) => err.push(c));
    child.on("error", (e) => { clearTimeout(timer); reject(e); });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve([code, Buffer.concat(out).toString("utf-8"), Buffer.concat(err).toString("utf-8")]);
    });
  });
}

export class RoutineScheduler {
  static TICK_MS = 10_000;
  private timer: NodeJS.Timeout | null = null;
  private ticking = false;
  /** Chamado a cada tick antes das rotinas (backup automático). */
  onTick: (() => unknown) | null = null;

  constructor(public items: ItemStore, public hub: AgentHub, public events: EventBus, public activity: ActivityLog | null = null) {}

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => { void this.run(); }, RoutineScheduler.TICK_MS);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private async run(): Promise<void> {
    if (this.ticking) return;
    this.ticking = true;
    try { await this.tick(new Date()); } catch (e) { console.error("[yggdrasil] Falha no agendador de rotinas", e); }
    finally { this.ticking = false; }
  }

  refreshNext(r: Item, at: Date | null = null): Item {
    const t = at || new Date();
    let nxt = routineEnabled(r) ? nextFire(r, t) : null;
    if (r.until && nxt) {
      const u = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(r.until));
      if (!u) throw new BadRequest(`time data '${r.until}' does not match format '%Y-%m-%d'`);
      const nd = new Date(nxt.getFullYear(), nxt.getMonth(), nxt.getDate());
      if (nd > new Date(+u[1], +u[2] - 1, +u[3])) nxt = null;
    }
    if (truthy(r.count) && (parseInt(r.fired, 10) || 0) >= parseInt(r.count, 10)) nxt = null;
    r.nextFireAt = nxt ? localIso(nxt, "minutes") : null;
    return r;
  }

  async tick(at: Date): Promise<void> {
    try { if (this.onTick) await this.onTick(); } catch (e) { console.error("[yggdrasil] Backup automático do Yggdrasil falhou", e); }
    for (const r of this.items.list("routine")) {
      // Rotinas desativadas (ex.: importadas de outra instalação, "enabled": false) nunca disparam.
      if (!routineEnabled(r) || !r.nextFireAt) continue;
      let when: Date;
      try { when = parseLocalIso(r.nextFireAt); } catch { continue; }
      if (when <= at) await this.fire(r.id, true);
    }
  }

  async fire(rid: string, scheduled = false): Promise<RoutineFireResult> {
    let r = this.items.get("routine", rid);
    if (scheduled && !routineEnabled(r)) return { status: "skipped", detail: "rotina desativada" };
    let status = "ok";
    let detail = "";
    let found: [Doc, Node] | null = null;
    try {
      let command: string = r.command || "";
      const target = r.target || { kind: "self" };
      const tid: string | null = target.kind !== "reminder" ? (target.terminalId || null) : null;
      if (tid) {
        found = this.hub.store.findTerminal(tid);
        if (!found) throw new Error("O terminal de destino não existe mais.");
      }
      if (r.preRun) {
        const cwd = found ? (found[1].cwd || found[0].workingDirectory) : null;
        const env: Record<string, string> = {};
        for (const [k, v] of Object.entries(process.env)) if (v !== undefined) env[k] = v;
        Object.assign(env, {
          YGG_ROUTINE_NAME: r.name || "",
          YGG_TERMINAL_NAME: found ? (found[1].title || "") : "",
          YGG_WORKSPACE_NAME: found ? (found[0].name || "") : "",
          YGG_WORKSPACE_DIR: found ? (found[0].workingDirectory || "") : "",
        });
        const [code, stdout, stderr] = await runPreRun(String(r.preRun), cwd, env);
        if (code !== 0) throw new Error(`pré-execução saiu com código ${code}: ${(stderr || stdout).slice(-300)}`);
        command = command.split("{{output}}").join(stdout.trim());
      }
      if (target.kind === "reminder") {
        this.events.emit("toast", { text: `Lembrete: ${command}`, level: "info", reminder: true, workspace: r.workspaceId ?? null });
      } else {
        const s = tid ? this.hub.terminals.get(tid) : undefined;
        if (!s || s.status !== "running") { status = "skipped"; detail = "terminal parado"; }
        else if (("skipIfBusy" in r ? truthy(r.skipIfBusy) : true) && (s.turnBusy || s.info().busy)) {
          status = "skipped"; detail = "terminal ocupado";
        } else {
          this.hub.deliver(tid!, command.split("\\n").join("\n"));
          if ("notify" in r ? truthy(r.notify) : true) {
            this.events.emit("toast", { text: `Rotina "${r.name}" disparada em ${found![1].title}`, level: "info", workspace: r.workspaceId ?? null });
          }
        }
      }
    } catch (e) {
      status = "error";
      detail = (e as Error).message || String(e);
    }
    r = this.items.get("routine", rid); // relê: pode ter mudado durante a pré-execução
    if (status === "ok" || scheduled) {
      if (status === "ok") r.fired = (parseInt(r.fired, 10) || 0) + 1;
      r.lastFiredAt = localIso(new Date(), "seconds");
    }
    const history = Array.isArray(r.history) ? r.history : [];
    history.unshift({ at: nowIso(), status, detail, manual: !scheduled });
    r.history = history.slice(0, 50);
    if (r.schedule?.type === "once" && scheduled) r.enabled = false;
    this.refreshNext(r);
    this.items.put("routine", r);
    this.events.emit("routines", { workspace: r.workspaceId ?? null });
    this.activity?.record("yggdrasil", "routine_fire", status === "ok" ? "ok" : status, {
      message: `Rotina "${r.name}": ${status}${detail ? " — " + detail : ""}`,
    });
    return { status, detail };
  }
}

function pyIntStrict(v: unknown): number {
  if (typeof v === "number" && Number.isFinite(v)) return Math.trunc(v);
  if (typeof v === "boolean") return v ? 1 : 0;
  const s = String(v);
  if (!/^\s*[+-]?\d+\s*$/.test(s)) throw new BadRequest(`invalid literal for int() with base 10: '${s}'`);
  return parseInt(s, 10);
}

function sameJson(a: unknown, b: unknown): boolean {
  const norm = (x: unknown): unknown => {
    if (Array.isArray(x)) return x.map(norm);
    if (x && typeof x === "object") return Object.fromEntries(Object.keys(x as object).sort().map((k) => [k, norm((x as any)[k])]));
    return x;
  };
  return JSON.stringify(norm(a)) === JSON.stringify(norm(b));
}

/** Valida e normaliza uma rotina vinda da interface ou da CLI. */
export function buildRoutine(data: Item, existing: Item | null = null): Item {
  const r: Item = deepCopy(existing || {});
  for (const k of ["name", "command", "workspaceId", "preRun", "until"]) {
    if (k in data && data[k] != null) r[k] = typeof data[k] === "string" ? data[k] : String(data[k]);
  }
  for (const k of ["enabled", "skipIfBusy", "notify"]) if (k in data && data[k] != null) r[k] = truthy(data[k]);
  if ("count" in data) r.count = truthy(data.count) ? pyIntStrict(data.count) : null;
  if ("target" in data && truthy(data.target)) {
    r.target = { kind: data.target.kind ?? "terminal", terminalId: data.target.terminalId ?? null };
  }
  if ("schedule" in data && truthy(data.schedule)) {
    let sch: Item = { ...data.schedule };
    const t = sch.type;
    if (t === "every") {
      const spec = truthy(sch.every) ? sch.every : (truthy(sch.seconds) ? `${sch.seconds}s` : "60");
      sch = { type: "every", seconds: parseInterval(String(spec)) };
    } else if (t === "daily" || t === "weekly") {
      if (!/^\d{1,2}:\d{2}$/.test(String(sch.time ?? ""))) throw new BadRequest("Horário inválido (use HH:MM).");
      const days: number[] = (Array.isArray(sch.days) ? sch.days : []).map((d: unknown) => {
        if (typeof d === "string") {
          const i = DAYS.indexOf(d);
          if (i < 0) throw new BadRequest(`'${d}' is not in list`);
          return i;
        }
        return pyIntStrict(d);
      });
      if (t === "weekly" && !days.length) throw new BadRequest("Escolha pelo menos um dia da semana.");
      sch = { type: t, time: sch.time, days: t === "weekly" ? [...new Set(days)].sort((a, b) => a - b) : [] };
    } else if (t === "once") {
      parseOnce(sch.at);
      sch = { type: "once", at: sch.at };
    } else {
      throw new BadRequest("Agenda inválida.");
    }
    if (existing && !sameJson(existing.schedule, sch)) { r.fired = 0; r.lastFiredAt = null; }
    r.schedule = sch;
  }
  if (!truthy(r.name) || !truthy(r.command) || !truthy(r.schedule)) throw new BadRequest("Uma rotina precisa de nome, comando e agenda.");
  if (!("enabled" in r)) r.enabled = true;
  if (!("skipIfBusy" in r)) r.skipIfBusy = true;
  if (!("notify" in r)) r.notify = true;
  if (!("target" in r)) r.target = { kind: "reminder" };
  return r;
}

