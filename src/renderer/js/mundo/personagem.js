// Corpo, roupa, medalhas e movimentos de cada agente.
import { T, Malha } from "./malha.js";
import { capa, lendaDe } from "./lendas.js";
import { ACESSORIO, CABECA, CINTURA, COBRE, PERNAS, PES, ROSTO, TRONCO, manga as corManga } from "./roupas.js";

const ATLAS = { lado: 1024, cel: 64, usos: new Map(), prox: 0 };
function medalhaUV(skill, cat) {
  const chave = `${skill}|${cat.id}`; let n = ATLAS.usos.get(chave);
  if (!ATLAS.cv) { ATLAS.cv = document.createElement("canvas"); ATLAS.cv.width = ATLAS.cv.height = ATLAS.lado; ATLAS.tex = new T.CanvasTexture(ATLAS.cv); ATLAS.tex.colorSpace = T.SRGBColorSpace; ATLAS.tex.flipY = false; ATLAS.tex.anisotropy = 8; ATLAS.mat = new T.MeshStandardMaterial({ map: ATLAS.tex, transparent: true, alphaTest: 0.4, roughness: 0.35, metalness: 0.25 }); }
  if (n === undefined) { n = ATLAS.prox++ % 256; ATLAS.usos.set(chave, n); desenharMedalha(ATLAS.cv.getContext("2d"), (n % 16) * 64, ((n / 16) | 0) * 64, 64, skill, cat); ATLAS.tex.needsUpdate = true; }
  return [(n % 16) / 16, ((n / 16) | 0) / 16];
}
export const siglaSkill = (s) => { const p = s.split(/[-_.\s]+/).filter(Boolean); return (p.length > 1 ? p[0][0] + p[1][0] : s.slice(0, 2)).toUpperCase(); };
/** Mesmo desenho no peito do personagem e na ficha: anel com a cor da categoria, símbolo e sigla da skill. */
export function desenharMedalha(k, x, y, t, skill, cat) {
  const c = t / 2; k.save(); k.clearRect(x, y, t, t); k.translate(x + c, y + c); k.scale(t / 64, t / 64);
  k.fillStyle = "#E4BE55"; k.beginPath(); for (let i = 0; i < 32; i++) { const r = i % 2 ? 28 : 31, a = (i / 32) * Math.PI * 2; k.lineTo(Math.cos(a) * r, Math.sin(a) * r); } k.fill();
  k.fillStyle = cat.cor; k.beginPath(); k.arc(0, 0, 24, 0, 7); k.fill(); k.strokeStyle = "#FFF6DD"; k.lineWidth = 2; k.stroke();
  k.strokeStyle = k.fillStyle = "#FFF6DD"; k.lineWidth = 2.4; k.lineJoin = k.lineCap = "round"; k.beginPath();
  const S = { cubo: () => { k.moveTo(0, -18); k.lineTo(8, -14); k.lineTo(8, -5); k.lineTo(0, -1); k.lineTo(-8, -5); k.lineTo(-8, -14); k.closePath(); k.moveTo(-8, -14); k.lineTo(0, -10); k.lineTo(8, -14); k.moveTo(0, -10); k.lineTo(0, -1); }, play: () => { k.moveTo(-5, -17); k.lineTo(8, -10); k.lineTo(-5, -3); k.closePath(); }, onda: () => { k.moveTo(-12, -9); k.bezierCurveTo(-6, -20, -3, -18, 0, -9); k.bezierCurveTo(4, 0, 7, -1, 12, -10); }, fala: () => { k.roundRect(-10, -18, 20, 12, 4); k.moveTo(-3, -6); k.lineTo(-5, -1); k.lineTo(2, -6); }, rede: () => { k.arc(0, -16, 3, 0, 7); k.moveTo(-5, -5); k.arc(-8, -5, 3, 0, 7); k.moveTo(11, -5); k.arc(8, -5, 3, 0, 7); k.moveTo(-2, -13); k.lineTo(-6, -7); k.moveTo(2, -13); k.lineTo(6, -7); }, celular: () => { k.roundRect(-6, -19, 12, 18, 3); k.moveTo(-1, -4); k.lineTo(1, -4); }, chaves: () => { k.moveTo(-5, -17); k.lineTo(-11, -10); k.lineTo(-5, -3); k.moveTo(5, -17); k.lineTo(11, -10); k.lineTo(5, -3); }, lapis: () => { k.moveTo(-8, -2); k.lineTo(-6, -8); k.lineTo(5, -19); k.lineTo(9, -15); k.lineTo(-2, -4); k.closePath(); }, estrela: () => { for (let i = 0; i < 10; i++) { const r = i % 2 ? 4 : 9, a = (i / 10) * Math.PI * 2 - Math.PI / 2; k.lineTo(Math.cos(a) * r, -10 + Math.sin(a) * r); } k.closePath(); } };
  (S[cat.simbolo] || S.estrela)(); k.stroke();
  k.font = "700 17px 'Segoe UI', sans-serif"; k.textAlign = "center"; k.textBaseline = "middle"; k.fillText(siglaSkill(skill), 0, 12); k.restore();
}

const PELE = "#E8B998";
function vestir(a, it) {
  const lenda = lendaDe(a); if (lenda) return vestirLenda(a, it, lenda);
  const c = a.persona.corpo, [c1, c2] = a.persona.cores, v = (e) => it.get(a.roupa[e]), pele = c.pele || PELE;
  const T0 = v("tronco") || { modelo: "camisa", cor: c1 }, perna = v("pernas")?.cor || c2, pe = v("pes")?.cor || "#4A4038", cab = v("cabeca"), rosto = v("rosto"), ac = v("acessorio");
  const tr = new Malha();
  tr.cap(0, 0.3, 0, 0.17, 0.24, T0.cor); tr.esf(0, 0.08, 0, 0.165, perna, 1, 0.7, 0.92); tr.cil(0, 0.6, 0, 0.06, 0.07, 0.1, pele);
  if (T0.modelo === "camisa") { tr.toro(0, 0.55, 0, 0.082, 0.024, "#FFF8EC", Math.PI / 2); for (let i = 0; i < 3; i++) tr.esf(0, 0.42 - i * 0.1, 0.17, 0.011, "#FFF8EC", 1, 1, 1, 6); }
  if (T0.modelo === "listrada") for (let i = 0; i < 4; i++) tr.toro(0, 0.18 + i * 0.085, 0, 0.163, 0.013, T0.cor2, Math.PI / 2);
  if (T0.modelo === "moletom") { tr.toro(0, 0.53, -0.02, 0.105, 0.05, T0.cor, Math.PI / 2 + 0.2); tr.cx(0, 0.22, 0.15, 0.2, 0.11, 0.05, T0.cor, 0, 0.02); for (const s of [-1, 1]) tr.cil(s * 0.035, 0.42, 0.17, 0.006, 0.006, 0.12, "#FFF8EC", 6); }
  if (T0.modelo === "blazer") { tr.cx(0, 0.38, 0.145, 0.11, 0.32, 0.05, T0.cor2 || "#FFF", 0, 0.01); for (const s of [-1, 1]) tr.cx(s * 0.075, 0.42, 0.165, 0.05, 0.24, 0.03, T0.cor, 0, 0.01, 0, s * 0.28); tr.cap(0, 0.2, 0, 0.18, 0.12, T0.cor); }
  if (T0.modelo === "colete") { tr.cap(0, 0.29, 0, 0.178, 0.18, T0.cor); for (const s of [-1, 1]) tr.cx(s * 0.08, 0.34, 0.165, 0.035, 0.34, 0.03, T0.cor2 || "#FFF", 0, 0.01); }
  TRONCO[T0.modelo]?.(tr, T0); CINTURA[v("pernas")?.modelo]?.(tr, v("pernas")); ACESSORIO[ac?.modelo]?.(tr, ac);
  if (ac?.modelo === "cachecol") { tr.toro(0, 0.56, 0, 0.1, 0.045, ac.cor, Math.PI / 2); tr.cx(0.07, 0.4, 0.17, 0.08, 0.28, 0.035, ac.cor, 0, 0.012); }
  if (ac?.modelo === "gravata") { tr.cx(0, 0.52, 0.12, 0.05, 0.045, 0.04, ac.cor, 0, 0.01, 0.4); tr.cx(0, 0.38, 0.178, 0.06, 0.25, 0.02, ac.cor, 0, 0.008); }
  if (ac?.modelo === "mochila") { tr.cx(0, 0.34, -0.23, 0.3, 0.4, 0.17, ac.cor, 0, 0.06); tr.cx(0, 0.26, -0.33, 0.2, 0.16, 0.06, ac.cor, 0, 0.03); for (const s of [-1, 1]) tr.cx(s * 0.11, 0.4, 0.13, 0.035, 0.3, 0.06, ac.cor, 0, 0.01); }
  const ca = new Malha(), H = 0.2; // cabeça com centro em y=0.17
  ca.esf(0, 0.17, 0, H, pele, 0.96, 1, 0.94, 22); for (const s of [-1, 1]) { ca.esf(s * 0.19, 0.15, 0, 0.038, pele, 0.6, 1, 0.8, 8); ca.esf(s * 0.07, 0.175, 0.176, 0.023, "#2A2320", 0.85, 1.3, 0.5, 10); ca.esf(s * 0.063, 0.187, 0.188, 0.007, "#FFFFFF", 1, 1, 0.5, 6); ca.cx(s * 0.07, 0.228, 0.172, 0.052, 0.011, 0.014, c.corCabelo, 0, 0.003, 0, -s * 0.08); ca.esf(s * 0.11, 0.115, 0.158, 0.026, "#E08E78", 1, 0.6, 0.25, 8); }
  ca.esf(0, 0.135, 0.19, 0.017, pele, 1, 0.8, 0.9, 8); ca.toro(0, 0.108, 0.17, 0.032, 0.0065, "#8C4A3A", 0, 0, -Math.PI);
  const k = c.corCabelo, tampa = cab && COBRE.has(cab.modelo);
  if (c.cabelo !== "raspado") { ca.esf(0, 0.215, -0.03, 0.212, k, 0.99, tampa ? 0.7 : 0.9, 0.98, 18); }
  else ca.esf(0, 0.2, -0.018, 0.202, k, 0.97, 0.94, 0.95, 18);
  if (!tampa && c.cabelo !== "raspado") for (let i = 0; i < 5; i++) ca.esf(-0.11 + i * 0.055, 0.315 - Math.abs(i - 2) * 0.012, 0.11, 0.055, k, 1.1, 0.75, 1, 8);
  if (c.cabelo === "medio" || c.cabelo === "longo") { const b = c.cabelo === "longo" ? 0.2 : 0.06; ca.cx(0, 0.06 - b / 2, -0.135, 0.36, 0.26 + b, 0.13, k, 0, 0.055); for (const s of [-1, 1]) ca.cap(s * 0.175, 0.1 - b / 3, -0.03, 0.045, 0.14 + b * 0.6, k); }
  if (c.cabelo === "coque" && !tampa) ca.esf(0, 0.42, -0.06, 0.085, k);
  if (c.cabelo === "cacheado" && !tampa) for (let i = 0; i < 16; i++) { const g = i * 2.4, y = 0.2 + (i % 4) * 0.055; ca.esf(Math.sin(g) * 0.19, y, Math.cos(g) * 0.15 - 0.05, 0.07, k, 1, 1, 1, 8); }
  if (c.cabelo === "topete" && !tampa) for (let i = 0; i < 4; i++) ca.esf(-0.06 + i * 0.04, 0.37 + i * 0.012, 0.08, 0.068, k, 1, 1, 1.1, 8);
  if (cab) { const q = cab.cor; CABECA[cab.modelo]?.(ca, cab);
    if (cab.modelo === "gorro") { ca.esf(0, 0.255, -0.015, 0.222, q, 1, 0.78, 1, 18); ca.toro(0, 0.25, -0.01, 0.2, 0.035, q, Math.PI / 2 + 0.08); ca.esf(0, 0.44, -0.02, 0.045, "#FFF3DF"); }
    if (cab.modelo === "bone") { ca.esf(0, 0.25, -0.015, 0.22, q, 1, 0.74, 1, 18); ca.cx(0, 0.25, 0.24, 0.24, 0.02, 0.18, q, 0, 0.008, 0.12); }
    if (cab.modelo === "chapeu") { ca.cil(0, 0.3, -0.01, 0.36, 0.38, 0.022, q, 28); ca.cil(0, 0.38, -0.01, 0.16, 0.205, 0.17, q, 22); ca.cil(0, 0.33, -0.01, 0.208, 0.21, 0.045, cab.cor2, 22); }
    if (cab.modelo === "capacete") { ca.esf(0, 0.255, -0.01, 0.235, q, 1, 0.76, 1.03, 20); ca.cil(0, 0.26, 0.03, 0.25, 0.26, 0.022, q, 24); ca.cx(0, 0.38, -0.01, 0.05, 0.12, 0.38, q, 0, 0.02); }
    if (cab.modelo === "coroa") { ca.cil(0, 0.4, -0.02, 0.17, 0.15, 0.08, q, 18); for (let i = 0; i < 6; i++) ca.cil(Math.sin(i * 1.047) * 0.155, 0.475, -0.02 + Math.cos(i * 1.047) * 0.155, 0.001, 0.045, 0.1, q, 4); } }
  const lente = rosto && !ROSTO[rosto.modelo]; if (rosto) ROSTO[rosto.modelo]?.(ca, rosto);
  if (lente) for (const s of [-1, 1]) { if (rosto.modelo === "oculos") ca.toro(s * 0.074, 0.175, 0.195, 0.047, 0.008, rosto.cor); else ca.cx(s * 0.074, 0.178, 0.195, 0.11, 0.07, 0.025, rosto.cor, 0, 0.02); ca.cx(s * 0.155, 0.185, 0.1, 0.01, 0.012, 0.2, rosto.cor, 0, 0.002); }
  if (lente) ca.cx(0, 0.182, 0.2, 0.05, 0.01, 0.01, rosto.cor, 0, 0.002);
  if (ac?.modelo === "fone") { ca.toro(0, 0.19, 0, 0.225, 0.018, ac.cor, 0, 0, Math.PI); for (const s of [-1, 1]) ca.cil(s * 0.215, 0.17, 0, 0.065, 0.065, 0.055, ac.cor2, 16, 0, Math.PI / 2); }
  const braco = new Malha(), manga = corManga(T0, pele); braco.cap(0, -0.13, 0, 0.055, 0.2, manga); braco.cap(0, -0.32, 0, 0.044, 0.06, pele); braco.esf(0, -0.4, 0.005, 0.053, pele, 1, 1.05, 1, 10);
  const pern = new Malha(), P = v("pernas"), S = v("pes");
  if (PERNAS[P?.modelo]) PERNAS[P.modelo](pern, P, pele); else pern.cap(0, -0.25, 0, 0.075, 0.3, perna);
  if (PES[S?.modelo]) PES[S.modelo](pern, S, pele); else { pern.cx(0, -0.5, 0.035, 0.13, 0.09, 0.24, pe, 0, 0.035); pern.cx(0, -0.545, 0.035, 0.135, 0.022, 0.25, "#F3EDE1", 0, 0.008); }
  return { tr, ca, braco, pern, capaCor: ac?.modelo === "capa" ? [ac.cor, ac.cor2] : null };
}

/** Personagem conhecido: a aparência dele vale sempre; da loja aparecem só os acessórios que não a escondem. */
function vestirLenda(a, it, L) {
  if (L.blocos) return vestirBlocos(a, it, L);
  const tr = new Malha(), ca = new Malha(), luz = new Malha(), luzCa = new Malha(), braco = new Malha(), pern = new Malha(), H = 0.2, ac = it.get(a.roupa.acessorio);
  tr.cap(0, 0.3, 0, 0.17, 0.24, L.tronco); tr.esf(0, 0.08, 0, 0.165, L.perna, 1, 0.7, 0.92); tr.cil(0, 0.6, 0, 0.06, 0.07, 0.1, L.pele);
  ca.esf(0, 0.17, 0, H, L.pele, 0.96, 1, 0.94, 22);
  if (!L.mascara) {
    for (const s of [-1, 1]) { ca.esf(s * 0.19, 0.15, 0, 0.038, L.pele, 0.6, 1, 0.8, 8); if (L.sem === "olhoE" && s < 0) continue; ca.esf(s * 0.07, 0.175, 0.176, 0.023, "#2A2320", 0.85, 1.3, 0.5, 10); ca.esf(s * 0.063, 0.187, 0.188, 0.007, "#FFFFFF", 1, 1, 0.5, 6); }
    ca.esf(0, 0.135, 0.19, 0.019, L.pele, 1, 0.85, 0.9, 8); if (!L.holo) ca.toro(0, 0.103, 0.172, 0.028, 0.006, "#7C4034", 0, 0, -Math.PI);
  }
  L.tr(tr, luz); L.ca(ca, luzCa);
  if (ac?.modelo === "cachecol") { tr.toro(0, 0.56, 0, 0.12, 0.045, ac.cor, Math.PI / 2); tr.cx(0.07, 0.4, 0.2, 0.08, 0.28, 0.035, ac.cor, 0, 0.012); }
  if (ac?.modelo === "mochila" && !L.capaCor) { tr.cx(0, 0.34, -0.23, 0.3, 0.4, 0.17, ac.cor, 0, 0.06); tr.cx(0, 0.26, -0.33, 0.2, 0.16, 0.06, ac.cor, 0, 0.03); }
  const mao = L.mascara || L.metal ? L.manga : L.pele; braco.cap(0, -0.13, 0, 0.057, 0.2, L.manga); braco.cap(0, -0.32, 0, 0.046, 0.06, mao); if (L.metal) braco.cil(0, -0.27, 0, 0.062, 0.058, 0.09, "#D9B23C", 12); braco.esf(0, -0.4, 0.005, 0.053, mao, 1, 1.05, 1, 10);
  pern.cap(0, -0.25, 0, 0.075, 0.3, L.perna); pern.cx(0, -0.5, 0.035, 0.13, 0.09, 0.24, L.pe, 0, 0.035); pern.cx(0, -0.545, 0.035, 0.135, 0.022, 0.25, L.holo ? "#D6F8FF" : "#2A2420", 0, 0.008);
  return { tr, ca, braco, pern, luz, luzCa, lenda: L };
}

/** Povo de blocos: mesmo esqueleto dos outros (as poses não mudam), corpo todo em caixas. */
function vestirBlocos(a, it, L) {
  const tr = new Malha(), ca = new Malha(), luz = new Malha(), luzCa = new Malha(), braco = new Malha(), pern = new Malha(), ac = it.get(a.roupa.acessorio);
  const { tw = 0.36, tp = 0.2, bw = 0.12 } = L, bl = (m, x, y, z, w, h, d, cor) => m.cx(x, y, z, w, h, d, cor, 0, 0);
  bl(tr, 0, 0.29, 0, tw, 0.58, tp, L.tronco); if (L.cabeca) L.cabeca(ca, luzCa); else bl(ca, 0, 0.17, 0, 0.4, 0.4, 0.4, L.pele);
  L.tr(tr, luz); L.ca(ca, luzCa);
  bl(braco, 0, -0.11, 0, bw, 0.36, bw + 0.02, L.manga); bl(braco, 0, -0.37, 0, bw - 0.01, 0.16, bw + 0.01, L.pele); L.braco?.(braco);
  const lp = tw / 2 - 0.008; bl(pern, 0, -0.21, 0, lp, 0.44, Math.min(tp, 0.2), L.perna); bl(pern, 0, -0.495, 0.015, lp + 0.004, 0.13, Math.min(tp, 0.2) + 0.04, L.pe);
  if (ac?.modelo === "cachecol") { bl(tr, 0, 0.555, 0, tw + 0.05, 0.075, tp + 0.09, ac.cor); bl(tr, tw / 2 - 0.045, 0.4, tp / 2 + 0.04, 0.07, 0.26, 0.03, ac.cor); }
  if (ac?.modelo === "mochila") { const z = -tp / 2 - (L.costas || 0.1); bl(tr, 0, 0.34, z, 0.3, 0.38, 0.16, ac.cor); bl(tr, 0, 0.26, z - 0.1, 0.2, 0.16, 0.05, ac.cor); for (const s of [-1, 1]) bl(tr, s * (tw / 2 - 0.03), 0.42, tp / 2 + 0.012, 0.03, 0.3, 0.02, ac.cor); }
  return { tr, ca, braco, pern, luz, luzCa, lenda: L };
}

let MATERIAL, BRILHO, HOLO;
export class Personagem {
  constructor(a, itens, categorias) {
    BRILHO ||= new T.MeshBasicMaterial({ vertexColors: true, toneMapped: false }); HOLO ||= new T.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.72 });
    MATERIAL ||= new T.MeshLambertMaterial({ vertexColors: true });
    this.a = a; this.raiz = new T.Group(); this.corpo = new T.Group(); this.raiz.add(this.corpo); this.raiz.userData.agente = a.id;
    this.estado = "livre"; this.pose = "pe"; this.fase = (a.numero || 0) * 1.7; this.pontos = null; this.t = this.fase; this.mistura = 1; this.falando = 0; this.y = 0;
    this.vestir(a, itens, categorias);
  }
  vestir(a, itens, categorias) {
    this.a = a; this.naMao = this.objeto = null; for (const o of [...this.corpo.children]) { o.traverse((x) => x.geometry?.dispose()); this.corpo.remove(o); }
    const p = vestir(a, itens), L = p.lenda, MAT = L?.holo ? HOLO : MATERIAL, mk = (m) => { const o = new T.Mesh(m.montar(), MAT); o.castShadow = true; o.receiveShadow = true; return o; };
    this.tronco = mk(p.tr); this.cabeca = mk(p.ca); this.cabeca.position.y = 0.62; this.tronco.add(this.cabeca); this.tronco.position.y = 0.6;
    const bg = p.braco.montar(), pg = p.pern.montar(); const m2 = (g) => { const o = new T.Mesh(g, MAT); o.castShadow = true; return o; };
    this.bE = m2(bg); this.bD = m2(bg); this.pE = m2(pg); this.pD = m2(pg); this.bE.position.set(-0.215, 0.49, 0); this.bD.position.set(0.215, 0.49, 0); this.tronco.add(this.bE, this.bD);
    this.pE.position.set(-0.085, 0.58, 0); this.pD.position.set(0.085, 0.58, 0); this.corpo.add(this.tronco, this.pE, this.pD);
    if (L?.blocos) { const { tw = 0.36, bw = 0.12 } = L, x = (tw + bw) / 2 + 0.006; this.bE.position.x = -x; this.bD.position.x = x; this.pE.position.x = -tw / 4; this.pD.position.x = tw / 4; }
    const alt = 1.12 * (L?.altura || a.persona.corpo.altura || 1); this.corpo.scale.set(alt * (L?.largo || 1), alt, alt * (L?.largo || 1));
    this.escala = this.corpo.scale.clone(); this.manto = this.arma = null; this.alto = L?.blocos ? alt * (1.22 + (L.alto || 0.37)) + 0.06 : 0;
    const cc = L ? L.capaCor : p.capaCor; if (cc) { const m = new Malha(); capa(m, ...cc); this.manto = mk(m); this.manto.position.set(0, 0.56, -0.04); this.tronco.add(this.manto); }
    if (L) {
      if (L.semMao) { const g = new Malha(); g.cap(0, -0.13, 0, 0.057, 0.2, L.manga); g.cil(0, -0.29, 0, 0.055, 0.05, 0.1, "#D9B23C", 12); this.bE.geometry.dispose(); this.bE.geometry = g.montar(); }
      for (const [m, pai] of [[p.luz, this.tronco], [p.luzCa, this.cabeca]]) if (m.n) pai.add(new T.Mesh(m.montar(), BRILHO));
      if (L.mao) { const m = new Malha(), b = new Malha(); L.mao(m, b); this.arma = new T.Group(); this.arma.add(mk(m)); if (b.n) this.arma.add(new T.Mesh(b.montar(), BRILHO)); this.arma.position.set(0, -0.4, 0.05); this.bD.add(this.arma); }
    }
    // Medalhas: uma por skill instalada. Nove no peito; o restante segue nas costas.
    const sk = a.skills || []; this.medalhas = null;
    if (sk.length) {
      const pos = [], uv = [], nor = [], idx = [], cats = new Map(categorias.map((c) => [c.id, c]));
      sk.slice(0, 27).forEach((s, i) => { const frente = i < 9, j = frente ? i : i - 9, cols = frente ? 3 : 4, lin = (j / cols) | 0, n = Math.min(cols, (frente ? Math.min(9, sk.length) : sk.length - 9) - lin * cols), ang = ((j % cols) - (n - 1) / 2) * 0.42 + (frente ? 0 : Math.PI), y = 0.47 - lin * 0.098, r = 0.203, t = 0.052, [u, v] = medalhaUV(s.nome, cats.get(s.categoria) || categorias[categorias.length - 1]);
        const b = pos.length / 3;
        if (L?.blocos) { const s = frente ? 1 : -1, m = frente ? 0.046 : 0.04, x = s * ((j % cols) - (n - 1) / 2) * (frente ? 0.1 : 0.086), z = s * ((L.tp || 0.2) / 2 + (frente ? 0.024 : L.costas || 0.02)); for (const [q, w] of [[-1, 1], [1, 1], [1, -1], [-1, -1]]) { pos.push(x + s * q * m, y + w * m, z); nor.push(0, 0, s); uv.push(u + (q + 1) / 32, v + (1 - w) / 32); } idx.push(b, b + 2, b + 1, b, b + 3, b + 2); return; }
        const nx = Math.sin(ang), nz = Math.cos(ang), tx = nz, tz = -nx; for (const [q, w] of [[-1, 1], [1, 1], [1, -1], [-1, -1]]) { pos.push(nx * r + tx * q * t, y + w * t, nz * r + tz * q * t); nor.push(nx, 0, nz); uv.push(u + (q + 1) / 32, v + (1 - w) / 32); } idx.push(b, b + 2, b + 1, b, b + 3, b + 2); });
      const g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(pos, 3)); g.setAttribute("normal", new T.Float32BufferAttribute(nor, 3)); g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
      this.medalhas = new T.Mesh(g, ATLAS.mat); this.tronco.add(this.medalhas);
    }
  }
  get pos() { return this.raiz.position; }
  andar(pontos, destino, aoChegar, calmo) { this.pontos = pontos; this.i = 1; this.destino = destino; this.aoChegar = aoChegar; let d = 0; for (let i = 1; i < pontos.length; i++) d += Math.hypot(pontos[i].x - pontos[i - 1].x, pontos[i].z - pontos[i - 1].z); this.vel = Math.max(1.7, Math.min(5.2, d / 18)); if (calmo) this.vel = 1.45; this.pose = "anda"; }
  /** Livro, regador ou caneca na mão: aparece só durante a atividade. */
  segurar(q) {
    if (q === this.naMao) return; this.naMao = q; if (this.objeto) { this.objeto.removeFromParent(); this.objeto.geometry.dispose(); this.objeto = null; } if (!q) return;
    const m = new Malha();
    if (q === "ler") { for (const s of [-1, 1]) { m.cx(s * 0.085, 0.27, 0.36, 0.17, 0.018, 0.23, "#B5533C", 0, 0.004, 0.75, s * 0.16); m.cx(s * 0.08, 0.285, 0.352, 0.15, 0.016, 0.21, "#FBF6EC", 0, 0.004, 0.75, s * 0.16); } }
    if (q === "regar") { m.cil(0.2, 0.2, 0.42, 0.08, 0.09, 0.16, "#6A8E7F", 14); m.cil(0.2, 0.22, 0.56, 0.014, 0.022, 0.2, "#6A8E7F", 8, 1.1); m.toro(0.2, 0.3, 0.4, 0.06, 0.012, "#4F6E61", 0, Math.PI / 2, Math.PI); }
    this.objeto = new T.Mesh(m.montar(), MATERIAL); this.objeto.castShadow = true; this.tronco.add(this.objeto);
  }
  colocar(l) { this.pontos = null; this.destino = l; this.pos.set(l.x, 0, l.z); this.raiz.rotation.y = l.r; this.pose = l.deitado ? "deita" : l.sentado ? "senta" : "pe"; }
  /** Avança o movimento. `dt` em segundos. */
  passo(dt) {
    this.t += dt; const t = this.t;
    if (this.pontos) this.pose = this.parado ? "pe" : "anda";
    if (this.pontos && this.parado) this.virar(Math.atan2(this.parado.x - this.pos.x, this.parado.z - this.pos.z), dt * 6);
    else if (this.pontos) {
      let resta = this.vel * dt;
      while (resta > 0 && this.pontos) { const p = this.pontos[this.i], dx = p.x - this.pos.x, dz = p.z - this.pos.z, d = Math.hypot(dx, dz); if (d > 0.02) this.virar(Math.atan2(dx, dz), dt * 9); if (d <= resta) { this.pos.x = p.x; this.pos.z = p.z; resta -= d; if (++this.i >= this.pontos.length) { const f = this.aoChegar; this.colocar(this.destino); f?.(); } } else { this.pos.x += (dx / d) * resta; this.pos.z += (dz / d) * resta; resta = 0; } }
    } else if (this.olhar) this.virar(Math.atan2(this.olhar.x - this.pos.x, this.olhar.z - this.pos.z), dt * 5);
    else if (this.destino && this.pose !== "anda") this.virar(this.destino.r, dt * 5);
    const s = Math.sin, alvo = { pe: [0, 0], b1: 0, b2: 0, bz: 0.1, y: 0, inc: 0, cab: s(t * 0.7) * 0.05, cx: 0, deita: 0 };
    if (this.pose === "anda") { const f = t * this.vel * 3.1; alvo.pe = [s(f) * 0.65, -s(f) * 0.65]; alvo.b1 = -s(f) * 0.55; alvo.b2 = s(f) * 0.55; alvo.y = Math.abs(s(f)) * 0.03; alvo.inc = 0.05; }
    else if (this.pose === "senta") { alvo.pe = [-1.5, -1.5]; alvo.y = -0.16; alvo.b1 = alvo.b2 = -0.55;
      if (this.estado === "trabalhando") { alvo.b1 = -1.25 + s(t * 11) * 0.07; alvo.b2 = -1.25 + s(t * 13 + 1) * 0.07; alvo.bz = -0.12; alvo.inc = 0.08; alvo.cx = 0.06 + s(t * 0.9) * 0.04; }
      if (this.destino?.cafe && s(t * 0.5) > 0.3) { alvo.b2 = -1.9; } }
    else if (this.pose === "deita") { alvo.deita = 1; alvo.y = 0; alvo.b1 = alvo.b2 = 0; alvo.bz = 0.05; }
    else { alvo.b1 = s(t * 0.9) * 0.05; alvo.b2 = -alvo.b1; if (this.estado === "comprando") { alvo.b1 = -1.2 + s(t * 2) * 0.2; alvo.cx = 0.12; } }
    const faz = !this.pontos && this.falando <= 0 && this.estado === "livre" ? this.destino?.acao : null; this.segurar(faz === "ler" || faz === "regar" ? faz : null);
    if (faz === "ler") { alvo.b1 = alvo.b2 = -0.95; alvo.bz = -0.22; alvo.cx = 0.3; alvo.cab = s(t * 0.8) * 0.12; }
    if (faz === "regar") { alvo.b2 = -1.05 + s(t * 1.6) * 0.12; alvo.bz = 0.02; alvo.inc = 0.14; alvo.cx = 0.2; }
    if (faz === "jogar") { alvo.cx = 0.24; alvo.b1 = -0.7; alvo.b2 = s(t * 0.45) > 0.55 ? -1.35 + s(t * 3) * 0.08 : -0.7; }
    if (faz === "alongar") { const f = s(t * 0.55); alvo.b1 = alvo.b2 = f > 0 ? -2.9 : -0.2; alvo.bz = f > 0 ? 0.15 : 1.15; alvo.inc = f > 0 ? 0 : -f * 0.55; }
    if (this.estado === "papo" && !this.pontos) { alvo.cab = s(t * 0.9) * 0.1; if (s(t * 0.37) > 0.35) { alvo.b1 = -0.95 + s(t * 3.4) * 0.22; } }
    if (this.falando > 0) { this.falando -= dt; alvo.b2 = -0.9 + s(t * 6) * 0.35; alvo.b1 = this.pose === "senta" ? -0.8 + s(t * 4.3) * 0.2 : s(t * 3) * 0.2; alvo.cab = s(t * 3.1) * 0.12; alvo.cx = s(t * 7) * 0.05; }
    if (this.estado === "precisa") { alvo.b2 = -3.0 + s(t * 5) * 0.12; }
    if (this.festa > 0) { this.festa -= dt; alvo.b1 = alvo.b2 = -2.8; alvo.y += Math.abs(s(t * 7)) * 0.22; }
    const k = Math.min(1, dt * (this.pose === "anda" ? 22 : 9)), v = (this.v ||= { ...alvo, pe: [...alvo.pe] });
    for (const n of ["b1", "b2", "bz", "y", "inc", "cab", "cx", "deita"]) v[n] += (alvo[n] - v[n]) * k; for (const n of [0, 1]) v.pe[n] += (alvo.pe[n] - v.pe[n]) * k;
    this.pE.rotation.x = v.pe[0]; this.pD.rotation.x = v.pe[1]; this.bE.rotation.set(v.b1, 0, -v.bz); this.bD.rotation.set(v.b2, 0, v.bz); this.tronco.rotation.x = v.inc; this.cabeca.rotation.set(v.cx, v.cab, 0); this.tronco.scale.y = 1 + s(t * 1.8) * 0.008;
    if (this.arma) { this.arma.visible = (this.pose === "pe" || this.pose === "anda") && !this.naMao && !(this.festa > 0); this.arma.rotation.set(-v.b2 - v.inc, 0, -v.bz); } // sempre em pé, com o braço em qualquer posição
    if (this.manto) { this.manto.visible = this.pose !== "deita"; const senta = this.pose === "senta"; this.manto.scale.y += ((senta ? 0.55 : 1) - this.manto.scale.y) * k; this.manto.rotation.x = this.pose === "anda" ? 0.22 + s(t * 6) * 0.05 : 0.03 + s(t * 1.3) * 0.012; }
    if (this.alto > 2.05) this.corpo.scale.copy(this.escala).multiplyScalar(1 - v.deita * (1 - 2 / this.alto)); // cabe na cama
    this.corpo.position.set(0, v.y + v.deita * 0.68, v.deita * 0.82); this.corpo.rotation.x = -v.deita * Math.PI / 2; if (v.deita > 0.9) this.tronco.scale.y = 1 + s(t * 1.1) * 0.022; // respiração de quem dorme
  }
  virar(alvo, k) { let d = alvo - this.raiz.rotation.y; d = ((d + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI; this.raiz.rotation.y += d * Math.min(1, k); }
  topo() { if (this.alto && this.pose !== "deita") return this.alto - (this.pose === "senta" ? 0.2 : 0); return this.pose === "deita" ? 1.1 : this.pose === "senta" ? 1.62 : 1.85; }
}
