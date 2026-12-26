// Fotos de agentes e itens para os painéis, feitas com o mesmo renderizador da cena.
import { T, Malha } from "./malha.js";
import { MOVEIS } from "./moveis.js";
import { Personagem } from "./personagem.js";
import { lendaDe } from "./lendas.js";

const LUT = Uint8ClampedArray.from({ length: 4096 }, (_, i) => { const c = i / 4095; return 255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055); });
export class Estudio {
  constructor(r, mat) {
    this.r = r; this.mat = mat; this.cena = new T.Scene(); this.cam = new T.PerspectiveCamera(28, 1, 0.1, 30);
    const a = new T.DirectionalLight("#FFF1DC", 2.4), b = new T.DirectionalLight("#C9DAF2", 0.8); a.position.set(2, 4, 4); b.position.set(-4, 2, 1); this.cena.add(a, b, new T.HemisphereLight("#FFFFFF", "#D8C9B0", 1.5));
  }
  tirar(obj, cv, y, dist, giro = 0.35, alto = 0.12) {
    const w = cv.width, a = cv.height, rt = new T.WebGLRenderTarget(w, a, { samples: 4, type: T.HalfFloatType }); this.cena.add(obj);
    this.cam.aspect = w / a; this.cam.position.set(Math.sin(giro) * dist, y + dist * alto, Math.cos(giro) * dist); this.cam.lookAt(0, y, 0); this.cam.updateProjectionMatrix();
    const cor = this.r.getClearColor(new T.Color()), al = this.r.getClearAlpha(); this.r.setClearColor("#000000", 0); this.r.setRenderTarget(rt); this.r.clear(); this.r.render(this.cena, this.cam); const px = new Uint16Array(w * a * 4); this.r.readRenderTargetPixels(rt, 0, 0, w, a, px); this.r.setRenderTarget(null); this.r.setClearColor(cor, al); this.cena.remove(obj); rt.dispose();
    const k = cv.getContext("2d"), im = k.createImageData(w, a), F = T.DataUtils.fromHalfFloat; for (let l = 0; l < a; l++) for (let x = 0; x < w; x++) { const o = ((a - 1 - l) * w + x) * 4, d = (l * w + x) * 4, al2 = Math.min(1, F(px[o + 3])); for (let q = 0; q < 3; q++) im.data[d + q] = LUT[Math.min(4095, Math.max(0, (F(px[o + q]) / (al2 || 1)) * 4095)) | 0]; im.data[d + 3] = al2 * 255; } k.putImageData(im, 0, 0);
  }
  agente(a, itens, cats, cv) { const p = new Personagem(a, itens, cats); p.passo(0.4); const L = lendaDe(a), sobe = Math.max(0, p.alto - 2.05); this.tirar(p.raiz, cv, (L ? 1.32 : 1.2) + sobe * 0.6, (L ? 3.7 : 3.1) + sobe * 1.8, 0.3, 0.05); p.raiz.traverse((x) => x.geometry?.dispose()); }
  inteiro(a, itens, cats, cv) { const p = new Personagem(a, itens, cats); p.passo(0.4); const sobe = Math.max(0, p.alto - 2.05); this.tirar(p.raiz, cv, 1.02 + sobe * 0.5, 4.9 + sobe * 2.4, 0.35, 0.05); p.raiz.traverse((x) => x.geometry?.dispose()); }
  item(i, itens, cats, cv) {
    if (i.tipo === "roupa") {
      const a = { id: "manequim", numero: 1, skills: [], roupa: { [i.espaco]: i.id }, persona: { cores: ["#E9E1D2", "#CFC5B3"], corpo: { pele: "#DCCDB8", cabelo: i.espaco === "cabeca" ? "raspado" : "curto", corCabelo: "#B9A78E", altura: 1 } } }, p = new Personagem(a, itens, cats); p.passo(0.4);
      const [y, d, g] = { cabeca: [1.72, 1.75, 0.45], rosto: [1.55, 1.35, 0.3], tronco: [1.02, 2.2, 0.35], pernas: [0.5, 2.3, 0.5], pes: [0.2, 1.5, 0.8], acessorio: [1.15, 2.1, ["mochila", "capa", "asas", "aljava"].includes(i.modelo) ? 2.6 : 0.4] }[i.espaco] || [1, 3, 0.35], ALTO = { mago: 0.6, viking: 0.35, cartola: 0.3, cozinheiro: 0.3 }[i.modelo] || 0; this.tirar(p.raiz, cv, y + ALTO * 0.2, d + ALTO, g); p.raiz.traverse((x) => x.geometry?.dispose()); return;
    }
    const f = new Malha(), b = new Malha(), w = new Malha(), g = new T.Group(); (MOVEIS[i.modelo === "mesa" ? "mesa-quarto" : i.modelo] || MOVEIS.planta)(f, { ...i, n: 1, x: 1 }, b, w); for (const [m, t] of [[f, this.mat.fosco], [b, this.mat.brilho], [w, this.mat.agua]]) if (m.partes?.length ?? true) { try { g.add(m.malha(t, false)); } catch { /* camada vazia */ } }
    const cx = new T.Box3().setFromObject(g), c = cx.getCenter(new T.Vector3()), t = cx.getSize(new T.Vector3()).length(); g.position.set(-c.x, 0, -c.z); this.tirar(g, cv, c.y, t * 2.35, 0.6, 0.32); g.traverse((x) => x.geometry?.dispose());
  }
}
