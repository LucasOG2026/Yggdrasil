// Terminal do Yggdrasil: xterm.js ligado por WebSocket a um PTY real no servidor.
// Fonte estável: o hospedeiro do xterm é desenhado no tamanho de tela (nó × zoom) e contra-escalado (1/zoom) dentro do
// mundo escalado; a escala líquida é 1, então o texto fica nítido e com o mesmo tamanho na tela em qualquer zoom.
// O zoom muda quantas colunas/linhas cabem (o PTY é avisado). Abaixo de REFLOW_MIN (visão geral) a grade congela
// e o texto passa a diminuir, para não espremer os programas em poucas colunas.
import { Terminal, FitAddon, WebglAddon, Unicode11Addon, SearchAddon, WebLinksAddon } from "/static/vendor/xterm.js";
import { api } from "../api.js";
import { aparencia } from "../aparencia.js";

// O terminal é escuro em qualquer tema: --terminal e --terminal-texto de tema.css, com as tinturas clareadas para ler bem.
const THEME = {
  background: "#1C2220", foreground: "#E6E9E3", cursor: "#E6E9E3", cursorAccent: "#1C2220",
  selectionBackground: "#8DB4D655", selectionInactiveBackground: "#8DB4D633",
  black: "#3A4541", red: "#E88D80", green: "#A9C08A", yellow: "#E0B64F", blue: "#8DB4D6", magenta: "#C5A6D0",
  cyan: "#8CC4BF", white: "#DDE1DC", brightBlack: "#93A09A", brightRed: "#F2AB9F", brightGreen: "#C2D6A5",
  brightYellow: "#F0CF7C", brightBlue: "#B0CDE6", brightMagenta: "#D8BFE1", brightCyan: "#AEDAD6", brightWhite: "#FFFFFF",
};
const FONT = "'Cascadia Mono', 'Geist Mono', Consolas, monospace";
const REFLOW_MIN = 0.6;
let webglInUse = 0;
const WEBGL_MAX = 10;

const token = () => document.querySelector('meta[name="ygg-token"]')?.content || "";

export class TermView {
  /** host: elemento do corpo do nó; node: dados do nó; hooks: { onStatus(status, info), onTitle } */
  constructor(host, node, hooks = {}) {
    this.host = host;
    this.node = node;
    this.hooks = hooks;
    this.zoom = 1;
    this.renderZoom = 1;
    this.status = "connecting";
    this.disposed = false;
    this.retry = 0;
    this.inner = document.createElement("div");
    this.inner.className = "yg-term-inner";
    host.append(this.inner);
    this.term = new Terminal({
      fontFamily: FONT, fontSize: this.baseFont(), lineHeight: 1.15, theme: THEME, allowProposedApi: true,
      scrollback: 20000, cursorBlink: false, macOptionIsMeta: true, drawBoldTextInBrightColors: false,
      minimumContrastRatio: 4.5, smoothScrollDuration: 0, rightClickSelectsWord: false,
    });
    this.fit = new FitAddon();
    this.search = new SearchAddon();
    this.term.loadAddon(this.fit);
    this.term.loadAddon(this.search);
    this.term.loadAddon(new WebLinksAddon((e, uri) => window.open(uri, "_blank", "noopener,noreferrer")));
    try { const u = new Unicode11Addon(); this.term.loadAddon(u); this.term.unicode.activeVersion = "11"; } catch { /* opcional */ }
    this.term.open(this.inner);
    this.tryWebgl();
    this.term.attachCustomKeyEventHandler((e) => this.keyHandler(e));
    // Durante a reprodução do histórico o xterm responde a consultas antigas (ex.: ESC[c → ESC[?1;2c);
    // essas respostas não podem virar "digitação" no processo.
    this.term.onData((d) => { if (!this.replaying) this.send({ t: "i", d }); });
    this.term.onBinary((d) => { if (!this.replaying) this.send({ t: "i", d }); });
    this.term.onResize(({ cols, rows }) => this.send({ t: "r", cols, rows }));
    this.term.textarea?.addEventListener("focus", () => { this.send({ t: "focus", v: true }); hooks.onFocus?.(); });
    this.term.textarea?.addEventListener("blur", () => this.send({ t: "focus", v: false }));
    this.aoMudarLetra = () => { this.term.options.fontSize = this.screenFont(); this.layout(); }; window.addEventListener("yggdrasil-aparencia", this.aoMudarLetra);
    this.ro = new ResizeObserver(() => this.layout());
    this.ro.observe(host);
    this.connect();
  }

  baseFont() { return (Number(this.node.fontSize) || 15) * aparencia().terminal; }
  /** Fonte do xterm (já em pixels de tela): a do nó, reduzida só quando o zoom está abaixo de REFLOW_MIN. */
  screenFont() { return Math.round(this.baseFont() * Math.min(1, this.renderZoom / REFLOW_MIN) * 2) / 2; }

  tryWebgl() {
    if (webglInUse >= WEBGL_MAX || this.webgl) return;
    try {
      const w = new WebglAddon();
      w.onContextLoss(() => { if (this.webgl !== w) return; w.dispose(); this.webgl = null; webglInUse--; });
      this.term.loadAddon(w);
      this.webgl = w;
      webglInUse++;
    } catch { this.webgl = null; }
  }

  keyHandler(e) {
    if (e.type !== "keydown") return true;
    const mod = e.ctrlKey || e.metaKey;
    // Ctrl+C com seleção copia (sem seleção, envia ^C ao processo); Ctrl+Shift+C sempre copia.
    if (mod && (e.key === "c" || e.key === "C") && (this.term.hasSelection() || e.shiftKey)) {
      const sel = this.term.getSelection();
      if (sel) navigator.clipboard?.writeText(sel).catch(() => {});
      this.term.clearSelection();
      return false;
    }
    // Ctrl+V / Ctrl+Shift+V: deixa o navegador disparar o evento paste, que o xterm trata.
    if (mod && (e.key === "v" || e.key === "V")) return false;
    if (mod && e.key === "f" && e.shiftKey) { this.hooks.onSearch?.(); return false; }
    // Atalhos do canvas que valem mesmo com o terminal focado.
    if (mod && ["=", "+", "-", "0"].includes(e.key)) return false;
    if (mod && e.shiftKey && (e.key === "P" || e.key === "p")) return false;
    return true;
  }

  // -- conexão ---------------------------------------------------------
  connect() {
    if (this.disposed) return;
    const proto = location.protocol === "https:" ? "wss" : "ws";
    const ws = new WebSocket(`${proto}://${location.host}/ws/ygg/terminals/${this.node.id}?token=${encodeURIComponent(token())}`);
    this.ws = ws;
    ws.onmessage = (ev) => {
      let m;
      try { m = JSON.parse(ev.data); } catch { return; }
      if (m.t === "o") this.term.write(m.d);
      else if (m.t === "hello") {
        this.retry = 0;
        this.term.reset();
        if (m.scrollback) {
          this.replaying = true;
          this.term.write(m.status === "stopped" ? `\x1b[2m${m.scrollback}\x1b[0m` : m.scrollback, () => { this.replaying = false; });
        }
        this.setStatus(m.status === "running" ? "running" : m.status === "exited" ? "exited" : "stopped", m.info);
        if (m.status === "running") this.sendSize();
      } else if (m.t === "exit") this.setStatus("exited", { exit_code: m.code });
    };
    ws.onclose = async (ev) => {
      if (this.disposed) return;
      if (ev.code === 4403) { try { await api.get("/api/ygg/terminals"); } catch { /* renova o token se o servidor reiniciou */ } }
      this.setStatus("disconnected");
      const delay = Math.min(10000, 500 * 2 ** this.retry++);
      this.reconnectTimer = setTimeout(() => this.connect(), delay);
    };
  }

  send(msg) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(msg)); }
  sendSize() { this.send({ t: "r", cols: this.term.cols, rows: this.term.rows }); }

  setStatus(status, info) {
    this.status = status;
    this.hooks.onStatus?.(status, info || {});
  }

  async start({ restart = false, command } = {}) {
    const body = { cols: this.term.cols, rows: this.term.rows, restart };
    if (command !== undefined) body.command = command;
    const info = await api.post(`/api/ygg/terminals/${this.node.id}/start`, body);
    if (!this.ws || this.ws.readyState === WebSocket.CLOSED || this.ws.readyState === WebSocket.CLOSING) {
      clearTimeout(this.reconnectTimer); this.connect();
    } else if (this.ws.readyState === WebSocket.OPEN) { this.term.reset(); this.setStatus("running", info); }
    setTimeout(() => this.focus(), 50);
    return info;
  }

  // -- geometria -------------------------------------------------------
  setZoom(z, settle = true) {
    this.zoom = z;
    clearTimeout(this.zoomTimer);
    this.zoomTimer = setTimeout(() => this.applyRenderZoom(), settle ? 140 : 220);
    this.layoutInner();
  }

  applyRenderZoom() {
    const rz = Math.max(0.35, Math.min(3, this.zoom));
    if (Math.abs(rz - this.renderZoom) < 0.01) return;
    this.renderZoom = rz;
    this.term.options.fontSize = this.screenFont();
    this.layout();   // recalcula colunas/linhas para a nova área visível e avisa o PTY
  }

  layoutInner() {
    const w = Math.max(0, this.host.clientWidth - 24), h = Math.max(0, this.host.clientHeight - 16);
    const rz = this.renderZoom;
    Object.assign(this.inner.style, { width: `${w * rz}px`, height: `${h * rz}px`, transform: `scale(${1 / rz})` });
  }

  /** Tamanho do nó mudou: recalcula colunas e linhas e avisa o PTY. */
  layout() {
    if (this.disposed) return;
    this.layoutInner();
    try {
      const d = this.fit.proposeDimensions();
      if (d && d.cols > 1 && d.rows > 1 && (d.cols !== this.term.cols || d.rows !== this.term.rows)) this.term.resize(d.cols, d.rows);
    } catch { /* ainda sem medidas */ }
  }

  setFontSize(px) {
    this.node.fontSize = px;
    this.term.options.fontSize = this.screenFont();
    this.layout();
  }

  focus() { this.term.focus(); }
  blur() { this.term.blur(); }
  find(text, back = false) { return back ? this.search.findPrevious(text) : this.search.findNext(text); }
  paste(text) { this.term.paste(text); }

  dispose() {
    this.disposed = true;
    clearTimeout(this.reconnectTimer);
    clearTimeout(this.zoomTimer);
    this.ro.disconnect();
    try { this.ws?.close(); } catch { /* ignora */ }
    // O navegador só aceita 16 contextos de vídeo: devolve o deste terminal já, sem esperar a limpeza de memória.
    const gl = this.webgl ? [...(this.term.element?.querySelectorAll("canvas") ?? [])].map((c) => c.getContext("webgl2")).filter(Boolean) : [];
    if (this.webgl) { webglInUse--; this.webgl = null; }
    window.removeEventListener("yggdrasil-aparencia", this.aoMudarLetra);
    this.term.dispose();
    for (const g of gl) g.getExtension("WEBGL_lose_context")?.loseContext();
  }
}
