// Vista "Neurônios": um modelo de anatomia em que cada agente é o corpo de um neurônio e cada projeto, uma região do cérebro.
// A casca é um molde aberto: só se vê a parede do fundo, por isso ela nunca tapa os agentes.
import * as THREE from "../../vendor/three.module.min.js";
import { aparencia, semMovimento } from "../aparencia.js";
import { mistura } from "../paleta.js";
import { tinta } from "../trama.js";

let imagemDe = () => null; import("../imagens.js").then((m) => { imagemDe = m.imagemDe; window.dispatchEvent(new Event("yggdrasil-imagens")); }).catch(() => {});

const V3 = THREE.Vector3, V = (x, y, z) => new V3(x, y, z), lim = (v, a, b) => Math.max(a, Math.min(b, v)), degrau = (a, b, x) => { const t = lim((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const NOMES = { trabalhando: "Trabalhando", conversando: "Conversando", reuniao: "Em reunião", precisa: "Precisa de você", concluiu: "Terminou", papo: "De papo", comprando: "Na loja", livre: "Livre", dormindo: "Dormindo" };
// tam: tamanho do corpo; cor: quanto da tinta do projeto aparece (o resto é a cor da casca).
const JEITO = { trabalhando: [1, 1], conversando: [1, 1], reuniao: [1, 1], precisa: [1.4, 1], concluiu: [0.95, 0.9], papo: [0.8, 0.62], comprando: [0.8, 0.62], livre: [0.8, 0.62], dormindo: [0.52, 0.36] };
const MODELOS = 4, YAW = 1.12, INCLINA = 0.24, ALVO = [0, -0.44, -0.16];
/** Sorteio repetível: a mesma semente dá sempre o mesmo cérebro. */
const sorteio = (txt) => { let s = 2166136261; for (const c of String(txt)) s = Math.imul(s ^ c.codePointAt(0), 16777619); return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };

/* ---------- formas ---------- */
/** Ponto da superfície do cérebro na direção `d` (unitária). +z é a testa. `sulco` recebe a profundidade da dobra, de 0 a 1. */
function cortex(d, alvo, sulco) {
  let x = d.x, y = d.y * 0.88, z = d.z * 1.3;
  x *= 0.98 - 0.13 * degrau(0.2, 1.3, z) - 0.05 * degrau(0.4, 1.3, -z); if (y < 0) y *= 0.6;
  const ax = Math.abs(x), t = Math.exp(-((ax - 0.66) ** 2 / 0.12 + (y + 0.34) ** 2 / 0.09 + (z - 0.3) ** 2 / 0.3)); y -= 0.2 * t; x *= 1 + 0.06 * t;
  const meio = Math.exp(-((x / 0.15) ** 2)) * degrau(-0.35, 0.1, d.y + Math.abs(d.z) * 0.35), lado = Math.exp(-(((y + 0.2 - (0.75 - z) * 0.33) / 0.045) ** 2)) * degrau(0.4, 0.6, ax) * degrau(-0.55, -0.3, z) * degrau(0.95, 0.75, z);
  let k = 1 - 0.13 * meio - 0.06 * lado;
  if (sulco) {
    const n = Math.sin(z * 6.2 + 1.9 * Math.sin(y * 4.6 + 1) + ax * 1.5) + Math.sin(y * 6.8 + 1.9 * Math.sin(z * 4.1 + ax * 2.3)) + Math.sin(ax * 6.4 + 1.8 * Math.sin(z * 4.9 + y * 2)), dobra = Math.exp(-((n / 0.3) ** 2));
    sulco.v = lim(Math.max(dobra * 0.8, lado, meio), 0, 1); k -= 0.03 * dobra;
  }
  return alvo.set(x, y, z).multiplyScalar(k);
}
/** Junta triângulos soltos num só desenho. */
class Massa {
  p = []; c = [];
  tri(a, b, c, cor) { for (const v of [a, b, c]) { this.p.push(v.x, v.y, v.z); if (cor) this.c.push(cor.r, cor.g, cor.b); } }
  tubo(curva, passos, raio, lados, cor) {
    const f = curva.computeFrenetFrames(passos), aneis = [];
    for (let i = 0; i <= passos; i++) { const t = i / passos, o = curva.getPoint(t), r = raio(t), anel = []; for (let j = 0; j < lados; j++) { const a = j / lados * Math.PI * 2; anel.push(o.clone().addScaledVector(f.normals[i], Math.cos(a) * r).addScaledVector(f.binormals[i], Math.sin(a) * r)); } aneis.push(anel); }
    for (let i = 0; i < passos; i++) for (let j = 0; j < lados; j++) { const k = (j + 1) % lados, [a, b, c, d] = [aneis[i][j], aneis[i][k], aneis[i + 1][j], aneis[i + 1][k]]; this.tri(a, b, c, cor); this.tri(b, d, c, cor); }
  }
  solto(g, m) { if (g.index) g = g.toNonIndexed(); const a = g.attributes.position, v = [V(), V(), V()]; for (let i = 0; i < a.count; i += 3) { v.forEach((x, j) => { x.fromBufferAttribute(a, i + j); if (m) m(x); }); this.tri(...v); } g.dispose(); }
  geometria() { const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(this.p, 3)); if (this.c.length) g.setAttribute("color", new THREE.Float32BufferAttribute(this.c, 3)); g.computeVertexNormals(); return g; }
}
/** Corpo de neurônio com raio ~1: miolo puxado na direção dos dendritos, que afinam e se dividem. */
function corpo(semente) {
  const r = sorteio(`neuronio${semente}`), m = new Massa(), n = 6 + semente % 2, dirs = [];
  for (let i = 0; i < n; i++) { const y = 1 - 2 * (i + 0.5) / n, a = i * 2.39996 + r() * 0.7, q = Math.sqrt(1 - y * y); dirs.push(V(Math.cos(a) * q, y + (r() - 0.5) * 0.35, Math.sin(a) * q).normalize()); }
  m.solto(new THREE.IcosahedronGeometry(1, 3), (v) => { v.normalize(); let k = 0.95; for (const d of dirs) k += 0.3 * Math.max(0, v.dot(d)) ** 12; v.multiplyScalar(k); });
  for (const d of dirs) {
    const torto = V(r() - 0.5, r() - 0.5, r() - 0.5), l = 2 + r() * 0.7, meio = d.clone().multiplyScalar(l * 0.72).addScaledVector(torto, 0.5), ponta = d.clone().multiplyScalar(l).addScaledVector(torto, 1.1);
    m.tubo(new THREE.QuadraticBezierCurve3(d.clone().multiplyScalar(0.95), meio, ponta), 5, (t) => 0.25 * (1 - t) ** 1.6 + 0.065, 6);
    const c = new THREE.QuadraticBezierCurve3(d.clone().multiplyScalar(0.95), meio, ponta).getPoint(0.5), lado = V(r() - 0.5, r() - 0.5, r() - 0.5).cross(d).normalize();
    m.tubo(new THREE.QuadraticBezierCurve3(c, c.clone().addScaledVector(lado, 0.28).addScaledVector(d, 0.25), c.clone().addScaledVector(lado, 0.75).addScaledVector(d, 0.45)), 3, (t) => 0.12 * (1 - t) + 0.04, 5);
  }
  return m.geometria();
}

/* ---------- lugar de cada agente ---------- */
/** Reparte o volume do cérebro entre os projetos, cada um do tamanho da sua equipe, e espalha os agentes por dentro. */
function arrumar(grupos, total) {
  const r = sorteio("cerebro"), nuvem = [], d = V(), lugares = new Map();
  while (nuvem.length < Math.max(2400, total * 60)) {
    d.set(r() * 2 - 1, r() * 2 - 1, r() * 2 - 1); const l = d.length(); if (l > 1 || l < 0.05) continue;
    const p = cortex(d.divideScalar(l), V()).multiplyScalar(0.8 * Math.cbrt(0.1 + 0.9 * r())); if (total < 8 || Math.abs(p.x) > 0.1) nuvem.push(p);
  }
  const dividir = (gs, pts) => {
    if (gs.length === 1) { espalhar(gs[0], pts); return; }
    const soma = gs.reduce((s, g) => s + g.length, 0); let i = 0, a = 0; do a += gs[i++].length; while (i < gs.length - 1 && a + gs[i].length / 2 < soma / 2);
    const cx = new THREE.Box3().setFromPoints(pts).getSize(V()).multiply(V(0.45, 1, 1)), e = cx.x > cx.y && cx.x > cx.z ? "x" : cx.z > cx.y ? "z" : "y", s = pts.slice().sort((p, q) => q[e] - p[e]), c = Math.round(s.length * a / soma);
    dividir(gs.slice(0, i), s.slice(0, c)); dividir(gs.slice(i), s.slice(c));
  };
  const espalhar = (g, pts) => {
    const cs = [pts.reduce((s, p) => s.add(p), V()).divideScalar(pts.length)]; if (g.length > 1) cs[0].copy(pts[0]);
    const dist = pts.map((p) => p.distanceToSquared(cs[0]));
    while (cs.length < g.length) { let m = 0; for (let i = 1; i < pts.length; i++) if (dist[i] > dist[m]) m = i; const c = pts[m].clone(); cs.push(c); pts.forEach((p, i) => { dist[i] = Math.min(dist[i], p.distanceToSquared(c)); }); }
    for (let v = 0; v < 9; v++) { const s = cs.map(() => [V(), 0]); for (const p of pts) { let m = 0, md = Infinity; cs.forEach((c, i) => { const q = p.distanceToSquared(c); if (q < md) { md = q; m = i; } }); s[m][0].add(p); s[m][1]++; } s.forEach(([q, k], i) => { if (k) cs[i].copy(q.divideScalar(k)); }); }
    g.forEach((id, i) => lugares.set(id, cs[i]));
  };
  if (total) dividir(grupos, nuvem);
  return lugares;
}
/** Árvore mais curta do projeto e, depois, o segundo vizinho mais próximo de cada um: ninguém fica solto e a trama continua leve. */
function ligar(g, pos) {
  const par = new Map(), chave = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`), dentro = [g[0]], fora = new Set(g.slice(1)), dd = (a, b) => pos.get(a).distanceToSquared(pos.get(b));
  while (fora.size) { let m = null, md = Infinity; for (const a of dentro) for (const b of fora) { const q = dd(a, b); if (q < md) { md = q; m = [a, b]; } } fora.delete(m[1]); dentro.push(m[1]); par.set(chave(...m), m); }
  for (const a of g) for (const b of g.filter((x) => x !== a).sort((x, y) => dd(a, x) - dd(a, y)).slice(0, 2)) par.set(chave(a, b), [a, b]);
  return [...par.values()];
}

export class Vista {
  constructor(el, op) {
    this.el = el; this.op = op; this.ag = []; this.por = new Map(); this.proj = []; this.pares = []; this.falas = new Map(); this.festas = new Map(); this.sobre = null; this.escolhido = null; this.raf = 0; this.ultimo = 0; this.giro = 0; this.fim = new AbortController();
    this.caixa = document.createElement("div"); this.caixa.className = "vt-neuronios"; el.append(this.caixa);
    try { this.r = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" }); } catch { this.caixa.innerHTML = '<p class="vt-neuronios-aviso">Este computador não conseguiu abrir o desenho em 3D. Escolha outra vista.</p>'; return; }
    const r = this.r; r.setClearAlpha(0); r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap; r.domElement.setAttribute("role", "img"); r.domElement.setAttribute("aria-label", "Cérebro em que cada neurônio é um agente");
    this.linhas = document.createElementNS("http://www.w3.org/2000/svg", "svg"); this.nomes = document.createElement("div"); this.nomes.className = "vt-neuronios-nomes"; this.caixa.append(r.domElement, this.linhas, this.nomes);
    this.cena = new THREE.Scene(); this.cam = new THREE.PerspectiveCamera(28, 1, 0.1, 60); this.v = { yaw: YAW, inc: INCLINA, dist: 7, alvo: V(...ALVO) }; this.q = { yaw: YAW, inc: INCLINA, dist: 7, alvo: V(...ALVO) }; this.solta = true;
    this.montar(); this.ouvir(); this.cores(); this.medir(); this.tudo(); this.pousar();
  }
  montar() {
    const c = this.cena, M = (o) => new THREE.MeshLambertMaterial({ flatShading: true, ...o });
    this.ceu = new THREE.HemisphereLight(0xffffff, 0xffffff, 1.7); this.luz = new THREE.DirectionalLight(0xffffff, 2); const s = this.luz.shadow; s.mapSize.set(2048, 2048); s.radius = 5; s.bias = -0.0008; s.normalBias = 0.012; Object.assign(s.camera, { left: -1.7, right: 1.7, top: 1.7, bottom: -1.7, near: 1, far: 12 }); this.luz.castShadow = true; c.add(this.ceu, this.luz, this.luz.target);
    // casca, cerebelo e tronco
    const g = new THREE.IcosahedronGeometry(1, 52), a = g.attributes.position, d = V(), p = V(), k = {}, n1 = V(), n2 = V(), u = V(), w = V(), e1 = V(), nm = new Float32Array(a.count * 3); this.sulcos = new Float32Array(a.count);
    for (let i = 0; i < a.count; i++) { d.fromBufferAttribute(a, i).normalize(); cortex(d, p, k); a.setXYZ(i, p.x, p.y, p.z); this.sulcos[i] = k.v;
      // Normal tirada da própria superfície: as dobras ficam lisas, sem serrilhado.
      u.set(d.y, -d.x, 0).addScalar(0.01).cross(d).normalize(); w.crossVectors(d, u); cortex(e1.copy(d).addScaledVector(u, 0.02).normalize(), n1, {}); cortex(e1.copy(d).addScaledVector(w, 0.02).normalize(), n2, {}); n1.sub(p).cross(n2.sub(p)).normalize(); if (n1.dot(p) < 0) n1.negate(); nm.set([n1.x, n1.y, n1.z], i * 3); }
    g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(a.count * 3), 3)); g.setAttribute("normal", new THREE.BufferAttribute(nm, 3)); this.casca = new THREE.Mesh(g, M({ side: THREE.BackSide, vertexColors: true, flatShading: false })); this.casca.receiveShadow = true;
    const m = new Massa(); m.solto(new THREE.IcosahedronGeometry(1, 14), (v) => { v.normalize(); const f = 1 - 0.05 * Math.abs(Math.sin(v.y * 15)) - 0.12 * Math.exp(-((v.x / 0.14) ** 2)); v.set(v.x * 0.52 * f, v.y * 0.23 * f - 0.68, v.z * 0.36 * f - 0.8); });
    m.tubo(new THREE.CatmullRomCurve3([V(0, -0.6, -0.24), V(0, -0.78, -0.32), V(0, -1.02, -0.36), V(0, -1.2, -0.36)]), 10, (t) => 0.19 - 0.1 * degrau(0.1, 0.8, t), 12);
    this.tronco = new THREE.Mesh(m.geometria(), M()); this.tronco.castShadow = true;
    // suporte de museu
    const b = new Massa(); b.solto(new THREE.CylinderGeometry(0.024, 0.024, 0.62, 10), (v) => v.add(V(0, -1.44, -0.36))); this.haste = new THREE.Mesh(b.geometria(), M());
    const e = new Massa(); e.solto(new THREE.CylinderGeometry(0.5, 0.53, 0.09, 48), (v) => v.add(V(0, -1.76, -0.36))); this.base = new THREE.Mesh(e.geometria(), M()); this.base.receiveShadow = this.haste.castShadow = true;
    const ch = new THREE.RingGeometry(0, 1, 48, 6), cc = new Float32Array(ch.attributes.position.count * 4); for (let i = 0; i < cc.length / 4; i++) cc[i * 4 + 3] = degrau(1, 0.35, Math.hypot(ch.attributes.position.getX(i), ch.attributes.position.getY(i))) * 0.3;
    ch.setAttribute("color", new THREE.BufferAttribute(cc, 4)); this.chao = new THREE.Mesh(ch, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false })); this.chao.rotation.x = -Math.PI / 2; this.chao.position.set(0, -1.806, -0.36); this.chao.scale.setScalar(0.86);
    c.add(this.casca, this.tronco, this.haste, this.base, this.chao);
    this.matCorpo = M(); this.matFio = M({ vertexColors: true }); this.formas = Array.from({ length: MODELOS }, (_, i) => corpo(i)); this.malhas = [];
    this.fios = new THREE.Mesh(new THREE.BufferGeometry(), this.matFio); this.vivos = new THREE.Mesh(new THREE.BufferGeometry(), this.matFio); this.fios.castShadow = this.vivos.castShadow = true;
    this.bolas = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 2), M(), 80); this.bolas.setColorAt(0, new THREE.Color()); this.bolas.count = 0; this.bolas.frustumCulled = false; this.bolas.castShadow = true;
    this.aro = new THREE.Mesh(new THREE.TorusGeometry(1, 0.03, 6, 48), new THREE.MeshBasicMaterial()); this.aro.visible = false; c.add(this.fios, this.vivos, this.bolas, this.aro);
  }
  ouvir() {
    const o = { signal: this.fim.signal }, c = this.r.domElement; let ini = null;
    c.addEventListener("pointerdown", (e) => { if (e.button) return; ini = { x: e.clientX, y: e.clientY, yaw: this.q.yaw, inc: this.q.inc, andou: false }; c.setPointerCapture(e.pointerId); }, o);
    c.addEventListener("pointermove", (e) => {
      if (!ini) { this.passar(this.achar(e)); return; }
      const dx = e.clientX - ini.x, dy = e.clientY - ini.y; if (!ini.andou && Math.hypot(dx, dy) < 5) return;
      if (!ini.andou) { ini.andou = true; this.arrasta = true; this.passar(null); c.classList.add("pegando"); } this.q.yaw = ini.yaw - dx * 0.0065; this.q.inc = lim(ini.inc + dy * 0.005, -0.12, 1.25); this.pedir();
    }, o);
    const solta = (e) => { if (!ini) return; const foi = ini.andou; ini = null; this.arrasta = false; c.classList.remove("pegando"); if (!foi && e.type === "pointerup") { const a = this.achar(e); if (a) this.op.escolher(a.id); } this.pedir(); };
    c.addEventListener("pointerup", solta, o); c.addEventListener("pointercancel", solta, o); c.addEventListener("pointerleave", () => this.passar(null), o);
    c.addEventListener("wheel", (e) => { e.preventDefault(); this.q.dist = lim(this.q.dist * Math.exp(lim(e.deltaY, -240, 240) * 0.0011), 1.6, this.longe * 1.7); this.solta = false; this.pedir(); }, { ...o, passive: false });
    c.addEventListener("webglcontextlost", (e) => e.preventDefault(), o); c.addEventListener("webglcontextrestored", () => this.pedir(), o);
    document.addEventListener("visibilitychange", () => { if (document.hidden) { cancelAnimationFrame(this.raf); this.raf = 0; } else this.pedir(); }, o);
    window.addEventListener("yggdrasil-aparencia", () => { this.cores(); this.medir(); }, o); window.addEventListener("yggdrasil-imagens", () => this.etiquetas(), o); matchMedia("(prefers-reduced-motion: reduce)").addEventListener("change", () => this.pedir(), o);
    this.ro = new ResizeObserver(() => this.medir()); this.ro.observe(this.caixa);
  }
  medir() {
    const w = this.caixa.clientWidth, a = this.caixa.clientHeight; if (!w || !a) return; const leve = aparencia().qualidade === "leve";
    this.r.setPixelRatio(leve ? 1 : Math.min(2, devicePixelRatio)); this.r.setSize(w, a); this.luz.castShadow = !leve; this.w = w; this.a = a; for (const e of this.nomes.children) e._w = 0; this.cobre = -1; this.enquadrar();
  }
  /** Distância em que o modelo inteiro cabe no espaço livre; vale até a pessoa mexer na roda. */
  enquadrar() {
    const cob = lim(this.op.coberto?.() || 0, 0, this.w * 0.7); if (cob !== this.cobre) { this.cobre = cob; this.cam.aspect = this.w / this.a; this.cam.setViewOffset(this.w, this.a, cob / 2, 0, this.w, this.a); }
    const t = Math.tan(this.cam.fov * Math.PI / 360); this.longe = Math.max(1.8 / t, 2.15 / (t * (this.w - cob) / this.a)); if (this.solta) this.q.dist = this.longe; this.pedir();
  }
  cores() {
    if (!this.r) return; const s = getComputedStyle(document.documentElement), v = (n, p) => { const x = s.getPropertyValue(n).trim(); return /^#[0-9a-f]{6}$/i.test(x) ? x : p; }, claro = document.documentElement.dataset.tema !== "escuro", bg = v("--bg", "#DDE1DC");
    // De dia a casca é gesso claro; no escuro, um gesso à meia-luz, para as tintas escuras continuarem se destacando.
    this.gesso = claro ? mistura(bg, "#FFFFFF", 0.62) : mistura(bg, "#E6E9E3", 0.52); this.chama = v("--chama", "#D9A32B"); this.claro = claro;
    this.ceu.color.set("#FFFFFF"); this.ceu.groundColor.set(mistura(bg, "#FFFFFF", claro ? 0.35 : 0.6)); this.tronco.material.color.set(mistura(this.gesso, "#8A5E3C", 0.16)); this.haste.material.color.set(claro ? "#4A5551" : "#8B958F"); this.base.material.color.set("#8A5E3C"); this.aro.material.color.set(v("--acao", "#1F4E79"));
    this.pintar(); this.tecer(); this.conversas(true); this.alvos(); this.pedir();
  }
  corDe(id) { const c = tinta(id, this.ids); return this.claro ? c : mistura(c, "#FFFFFF", 0.1); }

  /* ---------- dados ---------- */
  carregar(d) {
    if (!this.r) return; const lista = d.agentes || [], ass = JSON.stringify(lista.map((a) => [a.id, a.espaco?.id])), velho = this.por; this.ids = [...new Set(lista.map((a) => a.espaco?.id ?? ""))];
    if (ass !== this.ass) {
      this.ass = ass; const grupos = this.ids.map((p) => lista.filter((a) => (a.espaco?.id ?? "") === p).map((a) => a.id)), pos = arrumar(grupos, lista.length);
      let soma = 0; for (const [i, p] of pos) { let m = 1.1; for (const [j, q] of pos) if (i !== j) m = Math.min(m, p.distanceTo(q)); soma += m; } this.tam = lista.length ? lim(soma / lista.length * 0.23, 0.062, 0.19) : 0.1;
      this.pos = pos; this.lig = grupos.flatMap((g) => ligar(g, pos)); this.regiao = null; this.vivas = "";
    }
    this.ag = lista.map((a, i) => { const o = velho.get(a.id), r = sorteio(a.id); return { id: a.id, nome: a.nome, espaco: a.espaco || { id: "", nome: "" }, p: this.pos.get(a.id), rot: new THREE.Quaternion().setFromEuler(new THREE.Euler(r() * 6.28, r() * 6.28, r() * 6.28)), fase: r() * 6.28, modelo: i % MODELOS, estado: o?.estado || "dormindo", com: o?.com ?? null, t: o?.t ?? null, c: o?.c || null, ct: new THREE.Color() }; });
    this.por = new Map(this.ag.map((a) => [a.id, a])); this.proj = this.ids.map((id) => { const g = this.ag.filter((a) => a.espaco.id === id || (!id && !a.espaco.id)); const m = g.reduce((s, a) => s.add(a.p), V()).divideScalar(g.length); return { id, nome: g[0].espaco.nome, p: g.reduce((x, a) => (a.p.distanceTo(m) < x.p.distanceTo(m) ? a : x)).p }; });
    if (this.sobre) this.sobre = this.por.get(this.sobre.id) || null;
    for (const m of this.malhas) { this.cena.remove(m); m.dispose(); }
    this.malhas = this.formas.map((f, k) => { const n = this.ag.filter((a) => a.modelo === k), m = new THREE.InstancedMesh(f, this.matCorpo, Math.max(1, n.length)); m.count = n.length; m.castShadow = true; m.frustumCulled = false; m.setColorAt(0, new THREE.Color()); n.forEach((a, i) => { a.malha = m; a.i = i; }); this.cena.add(m); return m; });
    this.pintar(); this.tecer(); this.conversas(true); this.alvos(); this.etiquetas(); this.enquadrar();
  }
  pulso(p) {
    if (!this.r) return; let mudou = false; for (const x of p.agentes || []) { const a = this.por.get(x.id); if (!a) continue; const com = x.com ?? null; if (a.estado !== x.estado || a.com !== com) { a.estado = x.estado; a.com = com; mudou = true; } }
    if (mudou) { this.conversas(); this.alvos(); this.etiquetas(); } if (this.cobre !== lim(this.op.coberto?.() || 0, 0, this.w * 0.7)) this.enquadrar(); if (mudou || this.vive()) this.pedir();
  }
  alvos() { for (const a of this.ag) { const [t, k] = JEITO[a.estado] || JEITO.livre; a.tt = t * this.tam; a.ct.set(a.estado === "precisa" ? this.chama : mistura(this.gesso, this.corDe(a.espaco.id), k)); a.t ??= a.tt; a.c ||= a.ct.clone(); } }
  /** Cada região da casca recebe um pouco da tinta do projeto que mora ali, como num atlas de anatomia. */
  pintar() {
    const a = this.casca.geometry.attributes, n = a.position.count, p = V();
    if (!this.regiao && this.ag.length) { this.regiao = new Uint8Array(n); const idx = new Map(this.ids.map((x, i) => [x, i])), ps = this.ag.map((x) => [x.p, idx.get(x.espaco.id) ?? 0]); for (let i = 0; i < n; i++) { p.fromBufferAttribute(a.position, i).multiplyScalar(0.85); let m = 0, md = Infinity; for (const [q, r] of ps) { const e = p.distanceToSquared(q); if (e < md) { md = e; m = r; } } this.regiao[i] = m; } }
    const cs = (this.ids?.length ? this.ids : [null]).map((id) => { const c = id === null ? this.gesso : mistura(this.gesso, this.corDe(id), 0.2); return [new THREE.Color(c), new THREE.Color(mistura(c, id === null ? "#4A5551" : this.corDe(id), 0.3))]; }), c = new THREE.Color();
    for (let i = 0; i < n; i++) { const [x, y] = cs[this.regiao?.[i] ?? 0]; c.copy(x).lerp(y, this.sulcos[i]); a.color.setXYZ(i, c.r, c.g, c.b); } a.color.needsUpdate = true;
  }
  curva(a, b) {
    if (a.id > b.id) [a, b] = [b, a]; const r = sorteio(`${a.id}|${b.id}`), d = b.p.clone().sub(a.p), l = d.length(), n = () => V(r() - 0.5, r() - 0.5, r() - 0.5).cross(d).normalize().multiplyScalar(l * (0.14 + r() * 0.16)), k = n();
    return new THREE.CubicBezierCurve3(a.p, a.p.clone().addScaledVector(d, 0.3).add(k), a.p.clone().addScaledVector(d, 0.7).add(k.multiplyScalar(r() < 0.5 ? -0.6 : 0.8)), b.p);
  }
  tecer() {
    const m = new Massa(); for (const [x, y] of this.lig || []) { const a = this.por.get(x), b = this.por.get(y); if (a && b) m.tubo(this.curva(a, b), 14, (t) => this.tam * (0.075 + 0.1 * (2 * t - 1) ** 6), 5, new THREE.Color(mistura(this.gesso, this.corDe(a.espaco.id), 0.5))); }
    this.fios.geometry.dispose(); this.fios.geometry = m.geometria(); this.fios.visible = m.p.length > 0;
  }
  /** Ligações em uso agora: conversa tem impulso; papo é só o fio um pouco mais presente, parado. */
  conversas(forcar) {
    const pares = new Map(); for (const a of this.ag) { const b = this.por.get(a.com); if (!b || b === a || !["conversando", "papo"].includes(a.estado)) continue; const k = [a.id, b.id].sort().join("|"), x = pares.get(k); if (x) x.volta = x.volta || a.estado === "conversando"; else pares.set(k, { k, a, b, fala: a.estado === "conversando", volta: false }); }
    const ass = JSON.stringify([...pares.values()].map((x) => [x.k, x.fala, x.volta])); if (!forcar && ass === this.vivas) return; this.vivas = ass; const velhos = new Map(this.pares.map((x) => [x.k, x.t])); this.pares = [...pares.values()].slice(0, 80);
    const m = new Massa(), c = new THREE.Color(); let n = 0;
    for (const x of this.pares) { x.t = velhos.get(x.k) || 0; x.curva = this.curva(x.a, x.b); x.inverte = x.a.id > x.b.id; x.cor = this.corDe(x.a.espaco.id); m.tubo(x.curva, 18, (t) => this.tam * ((x.fala ? 0.15 : 0.11) + 0.12 * (2 * t - 1) ** 6), 6, c.set(x.fala ? x.cor : mistura(this.gesso, x.cor, 0.7)).clone()); if (x.fala) { x.i = n; this.bolas.setColorAt(n++, c.set(mistura(x.cor, "#1E2523", 0.25))); } }
    this.bolas.count = n; this.bolas.instanceColor.needsUpdate = true; this.vivos.geometry.dispose(); this.vivos.geometry = m.geometria(); this.vivos.visible = m.p.length > 0;
  }

  /* ---------- pedidos de fora ---------- */
  falar(de, texto) { const a = this.por.get(de); if (!a || !texto) return; clearTimeout(this.falas.get(de)?.fim); this.falas.set(de, { texto: String(texto).slice(0, 180), fim: setTimeout(() => { this.falas.delete(de); this.etiquetas(); this.pedir(); }, 6500) }); this.etiquetas(); this.pedir(); }
  festejar(id) { if (!this.por.has(id)) return; this.festas.set(id, 0); this.falar(id, "Terminou"); }
  focar(id) { const a = this.por.get(id); if (!a) return; this.solta = false; this.perto = true; this.q.alvo.copy(a.p); this.q.dist = Math.min(this.q.dist, 3.4); const y = Math.atan2(a.p.x, a.p.z); this.q.yaw += Math.atan2(Math.sin(y - this.q.yaw), Math.cos(y - this.q.yaw)); this.q.inc = lim(this.q.inc, 0.1, 0.5); this.pedir(); }
  marcar(id) { this.escolhido = id; if (!this.r) return; this.etiquetas(); this.pedir(); }
  tudo() { if (!this.r) return; this.solta = true; this.perto = false; this.q.alvo.set(...ALVO); this.q.inc = INCLINA; this.enquadrar(); }
  fechar() {
    if (this.fechada) return; this.fechada = true; cancelAnimationFrame(this.raf); this.raf = 0; this.fim.abort(); this.ro?.disconnect(); for (const f of this.falas.values()) clearTimeout(f.fim); this.falas.clear();
    if (this.r) { this.cena.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); if (o.isInstancedMesh) o.dispose(); }); for (const f of this.formas) f.dispose(); this.luz.dispose(); this.r.dispose(); this.r.forceContextLoss(); }
    this.caixa.remove();
  }

  /* ---------- laço: só existe enquanto há o que mover ---------- */
  pedir() { if (!this.raf && !this.fechada && this.r && !document.hidden) this.raf = requestAnimationFrame((t) => this.quadro(t)); }
  vive() { return !semMovimento() && (this.festas.size > 0 || this.ag.some((a) => a.estado === "trabalhando") || this.pares.some((x) => x.fala)); }
  pousar() { for (const k of ["yaw", "inc", "dist"]) this.v[k] = this.q[k]; this.v.alvo.copy(this.q.alvo); for (const a of this.ag) { a.t = a.tt; a.c.copy(a.ct); } }
  longeDoAlvo() { const { v, q } = this; return Math.abs(v.yaw - q.yaw) + Math.abs(v.inc - q.inc) + Math.abs(v.dist - q.dist) + v.alvo.distanceTo(q.alvo) > 0.0015; }
  quadro(t) {
    this.raf = 0; const mexe = this.arrasta || this.longeDoAlvo(); if (!mexe && t - this.ultimo < 31) { this.pedir(); return; }
    const dt = Math.min(0.1, (t - this.ultimo) / 1000), parado = semMovimento(), { v, q } = this; this.ultimo = t;
    // Gira só com alguém trabalhando, e espera enquanto a pessoa aponta, arrasta ou olha um agente de perto.
    const gira = !parado && !this.arrasta && !this.sobre && !this.perto && this.ag.some((a) => a.estado === "trabalhando"); this.giro += ((gira ? 0.07 : 0) - this.giro) * Math.min(1, dt * 2.5); if (parado || this.arrasta || this.giro < 0.0008) this.giro = gira ? this.giro : 0; q.yaw += this.giro * dt; v.yaw += this.giro * dt;
    let muda = false;
    if (parado) { this.pousar(); this.festas.clear(); }
    else {
      const k = 1 - Math.exp(-dt * (this.arrasta ? 22 : 7)), j = 1 - Math.exp(-dt * 6); for (const c of ["yaw", "inc", "dist"]) v[c] += (q[c] - v[c]) * k; v.alvo.lerp(q.alvo, k);
      for (const a of this.ag) { const d = Math.abs(a.t - a.tt) / this.tam + Math.abs(a.c.r - a.ct.r) + Math.abs(a.c.g - a.ct.g) + Math.abs(a.c.b - a.ct.b); if (d > 0.004) { muda = true; a.t += (a.tt - a.t) * j; a.c.lerp(a.ct, j); } }
      for (const [id, f] of this.festas) { if (f + dt > 1.1) this.festas.delete(id); else this.festas.set(id, f + dt); }
    }
    this.desenhar(t / 1000, dt, parado); if (!parado && (muda || this.longeDoAlvo() || this.giro > 0 || this.vive())) this.pedir();
  }
  desenhar(t, dt, parado) {
    const { v, cam } = this, cy = Math.cos(v.inc), b = this.tam * 0.42, m = new THREE.Matrix4(), e = V(), p = V();
    cam.position.set(Math.sin(v.yaw) * cy, Math.sin(v.inc), Math.cos(v.yaw) * cy).multiplyScalar(v.dist).add(v.alvo); cam.lookAt(v.alvo); cam.updateMatrixWorld();
    // A luz de estúdio acompanha quem olha: vem sempre do alto, à esquerda.
    this.luz.target.position.set(0, -0.1, 0); this.luz.position.set(Math.sin(v.yaw - 0.62) * 4.2, 4.6, Math.cos(v.yaw - 0.62) * 4.2);
    for (const a of this.ag) { let s = a.t; if (!parado) { if (a.estado === "trabalhando") s *= 1 + 0.11 * Math.sin(t * 2.3 + a.fase); const f = this.festas.get(a.id); if (f != null) s *= 1 + 0.45 * Math.sin(f / 1.1 * Math.PI); } a.s = s; a.malha.setMatrixAt(a.i, m.compose(a.p, a.rot, e.setScalar(s))); a.malha.setColorAt(a.i, a.c); }
    for (const x of this.malhas) { x.instanceMatrix.needsUpdate = true; x.instanceColor.needsUpdate = true; }
    // Impulso: vai de quem fala a quem ouve; se os dois falam, vai e volta.
    for (const x of this.pares) { if (!x.fala) continue; if (!parado) x.t = (x.t + dt / 1.9) % 2; let u = parado ? 0.5 : degrau(0.04, 0.96, x.t % 1); if (x.volta && x.t >= 1 && !parado) u = 1 - u; if (x.inverte) u = 1 - u; x.curva.getPoint(u, p); this.bolas.setMatrixAt(x.i, m.makeScale(b, b, b).setPosition(p)); } this.bolas.instanceMatrix.needsUpdate = true;
    const s = this.por.get(this.escolhido); this.aro.visible = !!s; if (s) { this.aro.position.copy(s.p); this.aro.quaternion.copy(cam.quaternion); this.aro.scale.setScalar(Math.max(s.s * 2.5, this.tam * 1.5)); }
    this.r.render(this.cena, cam); this.porNomes();
  }

  /* ---------- nomes e mouse ---------- */
  tela(p, o = {}) { const q = this._q ||= V(); q.copy(p).applyMatrix4(this.cam.matrixWorldInverse); o.z = -q.z; q.applyMatrix4(this.cam.projectionMatrix); o.x = (q.x + 1) / 2 * this.w; o.y = (1 - q.y) / 2 * this.a; o.e = this.a / (2 * Math.tan(this.cam.fov * Math.PI / 360) * Math.max(0.1, o.z)); return o; }
  achar(ev) {
    const c = this.r.domElement.getBoundingClientRect(), x = ev.clientX - c.left, y = ev.clientY - c.top; let m = null, mv = Infinity;
    for (const a of this.ag) { const o = this.tela(a.p, a.o ||= {}); if (o.z < 0.2) continue; const d = Math.hypot(o.x - x, o.y - y), r = Math.max(13, a.t * o.e * 1.35); if (d < r) { const n = d / r + o.z * 0.35; if (n < mv) { mv = n; m = a; } } } return m;
  }
  passar(a) { if (a === this.sobre) return; this.sobre = a; this.r.domElement.classList.toggle("aponta", !!a); this.etiquetas(); this.pedir(); }
  etiqueta(chave, classe) { let e = this.nomes.querySelector(`[data-k="${CSS.escape(chave)}"]`); if (!e) { e = document.createElement("div"); e.dataset.k = chave; this.nomes.append(e); } if (e.className !== classe) { e.className = classe; e._w = 0; } return e; }
  etiquetas() {
    if (!this.r || this.fechada) return; const usa = new Set(), por = (e, partes) => { const s = JSON.stringify(partes); if (e._s === s) return; e._s = s; e._w = 0; e.replaceChildren(...partes.filter(Boolean).map(([t, x]) => { const n = document.createElement(t); if (t === "img") { n.src = x; n.alt = ""; n.draggable = false; } else n.textContent = x; return n; })); };
    let pede = 0;
    for (const a of this.ag) {
      const fala = this.falas.get(a.id), img = imagemDe("agente", a.id), forte = a === this.sobre || a.id === this.escolhido, mostra = forte || fala || (a.estado === "precisa" && pede++ < 14); if (!mostra && !img) continue; const k = `a:${a.id}`; usa.add(k);
      const e = this.etiqueta(k, `vt-neuronios-nome${mostra ? "" : " so-imagem"}${a.estado === "precisa" ? " precisa" : ""}${a.id === this.escolhido ? " escolhido" : ""}${fala ? " fala" : ""}`); e._a = a; e._n = a === this.sobre ? 0 : a.id === this.escolhido ? 1 : fala ? 2 : a.estado === "precisa" ? 3 : 5;
      const outro = this.por.get(a.com)?.nome, est = outro && a.estado === "conversando" ? `Conversando com ${outro}` : outro && a.estado === "papo" ? `De papo com ${outro}` : NOMES[a.estado] || ""; por(e, [img && ["img", img], mostra && ["b", a.nome], mostra && (fala || forte) && ["span", fala ? fala.texto : est]]);
    }
    for (const p of this.proj) { if (!p.nome) continue; const k = `p:${p.id}`; usa.add(k); const e = this.etiqueta(k, "vt-neuronios-projeto"), img = imagemDe("projeto", p.id); e._p = p; e._n = 4; por(e, [img ? ["img", img] : ["i", ""], ["span", p.nome]]); if (!img) e.firstChild.style.background = this.corDe(p.id); }
    for (const e of [...this.nomes.children]) if (!usa.has(e.dataset.k)) e.remove();
    this.ordem = [...this.nomes.children].sort((x, y) => x._n - y._n); this.pedir();
  }
  porNomes() {
    const postos = [], livre = this.w - Math.max(0, this.cobre), bate = (x, y, w, a) => postos.some((r) => x < r[0] + r[2] + 4 && r[0] < x + w + 4 && y < r[1] + r[3] + 4 && r[1] < y + a + 4), fios = [], centro = this.tela(V(0, 0.05, 0));
    for (const e of this.ordem || []) if (e._p) this.tela(e._p.p, e._o ||= {});
    this.ordem?.sort((x, y) => x._n - y._n || (x._o && y._o ? x._o.y - y._o.y : 0));
    for (const e of this.ordem || []) {
      if (!e._w) { e._w = e.offsetWidth; e._h = e.offsetHeight; } const w = e._w, a = e._h; let x, y, some = false;
      if (e._a) {
        const o = this.tela(e._a.p, e._a.o ||= {}), r = Math.max(8, e._a.t * o.e * 1.5); some = o.z < 0.2 || o.x < -20 || o.x > livre + 20 || o.y < -20 || o.y > this.a + 20;
        const vagas = [[o.x - w / 2, o.y - r - a - 4], [o.x + r + 5, o.y - a / 2], [o.x - r - 5 - w, o.y - a / 2], [o.x - w / 2, o.y + r + 4]]; let i = e._vaga || 0; if (e._n > 1) for (let n = 0; n < 4 && bate(...vagas[i], w, a); n++) i = (i + 1) % 4; e._vaga = i; [x, y] = vagas[i];
        // Sem vaga em volta do corpo: sobe até caber e ganha um fio, para não parecer nome de outro.
        if (!some && e._n > 1 && bate(x, y, w, a)) { [x, y] = vagas[0]; while (y > 6 && bate(x, y, w, a)) y -= 9; if (y > 6) fios.push(`M${o.x.toFixed(1)} ${(y + a).toFixed(1)}L${o.x.toFixed(1)} ${o.y.toFixed(1)}`); }
        x = lim(x, 6, Math.max(6, livre - w - 6)); y = lim(y, 6, this.a - a - 6);
      } else {
        // Nome do projeto: numa coluna ao lado do cérebro, como em prancha de anatomia, com um fio até a região.
        const o = e._o, rx = Math.hypot(1.36 * Math.sin(this.v.yaw), 0.98 * Math.cos(this.v.yaw)) * centro.e + 34; if (!e._lado || Math.abs(o.x - centro.x) > 24) e._lado = o.x < centro.x ? -1 : 1;
        x = centro.x + e._lado * rx - (e._lado < 0 ? w : 0); y = o.y - a / 2; for (let n = 0; n < 24 && bate(x, y, w, a); n++) y += 8; some = bate(x, y, w, a) || x < 4 || y < 4 || x + w > livre - 4 || y + a > this.a - 4;
        if (!some) fios.push(`M${(e._lado < 0 ? x + w + 5 : x - 5).toFixed(1)} ${(y + a / 2).toFixed(1)}L${(o.x + e._lado * this.tam * o.e * 1.1).toFixed(1)} ${o.y.toFixed(1)}`);
      }
      if (e._some !== some) { e.style.visibility = some ? "hidden" : ""; e._some = some; } if (!some) { postos.push([x, y, w, a]); e.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`; }
    }
    const s = fios.join(""); if (s !== this._fios) { this._fios = s; this.linhas.innerHTML = `<path d="${s}"/>`; }
  }
}
