// Junta muitas peças simples em poucas malhas (uma por material), com cor por vértice. É o que mantém o mundo leve.
import * as T from "../../vendor/three.module.min.js";
export { T };

/** Caixa com quina chanfrada: pega luz na borda e tira a cara de bloco. */
function chanfro(w, h, d, b) {
  const [x, y, z] = [w / 2, h / 2, d / 2], pos = [], nor = [], idx = [];
  const v = (p, n) => { pos.push(...p); nor.push(...n); return pos.length / 3 - 1; };
  const S = [-1, 1], c = {};
  for (const sx of S) for (const sy of S) for (const sz of S) {
    c[`${sx}${sy}${sz}`] = [v([sx * x, sy * (y - b), sz * (z - b)], [sx, 0, 0]), v([sx * (x - b), sy * y, sz * (z - b)], [0, sy, 0]), v([sx * (x - b), sy * (y - b), sz * z], [0, 0, sz])];
  }
  const g = (a, q, k) => c[`${a[0]}${a[1]}${a[2]}`][k];
  const tri = (a, q, r) => { // orienta para fora
    const P = (i) => new T.Vector3(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]), A = P(a), n = P(q).sub(A).cross(P(r).sub(A));
    if (n.dot(A.clone().add(P(q)).add(P(r))) < 0) idx.push(a, r, q); else idx.push(a, q, r);
  };
  const quad = (a, q, r, s) => { tri(a, q, r); tri(a, r, s); };
  for (const s of S) {
    quad(g([s, -1, -1], 0, 0), g([s, 1, -1], 0, 0), g([s, 1, 1], 0, 0), g([s, -1, 1], 0, 0));
    quad(g([-1, s, -1], 0, 1), g([1, s, -1], 0, 1), g([1, s, 1], 0, 1), g([-1, s, 1], 0, 1));
    quad(g([-1, -1, s], 0, 2), g([1, -1, s], 0, 2), g([1, 1, s], 0, 2), g([-1, 1, s], 0, 2));
    for (const t of S) {
      quad(g([-1, s, t], 0, 1), g([1, s, t], 0, 1), g([1, s, t], 0, 2), g([-1, s, t], 0, 2));
      quad(g([s, -1, t], 0, 0), g([s, 1, t], 0, 0), g([s, 1, t], 0, 2), g([s, -1, t], 0, 2));
      quad(g([s, t, -1], 0, 0), g([s, t, 1], 0, 0), g([s, t, 1], 0, 1), g([s, t, -1], 0, 1));
      for (const u of S) tri(...c[`${s}${t}${u}`]);
    }
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(pos, 3)); geo.setAttribute("normal", new T.Float32BufferAttribute(nor, 3)); geo.setIndex(idx);
  return geo;
}
const cache = new Map();
const usar = (k, f) => { let g = cache.get(k); if (!g) cache.set(k, g = f()); return g; };
const corObj = new T.Color(), m4 = new T.Matrix4(), q = new T.Quaternion(), eu = new T.Euler(), um = new T.Vector3(1, 1, 1), ve = new T.Vector3();

export class Malha {
  constructor() { this.pos = []; this.nor = []; this.cor = []; this.uv = []; this.idx = []; this.pilha = [new T.Matrix4()]; this.n = 0; }
  get base() { return this.pilha[this.pilha.length - 1]; }
  /** Desenha `f` num ponto e giro próprios. */
  em(x, y, z, ry, f, esc = 1) { this.pilha.push(this.base.clone().multiply(new T.Matrix4().compose(new T.Vector3(x, y, z), new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), ry), new T.Vector3(esc, esc, esc)))); f(this); this.pilha.pop(); return this; }
  geo(g, x, y, z, cor, rx = 0, ry = 0, rz = 0, esc = um) {
    m4.multiplyMatrices(this.base, new T.Matrix4().compose(ve.set(x, y, z), q.setFromEuler(eu.set(rx, ry, rz)), esc));
    const n3 = new T.Matrix3().getNormalMatrix(m4), P = g.attributes.position, N = g.attributes.normal, a = new T.Vector3(); corObj.set(cor);
    for (let i = 0; i < P.count; i++) {
      a.fromBufferAttribute(P, i).applyMatrix4(m4); this.pos.push(a.x, a.y, a.z); this.uv.push(a.x, a.z);
      a.fromBufferAttribute(N, i).applyMatrix3(n3).normalize(); this.nor.push(a.x, a.y, a.z); this.cor.push(corObj.r, corObj.g, corObj.b);
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) this.idx.push(this.n + g.index.getX(i)); else for (let i = 0; i < P.count; i++) this.idx.push(this.n + i);
    this.n += P.count; return this;
  }
  cx(x, y, z, w, h, d, cor, ry = 0, b = 0.02, rx = 0, rz = 0) {
    const f = Math.min(b, w / 3, h / 3, d / 3), r = (v) => v.toFixed(3);
    return this.geo(usar(`c${r(w)},${r(h)},${r(d)},${r(f)}`, () => (f < 0.004 ? new T.BoxGeometry(w, h, d) : chanfro(w, h, d, f))), x, y, z, cor, rx, ry, rz);
  }
  cil(x, y, z, r1, r2, h, cor, seg = 14, rx = 0, rz = 0) { return this.geo(usar(`l${r1},${r2},${h},${seg}`, () => new T.CylinderGeometry(r1, r2, h, seg)), x, y, z, cor, rx, 0, rz); }
  esf(x, y, z, r, cor, ex = 1, ey = 1, ez = 1, seg = 12) { return this.geo(usar(`e${seg}`, () => new T.SphereGeometry(1, seg, Math.ceil(seg * 0.7))), x, y, z, cor, 0, 0, 0, new T.Vector3(r * ex, r * ey, r * ez)); }
  cap(x, y, z, r, h, cor, rx = 0, rz = 0) { return this.geo(usar(`k${r},${h}`, () => new T.CapsuleGeometry(r, h, 4, 10)), x, y, z, cor, rx, 0, rz); }
  toro(x, y, z, r, t, cor, rx = 0, ry = 0, arco = Math.PI * 2) { return this.geo(usar(`t${r},${t},${arco}`, () => new T.TorusGeometry(r, t, 8, 24, arco)), x, y, z, cor, rx, ry); }
  bola(x, y, z, r, cor, det = 1, ey = 1) { return this.geo(usar(`i${det}`, () => new T.IcosahedronGeometry(1, det)), x, y, z, cor, 0, x * 3, 0, new T.Vector3(r, r * ey, r)); }
  montar() {
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(this.pos, 3)); g.setAttribute("normal", new T.Float32BufferAttribute(this.nor, 3));
    g.setAttribute("color", new T.Float32BufferAttribute(this.cor, 3)); g.setAttribute("uv", new T.Float32BufferAttribute(this.uv, 2)); g.setIndex(this.idx);
    return g;
  }
  malha(material, sombra = true) { const m = new T.Mesh(this.montar(), material); m.castShadow = sombra; m.receiveShadow = true; m.matrixAutoUpdate = false; return m; }
}

/** Texturas dos pisos, desenhadas na hora (nenhuma imagem baixada). Uma repetição = 4 m. */
export function texturaPiso(tipo) {
  const c = document.createElement("canvas"); c.width = c.height = 512; const x = c.getContext("2d");
  let s = tipo.length * 977 + 3; const al = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const tom = (v) => `rgb(${v},${v},${v})`;
  x.fillStyle = "#fff"; x.fillRect(0, 0, 512, 512);
  if (tipo === "madeira") for (let i = 0; i < 16; i++) { let p = -al() * 200; while (p < 512) { const w = 150 + al() * 170; x.fillStyle = tom(226 + al() * 29); x.fillRect(p, i * 32, w - 2, 30.5); x.strokeStyle = "rgba(120,80,40,.10)"; for (let k = 0; k < 3; k++) { const y = i * 32 + 5 + al() * 20; x.beginPath(); x.moveTo(p, y); x.bezierCurveTo(p + w / 3, y + 3, p + w / 2, y - 3, p + w, y); x.stroke(); } x.fillStyle = "rgba(90,60,30,.35)"; x.fillRect(p + w - 2, i * 32, 2, 32); p += w; } x.fillStyle = "rgba(90,60,30,.30)"; x.fillRect(0, i * 32 + 30.5, 512, 1.5); }
  if (tipo === "ladrilho" || tipo === "marmore") { const t = tipo === "marmore" ? 128 : 64; for (let i = 0; i < 512; i += t) for (let j = 0; j < 512; j += t) { x.fillStyle = tom(236 + al() * 19); x.fillRect(i + 1, j + 1, t - 2, t - 2); if (tipo === "marmore") { x.strokeStyle = "rgba(120,110,100,.18)"; x.beginPath(); x.moveTo(i + al() * t, j); x.bezierCurveTo(i + al() * t, j + t / 3, i + al() * t, j + t / 2, i + al() * t, j + t); x.stroke(); } } x.globalCompositeOperation = "destination-over"; x.fillStyle = tom(196); x.fillRect(0, 0, 512, 512); }
  if (tipo === "pedra") { x.fillStyle = tom(200); x.fillRect(0, 0, 512, 512); for (let j = 0; j < 8; j++) for (let i = -1; i < 6; i++) { x.fillStyle = tom(224 + al() * 31); x.beginPath(); x.roundRect(i * 96 + (j % 2) * 48 + 2, j * 64 + 2, 92, 60, 7); x.fill(); } }
  if (tipo === "carpete" || tipo === "grama") { const g = tipo === "grama"; for (let i = 0; i < 9000; i++) { x.fillStyle = `rgba(${al() > 0.5 ? "255,255,255" : "40,40,20"},${g ? 0.13 : 0.07})`; x.fillRect(al() * 512, al() * 512, g ? 2 : 1.5, g ? 6 : 1.5); } }
  const t = new T.CanvasTexture(c); t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(0.25, 0.25); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
