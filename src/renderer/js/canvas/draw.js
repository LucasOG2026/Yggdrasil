// Desenho à mão livre no canvas, com reconhecimento opcional de formas (linha, seta, retângulo, elipse).
const NS = "http://www.w3.org/2000/svg";
/** [cor, nome]. A primeira acompanha a cor do texto, para aparecer em qualquer fundo. */
export const PEN_COLORS = [["currentColor", "Tinta"], ["#D9A32B", "Ocre"], ["#A8553A", "Ferrugem"], ["#9E2B25", "Garança"], ["#7A5C86", "Urze"], ["#2F6F86", "Fiorde"], ["#1F4E79", "Ísatis"], ["#365E32", "Musgo"]];

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function pathOf(points) {
  if (!points.length) return "";
  if (points.length < 3) return `M${points.map((p) => p.join(",")).join(" L")}`;
  let d = `M${points[0][0]},${points[0][1]}`;
  for (let i = 1; i < points.length - 1; i++) {
    const mx = (points[i][0] + points[i + 1][0]) / 2, my = (points[i][1] + points[i + 1][1]) / 2;
    d += ` Q${points[i][0]},${points[i][1]} ${mx},${my}`;
  }
  const last = points[points.length - 1];
  return `${d} L${last[0]},${last[1]}`;
}

// O quase branco dos desenhos antigos sumiria num fundo claro.
const corDe = (c) => (!c || /^#(f5f5f7|eaf1fa)$/i.test(c) ? PEN_COLORS[0][0] : c);

function strokeEl(s) {
  const p = document.createElementNS(NS, "path");
  p.setAttribute("d", s.shape === "ellipse" ? ellipsePath(s.points) : pathOf(s.points));
  p.setAttribute("fill", "none");
  p.setAttribute("stroke", corDe(s.color));
  p.setAttribute("stroke-width", s.width || 3);
  p.setAttribute("stroke-linecap", "round");
  p.setAttribute("stroke-linejoin", "round");
  p.setAttribute("vector-effect", "non-scaling-stroke");
  return p;
}

function ellipsePath([[x1, y1], [x2, y2]]) {
  const rx = (x2 - x1) / 2, ry = (y2 - y1) / 2, cx = x1 + rx, cy = y1 + ry;
  return `M${cx - rx},${cy} a${rx},${ry} 0 1,0 ${rx * 2},0 a${rx},${ry} 0 1,0 ${-rx * 2},0`;
}

/** Simplifica (Ramer–Douglas–Peucker) para guardar menos pontos sem perder a forma. */
function simplify(pts, eps = 1.2) {
  if (pts.length < 3) return pts;
  const [a, b] = [pts[0], pts[pts.length - 1]];
  let idx = 0, max = 0;
  const L = dist(a, b) || 1;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = Math.abs((b[1] - a[1]) * pts[i][0] - (b[0] - a[0]) * pts[i][1] + b[0] * a[1] - b[1] * a[0]) / L;
    if (d > max) { max = d; idx = i; }
  }
  if (max <= eps) return [a, b];
  return [...simplify(pts.slice(0, idx + 1), eps).slice(0, -1), ...simplify(pts.slice(idx), eps)];
}

/** Reconhece formas simples num traço. Devolve o traço substituto (ou o próprio traço). */
export function recognize(stroke) {
  const pts = stroke.points;
  if (pts.length < 4) return stroke;
  let len = 0;
  for (let i = 1; i < pts.length; i++) len += dist(pts[i - 1], pts[i]);
  const a = pts[0], b = pts[pts.length - 1];
  const chord = dist(a, b);
  if (len < 20) return stroke;
  // linha (ou seta, se terminar com um gancho curto)
  if (chord / len > 0.94) return { ...stroke, points: [a, b], shape: "line" };
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const x1 = Math.min(...xs), x2 = Math.max(...xs), y1 = Math.min(...ys), y2 = Math.max(...ys);
  const w = x2 - x1, hh = y2 - y1;
  const closed = chord < 0.2 * len && w > 12 && hh > 12;
  if (!closed) return stroke;
  // erro médio contra o retângulo e contra a elipse da caixa
  const cx = x1 + w / 2, cy = y1 + hh / 2, rx = w / 2, ry = hh / 2;
  let eRect = 0, eEll = 0;
  for (const [x, y] of pts) {
    eRect += Math.min(Math.abs(x - x1), Math.abs(x - x2), Math.abs(y - y1), Math.abs(y - y2));
    const k = Math.hypot((x - cx) / rx, (y - cy) / ry);
    eEll += Math.abs(k - 1) * Math.min(rx, ry);
  }
  eRect /= pts.length; eEll /= pts.length;
  const tol = Math.max(6, Math.min(w, hh) * 0.12);
  if (eRect < eEll && eRect < tol) return { ...stroke, points: [[x1, y1], [x2, y1], [x2, y2], [x1, y2], [x1, y1]], shape: "rect" };
  if (eEll < tol) return { ...stroke, points: [[x1, y1], [x2, y2]], shape: "ellipse" };
  return stroke;
}

/** Captura de traços no canvas enquanto a ferramenta de desenho está ativa. */
export class PenCapture {
  constructor(app) {
    this.app = app;
    this.color = PEN_COLORS[0][0];
    this.width = 3;
    this.shapes = true;
    this.pending = [];       // traços (coordenadas de mundo) do desenho em andamento
    this.layer = document.createElementNS(NS, "svg");
    this.layer.classList.add("yg-pen-layer");
    app.world.append(this.layer);
  }

  begin(e) {
    const app = this.app;
    clearTimeout(this.commitTimer);
    const stroke = { color: this.color, width: this.width, points: [] };
    const add = (ev) => { const p = app.toWorld(ev.clientX, ev.clientY); stroke.points.push([Math.round(p.x * 10) / 10, Math.round(p.y * 10) / 10]); };
    add(e);
    const el = strokeEl(stroke);
    this.layer.append(el);
    app.track(e, (ev) => { add(ev); el.setAttribute("d", pathOf(stroke.points)); }, () => {
      let s = { ...stroke, points: simplify(stroke.points) };
      if (this.shapes) s = recognize(s);
      el.remove();
      if (s.points.length > 1 || stroke.points.length > 1) { this.pending.push(s); this.layer.append(strokeEl(s)); }
      // traços próximos no tempo viram um único desenho
      this.commitTimer = setTimeout(() => this.commit(), 1100);
    });
  }

  commit() {
    clearTimeout(this.commitTimer);
    if (!this.pending.length) return;
    const all = this.pending.flatMap((s) => s.shape === "ellipse" ? s.points : s.points);
    const pad = 8;
    const x1 = Math.min(...all.map((p) => p[0])) - pad, y1 = Math.min(...all.map((p) => p[1])) - pad;
    const x2 = Math.max(...all.map((p) => p[0])) + pad, y2 = Math.max(...all.map((p) => p[1])) + pad;
    const w = Math.max(24, x2 - x1), hh = Math.max(24, y2 - y1);
    const strokes = this.pending.map((s) => ({ ...s, points: s.points.map(([x, y]) => [Math.round((x - x1) * 10) / 10, Math.round((y - y1) * 10) / 10]) }));
    this.pending = [];
    this.layer.replaceChildren();
    this.app.addDrawing({ x: x1, y: y1, w, h: hh, strokes, vw: w, vh: hh });
  }

  dispose() { this.commit(); this.layer.remove(); }
}

export class DrawingView {
  constructor(host, node) {
    this.host = host;
    this.node = node;
    this.svg = document.createElementNS(NS, "svg");
    this.svg.classList.add("yg-drawing-svg");
    host.append(this.svg);
    this.render();
  }

  render() {
    const n = this.node;
    this.svg.setAttribute("viewBox", `0 0 ${n.vw || n.w} ${n.vh || n.h}`);
    this.svg.setAttribute("preserveAspectRatio", "none");
    this.svg.replaceChildren(...(n.strokes || []).map(strokeEl));
  }

  isEditing() { return false; }
  focus() {}
  dispose() {}
}
