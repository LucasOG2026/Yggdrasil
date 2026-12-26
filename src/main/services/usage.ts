/**
 * Yggdrasil: uso dos agentes de IA e contas por CLI.
 *
 * - Claude Code: soma os tokens registrados nos transcripts (~/.claude/projects/<proj>/*.jsonl, e em cada conta
 *   extra), em janelas de 5 h, hoje e 7 dias, por modelo.
 * - Codex: lê o último `rate_limits` gravado nas sessões (~/.codex/sessions), com o percentual usado e quando renova.
 * - Contas: cada conta extra é uma pasta de configuração própria (CLAUDE_CONFIG_DIR / CODEX_HOME). Um terminal com
 *   conta roda com essa variável; o login é feito uma vez dentro do próprio terminal.
 *
 * As pastas das contas ficam em <dados>/accounts, uma por conta.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { BadRequest } from "../core/errors";
import { checkId, nowIso } from "../core/ids";
import { DATA_DIR } from "../core/paths";
import { which } from "./workspaces";
import type { Item, ItemStore } from "./items";

export const ENV_FOR: Record<string, string> = { claude: "CLAUDE_CONFIG_DIR", codex: "CODEX_HOME" };

export function defaultAccountsRoot(): string {
  return path.join(DATA_DIR, "accounts");
}

function localIsoMinutes(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

function isFile(p: string): boolean {
  try { return fs.statSync(p).isFile(); } catch { return false; }
}
function isDir(p: string): boolean {
  try { return fs.statSync(p).isDirectory(); } catch { return false; }
}

function intOr0(v: unknown): number {
  const n = Math.trunc(Number(v));
  return Number.isFinite(n) ? n : 0;
}

/** Timestamp (s) de uma data ISO; null se inválida. */
function ts(s: unknown): number | null {
  if (typeof s !== "string" || !s) return null;
  const t = Date.parse(s);
  return Number.isNaN(t) ? null : t / 1000;
}

/**
 * Percentual do plano do Claude, perguntado ao próprio Claude Code (o mesmo dado do `/usage`).
 * Roda `claude -p` em modo de controle (stream-json) e envia `get_usage`; não manda prompt ao modelo.
 */
export function claudePlanUsage(envExtra: Record<string, string> | null = null, timeoutS = 30, home = os.homedir()): Promise<Item> {
  const exe = which("claude");
  if (!exe) return Promise.resolve({ available: false, error: "Claude Code não encontrado no PATH." });
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined) env[k] = v;
  Object.assign(env, envExtra || {});
  const args = ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--no-session-persistence"];
  const req = { type: "control_request", request_id: "ygg-usage", request: { subtype: "get_usage", skip_behaviors: true } };
  return new Promise((resolve) => {
    let child: ReturnType<typeof spawn>;
    try {
      // .cmd/.bat só rodam via shell no Node 22.
      const viaShell = /\.(cmd|bat)$/i.test(exe);
      child = viaShell
        ? spawn(`"${exe}"`, args, { env, cwd: home, windowsHide: true, shell: true, stdio: ["pipe", "pipe", "ignore"] })
        : spawn(exe, args, { env, cwd: home, windowsHide: true, stdio: ["pipe", "pipe", "ignore"] });
    } catch (e) {
      resolve({ available: false, error: (e as Error).message });
      return;
    }
    let msg: any = null;
    let buf = "";
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { child.kill(); } catch { /* já saiu */ }
      resolve(parsePlan(msg));
    };
    const timer = setTimeout(finish, timeoutS * 1000);
    child.on("error", (e) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ available: false, error: e.message });
    });
    child.on("close", finish);
    child.stdout!.on("data", (c: Buffer) => {
      buf += c.toString("utf-8");
      let i: number;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 1);
        try {
          const m = JSON.parse(line);
          if (m?.type === "control_response" && m?.response?.request_id === "ygg-usage") { msg = m; finish(); return; }
        } catch { /* linha que não é JSON */ }
      }
    });
    try { child.stdin!.write(JSON.stringify(req) + "\n"); } catch { /* processo já saiu */ }
  });
}

function parsePlan(msg: any): Item {
  if (!msg) return { available: false, error: "O Claude Code não respondeu à consulta de uso (versão antiga ou sem login?)." };
  const resp = msg.response || {};
  if (resp.error) return { available: false, error: String(resp.error).slice(0, 300) };
  const data = resp.response || {};
  const rl = data.rate_limits || {};
  const pct = (v: unknown) => {
    const f = Number(v);
    return v == null || v === "" || Number.isNaN(f) ? null : Math.round(f * 10) / 10;
  };
  const windows: Item[] = [];
  for (const [key, label, secs] of [["five_hour", "Sessão (5 h)", 18000], ["seven_day", "Semana", 604800]] as const) {
    const w = rl[key];
    if (w && typeof w === "object" && w.utilization != null) {
      windows.push({ id: key, label, usedPercent: pct(w.utilization), resetsAt: w.resets_at ?? null, durationSeconds: secs });
    }
  }
  const models: Item[] = [];
  for (const m of rl.model_scoped || []) {
    if (m && typeof m === "object" && m.utilization != null) {
      models.push({ label: m.display_name || "modelo", usedPercent: pct(m.utilization), resetsAt: m.resets_at ?? null });
    }
  }
  const available = "rate_limits_available" in data ? !!data.rate_limits_available : windows.length > 0;
  return { available, plan: data.subscription_type ?? null, windows, models, at: nowIso() };
}

type Row = [number, string, number, number, number, number];

export interface UsageOptions { home?: string; accountsRoot?: string; planProbe?: typeof claudePlanUsage }

export class UsageService {
  home: string;
  accountsRoot: string;
  private planProbe: typeof claudePlanUsage;
  private fileCache = new Map<string, [number, number, Row[]]>();
  private snap: Item | null = null;
  private snapAt = 0;
  private planCache = new Map<string, [number, Item]>();

  constructor(public items: ItemStore, opts: UsageOptions = {}) {
    this.home = opts.home ?? os.homedir();
    this.accountsRoot = opts.accountsRoot ?? defaultAccountsRoot();
    this.planProbe = opts.planProbe ?? claudePlanUsage;
  }

  // -- contas ------------------------------------------------------------
  accounts(): Item[] {
    const out: Item[] = ["claude", "codex"].map((cli) => ({
      id: `default-${cli}`, cli, name: "Padrão", dir: path.join(this.home, cli === "claude" ? ".claude" : ".codex"), default: true,
    }));
    const extra = this.items.list("account").sort((a, b) => {
      const x = [String(a.cli ?? ""), String(a.name ?? "").toLowerCase()];
      const y = [String(b.cli ?? ""), String(b.name ?? "").toLowerCase()];
      return x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : x[1] < y[1] ? -1 : x[1] > y[1] ? 1 : 0;
    });
    for (const a of extra) { a.loggedIn = this.loggedIn(a); out.push(a); }
    return out;
  }

  private loggedIn(a: Item): boolean {
    const d = String(a.dir || "");
    if (a.cli === "claude") return isFile(path.join(d, ".credentials.json")) || isFile(path.join(d, ".claude.json"));
    return isFile(path.join(d, "auth.json"));
  }

  addAccount(cli: string, name: string): Item {
    if (!(cli in ENV_FOR)) throw new BadRequest("CLI inválida (claude ou codex).");
    name = Array.from(name.trim()).slice(0, 40).join("");
    if (!name) throw new BadRequest("Dê um nome à conta (ex.: Trabalho).");
    if (this.items.list("account").some((a) => a.cli === cli && String(a.name ?? "").toLowerCase() === name.toLowerCase())) {
      throw new BadRequest("Já existe uma conta com esse nome.");
    }
    const slug = name.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "") || "conta";
    const d = path.join(this.accountsRoot, cli, slug);
    fs.mkdirSync(d, { recursive: true });
    return this.items.put("account", { cli, name, dir: d, createdAt: nowIso() });
  }

  removeAccount(aid: string): void {
    this.items.delete("account", aid); // a pasta (com o login) fica; dá para recriar a conta com o mesmo nome
  }

  envFor(accountId: string | null | undefined, kind: string): Record<string, string> {
    if (!accountId || accountId.startsWith("default-")) return {};
    let a: Item;
    try { a = this.items.get("account", checkId(accountId)); } catch { return {}; }
    const want = ({ claude: "claude", codex: "codex" } as Record<string, string>)[kind];
    if (a.cli !== want) return {};
    return { [ENV_FOR[a.cli]]: a.dir };
  }

  // -- percentual do plano -------------------------------------------------
  /** Percentual do plano de cada conta do Claude Code, com cache de 5 minutos. */
  async plan(force = false): Promise<{ items: Item[] }> {
    const out: Item[] = [];
    for (const a of this.accounts()) {
      if (a.cli !== "claude" || (!a.default && !a.loggedIn)) continue;
      const cached = this.planCache.get(a.id);
      let info: Item;
      if (cached && !force && Date.now() / 1000 - cached[0] < 300) info = cached[1];
      else {
        const env = a.default ? {} : { [ENV_FOR.claude]: a.dir };
        info = await this.planProbe(env, 30, this.home);
        this.planCache.set(a.id, [Date.now() / 1000, info]);
      }
      out.push({ account: a.name, id: a.id, ...info });
    }
    return { items: out };
  }

  // -- consumo -------------------------------------------------------------
  private claudeEntries(root: string, since: number): Row[] {
    const entries: Row[] = [];
    const proj = path.join(root, "projects");
    if (!isDir(proj)) return entries;
    let dirs: fs.Dirent[] = [];
    try { dirs = fs.readdirSync(proj, { withFileTypes: true }); } catch { return entries; }
    for (const sub of dirs) {
      if (!sub.isDirectory()) continue;
      let files: string[] = [];
      try { files = fs.readdirSync(path.join(proj, sub.name)).filter((f) => f.toLowerCase().endsWith(".jsonl")); } catch { continue; }
      for (const name of files) {
        const f = path.join(proj, sub.name, name);
        let st: fs.Stats;
        try { st = fs.statSync(f); } catch { continue; }
        if (!st.isFile() || st.mtimeMs / 1000 < since) continue;
        const cached = this.fileCache.get(f);
        if (cached && cached[0] === st.mtimeMs && cached[1] === st.size) { for (const r of cached[2]) entries.push(r); continue; }
        const rows: Row[] = [];
        const seen = new Set<unknown>();
        let text: string;
        try { text = fs.readFileSync(f, "utf-8"); } catch { continue; }
        for (const line of text.split(/\r?\n/)) {
          if (!line.includes('"usage"')) continue;
          let e: any;
          try { e = JSON.parse(line); } catch { continue; }
          const msg = e?.message || {};
          const u = msg.usage;
          const t = ts(e?.timestamp ?? "");
          if (!u || t == null) continue;
          const mid = msg.id || e.requestId || null;
          if (seen.has(mid)) continue;
          seen.add(mid);
          rows.push([t, msg.model || "?", intOr0(u.input_tokens), intOr0(u.output_tokens),
            intOr0(u.cache_creation_input_tokens), intOr0(u.cache_read_input_tokens)]);
        }
        this.fileCache.set(f, [st.mtimeMs, st.size, rows]);
        for (const r of rows) entries.push(r);
      }
    }
    return entries;
  }

  static sum(rows: Row[], since: number): Item {
    const agg: Item = { messages: 0, input: 0, output: 0, cacheWrite: 0, cacheRead: 0, models: {} as Record<string, Item> };
    for (const [t, model, i, o, cw, cr] of rows) {
      if (t < since) continue;
      agg.messages += 1;
      agg.input += i;
      agg.output += o;
      agg.cacheWrite += cw;
      agg.cacheRead += cr;
      if (model.startsWith("<")) continue; // mensagens sintéticas do próprio CLI (sem custo)
      const m = (agg.models[model] ||= { messages: 0, tokens: 0 });
      m.messages += 1;
      m.tokens += i + o + cw;
    }
    agg.total = agg.input + agg.output + agg.cacheWrite;
    return agg;
  }

  private static find(obj: any, key: string): any {
    if (obj && typeof obj === "object" && !Array.isArray(obj)) {
      if (key in obj) return obj[key];
      for (const v of Object.values(obj)) { const r = UsageService.find(v, key); if (r) return r; }
    } else if (Array.isArray(obj)) {
      for (const v of obj) { const r = UsageService.find(v, key); if (r) return r; }
    }
    return null;
  }

  private codexLimits(root: string): Item | null {
    const sess = path.join(root, "sessions");
    if (!isDir(sess)) return null;
    const all: { f: string; m: number }[] = [];
    const walk = (d: string) => {
      let ents: fs.Dirent[] = [];
      try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
      for (const e of ents) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) walk(p);
        else if (e.name.toLowerCase().endsWith(".jsonl")) { try { all.push({ f: p, m: fs.statSync(p).mtimeMs }); } catch { /* sumiu */ } }
      }
    };
    walk(sess);
    all.sort((a, b) => b.m - a.m);
    for (const { f, m } of all.slice(0, 6)) {
      let lines: string[];
      try { lines = fs.readFileSync(f, "utf-8").split(/\r?\n/); } catch { continue; }
      for (let k = lines.length - 1; k >= 0; k--) {
        const line = lines[k];
        if (!line.includes('"rate_limits"')) continue;
        let obj: any;
        try { obj = JSON.parse(line); } catch { continue; }
        const rl = UsageService.find(obj, "rate_limits");
        if (!rl) continue;
        const out: Item = { at: localIsoMinutes(new Date(m)), windows: [] };
        for (const [key, label] of [["primary", "principal"], ["secondary", "secundária"]]) {
          const w = rl[key];
          if (!w) continue;
          const reset = w.resets_at;
          out.windows.push({ name: label, usedPercent: w.used_percent ?? null, windowMinutes: intOr0(w.window_minutes),
            resetsAt: reset ? localIsoMinutes(new Date(Number(reset) * 1000)) : null });
        }
        const cr = rl.credits || {};
        out.credits = { has: cr.has_credits ?? null, unlimited: cr.unlimited ?? null, balance: cr.balance ?? null };
        return out;
      }
    }
    return null;
  }

  snapshot(force = false): Item {
    if (this.snap && !force && Date.now() / 1000 - this.snapAt < 60) return this.snap;
    const now = Date.now() / 1000;
    const midnight = new Date();
    midnight.setHours(0, 0, 0, 0);
    const today = midnight.getTime() / 1000;
    const week = now - 7 * 86400;
    const out: Item = { at: nowIso(), claude: [], codex: [] };
    for (const a of this.accounts()) {
      if (a.cli === "claude") {
        const rows = this.claudeEntries(String(a.dir), week - 3600);
        const last = rows.length ? rows.reduce((mx, r) => (r[0] > mx ? r[0] : mx), -Infinity) : null;
        out.claude.push({ account: a.name, id: a.id, loggedIn: a.loggedIn ?? true,
          window5h: UsageService.sum(rows, now - 5 * 3600), today: UsageService.sum(rows, today), week: UsageService.sum(rows, week),
          lastAt: last != null ? localIsoMinutes(new Date(last * 1000)) : null });
      } else {
        out.codex.push({ account: a.name, id: a.id, loggedIn: a.loggedIn ?? true, limits: this.codexLimits(String(a.dir)) });
      }
    }
    this.snap = out;
    this.snapAt = now;
    return out;
  }
}
