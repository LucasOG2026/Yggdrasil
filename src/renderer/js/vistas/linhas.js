// Linhas: um mapa de metrô. Cada projeto é uma linha, cada agente é uma estação e todas chegam à estação central, Yggdrasil.
// Os nomes ficam sempre à direita da linha; ramais e trens de conversa usam só a faixa livre à esquerda e o canal junto da central.
import { h } from "../ui.js";
import { semMovimento } from "../aparencia.js";
import { contraste, mistura } from "../paleta.js";
import { tinta, trama } from "../trama.js";

let imagemDe = () => null;
const imagens = import("../imagens.js").then((m) => { imagemDe = m.imagemDe; }).catch(() => { /* ainda não existe: valem as tramas */ });

const FAIXA = 52, CANAL = 114, VIRA = 39, TRILHO = 11, ATIVOS = ["trabalhando", "conversando", "reuniao"];
const NS = "http://www.w3.org/2000/svg", clamp = (v, a, b) => Math.max(a, Math.min(b, v));
/** Elemento SVG. Texto de dados entra sempre por textContent. */
const s = (tag, at = {}, ...filhos) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(at)) if (v != null) e.setAttribute(k, v); e.append(...filhos.filter(Boolean)); return e; };
let serie = 0;

/** Caminho em ângulos de 45 e 90 graus com cantos arredondados, a partir de pontos ligados por retas de 90. */
export function tracar(pontos, corte = 14) {
  const p = []; for (const q of pontos) { const a = p.at(-1), b = p.at(-2); if (a && Math.abs(a[0] - q[0]) + Math.abs(a[1] - q[1]) < 0.5) continue; if (b && ((b[0] === a[0] && a[0] === q[0]) || (b[1] === a[1] && a[1] === q[1]))) p.pop(); p.push(q); }
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]), rumo = (a, b, d) => { const n = dist(a, b) || 1; return [a[0] + ((b[0] - a[0]) / n) * d, a[1] + ((b[1] - a[1]) / n) * d]; };
  const v = []; p.forEach((q, i) => { if (!i || i === p.length - 1) { v.push(q); return; } const c = Math.min(corte, dist(p[i - 1], q) / 2, dist(q, p[i + 1]) / 2); v.push(rumo(q, p[i - 1], c), rumo(q, p[i + 1], c)); });
  const n = (q) => `${q[0].toFixed(1)} ${q[1].toFixed(1)}`; let d = `M${n(v[0])}`;
  for (let i = 1; i < v.length - 1; i++) { const r = Math.min(corte * 0.55, dist(v[i - 1], v[i]) / 2, dist(v[i], v[i + 1]) / 2); d += `L${n(rumo(v[i], v[i - 1], r))}Q${n(v[i])} ${n(rumo(v[i], v[i + 1], r))}`; }
  return v.length > 1 ? `${d}L${n(v.at(-1))}` : d;
}

export class Vista {
  constructor(el, op = {}) {
    this.el = el; this.op = op; this.est = new Map(); this.pos = new Map(); this.trens = []; this.festas = new Map(); this.falas = new Map(); this.cam = { k: 1, x: 0, y: 0 }; this.alvo = null; this.livre = false; this.fim = new AbortController();
    this.clip = `vt-linhas-${++serie}`; this.mundo = s("g"); this.svg = s("svg", { class: "vt-linhas-mapa", role: "img", "aria-label": "Mapa de linhas: cada linha é um projeto e cada estação é um agente" }, s("defs", {}, s("clipPath", { id: this.clip, clipPathUnits: "objectBoundingBox" }, s("circle", { cx: 0.5, cy: 0.5, r: 0.5 }))), this.mundo);
    this.dica = h("div.vt-linhas-dica", { hidden: true }); this.baloes = h("div.vt-linhas-falas"); this.raiz = h("div.vt-linhas", this.svg, this.baloes, this.dica); el.append(this.raiz); this.entrada();
    this.ro = new ResizeObserver(() => this.mediu()); this.ro.observe(this.raiz);
    void imagens.then(() => { if (!this.fechada && this.d) this.montar(); });
  }
  liga(alvo, ev, f, o = {}) { alvo.addEventListener(ev, f, { ...o, signal: this.fim.signal }); }

  // ---------------------------------------------------------------- medidas
  cores() {
    const c = getComputedStyle(document.documentElement), v = (n) => c.getPropertyValue(n).trim(); this.bg = v("--bg") || "#DDE1DC"; this.letras = parseFloat(v("--etiquetas")) || 1; this.fonte = v("--font-body") || "sans-serif";
    if (!/^#[0-9a-f]{6}$/i.test(this.bg)) this.bg = "#DDE1DC";
  }
  /** Tinta do projeto, afastada do fundo quando a pessoa escolhe um fundo parecido com ela. */
  cor(id) { const t = tinta(id, this.ids), rumo = contraste("#000000", this.bg) > contraste("#FFFFFF", this.bg) ? "#000000" : "#FFFFFF"; for (let k = 0; k < 1; k += 0.08) { const c = mistura(t, rumo, k); if (contraste(c, this.bg) >= 3) return c; } return rumo; }
  largura(t, px, peso = 400) { const k = (this.regua ||= document.createElement("canvas").getContext("2d")); k.font = `${peso} ${px * this.letras}px ${this.fonte}`; return k.measureText(t).width; }
  caber(t, px, peso, max) { t = String(t || ""); if (this.largura(t, px, peso) <= max) return t; let a = 0, b = t.length; while (a < b) { const m = (a + b + 1) >> 1; if (this.largura(`${t.slice(0, m).trimEnd()}…`, px, peso) <= max) a = m; else b = m - 1; } return `${t.slice(0, a).trimEnd()}…`; }
  area() { const w = this.raiz.clientWidth || 1, a = this.raiz.clientHeight || 1; return { w: Math.max(200, w - (this.op.coberto?.() || 0)), h: a }; }

  // ---------------------------------------------------------------- planta
  /** Escolhe quantas estações por coluna e se as linhas ficam só acima da central ou dos dois lados: vale o que deixa tudo maior na tela. */
  planejar() {
    const g = new Map(); for (const a of this.d.agentes) { if (!g.has(a.espaco.id)) g.set(a.espaco.id, { id: a.espaco.id, nome: a.espaco.nome, ag: [] }); g.get(a.espaco.id).ag.push(a); }
    const L = [...g.values()], U = this.letras; this.ids = L.map((l) => l.id); for (const l of L) l.ag.sort((a, b) => (a.numero || 0) - (b.numero || 0));
    this.nomeMax = clamp(Math.max(...this.d.agentes.map((a) => this.largura(a.nome, 16, 600)), ...L.map((l) => this.largura(l.nome, 18, 700)), 0), 132 * U, 196 * U); this.passo = 48 * Math.max(1, U); this.coluna = FAIXA + 26 + this.nomeMax;
    const area = this.area(), maior = Math.max(1, ...L.map((l) => l.ag.length)); let melhor = null;
    for (const lados of L.length > 1 ? [1, 2] : [1]) for (let R = Math.min(3, maior); R <= Math.min(26, maior); R++) {
      const x = L.map((l) => { let c = 1; while (Math.ceil(l.ag.length / c) > R) c += 2; return { l, c, per: Math.ceil(l.ag.length / c) }; }), total = x.reduce((n, q) => n + q.c, 0), cima = [], baixo = []; let soma = 0;
      for (const q of x) { if (lados === 1 || (soma + q.c / 2 <= total / 2 && cima.length < L.length - 1) || !cima.length) cima.push(q); else baixo.push(q); soma += q.c; }
      const larg = (v) => v.reduce((n, q) => n + q.c, 0) * this.coluna, alto = (v) => (v.length ? CANAL + (Math.max(...v.map((q) => q.per)) - 1) * this.passo + 96 * U : 0), w = Math.max(larg(cima), larg(baixo), 260), a = alto(cima) + alto(baixo) + 90, k = Math.min((area.w - 72) / w, (area.h - 96) / a, 1.4) - (total - L.length) * 0.004;
      if (!melhor || k > melhor.k + 0.001) melhor = { k, cima, baixo, larg };
    }
    return melhor || { cima: [], baixo: [], larg: () => 0 };
  }
  /** Posição de cada coluna, estação e trilho. A linha mais de fora entra na central pelo trilho mais ao meio: assim nenhuma cruza outra. */
  dispor() {
    const p = this.planejar(); this.linhas = []; this.pos.clear();
    for (const [lado, v] of [[-1, p.cima], [1, p.baixo]]) { let x = -p.larg(v) / 2 + FAIXA; for (const q of v) { const xs = Array.from({ length: q.c }, (_, i) => x + i * this.coluna); x += q.c * this.coluna; this.linhas.push({ ...q, ...q.l, lado, xs, fimX: xs.at(-1) }); } }
    const C = (this.central = { e: -112 * this.letras, d: 112 * this.letras });
    for (let mudou = true; mudou;) { mudou = false; for (const l of this.linhas) { if (l.fimX < C.e + 16 && l.fimX > C.e - 44) { C.e = l.fimX - 18; mudou = true; } if (l.fimX > C.d - 16 && l.fimX < C.d + 44) { C.d = l.fimX + 18; mudou = true; } } }
    const trilhos = (lado) => { let n = 0; for (const e of [true, false]) { const v = this.linhas.filter((l) => l.lado === lado && (e ? l.fimX < C.e : l.fimX > C.d)).sort((a, b) => (e ? b.fimX - a.fimX : a.fimX - b.fimX)); v.forEach((l, i) => { l.trilho = i; }); n = Math.max(n, v.length); } return n; }, nc = trilhos(-1), nb = trilhos(1);
    C.y0 = 0; C.y1 = Math.max(66 * this.letras, (nc + nb) * TRILHO + 34); const x = this.linhas.flatMap((l) => [l.xs[0] - FAIXA, l.xs.at(-1) + this.coluna - FAIXA]); let y0 = C.y0 - 20, y1 = C.y1 + 20;
    for (const l of this.linhas) {
      const s0 = l.lado, borda = s0 < 0 ? C.y0 : C.y1, y = (r) => borda + s0 * (CANAL + r * this.passo); l.perto = y(0) - s0 * VIRA; l.longe = y(l.per - 1) + s0 * VIRA; l.topo = y(l.per - 1) + s0 * 62 * Math.max(1, this.letras);
      l.ag.forEach((a, i) => { const j = Math.floor(i / l.per), q = i % l.per; this.pos.set(a.id, { a, l, j, x: l.xs[j], y: y(j % 2 ? q : l.per - 1 - q) }); });
      const pts = [[l.xs[0], l.topo], ...this.voltas(l, 0, l.xs.length - 1)]; if (l.trilho == null) pts.push([l.fimX, borda]); else { const ty = borda - s0 * (17 + l.trilho * TRILHO); pts.push([l.fimX, ty], [l.fimX < C.e ? C.e : C.d, ty]); } l.d = tracar(pts, 26);
      y0 = Math.min(y0, l.topo - 26); y1 = Math.max(y1, l.topo + 26);
    }
    this.caixa = { x0: Math.min(C.e, ...x), x1: Math.max(C.d, ...x), y0, y1 };
  }
  voltas(l, de, ate) { const v = []; for (let j = de; j < ate; j++) { const y = j % 2 ? l.longe : l.perto; v.push([l.xs[j], y], [l.xs[j + 1], y]); } return v; }

  // ---------------------------------------------------------------- desenho
  carregar(d) { const ch = JSON.stringify(d.agentes.map((a) => [a.id, a.nome, a.numero, a.espaco])); this.d = d; if (ch === this.chave) return; this.chave = ch; this.montar(); }
  montar() {
    if (this.fechada) return; this.cores(); this.dispor(); this.est.clear(); this.festas.clear(); this.esconderDica(); this.tam = this.area();
    const linhas = s("g"), inicio = s("g"), estacoes = s("g"); this.ramais = s("g"); this.gTrens = s("g"); this.chRamais = null; this.trens = [];
    for (const l of this.linhas) {
      const cor = (l.cor = this.cor(l.id)), x = l.xs[0], t = 38 * this.letras, img = imagemDe("projeto", l.id); linhas.append(s("path", { class: "vt-linhas-linha", d: l.d, stroke: cor }));
      let selo; if (img) selo = s("image", { href: img, x: x - t / 2, y: l.topo - t / 2, width: t, height: t, preserveAspectRatio: "xMidYMid slice" }); else { selo = trama(l.id, this.ids); for (const [k, v] of Object.entries({ x: x - t / 2, y: l.topo - t / 2, width: t, height: t })) selo.setAttribute(k, v); selo.classList.remove("trama"); selo.classList.add("vt-linhas-trama"); }
      const nome = s("text", { class: "vt-linhas-projeto", x: x + t / 2 + 10, y: l.topo - 2 }); nome.textContent = this.caber(l.nome, 18, 700, this.nomeMax + 6); l.resumo = s("text", { class: "vt-linhas-resumo", x: x + t / 2 + 10, y: l.topo + 16 * this.letras });
      inicio.append(s("g", { class: "vt-linhas-inicio", "data-linha": l.id }, s("rect", { class: "vt-linhas-alvo", x: x - t / 2, y: l.topo - t / 2, width: this.coluna - FAIXA, height: t }), selo, s("rect", { class: "vt-linhas-selo", x: x - t / 2, y: l.topo - t / 2, width: t, height: t, rx: 3, stroke: cor }), nome, l.resumo));
    }
    for (const [id, p] of this.pos) { const g = s("g", { class: "vt-linhas-est", "data-id": id, transform: `translate(${p.x} ${p.y})`, style: `--cor:${p.l.cor}` }); this.est.set(id, { g, p }); estacoes.append(g); }
    const C = this.central, m = (C.e + C.d) / 2, nome = s("text", { class: "vt-linhas-central-nome", x: m, y: (C.y0 + C.y1) / 2 - 1 }); nome.textContent = "Yggdrasil"; this.contagem = s("text", { class: "vt-linhas-central-conta", x: m, y: (C.y0 + C.y1) / 2 + 18 * this.letras });
    this.mundo.replaceChildren(this.ramais, linhas, s("g", {}, s("rect", { class: "vt-linhas-central", x: C.e, y: C.y0, width: C.d - C.e, height: C.y1 - C.y0, rx: 14 }), nome, this.contagem), inicio, this.gTrens, estacoes);
    if (this.p) this.pulso(this.p); else for (const id of this.est.keys()) this.pintar(id, null); if (!this.livre) this.enquadrar(this.caixa, true); this.camera();
  }
  pintar(id, e) {
    const q = this.est.get(id), a = q.p.a, estado = e?.estado || "livre", img = imagemDe("agente", id), ch = JSON.stringify([estado, e?.texto, img, id === this.sel]); if (q.ch === ch) return; q.ch = ch; q.e = e;
    const U = this.letras, pede = estado === "precisa", dorme = estado === "dormindo", r = img ? (dorme ? 9 : 15) : { trabalhando: 13, conversando: 11, reuniao: 11, precisa: 13, dormindo: 5 }[estado] || 9, max = this.nomeMax, tx = 25;
    const nome = s("text", { class: "vt-linhas-nome", x: tx, y: dorme ? 5 * U : -2 }); nome.textContent = this.caber(a.nome, 16, 600, max); let sub = null; if (!dorme) { sub = s("text", { class: "vt-linhas-texto", x: tx, y: 15 * U }); sub.textContent = this.caber(e?.texto, 13, pede ? 600 : 400, max); }
    const w = Math.max(this.largura(nome.textContent, 16, 600), sub ? this.largura(sub.textContent, 13, pede ? 600 : 400) : 0) + 16, alto = 42 * U;
    q.g.setAttribute("class", `vt-linhas-est ${estado}${id === this.sel ? " marcada" : ""}${img ? " imagem" : ""}`);
    q.g.replaceChildren(...[s("rect", { class: "vt-linhas-alvo", x: -18, y: -21, width: tx + 18 + max, height: 42 }), pede || id === this.sel ? s("rect", { class: "vt-linhas-placa", x: tx - 8, y: -alto / 2, width: w, height: alto, rx: 4 }) : null, s("circle", { class: "vt-linhas-vao", r: r + 4 }), img ? s("image", { href: img, x: -r, y: -r, width: r * 2, height: r * 2, preserveAspectRatio: "xMidYMid slice", "clip-path": `url(#${this.clip})` }) : null, s("circle", { class: "vt-linhas-ponto", r }),
      pede && !img ? s("path", { class: "vt-linhas-sinal", d: "M0 -7V2M0 6.4V6.6" }) : null, estado === "concluiu" && !img ? s("path", { class: "vt-linhas-certo", d: "M-4 0.4L-1.2 3.4L4.2 -3" }) : null, estado === "reuniao" && !img ? s("circle", { class: "vt-linhas-miolo", r: 4.5 }) : null, nome, sub].filter(Boolean));
  }
  pulso(p) {
    this.p = p; if (!this.d) return; const por = (this.por = new Map(p.agentes.map((e) => [e.id, e]))); for (const id of this.est.keys()) this.pintar(id, por.get(id));
    for (const l of this.linhas) { const n = (f) => l.ag.filter((a) => f(por.get(a.id)?.estado)).length, pede = n((e) => e === "precisa"), at = n((e) => ATIVOS.includes(e)), t = pede ? `${pede} ${pede === 1 ? "precisa" : "precisam"} de você` : at ? `${at} em atividade` : `${l.ag.length} ${l.ag.length === 1 ? "agente" : "agentes"}`; if (l.resumo.textContent !== t) l.resumo.textContent = t; }
    const reu = p.agentes.filter((e) => e.estado === "reuniao" && this.pos.has(e.id)).map((e) => e.id), pares = new Map(); for (const e of p.agentes) if (e.estado === "conversando" && e.com && e.com !== e.id && this.pos.has(e.id) && this.pos.has(e.com)) pares.set([e.id, e.com].sort().join("|"), [e.id, e.com]);
    const n = this.d.agentes.length; this.contagem.textContent = reu.length ? `${reu.length} em reunião` : `${n} ${n === 1 ? "agente" : "agentes"}`;
    const ch = JSON.stringify([reu, [...pares.keys()].sort()]); if (ch !== this.chRamais) { this.chRamais = ch; this.ligar(reu, pares); }
    this.acordar();
  }
  /** Ramais de reunião e caminhos dos trens. Uma conversa que continua não recomeça a viagem. */
  ligar(reu, pares) {
    const C = this.central, velhos = new Map(this.trens.map((t) => [t.k, t.t])); this.ramais.replaceChildren(); this.gTrens.replaceChildren(); this.trens = [];
    const canal = (lado, n) => (lado < 0 ? C.y0 - n : C.y1 + n);
    for (const id of reu) { const { x, y, l } = this.pos.get(id), g = x - 19, y1 = canal(l.lado, 18), ent = clamp(g, C.e + 16, C.d - 16); this.ramais.append(s("path", { class: "vt-linhas-reuniao", d: tracar([[x, y], [g, y], [g, y1], [ent, y1], [ent, l.lado < 0 ? C.y0 : C.y1]]) })); }
    let fora = 0; for (const [k, [a, b]] of [...pares].sort((x, y) => (x[0] < y[0] ? -1 : 1))) {
      let A = this.pos.get(a), B = this.pos.get(b), d; const mesma = A.l === B.l;
      if (mesma) { if (A.j > B.j) [A, B] = [B, A]; d = tracar([[A.x, A.y], ...this.voltas(A.l, A.j, B.j), [B.x, B.y]], 26); }
      else {
        const i = fora++, g = 26 + (i % 3) * 8, n = 30 + (i % 5) * 10, ga = A.x - g, gb = B.x - g, pts = [[A.x, A.y], [ga, A.y], [ga, canal(A.l.lado, n)]];
        if (A.l.lado !== B.l.lado) { const vago = (x) => x < C.e - 8 || x > C.d + 8, xc = vago(ga) ? ga : vago(gb) ? gb : C.e - 14 - (i % 3) * 8; pts.push([xc, canal(A.l.lado, n)], [xc, canal(B.l.lado, n)]); }
        d = tracar([...pts, [gb, canal(B.l.lado, n)], [gb, B.y], [B.x, B.y]]); this.ramais.append(s("path", { class: "vt-linhas-ramal", d }));
      }
      const via = s("path", { class: "vt-linhas-via", d }), trem = s("g", { class: "vt-linhas-trem" }, s("rect", { x: -13, y: -7, width: 26, height: 14, rx: 4 }), s("path", { d: "M-6 -2.5V2.5M0 -2.5V2.5M6 -2.5V2.5" })); this.gTrens.append(via, trem);
      const t = { k, via, trem, len: via.getTotalLength(), t: velhos.get(k) ?? 0 }; this.trens.push(t); this.mover(t, 0);
    }
  }
  /** Vai e volta, com uma parada em cada estação. */
  mover(t, dt) {
    const folga = Math.min(22, t.len * 0.3), util = t.len - folga * 2, viagem = clamp(util / 85, 1.3, 7), ciclo = (viagem + 0.6) * 2; t.t = (t.t + dt) % ciclo; const meia = ciclo / 2, volta = t.t >= meia, q = clamp((t.t % meia) / viagem, 0, 1), suave = q * q * (3 - 2 * q), k = semMovimento() ? 0.5 : volta ? 1 - suave : suave;
    const o = folga + util * k, a = t.via.getPointAtLength(Math.max(0, o - 3)), b = t.via.getPointAtLength(Math.min(t.len, o + 3)); t.trem.setAttribute("transform", `translate(${((a.x + b.x) / 2).toFixed(1)} ${((a.y + b.y) / 2).toFixed(1)}) rotate(${((Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI).toFixed(1)})`);
  }

  // ---------------------------------------------------------------- laço: só existe enquanto algo se mexe
  mexendo() { return !!this.alvo || this.festas.size > 0 || (this.trens.length > 0 && !semMovimento()); }
  acordar() { if (this.raf || this.fechada || document.hidden || !this.mexendo()) return; this.ultimo = performance.now(); this.raf = requestAnimationFrame((t) => this.quadro(t)); }
  quadro(t) {
    this.raf = 0; if (this.fechada || document.hidden) return; const ms = t - this.ultimo;
    if (ms >= (this.alvo ? 0 : 32)) {
      this.ultimo = t; const dt = clamp(ms / 1000, 0, 0.1);
      if (this.alvo) { const k = 1 - Math.exp(-dt * 9), c = this.cam, a = this.alvo; c.k += (a.k - c.k) * k; c.x += (a.x - c.x) * k; c.y += (a.y - c.y) * k; if (Math.abs(a.k - c.k) < 0.002 && Math.hypot(a.x - c.x, a.y - c.y) < 0.4) { this.cam = { ...a }; this.alvo = null; } this.camera(); }
      if (!semMovimento()) for (const q of this.trens) this.mover(q, dt);
      for (const [id, f] of this.festas) { f.t += dt; const q = f.t / 1.6; if (q >= 1) { f.el.remove(); this.festas.delete(id); continue; } if (!semMovimento()) { f.el.setAttribute("r", 14 + 16 * (1 - (1 - q) ** 3)); f.el.style.opacity = 1 - q * q; } }
    }
    if (this.mexendo()) this.raf = requestAnimationFrame((x) => this.quadro(x));
  }

  // ---------------------------------------------------------------- câmera
  camera() { const c = this.cam; this.mundo.setAttribute("transform", `translate(${c.x.toFixed(2)} ${c.y.toFixed(2)}) scale(${c.k.toFixed(4)})`); for (const id of this.falas.keys()) this.porBalao(id); }
  ir(a, ja) { if (ja || semMovimento()) { this.alvo = null; this.cam = a; this.camera(); } else { this.alvo = a; this.acordar(); } }
  enquadrar(b, ja, max = 1.4) { const { w, h: a } = this.area(), k = Math.min((w - 72) / (b.x1 - b.x0), (a - 96) / (b.y1 - b.y0), max); this.ir({ k, x: w / 2 - ((b.x0 + b.x1) / 2) * k, y: (a - 36) / 2 - ((b.y0 + b.y1) / 2) * k + 6 }, ja); }
  mediu() { if (this.fechada || !this.d) return; const a = this.area(); if (!this.livre && (Math.abs(a.w - this.tam.w) > 4 || Math.abs(a.h - this.tam.h) > 4)) this.montar(); }
  aproximar(x, y, f) { const c = this.alvo || this.cam, k = clamp(c.k * f, 0.15, 3.5), q = k / c.k; this.livre = true; this.alvo = null; this.cam = { k, x: x - (x - c.x) * q, y: y - (y - c.y) * q }; this.camera(); }
  tudo() { if (!this.d) return; this.livre = false; this.montar(); }
  focar(id) { const p = this.pos.get(id); if (!p) return; const { w, h: a } = this.area(), k = Math.max(1.35, Math.min(this.cam.k, 2.2)); this.livre = true; this.ir({ k, x: w / 2 - (p.x + this.nomeMax / 3) * k, y: a / 2 - p.y * k }); }
  marcar(id) { const antes = this.sel; this.sel = id ?? null; for (const i of [antes, this.sel]) if (i && this.est.has(i)) { this.pintar(i, this.por?.get(i)); if (i === this.sel) this.est.get(i).g.parentNode.append(this.est.get(i).g); } }

  // ---------------------------------------------------------------- mouse
  entrada() {
    let b = null; const v = this.svg, achar = (e) => document.elementFromPoint(e.clientX, e.clientY)?.closest?.("[data-id],[data-linha]"), local = (e) => { const r = this.raiz.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    this.liga(v, "pointerdown", (e) => { if (e.button !== 0) return; v.setPointerCapture(e.pointerId); b = { x: e.clientX, y: e.clientY, mov: 0 }; });
    this.liga(v, "pointermove", (e) => {
      if (!b) { this.apontar(achar(e)?.dataset.id, ...local(e)); return; } const dx = e.clientX - b.x, dy = e.clientY - b.y; b.mov += Math.abs(dx) + Math.abs(dy); if (b.mov < 6) return; b.x = e.clientX; b.y = e.clientY;
      this.esconderDica(); this.livre = true; this.alvo = null; this.raiz.classList.add("arrastando"); this.cam.x += dx; this.cam.y += dy; this.camera(); });
    const solta = (e) => { if (!b) return; const clique = e.type === "pointerup" && b.mov < 6; b = null; this.raiz.classList.remove("arrastando"); if (!clique) return; const q = achar(e); if (q?.dataset.id) this.op.escolher?.(q.dataset.id); else if (q) this.verLinha(q.dataset.linha); };
    this.liga(v, "pointerup", solta); this.liga(v, "pointercancel", solta); this.liga(v, "pointerleave", () => this.esconderDica());
    this.liga(v, "wheel", (e) => { e.preventDefault(); this.esconderDica(); this.aproximar(...local(e), Math.exp(-e.deltaY * (e.deltaMode ? 0.04 : 0.0013))); }, { passive: false });
    this.liga(window, "yggdrasil-aparencia", () => { if (this.d) this.montar(); }); this.liga(window, "yggdrasil-imagens", () => { if (this.d) this.montar(); }); this.liga(document, "visibilitychange", () => this.acordar());
  }
  verLinha(id) { const l = this.linhas.find((x) => x.id === id); if (!l) return; this.livre = true; this.enquadrar({ x0: l.xs[0] - FAIXA, x1: l.xs.at(-1) + this.coluna - FAIXA, y0: Math.min(l.topo - 26, l.perto), y1: Math.max(l.topo + 26, l.perto) }, false, 1.8); }
  apontar(id, x, y) {
    if (!id) { this.esconderDica(); return; } const a = this.pos.get(id).a, e = this.por?.get(id), com = e?.com && this.pos.get(e.com)?.a.nome;
    if (this.sobre !== id) { this.sobre = id; this.dica.replaceChildren(h("b", a.nome), h("span", [e?.texto || "Sem informação", com && !e.texto?.includes(com) ? ` com ${com}` : ""].join("")), h("span", a.espaco.nome)); this.dica.hidden = false; this.raiz.classList.add("sobre"); }
    this.dica.style.transform = `translate(${clamp(x + 16, 4, Math.max(4, this.raiz.clientWidth - this.dica.offsetWidth - 8))}px, ${clamp(y + 18, 4, Math.max(4, this.raiz.clientHeight - this.dica.offsetHeight - 8))}px)`;
  }
  esconderDica() { this.sobre = null; this.dica.hidden = true; this.raiz.classList.remove("sobre"); }

  // ---------------------------------------------------------------- falas e festa
  falar(de, texto) {
    if (!this.pos.has(de) || !texto) return; this.calar(de); if (this.falas.size >= 4) this.calar(this.falas.keys().next().value);
    const t = String(texto), el = h("div.vt-linhas-fala", h("b", this.pos.get(de).a.nome), h("span", t.length > 160 ? `${t.slice(0, 157)}…` : t)); this.baloes.append(el); this.falas.set(de, { el, w: el.offsetWidth, a: el.offsetHeight, tm: setTimeout(() => this.calar(de), Math.min(12000, 3500 + t.length * 45)) }); this.porBalao(de);
  }
  porBalao(id) { const f = this.falas.get(id), p = this.pos.get(id); if (!p) { this.calar(id); return; } const c = this.cam, x = p.x * c.k + c.x, y = p.y * c.k + c.y, W = this.raiz.clientWidth, H = this.raiz.clientHeight, r = 24 * c.k; f.el.hidden = x < 0 || y < 0 || x > W || y > H; const cima = y - r - f.a > 6; f.el.style.transform = `translate(${clamp(x - 18, 6, Math.max(6, W - f.w - 6)).toFixed(0)}px, ${(cima ? y - r - f.a : y + r).toFixed(0)}px)`; }
  calar(id) { const f = this.falas.get(id); if (f) { clearTimeout(f.tm); f.el.remove(); this.falas.delete(id); } }
  festejar(id) { const q = this.est.get(id); if (!q) return; this.festas.get(id)?.el.remove(); const el = s("circle", { class: "vt-linhas-festa", cx: q.p.x, cy: q.p.y, r: 20, stroke: q.p.l.cor }); this.gTrens.after(el); this.festas.set(id, { el, t: 0 }); this.acordar(); }

  fechar() { this.fechada = true; cancelAnimationFrame(this.raf); this.raf = 0; this.fim.abort(); this.ro.disconnect(); for (const id of [...this.falas.keys()]) this.calar(id); this.trens = []; this.festas.clear(); this.est.clear(); this.pos.clear(); this.raiz.remove(); }
}
