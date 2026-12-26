// Minimapa: a planta é desenhada uma vez; os pontos, duas vezes por segundo.
import { h } from "../ui.js";

const T = 220;
export class Minimapa {
  constructor(cena) { this.c = cena; this.cv = h("canvas", { width: T * 2, height: T * 2, role: "img", "aria-label": "Mapa da ilha. Clique para ir até o lugar." }); this.el = h("div.mu-mapa", this.cv); this.cv.addEventListener("click", (e) => { const r = this.cv.getBoundingClientRect(), k = this.k * (r.width / (T * 2)); this.c.irPara((r.width / 2 - (e.clientX - r.left)) / k, (r.height / 2 - (e.clientY - r.top)) / k); }); this.t = setInterval(() => this.pintar(), 500); }
  // Norte para baixo: o mapa tem o mesmo lado da vista de cima.
  px(x, z) { return [T - x * this.k, T - z * this.k]; }
  fundo(p) {
    this.planta = p; const c = (this.base = document.createElement("canvas")); c.width = c.height = T * 2; const k = c.getContext("2d"), N = p.costa.length; this.k = (T - 12) / Math.max(...p.costa);
    k.beginPath(); p.costa.forEach((r, i) => { const a = (i / N) * Math.PI * 2, [x, y] = this.px(Math.sin(a) * r, Math.cos(a) * r); k.lineTo(x, y); }); k.closePath(); k.fillStyle = "#8FA070"; k.fill();
    const ret = (q, cor) => { const [a, b] = this.px(q.x1, q.z1); k.fillStyle = cor; k.fillRect(a, b, (q.x1 - q.x0) * this.k, (q.z1 - q.z0) * this.k); }; for (const q of p.pisos) if (q.rua) ret(q, "#C4C1B2"); for (const q of p.predios) { ret(q, "#4A5551"); }
    k.beginPath(); k.arc(T, T, 26, 0, 7); k.fillStyle = "#3F5B32"; k.fill();
  }
  pintar() {
    const c = this.c; if (!c.planta || this.el.hidden || document.hidden) return; if (this.planta !== c.planta) this.fundo(c.planta); const k = this.cv.getContext("2d"); k.clearRect(0, 0, T * 2, T * 2); k.drawImage(this.base, 0, 0);
    for (const [id, g] of c.ag) { const e = c.estado.get(id)?.estado, [x, y] = this.px(g.pos.x, g.pos.z); k.beginPath(); k.arc(x, y, id === c.escolhido ? 9 : 5, 0, 7); k.fillStyle = e === "precisa" ? "#D9A32B" : ["trabalhando", "conversando", "reuniao"].includes(e) ? "#1F4E79" : "#F0F2EE"; k.fill(); k.lineWidth = 2; k.strokeStyle = "#1E2523"; k.stroke(); }
    const v = c.modo === "visao", p = v ? c.foco : c.eu.pos, a = v ? c.giro + Math.PI : c.olhoGiro, [x, y] = this.px(p.x, p.z); k.save(); k.translate(x, y); k.rotate(-a); k.fillStyle = "#1E252344"; k.beginPath(); k.moveTo(0, 0); k.arc(0, 0, 60, -Math.PI / 2 - 0.45, -Math.PI / 2 + 0.45); k.fill(); k.fillStyle = "#1E2523"; k.beginPath(); k.moveTo(0, -13); k.lineTo(9, 9); k.lineTo(0, 4); k.lineTo(-9, 9); k.fill(); k.restore();
  }
  fechar() { clearInterval(this.t); }
}
