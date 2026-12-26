// Midgard: a ilha, o mar, a árvore Yggdrasil no centro, os reinos dos projetos e a ponte Bifröst.
import { T, Malha } from "./malha.js";
import { DIR, PONTE, raioCosta } from "./mapa.js";
import { tinta } from "../trama.js";

const sorte = (s) => () => (s = (s * 16807) % 2147483647) / 2147483647;
const V = (x, y, z) => new T.Vector3(x, y, z);

// ---------------------------------------------------------------- terreno e mar
function terreno(costa, mat) {
  const faixas = [[0, 0, "#7C9A55"], [0.35, -0.03, "#7F9C58"], [0.7, -0.03, "#749250"], [-7, -0.03, "#78954F"], [-4.6, -0.1, "#8F9A62"], [-3, -0.28, "#C9BE9C"], [0, -0.95, "#BDB08C"], [3, -2.4, "#93886B"]];
  const pos = [], cor = [], uv = [], idx = [], c = new T.Color(), al = sorte(41);
  for (const [f, y, tom] of faixas) for (let i = 0; i <= DIR; i++) {
    const a = ((i % DIR) / DIR) * Math.PI * 2, R = costa[i % DIR], r = f > 0 && f < 1 ? (R - 7) * f : f === 0 && y === 0 ? 0 : R + f, x = Math.sin(a) * r, z = Math.cos(a) * r;
    pos.push(x, y === 0 ? -0.03 : y, z); uv.push(x, z); c.set(tom).offsetHSL(0, 0, i === DIR ? 0 : (al() - 0.5) * 0.035); cor.push(c.r, c.g, c.b);
  }
  const L = DIR + 1; for (let k = 0; k < faixas.length - 1; k++) for (let i = 0; i < DIR; i++) { const a = k * L + i, b = a + L; idx.push(a, b, a + 1, a + 1, b, b + 1); }
  const g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(pos, 3)); g.setAttribute("color", new T.Float32BufferAttribute(cor, 3)); g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  const m = new T.Mesh(g, mat); m.receiveShadow = true; return m;
}

/** Mar com cor pela distância da costa, ondas e espuma na beira. */
function mar(costa, tempo, uN) {
  const d = new Float32Array(costa), tx = new T.DataTexture(d, DIR, 1, T.RedFormat, T.FloatType); tx.wrapS = T.RepeatWrapping; tx.minFilter = tx.magFilter = T.NearestFilter; tx.needsUpdate = true;
  const m = new T.MeshLambertMaterial({ color: "#FFFFFF" });
  m.onBeforeCompile = (s) => {
    s.uniforms.uT = tempo; s.uniforms.uN = uN; s.uniforms.uC = { value: tx };
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 vP;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvP = (modelMatrix * vec4(position, 1.0)).xz;");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>
varying vec2 vP; uniform float uT, uN; uniform sampler2D uC;
float costaEm(vec2 p) { float t = atan(p.x, p.y) / 6.2831853 * ${DIR}.0 + ${DIR}.0, i = floor(t); return mix(texture2D(uC, vec2((mod(i, ${DIR}.0) + .5) / ${DIR}.0, .5)).r, texture2D(uC, vec2((mod(i + 1.0, ${DIR}.0) + .5) / ${DIR}.0, .5)).r, t - i); }
// Senos em direções e ritmos que não combinam: sem repetição visível e sem quinas.
float onda(vec2 p) { p += 2.2 * vec2(sin(p.y * .071 + uT * .11), sin(p.x * .083 - uT * .09)); return .8 * sin(dot(p, vec2(.17, .09)) + uT * .5) + .6 * sin(dot(p, vec2(-.11, .23)) - uT * .6) + .45 * sin(dot(p, vec2(.31, -.19)) + uT * .8) + .3 * sin(dot(p, vec2(.07, .47)) + uT) + .2 * sin(dot(p, vec2(-.61, -.13)) - uT * 1.2); }`)
      .replace("#include <color_fragment>", `#include <color_fragment>
float dist = length(vP) - costaEm(vP), o = onda(vP);
vec3 agua = mix(vec3(.22, .46, .43), vec3(.05, .20, .27), smoothstep(1.0, 30.0, dist)); agua = mix(agua, vec3(.028, .155, .238), smoothstep(30.0, 150.0, dist));
agua += .010 * o; float faixa = fract(dist * .16 + uT * .09 + o * .06);
float espuma = smoothstep(.86, .97, faixa) * smoothstep(12.0, 1.0, dist) + smoothstep(1.9, .6, dist + o * .35);
diffuseColor.rgb = mix(agua, vec3(.86, .95, .94), clamp(espuma, 0.0, .85) * mix(1.0, .62, uN));`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
vec2 dn = vec2(onda(vP + vec2(.4, 0.)) - onda(vP - vec2(.4, 0.)), onda(vP + vec2(0., .4)) - onda(vP - vec2(0., .4))); normal = normalize(normal + (viewMatrix * vec4(-dn.x, 0., -dn.y, 0.)).xyz * .17 * smoothstep(420.0, 60.0, length(vViewPosition)));`)
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>`);
  };
  const o = new T.Mesh(new T.CircleGeometry(620, 72).rotateX(-Math.PI / 2), m); o.position.y = -0.62; o.receiveShadow = true; return o;
}

// ---------------------------------------------------------------- Yggdrasil
/** Tubo que afina ao longo do caminho: `raio(t)` dá a grossura. */
function galho(m, pts, raio, cor, seg = 26, lados = 8) {
  const c = new T.CatmullRomCurve3(pts), g = new T.TubeGeometry(c, seg, 1, lados), P = g.attributes.position, e = new T.Vector3(), p = new T.Vector3();
  for (let i = 0; i <= seg; i++) { c.getPointAt(i / seg, e); const r = raio(i / seg); for (let j = 0; j <= lados; j++) { const k = i * (lados + 1) + j; p.fromBufferAttribute(P, k).sub(e).multiplyScalar(r * (1 + Math.sin(j * 2.4 + i * 0.5) * 0.1)).add(e); P.setXYZ(k, p.x, p.y, p.z); } }
  g.computeVertexNormals(); m.geo(g, 0, 0, 0, cor); g.dispose(); return c;
}

function arvore(mat) {
  const al = sorte(97), tr = new Malha(), copas = [], MAD = ["#6E5138", "#7B5B3E", "#644831", "#826245"];
  // Cada fio nasce numa raiz, torce em volta do tronco e termina num galho.
  const N = 11;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2 + 0.2, fora = 5.1 + (i % 3) * 0.35, alc = 13.5 + al() * 6.5, alt = 23.5 + al() * 6.5, b = a + 1.9 + al() * 0.35, q = (g, r, y) => V(Math.sin(g) * r, y, Math.cos(g) * r);
    galho(tr, [q(a - 0.25, fora, -0.35), q(a - 0.1, 4.1, 0.7), q(a, 2.9, 2.4), q(a + 0.55, 2.05, 7), q(a + 1.15, 1.85, 12), q(a + 1.6, 3.3, 17.5), q(b, alc * 0.55, alt * 0.84), q(b + 0.12, alc, alt)], (t) => (t < 0.12 ? 0.3 + t * 6.5 : 1.08 - Math.max(0, t - 0.4) * 1.45) + 0.05, MAD[i % 4], 40, 9);
    copas.push([q(b + 0.12, alc, alt), 4.7 + al() * 1.5]);
    for (const s of [-1, 1]) { const g = b + s * (0.35 + al() * 0.25), r = alc * (0.78 + al() * 0.3), y = alt + 0.5 + al() * 3.2; galho(tr, [q(b, alc * 0.55, alt * 0.84), q(b + s * 0.2, alc * 0.68, alt * 0.95), q(g, r, y)], (t) => 0.3 * (1 - t) + 0.05, MAD[(i + 1) % 4], 10, 6); copas.push([q(g, r, y), 3.7 + al() * 1.6]); }
  }
  tr.cil(0, 7.5, 0, 1.8, 2.5, 17.5, "#5E432D", 14);
  for (let i = 0; i < 16; i++) { const a = i * 2.4, r = 2 + (i / 16) * 10; copas.push([V(Math.sin(a) * r, 32 - (i / 16) * 2.4 + al() * 2, Math.cos(a) * r), 4.6 + al() * 1.7]); }
  const raiz = new T.Group(), tronco = tr.malha(mat.fosco); raiz.add(tronco);
  // Copa: volumes macios por baixo e folhas soltas por cima, que dão a silhueta.
  const folhaMat = new T.MeshLambertMaterial({ side: T.DoubleSide }), geo = new T.IcosahedronGeometry(1, 2), P = geo.attributes.position, e = new T.Vector3();
  for (let i = 0; i < P.count; i++) { e.fromBufferAttribute(P, i); const k = 1 + Math.sin(e.x * 5 + 1) * Math.sin(e.y * 6) * Math.sin(e.z * 5 + 2) * 0.22; P.setXYZ(i, e.x * k, e.y * k, e.z * k); } geo.computeVertexNormals();
  const TONS = ["#5F7F47", "#6E8C4C", "#567542", "#7C9A55", "#8B9A4E", "#4F6E40"], vol = new T.InstancedMesh(geo, folhaMat, copas.length), o = new T.Object3D(), c = new T.Color();
  copas.forEach(([p, r], i) => { o.position.copy(p); o.scale.set(r, r * 0.72, r); o.rotation.set(0, al() * 6, 0); o.updateMatrix(); vol.setMatrixAt(i, o.matrix); vol.setColorAt(i, c.set(TONS[i % 6])); }); vol.castShadow = true; vol.receiveShadow = true;
  const F = 3600, fl = new T.InstancedMesh(new T.PlaneGeometry(0.86, 0.5).translate(0.2, 0, 0), folhaMat, F);
  for (let i = 0; i < F; i++) { const [p, r] = copas[i % copas.length]; e.set(al() - 0.5, al() - 0.42, al() - 0.5).normalize(); o.position.copy(p).addScaledVector(e, r * (0.98 + al() * 0.16)); o.position.y = p.y + (o.position.y - p.y) * 0.76; o.rotation.set(al() * 6, al() * 6, al() * 6); o.scale.setScalar(0.8 + al() * 0.9); o.updateMatrix(); fl.setMatrixAt(i, o.matrix); fl.setColorAt(i, c.set(TONS[(i * 5) % 6]).offsetHSL(0, 0, (al() - 0.4) * 0.12)); }
  const copa = new T.Group(); copa.add(vol, fl); raiz.add(copa); vol.frustumCulled = fl.frustumCulled = false;
  // Folhas que se soltam quando alguém toca a árvore. Fora isso, não gastam nada.
  const q = 90, soltas = new T.InstancedMesh(new T.PlaneGeometry(0.5, 0.3), folhaMat, q), rumo = []; for (let i = 0; i < q; i++) { const a = al() * 6.28, r = 4 + Math.sqrt(al()) * 15; rumo.push({ x: Math.sin(a) * r, z: Math.cos(a) * r, y: 22 + al() * 6, v: 3 + al() * 2.4, f: al() * 6.28 }); soltas.setColorAt(i, c.set(TONS[i % 6])); } soltas.visible = false; soltas.frustumCulled = false; raiz.add(soltas);
  return { raiz, copa, folhaMat, vol, soltas, rumo };
}

/** Poço de Urd e a praça redonda. */
function poco(mat) {
  const f = new Malha(), w = new Malha();
  f.geo(new T.RingGeometry(5.4, 12.4, 64), 0, 0.02, 0, "#B4B2A6", -Math.PI / 2); f.geo(new T.RingGeometry(11.9, 12.4, 64), 0, 0.026, 0, "#8F9088", -Math.PI / 2);
  for (let i = 0; i < 30; i++) { const a = (i / 30) * Math.PI * 2; f.em(Math.sin(a) * 5.5, 0, Math.cos(a) * 5.5, a, (m) => m.cx(0, 0.24, 0, 1.12, 0.52 + (i % 3) * 0.05, 0.55, ["#A9A395", "#B8B1A1", "#9B9587"][i % 3], 0, 0.08)); }
  w.cil(0, 0.3, 0, 5.3, 5.3, 0.04, "#5F9A98", 48);
  const g = new T.Group(); g.add(f.malha(mat.fosco, false), w.malha(mat.agua, false)); return g;
}

// ---------------------------------------------------------------- uma ilhota por projeto
export const corReino = (r) => tinta(r.id);

/** Um marco diferente em cada ilhota, para reconhecer o projeto de longe. */
const MARCOS = [
  (m) => { m.cil(0, 1.6, 0, 0.7, 1, 3.2, "#CFC6B2", 10); m.cil(0, 3.7, 0, 0.05, 1.05, 1.3, "#C9A23A", 10); },                                                       // torre
  (m) => { for (const s of [-1, 1]) m.cx(s * 1, 1.3, 0, 0.6, 2.6, 0.7, "#9FA7AC", 0, 0.1); m.cx(0, 2.85, 0, 3.1, 0.6, 0.85, "#AEB6BA", 0, 0.12); },                   // portal de pedra
  (m) => { m.cil(0, 1.3, 0, 0.12, 0.2, 2.6, "#6B4E35", 8); for (let i = 0; i < 4; i++) m.cil(0, 1.7 + i * 0.75, 0, 0.05, 1.35 - i * 0.28, 1.15, "#4F7A4E", 9); },     // pinheiro sagrado
  (m) => { m.cx(0, 0.8, 0, 2.6, 1.6, 1.8, "#8A6242", 0, 0.05); for (const s of [-1, 1]) m.cx(s * 0.72, 2.05, 0, 0.14, 2.1, 2.3, "#B98A3A", 0, 0.02, 0, s * 0.75); },  // casa longa
  (m) => { for (let i = 0; i < 5; i++) m.geo(new T.OctahedronGeometry(1), Math.sin(i * 1.3) * 0.9, 0.9 + (i % 3) * 0.5, Math.cos(i * 1.3) * 0.8, "#9ED7E2", 0, i, (i - 2) * 0.12, V(0.38, 1.3 + (i % 3) * 0.55, 0.38)); }, // cristais
];
const FLOR = "#E9F0DC";

function reino(r, mat) {
  const g = new T.Group(), f = new Malha(), cor = corReino(r), al = sorte(r.n * 131 + 17);
  const pedra = new T.IcosahedronGeometry(1, 2), P = pedra.attributes.position, e = new T.Vector3(); for (let i = 0; i < P.count; i++) { e.fromBufferAttribute(P, i); const k = 1 + Math.sin(e.x * 4 + r.n) * Math.cos(e.z * 5 + e.y * 3) * 0.16; P.setXYZ(i, e.x * k, e.y > 0 ? 0 : e.y * k, e.z * k); } pedra.computeVertexNormals();
  f.geo(pedra, 0, 0, 0, "#7C7468", 0, 0, 0, V(4.4, 5.6, 4.4)); pedra.dispose(); f.cil(0, 0.1, 0, 4.25, 4.5, 0.5, "#86A562", 26); f.cil(0, 0.38, 0, 1.9, 2, 0.1, "#C2BAA9", 20);
  f.em(0, 0.4, 0, r.a, (m) => MARCOS[r.n % MARCOS.length](m)); for (let i = 0; i < 9; i++) { const a = al() * 6.28, d = 2.7 + al() * 1.2; f.bola(Math.sin(a) * d, 0.45, Math.cos(a) * d, 0.22 + al() * 0.3, i % 4 ? "#6F9250" : FLOR, 1, 0.8); }
  f.cil(1.9, 2.6, 1.2, 0.06, 0.08, 4.6, "#3D3029", 6); f.cx(2.75, 4.2, 1.2, 1.6, 1.1, 0.05, cor, 0, 0);
  g.add(f.malha(mat.fosco)); g.position.set(r.x, r.y, r.z);
  return g;
}

/** Bifröst: sete faixas em arco, do mar até a beira da ilha. */
function ponte(costa, mat) {
  const s = Math.sin(PONTE), c = Math.cos(PONTE), r0 = raioCosta(costa, s, c) - 4, g = new T.Group(), CO = ["#9E2B25", "#C2703A", "#D9A32B", "#6F8148", "#2F6F86", "#1F4E79", "#7A5C86"], L = 60;
  const m = new T.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.72, side: T.DoubleSide, depthWrite: false, toneMapped: false }), pos = [], cor = [], idx = [], k = new T.Color();
  for (let f = 0; f < 7; f++) for (let i = 0; i <= L; i++) { const t = i / L, d = r0 + t * 92, y = 0.1 + Math.sin(t * Math.PI * 0.62) * 26; for (const lado of [0, 1]) { const o = (f + lado - 3.5) * 0.85; pos.push(s * d + c * o, y, c * d - s * o); k.set(CO[f]); cor.push(k.r, k.g, k.b, 1 - Math.pow(t, 2.2)); } if (i < L) { const n = (f * (L + 1) + i) * 2; idx.push(n, n + 1, n + 2, n + 1, n + 3, n + 2); } }
  const q = new T.BufferGeometry(); q.setAttribute("position", new T.Float32BufferAttribute(pos, 3)); q.setAttribute("color", new T.Float32BufferAttribute(cor, 4)); q.setIndex(idx); const o = new T.Mesh(q, m); o.frustumCulled = false; g.add(o);
  // portão de madeira e pedra onde a ponte toca Midgard
  const p = new Malha(), O = "#8E3B2C"; p.em(s * (r0 - 0.6), 0, c * (r0 - 0.6), PONTE, (w) => { for (const l of [-1, 1]) { w.cil(l * 3.9, 3, 0, 0.62, 0.8, 6, "#C9CFCA", 12); w.cil(l * 3.9, 0.3, 0, 1.05, 1.15, 0.6, "#A9A395", 12); for (const y of [1, 5.8]) w.cil(l * 3.9, y, 0, 0.84, 0.84, 0.28, O, 12); w.cil(l * 3.9, 7.2, 0, 0.03, 0.85, 2.4, O, 12); } w.toro(0, 5.3, 0, 3.9, 0.34, O, 0, 0, Math.PI); w.toro(0, 5.3, 0, 3.2, 0.12, "#3D3029", 0, 0, Math.PI); w.esf(0, 9.3, 0, 0.55, O); });
  g.add(p.malha(mat.fosco)); return g;
}

export class Ilha {
  constructor(planta, mat, pisoGrama) {
    this.raiz = new T.Group(); this.tempo = { value: 0 }; this.uN = { value: 0 }; this.op = 1; this.queda = 0;
    this.arv = arvore(mat); this.raiz.add(terreno(planta.costa, pisoGrama), mar(planta.costa, this.tempo, this.uN), this.arv.raiz, poco(mat), ponte(planta.costa, mat));
    for (const r of planta.reinos) this.raiz.add(reino(r, mat));
  }
  /** Toque na árvore: a copa balança e algumas folhas caem. */
  tocar() { this.queda = 7; }
  /** Copa some quando a câmera de cima chega perto, para não tapar a praça. */
  transparencia(alvo, dt) {
    if (alvo === this.op) return; const d = dt * 2.2, op = (this.op = Math.abs(alvo - this.op) <= d ? alvo : this.op + Math.sign(alvo - this.op) * d); const m = this.arv.folhaMat, tr = op < 0.99; if (m.alphaHash !== tr) { m.alphaHash = tr; m.needsUpdate = true; } m.opacity = op; this.arv.copa.visible = op > 0.03; this.arv.vol.castShadow = op > 0.6;
  }
  passo(dt, noite) {
    this.tempo.value += dt; this.uN.value = noite; const a = this.arv, s = a.soltas; s.visible = this.queda > 0; if (!s.visible) { a.copa.rotation.z = 0; return; }
    const k = 7 - this.queda, o = (this.aux ||= new T.Object3D()); this.queda -= dt; a.copa.rotation.z = Math.sin(k * 9) * 0.012 * Math.exp(-k * 1.3);
    a.rumo.forEach((r, i) => { const y = Math.max(0.1, r.y - k * r.v), ar = y > 0.1 ? 1 : 0; o.position.set(r.x + Math.sin(k * 1.8 + r.f) * 0.9 * ar, y, r.z + Math.cos(k * 1.4 + r.f) * 0.7 * ar); o.rotation.set(ar ? k * 1.6 + r.f : Math.PI / 2, r.f, ar ? k + r.f : 0); o.scale.setScalar(Math.min(1, Math.max(0, this.queda))); o.updateMatrix(); s.setMatrixAt(i, o.matrix); }); s.instanceMatrix.needsUpdate = true;
  }
}
