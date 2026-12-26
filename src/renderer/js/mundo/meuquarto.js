// O quarto de quem usa o Yggdrasil: cada móvel é um objeto solto, que a pessoa arrasta, gira e guarda.
// Coordenadas do quarto em metros: z positivo é a parede do fundo, z negativo é a porta.
import { T, Malha } from "./malha.js";
import { MOVEIS } from "./moveis.js";

const TAM = { cama: [1.3, 2.1], mesa: [1.4, 0.7], cadeira: [0.55, 0.55], luz: [0.36, 0.36], tapete: [1.9, 1.4], planta: [0.5, 0.5], estante: [1.6, 0.38], pessoal: [0.7, 0.6] };
const MODELO = { arcade: [0.75, 0.75], aquario: [0.85, 0.45], poltrona: [0.85, 0.8], "tapete-redondo": [1.7, 1.7], "tapete-flor": [1.6, 1.6], pufe: [0.8, 0.8], "cadeira-balanco": [0.6, 0.95], "guarda-roupa": [1.38, 0.42], bau: [1, 0.5], "bau-blocos": [1.02, 0.6], lareira: [1.44, 0.5], piano: [1.46, 0.6], "tv-console": [1.5, 0.42], frigobar: [0.62, 0.6] };
const SOLIDOS = new Set(["cama", "mesa", "planta", "estante", "pessoal"]);
const naParede = (it) => (it.espaco === "quadro" ? 0.6 : it.modelo === "cordao" ? 1.68 : 0);
const lado = (it) => MODELO[it.modelo] || TAM[it.espaco] || [0.5, 0.5];
const limitar = (v, m) => Math.max(-m, Math.min(m, v));
const pegada = (it, r) => { const [w, d] = lado(it), c = Math.abs(Math.cos(r)), s = Math.abs(Math.sin(r)); return [(w * c + d * s) / 2, (w * s + d * c) / 2]; };

export const paraMundo = (b, m) => ({ x: b.x + m.x * Math.cos(b.r) + m.z * Math.sin(b.r), z: b.z - m.x * Math.sin(b.r) + m.z * Math.cos(b.r), r: m.r + b.r });
export const paraQuarto = (b, x, z) => { const dx = x - b.x, dz = z - b.z; return { x: dx * Math.cos(b.r) - dz * Math.sin(b.r), z: dx * Math.sin(b.r) + dz * Math.cos(b.r) }; };

/** Mantém o móvel dentro do quarto. Quadro e cordão de luzes grudam na parede mais próxima. */
export function encaixar(it, { x, z, r }) {
  const meia = naParede(it);
  if (!meia) { const [ex, ez] = pegada(it, r); return { x: limitar(x, 2.14 - ex), z: limitar(z, 2.19 - ez), r }; }
  const recuo = it.modelo === "cordao" ? 0.3 : 0, vira = it.modelo === "cordao" ? Math.PI : 0, fundo = 2.2 - z, esq = x + 2.15, dir = 2.15 - x;
  if (fundo <= esq && fundo <= dir) return { x: limitar(x, 2.12 - meia), z: 2.2 - recuo, r: Math.PI + vira };
  return esq < dir ? { x: -2.15 + recuo, z: limitar(z, 2.16 - meia), r: Math.PI / 2 + vira } : { x: 2.15 - recuo, z: limitar(z, 2.16 - meia), r: -Math.PI / 2 + vira };
}
export const giraLivre = (it) => !naParede(it);

export function solidosDoQuarto(base, moveis, itens) {
  return moveis.flatMap((m) => { const it = itens.get(m.item); if (!it || !SOLIDOS.has(it.espaco)) return []; const p = paraMundo(base, m), [ex, ez] = pegada(it, p.r); return [{ x0: p.x - ex, x1: p.x + ex, z0: p.z - ez, z1: p.z + ez }]; });
}

export function montarQuarto(base, voce, itens, mat) {
  const g = new T.Group(), f = new Malha();
  f.em(base.x, 0, base.z, base.r, (m) => {
    m.geo(new T.PlaneGeometry(4.3, 4.4), 0, 0.045, 0, voce.piso, -Math.PI / 2);
    m.cx(0, 0.62, 2.19, 4.26, 1.1, 0.03, voce.parede, 0, 0); for (const s of [-1, 1]) m.cx(s * 2.1, 0.62, 0, 0.03, 1.1, 4.38, voce.parede, 0, 0);
  });
  g.add(f.malha(mat.fosco));
  for (const mv of voce.moveis) {
    const it = itens.get(mv.item), fn = it && MOVEIS[it.modelo === "mesa" ? "mesa-quarto" : it.modelo]; if (!fn) continue;
    const a = new Malha(), b = new Malha(), c = new Malha(), o = new T.Group(); fn(a, { ...it, n: 1, x: 0, madeira: it.modelo === "cadeira" }, b, c);
    for (const [m, t, s] of [[a, mat.fosco, true], [b, mat.brilho, false], [c, mat.agua, false]]) if (m.n) o.add(m.malha(t, s));
    o.userData.item = it.id; posicionar(o, base, mv); g.add(o);
  }
  return g;
}
export function posicionar(o, base, m) { const p = paraMundo(base, m); o.position.set(p.x, 0.05, p.z); o.rotation.y = p.r; }
