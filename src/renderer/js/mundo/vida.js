// Vida em volta da ilha: neve, os dois corvos e a serpente do mar. Enfeite: não representa trabalho de ninguém.
import { T, Malha } from "./malha.js";

const sorte = (s) => () => (s = (s * 16807) % 2147483647) / 2147483647;
const pontos = (n, faz, vs, cor, u) => { const p = [], r = [], al = sorte(n * 7 + 5); for (let i = 0; i < n; i++) { p.push(...faz(al, i)); r.push(al(), al(), al()); } const o = new T.Points(new T.BufferGeometry().setAttribute("position", new T.Float32BufferAttribute(p, 3)).setAttribute("aR", new T.Float32BufferAttribute(r, 3)), new T.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: u, vertexShader: `attribute vec3 aR; uniform float uT, uV; varying float vF; void main(){ vec3 p = position; ${vs} }`, fragmentShader: `varying float vF; uniform float uV; void main(){ float d = length(gl_PointCoord - .5), a = smoothstep(.5, .0, d); gl_FragColor = vec4(vec3(${cor.rgb}) * a * vF * uV, a * vF * uV); }` })); o.frustumCulled = false; return o; };

export class Vida {
  constructor(planta, tempo, quanto) {
    this.raiz = new T.Group(); this.t = tempo; const R = Math.max(...planta.costa), uN = { uT: tempo, uV: { value: 0 } }; this.uN = uN; this.R = R;
    this.neve = pontos(Math.round(5200 * quanto), (al) => [(al() - 0.5) * 90, al() * 40, (al() - 0.5) * 90],
      "p.y = mod(p.y - uT * (1.1 + aR.x * 1.2), 40.0) - 8.0; p.x += sin(uT * .6 + aR.y * 30.0) * 1.4; vec3 c = cameraPosition; p.x = mod(p.x - c.x + 45.0, 90.0) - 45.0 + c.x; p.z = mod(p.z - c.z + 45.0, 90.0) - 45.0 + c.z; p.y += c.y - 14.0; vF = .85 * smoothstep(-.4, .3, p.y); vec4 m = viewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * m; gl_PointSize = clamp(60.0 / -m.z, 1.2, 9.0);", { rgb: ".92, .96, 1.0" }, uN); this.neve.visible = false; this.raiz.add(this.neve);
    this.corvos = [0, 1].map((i) => this.corvo(i)); this.serpente();
  }
  corvo(i) {
    const c = new Malha(), P = "#171A26", mat = (this.pena ||= new T.MeshLambertMaterial({ vertexColors: true })); c.esf(0, 0, 0, 0.3, P, 0.7, 0.7, 1.7, 10); c.esf(0, 0.14, 0.5, 0.18, P, 1, 1, 1.1, 9); c.cil(0, 0.12, 0.76, 0.01, 0.06, 0.24, "#8A7A52", 6, Math.PI / 2); c.cx(0, 0, -0.62, 0.3, 0.03, 0.5, P, 0, 0.01);
    const g = new T.Group(), asa = (s) => { const m = new Malha(); m.cx(s * 0.5, 0, 0, 0.95, 0.03, 0.5, P, 0, 0.01); m.cx(s * 1.15, 0, -0.08, 0.6, 0.025, 0.34, P, s * 0.25, 0.01); const o = m.malha(mat); o.matrixAutoUpdate = true; o.position.set(s * 0.12, 0.06, 0.05); return o; }; g.add(c.malha(mat), (g.e = asa(-1)), (g.d = asa(1))); g.scale.setScalar(1.35); g.nome = ["Hugin", "Munin"][i]; g.i = i; this.raiz.add(g); return g;
  }
  serpente() {
    const N = 34, m = (this.escama = new T.MeshLambertMaterial({ color: "#2F6F6B" })); this.gomos = new T.InstancedMesh(new T.SphereGeometry(1, 16, 12), m, N); this.gomos.castShadow = true; this.gomos.frustumCulled = false;
    this.barb = new T.InstancedMesh(new T.ConeGeometry(0.42, 1.9, 5), new T.MeshLambertMaterial({ color: "#8FA98F" }), N); this.barb.frustumCulled = false;
    const c = new Malha(), b = new Malha(), V = "#2C7F79"; c.esf(0, 0, 0, 1.9, V, 1, 0.8, 1.5, 18); c.esf(0, -0.35, 1.9, 1.25, "#348C84", 1, 0.62, 1.5, 16); c.esf(0, -0.95, 1.6, 1.1, "#D9CFA4", 0.95, 0.35, 1.6, 14); for (const s of [-1, 1]) { for (let i = 0; i < 5; i++) c.esf(s * (1.05 + i * 0.16), 1.1 + i * 0.42, -0.7 - i * 0.42, 0.42 - i * 0.075, "#D9CFA4", 1, 1, 1, 8); b.esf(s * 1.12, 0.45, 1.25, 0.3, "#D9A32B", 0.7, 1, 1, 10); c.cil(s * 0.5, -0.95, 3.1, 0.12, 0.01, 0.6, "#F4EFD9", 6); }
    this.olho = new T.MeshBasicMaterial({ vertexColors: true }); this.cabeca = new T.Group(); this.cabeca.add(c.malha(new T.MeshLambertMaterial({ vertexColors: true })), b.malha(this.olho, false)); this.raiz.add(this.gomos, this.barb, this.cabeca); this.ang = 2.6; this.fundo = 0; this.obj = new T.Object3D();
  }
  mergulhar() { if (this.mergulha > 0) return false; this.mergulha = 9; return true; }
  passo(dt, neve) {
    const t = this.t.value; this.uN.uV.value += ((neve ? 1 : 0) - this.uN.uV.value) * Math.min(1, dt); this.neve.visible = this.uN.uV.value > 0.02;
    for (const c of this.corvos) { const a = t * 0.16 + c.i * 2.2, r = 21 + c.i * 9 + Math.sin(t * 0.23 + c.i) * 5, y = 21 + c.i * 7 + Math.sin(t * 0.4 + c.i * 2) * 2.5; c.position.set(Math.sin(a) * r, y, Math.cos(a) * r); c.rotation.set(0, a + Math.PI / 2, 0); c.rotateZ(-0.28); const b = Math.sin(t * 7 + c.i) * (Math.sin(t * 0.5 + c.i * 3) > -0.2 ? 0.62 : 0.12); c.e.rotation.z = -b; c.d.rotation.z = b; }
    if (this.mergulha > 0) this.mergulha -= dt; this.fundo += ((this.mergulha > 0 ? 9 : 0) - this.fundo) * Math.min(1, dt * 0.9); this.ang += dt * 0.018; const R = this.R + 27, o = this.obj, n = this.gomos.count;
    const em = (i) => { const a = this.ang - i * (2.05 / R), y = Math.sin(i * 0.52 - t * 0.55) * 2.5 - 1.5 - this.fundo; return [Math.sin(a) * (R + Math.sin(i * 0.2) * 3), y, Math.cos(a) * (R + Math.sin(i * 0.2) * 3), a]; };
    for (let i = 0; i < n; i++) { const [x, y, z, a] = em(i + 1), e = 1.75 * Math.pow(1 - i / n, 0.6) + 0.12; o.position.set(x, y, z); o.rotation.set(0, a + Math.PI / 2, 0); o.scale.set(e, e, e * 1.35); o.updateMatrix(); this.gomos.setMatrixAt(i, o.matrix); o.position.y += e * 0.95; o.scale.setScalar(e * 0.55); o.updateMatrix(); this.barb.setMatrixAt(i, o.matrix); } this.gomos.instanceMatrix.needsUpdate = this.barb.instanceMatrix.needsUpdate = true;
    const [x, , z, a] = em(-1.6), y = 3.4 + Math.sin(t * 0.55) * 0.6 - this.fundo * 1.3; this.cabeca.position.set(x, y, z); this.cabeca.rotation.set(Math.sin(t * 0.4) * 0.06 + 0.08, a + Math.PI / 2 + Math.sin(t * 0.3) * 0.12, 0);
  }
}
