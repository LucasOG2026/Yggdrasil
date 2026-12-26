/**
 * Yggdrasil: portais — um navegador de verdade dentro do canvas.
 *
 * Um Edge/Chrome sem janela (headless) é controlado pelo Chrome DevTools Protocol (CDP). Cada portal é uma aba;
 * a imagem chega ao nó por screencast (JPEG) e mouse/teclado voltam como eventos de entrada reais. Os agentes
 * pilotam o portal pela CLI (`ygg portal snapshot|click|fill|type|press|screenshot|navigate ...`) via
 * AgentHub.portals.agent(...).
 *
 * Não há thread/loop próprio (tudo roda no loop do Node); a API pública é
 * assíncrona (Promises). O perfil do navegador fica em <DATA_DIR>/portals/profile (YGG_PORTAL_PROFILE muda),
 * separado do perfil do navegador da pessoa.
 */
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { WebSocket } from "ws";
import type { ActivityLog } from "../core/activity";
import { BadRequest, Conflict, NotFound, TooMany } from "../core/errors";
import type { EventBus } from "../core/events";
import { checkId } from "../core/ids";
import { YGG_DIR, DATA_DIR, PORT } from "../core/paths";
import { which } from "./workspaces";

export const PROFILE_DIR = process.env.YGG_PORTAL_PROFILE || path.join(DATA_DIR, "portals", "profile");
export const SHOTS_DIR = path.join(YGG_DIR, "portal-shots");

export const BROWSERS = [
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
];

export const SNAPSHOT_JS = String.raw`(() => {
  const vis = (e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e);
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
  document.querySelectorAll('[data-yg-ref]').forEach((e) => e.removeAttribute('data-yg-ref'));
  const sel = 'h1,h2,h3,a[href],button,input:not([type=hidden]),textarea,select,[role=button],[role=link],[role=tab],[role=menuitem],[role=checkbox],[role=switch],[role=option],[contenteditable=true],summary';
  const lines = [` + "`# ${document.title}`" + String.raw`, location.href, ''];
  let i = 0;
  for (const e of document.querySelectorAll(sel)) {
    if (!vis(e)) continue;
    const tag = e.tagName.toLowerCase();
    const name = (e.getAttribute('aria-label') || e.innerText || e.value || e.placeholder || e.title || e.alt || e.name || '')
      .toString().trim().replace(/\s+/g, ' ').slice(0, 90);
    if (/^h[123]$/.test(tag)) { if (name) lines.push(` + "`${tag}: ${name}`" + String.raw`); continue; }
    const ref = 'e' + (++i);
    e.setAttribute('data-yg-ref', ref);
    const role = e.getAttribute('role') || (tag === 'a' ? 'link' : tag === 'input' ? ` + "`input[${e.type}]`" + String.raw` : tag);
    let extra = '';
    if ((tag === 'input' || tag === 'textarea' || tag === 'select') && e.type !== 'button' && e.type !== 'submit') extra = ` + "` = \"${String(e.value ?? '').slice(0, 60)}\"`" + String.raw`;
    if (e.type === 'checkbox' || e.type === 'radio') extra = e.checked ? ' (marcado)' : ' (desmarcado)';
    if (e.disabled) extra += ' (desabilitado)';
    lines.push(` + "`[${ref}] ${role} \"${name}\"${extra}`" + String.raw`);
    if (i >= 500) { lines.push('… (lista truncada)'); break; }
  }
  return lines.join('\n');
})()`;

const KEYS: Record<string, [string, string, number, string]> = {
  enter: ["Enter", "Enter", 13, "\r"], tab: ["Tab", "Tab", 9, ""], escape: ["Escape", "Escape", 27, ""],
  esc: ["Escape", "Escape", 27, ""], backspace: ["Backspace", "Backspace", 8, ""], delete: ["Delete", "Delete", 46, ""],
  arrowup: ["ArrowUp", "ArrowUp", 38, ""], arrowdown: ["ArrowDown", "ArrowDown", 40, ""],
  arrowleft: ["ArrowLeft", "ArrowLeft", 37, ""], arrowright: ["ArrowRight", "ArrowRight", 39, ""],
  home: ["Home", "Home", 36, ""], end: ["End", "End", 35, ""], pageup: ["PageUp", "PageUp", 33, ""],
  pagedown: ["PageDown", "PageDown", 34, ""], space: [" ", "Space", 32, " "],
};

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function withTimeout<T>(p: Promise<T>, ms: number, msg: string): Promise<T> {
  let t: NodeJS.Timeout;
  return Promise.race([p, new Promise<T>((_, rej) => { t = setTimeout(() => rej(new Conflict(msg)), ms); })])
    .finally(() => clearTimeout(t));
}

/**
 * O próprio Yggdrasil (127.0.0.1:<PORT>) não pode abrir num portal: a cópia sem janela vira um segundo cliente completo
 * (com o token da API), abre workspaces, conecta nos terminais e mostra uma imagem idêntica à interface dentro do
 * canvas, que captura mouse e teclado. Na prática a janela principal parece travada (não troca de workspace nem
 * responde ao mouse). Para ver o painel, use a própria janela do Yggdrasil.
 */
export function isSelfUrl(url: string, port: number = PORT): boolean {
  let u: URL;
  try { u = new URL(url); } catch { return false; }
  if (u.protocol !== "http:" && u.protocol !== "https:") return false;
  const host = u.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!["127.0.0.1", "localhost", "::1", "0.0.0.0"].includes(host) && !host.endsWith(".localhost")) return false;
  const p = u.port ? Number(u.port) : (u.protocol === "https:" ? 443 : 80);
  return p === port;
}

/**
 * Endereço digitado, salvo no workspace ou pedido por um agente, pronto para o portal. Só http, https e about:blank:
 * file: mostraria qualquer arquivo do computador, fora das pastas do workspace.
 */
export function enderecoPortal(valor: unknown): string {
  let url = String(valor ?? "").trim();
  const esquema = /^[a-z][a-z0-9+.-]*:(?!\d)/i.test(url); // "localhost:5173" é host e porta, não esquema
  if (url && !esquema && !url.startsWith("\\")) url = (/^(localhost|127\.0\.0\.1)/.test(url) ? "http://" : "https://") + url;
  let u: URL | null = null;
  try { u = new URL(url); } catch { /* recusado abaixo */ }
  if (!u || !(["http:", "https:"].includes(u.protocol) || u.href === "about:blank")) {
    throw new BadRequest("Endereço inválido: o portal só abre http e https.");
  }
  return url;
}

export function findBrowser(): string | null {
  const env = process.env.YGG_PORTAL_BROWSER;
  if (env && fs.existsSync(env)) return env;
  for (const b of BROWSERS) {
    try { if (fs.statSync(b).isFile()) return b; } catch { /* não existe */ }
  }
  return which("msedge") || which("chrome");
}

type CdpHandler = (method: string, params: any) => void;

/** Conexão única com o navegador (sessões "flatten" para cada aba). */
export class CDP {
  ws: WebSocket | null = null;
  private nextId = 0;
  private pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }>();
  handlers = new Map<string, CdpHandler[]>();   // sessionId -> callbacks

  constructor(public wsUrl: string) {}

  connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(this.wsUrl, { maxPayload: 64 * 1024 * 1024, perMessageDeflate: false });
      ws.once("open", () => { this.ws = ws; resolve(); });
      ws.once("error", (e) => { if (!this.ws) reject(new Conflict(`Falha ao conectar ao navegador dos portais: ${e.message}`)); });
      ws.on("message", (raw) => this.onMessage(raw.toString()));
      ws.on("close", () => this.onClose());
    });
  }

  private onMessage(raw: string): void {
    let msg: any;
    try { msg = JSON.parse(raw); } catch { return; }
    if (msg.id != null) {
      const p = this.pending.get(msg.id);
      if (!p) return;
      this.pending.delete(msg.id);
      clearTimeout(p.timer);
      if (msg.error) p.reject(new Conflict(msg.error.message || "erro CDP"));
      else p.resolve(msg.result || {});
      return;
    }
    for (const cb of [...(this.handlers.get(msg.sessionId || "") || [])]) {
      try { cb(msg.method, msg.params || {}); } catch (e) { console.error("[yggdrasil] handler CDP", e); }
    }
  }

  private onClose(): void {
    for (const p of this.pending.values()) {
      clearTimeout(p.timer);
      p.reject(new Conflict("O navegador dos portais foi fechado."));
    }
    this.pending.clear();
    this.ws = null;
  }

  send(method: string, params: Record<string, unknown> = {}, session: string | null = null, timeoutMs = 30000): Promise<any> {
    const ws = this.ws;
    if (!ws || ws.readyState !== WebSocket.OPEN) return Promise.reject(new Conflict("Navegador dos portais desconectado."));
    const id = ++this.nextId;
    const msg: Record<string, unknown> = { id, method, params };
    if (session) msg.sessionId = session;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Conflict(`O navegador não respondeu a ${method}.`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      ws.send(JSON.stringify(msg), (err) => {
        if (err && this.pending.has(id)) {
          this.pending.delete(id);
          clearTimeout(timer);
          reject(new Conflict(err.message));
        }
      });
    });
  }

  close(): void {
    try { this.ws?.terminate(); } catch { /* ignora */ }
  }
}

export type PortalItem = Record<string, unknown>;
export type PortalSubscriber = (item: PortalItem) => void;

export interface PortalInfo {
  id: string; url: string; title: string; loading: boolean; width: number; height: number;
  canBack: boolean; canForward: boolean; viewers: number;
}

export class Portal {
  target: string | null = null;
  session: string | null = null;
  url = "";
  title = "";
  loading = false;
  width = 1280;
  height = 800;
  dsf = 1.0;   // densidade de pixels da imagem (tela do usuário × zoom)
  subscribers = new Set<PortalSubscriber>();
  screencast = false;
  lastFrame: PortalItem | null = null;
  canBack = false;
  canFwd = false;
  /** Criação da aba em andamento (evita abrir duas abas para o mesmo portal). */
  creating: Promise<void> | null = null;

  constructor(public id: string) {}

  info(): PortalInfo {
    return { id: this.id, url: this.url, title: this.title, loading: this.loading, width: this.width, height: this.height,
      canBack: this.canBack, canForward: this.canFwd, viewers: this.subscribers.size };
  }
}

const clampW = (v: number) => Math.max(200, Math.min(3840, Math.trunc(v)));
const clampH = (v: number) => Math.max(150, Math.min(2400, Math.trunc(v)));

export class PortalManager {
  static MAX_PORTALS = 24;
  portals = new Map<string, Portal>();
  proc: ChildProcess | null = null;
  cdp: CDP | null = null;
  private starting: Promise<CDP> | null = null;

  constructor(public events: EventBus | null = null, public activity: ActivityLog | null = null) {}

  private procAlive(): boolean {
    return !!this.proc && this.proc.exitCode === null && this.proc.signalCode === null;
  }

  available(): { available: boolean; browser: string | null; running: boolean } {
    const b = findBrowser();
    return { available: !!b, browser: b, running: this.procAlive() };
  }

  // -- navegador --------------------------------------------------------------
  private ensureBrowser(): Promise<CDP> {
    if (this.cdp && this.cdp.ws && this.procAlive()) return Promise.resolve(this.cdp);
    if (!this.starting) this.starting = this.launch().finally(() => { this.starting = null; });
    return this.starting;
  }

  private async launch(): Promise<CDP> {
    const exe = findBrowser();
    if (!exe) throw new Conflict("Nenhum Edge ou Chrome encontrado para os portais.");
    if (this.procAlive()) { try { this.proc!.kill(); } catch { /* ignora */ } }
    this.cdp?.close();
    fs.mkdirSync(PROFILE_DIR, { recursive: true });
    const portFile = path.join(PROFILE_DIR, "DevToolsActivePort");
    try { fs.unlinkSync(portFile); } catch { /* não existia */ }
    const args = ["--headless=new", "--remote-debugging-port=0", "--remote-debugging-address=127.0.0.1",
      `--user-data-dir=${PROFILE_DIR}`, "--no-first-run", "--no-default-browser-check", "--disable-extensions",
      "--hide-scrollbars", "--mute-audio", "--disable-features=Translate,MediaRouter", "about:blank"];
    const proc = spawn(exe, args, { stdio: "ignore", windowsHide: true });
    proc.on("error", () => { /* tratado abaixo pelo exitCode */ });
    this.proc = proc;
    const deadline = Date.now() + 20000;
    const alive = () => proc.exitCode === null && proc.signalCode === null;
    let port = 0;
    while (Date.now() < deadline) {
      if (!alive()) throw new Conflict("O navegador dos portais fechou ao iniciar (outro processo usando o mesmo perfil?).");
      try {
        const first = fs.readFileSync(portFile, "utf-8").split(/\r?\n/)[0];
        port = parseInt(first, 10);
        if (port > 0) break;
      } catch { /* ainda não existe */ }
      await sleep(100);
    }
    if (!port) throw new Conflict("O navegador dos portais não respondeu.");
    let info: any;
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(5000) });
      info = await res.json();
    } catch (e) {
      throw new Conflict(`O navegador dos portais não respondeu: ${(e as Error).message}`);
    }
    const cdp = new CDP(info.webSocketDebuggerUrl);
    await cdp.connect();
    this.cdp = cdp;
    for (const p of this.portals.values()) { p.target = null; p.session = null; p.screencast = false; } // abas antigas morreram
    console.info(`[yggdrasil] Navegador dos portais iniciado: ${exe} (porta ${port})`);
    return cdp;
  }

  private async ensurePortal(pid: string, url: string | null = null, width: number | null = null, height: number | null = null): Promise<Portal> {
    const cdp = await this.ensureBrowser();
    let p = this.portals.get(pid);
    if (!p) {
      if (this.portals.size >= PortalManager.MAX_PORTALS) throw new TooMany(`Limite de ${PortalManager.MAX_PORTALS} portais abertos.`);
      p = new Portal(pid);
      this.portals.set(pid, p);
    }
    if (width && height) { p.width = clampW(Number(width)); p.height = clampH(Number(height)); }
    if (p.creating) { await p.creating; if (url && url !== p.url) await this.navigate(p, url); return p; }
    if (!p.session) {
      const portal = p;
      portal.creating = (async () => {
        const t = await cdp.send("Target.createTarget", { url: "about:blank" });
        portal.target = t.targetId;
        const s = await cdp.send("Target.attachToTarget", { targetId: portal.target, flatten: true });
        portal.session = s.sessionId;
        cdp.handlers.set(portal.session!, [(m, prm) => this.onEvent(portal, m, prm)]);
        for (const dom of ["Page.enable", "Runtime.enable"]) await cdp.send(dom, {}, portal.session);
        await cdp.send("Page.setLifecycleEventsEnabled", { enabled: true }, portal.session);
        await this.applySize(portal);
        if (url || portal.url) await this.navigate(portal, url || portal.url);
        if (portal.subscribers.size) await this.startScreencast(portal);
      })();
      try { await portal.creating; } catch (e) {
        portal.session = null;
        throw e;
      } finally { portal.creating = null; }
    } else if (url && url !== p.url) {
      await this.navigate(p, url);
    }
    return p;
  }

  private async applySize(p: Portal): Promise<void> {
    // A densidade (dsf) segue a tela do usuário × zoom do canvas: o layout da página não muda, só a nitidez.
    await this.cdp!.send("Emulation.setDeviceMetricsOverride",
      { width: p.width, height: p.height, deviceScaleFactor: p.dsf, mobile: false }, p.session);
    if (p.screencast) await this.startScreencast(p, true);
  }

  private async navigate(p: Portal, url: string): Promise<void> {
    url = enderecoPortal(url);
    if (isSelfUrl(url)) {
      throw new BadRequest("O portal não abre o próprio Yggdrasil: isso cria uma segunda cópia do app que captura o mouse e trava a janela. Use a janela do Yggdrasil.");
    }
    p.url = url;
    p.loading = true;
    const r = await this.cdp!.send("Page.navigate", { url }, p.session);
    if (r.errorText) {
      p.loading = false;
      throw new Conflict(`Não foi possível abrir ${url}: ${r.errorText}`);
    }
  }

  private async startScreencast(p: Portal, restart = false): Promise<void> {
    if (restart && p.screencast) {
      try { await this.cdp!.send("Page.stopScreencast", {}, p.session); } catch { /* ignora */ }
    }
    await this.cdp!.send("Page.startScreencast", { format: "jpeg", quality: 90, maxWidth: Math.round(p.width * p.dsf),
      maxHeight: Math.round(p.height * p.dsf), everyNthFrame: 1 }, p.session);
    p.screencast = true;
  }

  private async stopScreencast(p: Portal): Promise<void> {
    if (p.screencast && p.session && this.cdp) {
      try { await this.cdp.send("Page.stopScreencast", {}, p.session); } catch { /* ignora */ }
    }
    p.screencast = false;
  }

  private broadcast(p: Portal, item: PortalItem): void {
    for (const sub of [...p.subscribers]) {
      try { sub(item); } catch { p.subscribers.delete(sub); }
    }
  }

  private bg(pr: Promise<unknown>): void { pr.catch(() => { /* evento de fundo: erro ignorado */ }); }

  private onEvent(p: Portal, method: string, params: any): void {
    const cdp = this.cdp;
    if (!cdp) return;
    if (method === "Page.screencastFrame") {
      this.bg(cdp.send("Page.screencastFrameAck", { sessionId: params.sessionId }, p.session));
      const meta = params.metadata || {};
      const frame = { t: "frame", d: params.data, w: meta.deviceWidth ?? null, h: meta.deviceHeight ?? null };
      p.lastFrame = frame;
      this.broadcast(p, frame);
    } else if (method === "Page.frameNavigated" && !params.frame?.parentId) {
      p.url = params.frame?.url ?? p.url;
      if (isSelfUrl(p.url)) {   // chegou ao próprio Yggdrasil por link ou redirecionamento: sai antes de o app carregar
        p.url = "about:blank";
        this.bg(cdp.send("Page.navigate", { url: "about:blank" }, p.session));
        this.broadcast(p, { t: "error", message: "O portal não abre o próprio Yggdrasil. Use a janela do Yggdrasil." });
      }
      if (/^file:/i.test(p.url)) {
        p.url = "about:blank";
        this.bg(cdp.send("Page.navigate", { url: "about:blank" }, p.session));
        this.broadcast(p, { t: "error", message: "O portal só abre http e https." });
      }
      this.bg(this.refreshNav(p));
    } else if (method === "Page.navigatedWithinDocument") {
      p.url = params.url ?? p.url;
      this.bg(this.refreshNav(p));
    } else if (method === "Page.lifecycleEvent" && (params.name === "load" || params.name === "networkIdle")) {
      p.loading = false;
      this.bg(this.refreshNav(p));
    } else if (method === "Page.loadEventFired") {
      p.loading = false;
      this.bg(this.refreshNav(p));
    } else if (method === "Page.javascriptDialogOpening") {
      // diálogos travariam a aba: aceita alert/confirm e avisa o usuário
      this.bg(cdp.send("Page.handleJavaScriptDialog", { accept: true }, p.session));
      this.events?.emit("toast", { text: `Portal: diálogo "${String(params.message || "").slice(0, 120)}" aceito automaticamente.` });
    }
  }

  private async refreshNav(p: Portal): Promise<void> {
    try {
      const h = await this.cdp!.send("Page.getNavigationHistory", {}, p.session);
      const idx: number = h.currentIndex;
      const entries: any[] = h.entries || [];
      p.canBack = idx > 0;
      p.canFwd = idx < entries.length - 1;
      p.title = entries.length ? (entries[idx]?.title ?? "") : "";
      p.url = entries.length ? (entries[idx]?.url ?? p.url) : p.url;
    } catch { /* ignora */ }
    this.broadcast(p, { t: "nav", ...p.info() });
  }

  // -- API pública -------------------------------------------------------------
  async open(pid: string, url: string | null = null, width: number | null = null, height: number | null = null): Promise<PortalInfo> {
    checkId(pid);
    const p = await withTimeout(this.ensurePortal(pid, url || null, width, height), 60000, "O portal demorou demais para abrir.");
    return p.info();
  }

  async close(pid: string): Promise<void> {
    const p = this.portals.get(pid);
    this.portals.delete(pid);
    if (p?.session) this.cdp?.handlers.delete(p.session);
    if (p && p.target && this.cdp) {
      try { await this.cdp.send("Target.closeTarget", { targetId: p.target }, null, 10000); } catch { /* ignora */ }
    }
  }

  shutdown(): void {
    this.cdp?.close();
    this.cdp = null;
    const proc = this.proc;
    if (proc && proc.exitCode === null && proc.signalCode === null) {
      try { proc.kill(); } catch { /* ignora */ }
      const t = setTimeout(() => { try { proc.kill("SIGKILL"); } catch { /* ignora */ } }, 5000);
      t.unref();
      proc.once("exit", () => clearTimeout(t));
    }
    this.proc = null;
  }

  private async doNav(p: Portal, op: string, url: string | null = null): Promise<void> {
    const cdp = this.cdp!;
    if (op === "go") {
      await this.navigate(p, url || "");
    } else if (op === "back" || op === "forward") {
      const h = await cdp.send("Page.getNavigationHistory", {}, p.session);
      const i = h.currentIndex + (op === "back" ? -1 : 1);
      if (i >= 0 && i < h.entries.length) await cdp.send("Page.navigateToHistoryEntry", { entryId: h.entries[i].id }, p.session);
    } else if (op === "reload") {
      p.loading = true;
      await cdp.send("Page.reload", { ignoreCache: false }, p.session);
    } else if (op === "stop") {
      await cdp.send("Page.stopLoading", {}, p.session);
    }
  }

  async nav(pid: string, op: string, url: string | null = null): Promise<PortalInfo> {
    const p = await this.ensurePortal(pid);
    await withTimeout(this.doNav(p, op, url), 60000, "O portal demorou demais para responder.");
    return p.info();
  }

  // -- entrada vinda do nó (WebSocket da interface) ---------------------------
  async input(pid: string, msg: any): Promise<void> {
    const p = this.portals.get(pid);
    if (!p || !p.session || !this.cdp || !msg || typeof msg !== "object") return;
    const cdp = this.cdp;
    const t = msg.t;
    const mods = Math.trunc(Number(msg.mods) || 0);
    const num = (v: unknown) => { const n = Number(v); if (!Number.isFinite(n)) throw new BadRequest("Coordenada inválida."); return n; };
    if (t === "mouse") {
      await cdp.send("Input.dispatchMouseEvent", {
        type: msg.type, x: num(msg.x), y: num(msg.y), modifiers: mods,
        button: msg.button ?? "none", buttons: Math.trunc(Number(msg.buttons) || 0),
        clickCount: Math.trunc(Number(msg.clickCount) || 0) }, p.session);
    } else if (t === "wheel") {
      await cdp.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: num(msg.x), y: num(msg.y),
        deltaX: Number(msg.dx) || 0, deltaY: Number(msg.dy) || 0, modifiers: mods }, p.session);
    } else if (t === "key") {
      const params: Record<string, unknown> = { type: msg.type, key: msg.key ?? "", code: msg.code ?? "", modifiers: mods,
        windowsVirtualKeyCode: Math.trunc(Number(msg.keyCode) || 0) };
      if (msg.text) { params.text = msg.text; params.unmodifiedText = msg.text; }
      await cdp.send("Input.dispatchKeyEvent", params, p.session);
    } else if (t === "text") {
      await cdp.send("Input.insertText", { text: String(msg.d || "") }, p.session);
    } else if (t === "resize") {
      const w = Math.trunc(Number(msg.w) || p.width);
      const h = Math.trunc(Number(msg.h) || p.height);
      const dsf = Math.round(Math.max(1, Math.min(3, Number(msg.dsf) || p.dsf)) * 100) / 100;
      if (w !== p.width || h !== p.height || dsf !== p.dsf) {
        p.width = clampW(w);
        p.height = clampH(h);
        p.dsf = dsf;
        await this.applySize(p);
      }
    } else if (t === "nav") {
      await this.nav(pid, String(msg.op || "reload"), msg.url ?? null);
    }
  }

  async subscribe(pid: string, sub: PortalSubscriber): Promise<Portal> {
    const p = await this.ensurePortal(pid);
    p.subscribers.add(sub);
    if (!p.screencast) await this.startScreencast(p);
    return p;
  }

  async unsubscribe(pid: string, sub: PortalSubscriber): Promise<void> {
    const p = this.portals.get(pid);
    if (!p) return;
    p.subscribers.delete(sub);
    if (!p.subscribers.size) await this.stopScreencast(p);
  }

  // -- automação pelos agentes -----------------------------------------------
  private async evaluate(p: Portal, expr: string): Promise<any> {
    const r = await this.cdp!.send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true }, p.session);
    if (r.exceptionDetails) {
      throw new Conflict(String(r.exceptionDetails.exception?.description ?? "erro no script").slice(0, 300));
    }
    return r.result?.value;
  }

  private async center(p: Portal, ref: string): Promise<[number, number]> {
    if (!/^\d+$/.test(String(ref).replace("e", ""))) {
      throw new BadRequest("Referência inválida: use o [eN] do `ygg portal snapshot`.");
    }
    const rect = await this.evaluate(p, `(() => { const e = document.querySelector('[data-yg-ref="${ref}"]');
      if (!e) return null; e.scrollIntoView({block: 'center', inline: 'center'}); const r = e.getBoundingClientRect();
      return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
    if (!rect) throw new NotFound(`Elemento ${ref} não encontrado (a página mudou?). Rode \`ygg portal snapshot\` de novo.`);
    return [rect[0], rect[1]];
  }

  private async click(p: Portal, x: number, y: number, count = 1): Promise<void> {
    for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) {
      await this.cdp!.send("Input.dispatchMouseEvent", { type, x, y, button: "left",
        buttons: type === "mousePressed" ? 1 : 0, clickCount: type !== "mouseMoved" ? count : 0 }, p.session);
    }
  }

  private async key(p: Portal, name: string): Promise<void> {
    const parts = name.split("+");
    let mods = 0;
    const MODMAP: Record<string, number> = { alt: 1, ctrl: 2, control: 2, meta: 4, cmd: 4, shift: 8 };
    for (const m of parts.slice(0, -1)) mods |= MODMAP[m.toLowerCase()] ?? 0;
    const key = parts[parts.length - 1];
    const spec = KEYS[key.toLowerCase()];
    let k: string, code: string, vk: number, text: string;
    if (spec) [k, code, vk, text] = spec;
    else {
      const single = [...key].length === 1;
      const alpha = single && /^\p{L}$/u.test(key);
      k = key;
      code = alpha ? `Key${key.toUpperCase()}` : key;
      vk = single ? key.toUpperCase().codePointAt(0)! : 0;
      text = single ? key : "";
    }
    const base = { key: k, code, windowsVirtualKeyCode: vk, modifiers: mods };
    const down: Record<string, unknown> = { ...base, type: "keyDown" };
    if (text && !(mods & 2)) down.text = text;
    await this.cdp!.send("Input.dispatchKeyEvent", down, p.session);
    await this.cdp!.send("Input.dispatchKeyEvent", { ...base, type: "keyUp" }, p.session);
  }

  /** Operações da CLI `ygg portal ...` (usado pelo AgentHub). Devolve o texto mostrado ao agente. */
  agent(pid: string, op: string, ...args: string[]): Promise<string> {
    return withTimeout(this.agentOp(pid, op, args), 90000, "O portal demorou demais para responder.");
  }

  private async agentOp(pid: string, op: string, args: string[]): Promise<string> {
    const p = await this.ensurePortal(pid);
    const cdp = this.cdp!;
    switch (op) {
      case "snapshot":
        return await this.evaluate(p, SNAPSHOT_JS);
      case "text": {
        const txt = await this.evaluate(p, "document.body ? document.body.innerText : ''");
        return String(txt || "").slice(0, 60000);
      }
      case "navigate":
        await this.navigate(p, args[0]);
        await sleep(1500);
        return `Abrindo ${p.url}`;
      case "back": case "forward": case "reload":
        await this.doNav(p, op);
        await sleep(1000);
        return `${op}: ${p.url}`;
      case "click": {
        const [x, y] = await this.center(p, args[0]);
        await this.click(p, x, y);
        await sleep(600);
        return `Clique em ${args[0]}. Página: ${p.url}`;
      }
      case "fill": {
        const [ref, text] = [args[0], args[1]];
        const t = JSON.stringify(text);
        const kind = await this.evaluate(p, `(() => { const e = document.querySelector('[data-yg-ref="${ref}"]'); if (!e) return null;
          if (e.tagName === 'SELECT') { const o = [...e.options].find((o) => o.text.trim() === ${t} || o.value === ${t});
            if (!o) return 'no-option'; e.value = o.value; e.dispatchEvent(new Event('input', {bubbles: true}));
            e.dispatchEvent(new Event('change', {bubbles: true})); return 'select'; }
          e.focus(); if (e.select) e.select(); else document.execCommand('selectAll'); return 'text'; })()`);
        if (kind == null) throw new NotFound(`Elemento ${ref} não encontrado. Rode o snapshot de novo.`);
        if (kind === "no-option") throw new BadRequest("Essa opção não existe na lista.");
        if (kind === "text") await cdp.send("Input.insertText", { text }, p.session);
        return `Preenchido ${ref}.`;
      }
      case "type":
        await cdp.send("Input.insertText", { text: args[0] }, p.session);
        return "Texto digitado.";
      case "press":
        await this.key(p, args[0]);
        await sleep(400);
        return `Tecla ${args[0]} enviada.`;
      case "screenshot": {
        const r = await cdp.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: args[0] === "full" }, p.session);
        fs.mkdirSync(SHOTS_DIR, { recursive: true });
        const d = new Date();
        const pad = (n: number) => String(n).padStart(2, "0");
        const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
        const file = path.join(SHOTS_DIR, `${pid.slice(0, 8)}-${stamp}.png`);
        fs.writeFileSync(file, Buffer.from(r.data, "base64"));
        return file;
      }
      case "wait": {
        const ms = Number(args[0]);
        if (!Number.isFinite(ms)) throw new BadRequest("Tempo inválido.");
        await sleep(Math.min(30000, Math.max(100, ms)));
        return "ok";
      }
      default:
        throw new BadRequest("Operação de portal desconhecida.");
    }
  }
}
