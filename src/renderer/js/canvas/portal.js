// Navegador (portal): navegador real (Edge/Chrome sem janela via DevTools) transmitido para o nó, com mouse e teclado.
import { api } from "../api.js";
import { h, clear, toastError } from "../ui.js";
import { ic } from "./icons.js";

const token = () => document.querySelector('meta[name="ygg-token"]')?.content || "";
const MODS = (e) => (e.altKey ? 1 : 0) | (e.ctrlKey ? 2 : 0) | (e.metaKey ? 4 : 0) | (e.shiftKey ? 8 : 0);
const BUTTON = ["left", "middle", "right"];

export class PortalView {
  constructor(host, node, app) {
    this.host = host;
    this.node = node;
    this.app = app;
    this.retry = 0;
    this.url = h("input.yg-portal-url", { value: node.url || "", placeholder: "Digite um endereço (ex.: localhost:5173)", spellcheck: "false" });
    this.url.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter") { this.go(this.url.value); this.screen.focus(); }
      if (e.key === "Escape") { this.url.value = this.node.url || ""; this.screen.focus(); }
    });
    this.url.addEventListener("pointerdown", (e) => e.stopPropagation());
    const btn = (name, title, fn) => {
      const b = h("button.yg-hbtn", { type: "button", title, "aria-label": title }, ic(name));
      b.addEventListener("pointerdown", (e) => e.stopPropagation());
      b.addEventListener("click", (e) => { e.stopPropagation(); fn(); });
      return b;
    };
    this.back = btn("arrowLeft", "Voltar", () => this.send({ t: "nav", op: "back" }));
    this.fwd = btn("arrowRight", "Avançar", () => this.send({ t: "nav", op: "forward" }));
    this.reload = btn("restart", "Recarregar", () => this.send({ t: "nav", op: "reload" }));
    this.loadingBar = h("div.yg-portal-loading", { hidden: true });
    this.img = h("img.yg-portal-img", { alt: "", draggable: "false" });
    this.msg = h("div.yg-portal-msg", { hidden: true });
    this.screen = h("div.yg-portal-screen", { tabindex: "0", "aria-label": "Página do navegador" }, this.img, this.msg);
    host.append(h("div.yg-portal",
      h("div.yg-portal-bar", this.back, this.fwd, this.reload, this.url,
        btn("external", "Abrir no navegador do sistema", () => this.node.url && window.open(this.node.url, "_blank", "noopener,noreferrer"))),
      this.loadingBar, this.screen));
    this.bindInput();
    this.ro = new ResizeObserver(() => { clearTimeout(this.rt); this.rt = setTimeout(() => this.sendSize(), 180); });
    this.ro.observe(this.screen);
    if (node.url) this.start(); else this.showMsg("Digite um endereço acima para abrir uma página.");
  }

  size() { return { w: Math.max(200, Math.round(this.screen.clientWidth)), h: Math.max(150, Math.round(this.screen.clientHeight)) }; }

  async start() {
    const { w, h: hh } = this.size();
    try {
      this.zoom = this.app.cam?.zoom || 1;
      await api.post(`/api/ygg/portals/${this.node.id}/open`, { url: this.node.url || null, w, h: hh });
      this.connect();
    } catch (err) { this.showMsg(err.message); }
  }

  go(url) {
    url = url.trim();
    if (!url) return;
    if (!this.ws || this.ws.readyState !== 1) { this.node.url = url; this.app.markDirty(); this.start(); return; }
    this.send({ t: "nav", op: "go", url });
  }

  connect() {
    if (this.disposed) return;
    const proto = location.protocol === "https:" ? "wss" : "ws";
    const ws = new WebSocket(`${proto}://${location.host}/ws/ygg/portals/${this.node.id}?token=${encodeURIComponent(token())}`);
    this.ws = ws;
    ws.onopen = () => { this.retry = 0; this.sendSize(); };
    ws.onmessage = (ev) => {
      let m;
      try { m = JSON.parse(ev.data); } catch { return; }
      if (m.t === "frame") { this.img.src = `data:image/jpeg;base64,${m.d}`; this.msg.hidden = true; }
      else if (m.t === "nav") this.onNav(m);
      else if (m.t === "error") toastError(new Error(m.message));
    };
    ws.onclose = async (ev) => {
      if (this.disposed) return;
      if (ev.code === 4403) { try { await api.get("/api/ygg/portals/status"); } catch { /* renova token */ } }
      this.reconnect = setTimeout(() => this.start(), Math.min(10000, 800 * 2 ** this.retry++));
    };
  }

  onNav(m) {
    this.back.disabled = !m.canBack;
    this.fwd.disabled = !m.canForward;
    this.loadingBar.hidden = !m.loading;
    if (document.activeElement !== this.url) this.url.value = m.url || "";
    if (m.url && m.url !== this.node.url && m.url !== "about:blank") {
      this.node.url = m.url;
      if (m.title && (!this.node.title || this.node.autoTitle !== false)) { this.node.title = m.title.slice(0, 60); this.app.paintHeader(this.app.recs.get(this.node.id)); }
      this.app.markDirty();
    }
  }

  showMsg(text) { this.msg.hidden = false; clear(this.msg, h("p", text)); }

  send(msg) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(msg)); }
  /** Densidade da imagem: escala do Windows × zoom do canvas (até 3×), para o texto da página não borrar. */
  dsf() { return Math.round(Math.min(3, Math.max(1, (window.devicePixelRatio || 1) * Math.max(1, this.zoom || 1))) * 4) / 4; }
  sendSize() { const { w, h: hh } = this.size(); this.send({ t: "resize", w, h: hh, dsf: this.dsf() }); }
  setZoom(z) { this.zoom = z; clearTimeout(this.zt); this.zt = setTimeout(() => this.sendSize(), 250); }

  pos(e) {
    const r = this.screen.getBoundingClientRect();
    const { w, h: hh } = this.size();
    return { x: ((e.clientX - r.left) / r.width) * w, y: ((e.clientY - r.top) / r.height) * hh };
  }

  bindInput() {
    const s = this.screen;
    let lastMove = 0;
    s.addEventListener("pointerdown", (e) => {
      if (e.button === 1 || this.app.spaceDown) return;          // pan do canvas continua funcionando
      e.stopPropagation();
      if (!this.app.sel.has(this.node.id)) this.app.select([this.node.id]);
      s.focus({ preventScroll: true });
      s.setPointerCapture(e.pointerId);
      const p = this.pos(e);
      this.send({ t: "mouse", type: "mousePressed", ...p, button: BUTTON[e.button] || "left", buttons: e.buttons, clickCount: e.detail || 1, mods: MODS(e) });
    });
    s.addEventListener("pointerup", (e) => {
      const p = this.pos(e);
      this.send({ t: "mouse", type: "mouseReleased", ...p, button: BUTTON[e.button] || "left", buttons: e.buttons, clickCount: e.detail || 1, mods: MODS(e) });
    });
    s.addEventListener("pointermove", (e) => {
      const now = performance.now();
      if (now - lastMove < 30) return;
      lastMove = now;
      const p = this.pos(e);
      this.send({ t: "mouse", type: "mouseMoved", ...p, button: e.buttons ? "left" : "none", buttons: e.buttons, mods: MODS(e) });
    });
    s.addEventListener("contextmenu", (e) => { e.preventDefault(); e.stopPropagation(); });
    s.addEventListener("wheel", (e) => {
      if (e.ctrlKey || e.metaKey || !this.app.sel.has(this.node.id)) return;   // zoom/pan do canvas
      e.preventDefault(); e.stopPropagation();
      const p = this.pos(e);
      this.send({ t: "wheel", ...p, dx: e.deltaX, dy: e.deltaY, mods: MODS(e) });
    }, { passive: false });
    s.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && ["=", "+", "-", "0"].includes(e.key)) return;   // zoom do canvas
      if ((e.ctrlKey || e.metaKey) && (e.key === "v" || e.key === "V")) return;      // colar via evento paste
      e.preventDefault(); e.stopPropagation();
      const printable = e.key.length === 1 && !e.ctrlKey && !e.metaKey;
      const typed = printable || e.key === "Enter";
      this.send({ t: "key", type: typed ? "keyDown" : "rawKeyDown", key: e.key, code: e.code, keyCode: e.keyCode, text: printable ? e.key : (e.key === "Enter" ? "\r" : ""), mods: MODS(e) });
    });
    s.addEventListener("keyup", (e) => {
      e.preventDefault(); e.stopPropagation();
      this.send({ t: "key", type: "keyUp", key: e.key, code: e.code, keyCode: e.keyCode, mods: MODS(e) });
    });
    s.addEventListener("paste", (e) => {
      const text = e.clipboardData?.getData("text");
      if (text) { e.preventDefault(); this.send({ t: "text", d: text }); }
    });
  }

  isEditing() { return document.activeElement === this.screen || document.activeElement === this.url; }
  focus() { this.screen.focus(); }

  dispose() {
    this.disposed = true;
    clearTimeout(this.reconnect);
    this.ro.disconnect();
    try { this.ws?.close(); } catch { /* ignora */ }
  }
}
