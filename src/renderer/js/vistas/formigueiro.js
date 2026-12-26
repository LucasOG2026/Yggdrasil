// Formigueiro: os mesmos agentes num corte de terra. Cada projeto é uma câmara, cada agente é uma formiga que anda só pelos túneis.
import { semMovimento } from "../aparencia.js";
import { imagemDe } from "../imagens.js";
import { contraste, mistura } from "../paleta.js";
import { tinta } from "../trama.js";

const E = 1.45, PE = 13.5, PASSO = 58, POR_FILA = 12, TAU = Math.PI * 2; // E: tamanho da formiga. PE: do eixo do túnel até o chão
const NOMES = { trabalhando: "Trabalhando", conversando: "Conversando", reuniao: "Em reunião", precisa: "Precisa de você", concluiu: "Terminou", papo: "De papo", comprando: "Comprando", livre: "Livre", dormindo: "Dormindo" };
const soma = (s) => { let x = 2166136261; for (const c of String(s)) x = Math.imul(x ^ c.codePointAt(0), 16777619); return x >>> 0; };
/** Acaso repetível: o mesmo projeto tem sempre a mesma câmara. */
const acaso = (a, b = 0) => { let t = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263)) | 0; t = Math.imul(t ^ (t >>> 13), 1274126177); return ((t ^ (t >>> 16)) >>> 0) / 4294967296; };
const prende = (v, a, b) => Math.max(a, Math.min(b, v));
const relevo = (x) => -30 * Math.exp(-((x / 62) ** 2)) + 3 * Math.sin(x / 83) + 2 * Math.sin(x / 37 + 1); // chão da superfície, com o montinho da entrada
const curva = (a, b, c, d) => { const n = Math.max(6, Math.ceil(Math.hypot(d.x - a.x, d.y - a.y) / 9)); return Array.from({ length: n + 1 }, (_, i) => { const t = i / n, u = 1 - t; return { x: u * u * u * a.x + 3 * u * u * t * b.x + 3 * u * t * t * c.x + t * t * t * d.x, y: u * u * u * a.y + 3 * u * u * t * b.y + 3 * u * t * t * c.y + t * t * t * d.y }; }); };
const comprimento = (p) => { let s = 0; for (let i = 1; i < p.length; i++) s += Math.hypot(p[i].x - p[i - 1].x, p[i].y - p[i - 1].y); return s; };
function suave(p) { // contorno fechado que passa macio pelos pontos
  const c = new Path2D(), m = (a, b) => [(a.x + b.x) / 2, (a.y + b.y) / 2]; c.moveTo(...m(p.at(-1), p[0]));
  p.forEach((q, i) => c.quadraticCurveTo(q.x, q.y, ...m(q, p[(i + 1) % p.length]))); c.closePath(); return c;
}

/** Desenha a planta do formigueiro: câmaras, túneis e o grafo por onde as formigas andam. */
function cavar(projetos, total, aspecto) {
  const itens = [{ tipo: "reuniao", id: "§reuniao", nome: "Reuniões", n: 0, w: 250 + Math.min(total, 24) * 14, h: 104, filas: 0 }, { tipo: "deposito", id: "§deposito", nome: "Depósito", n: 0, w: 270, h: 100, filas: 0 },
    ...projetos.map((p) => { const col = Math.min(p.agentes.length, POR_FILA); return { tipo: "projeto", id: p.id, nome: p.nome, agentes: p.agentes, n: p.agentes.length, col, w: 136 + Math.max(2, col) * PASSO, h: 96 + 12 * acaso(soma(p.id)), filas: Math.ceil(p.agentes.length / POR_FILA) }; })];
  const montar = (lado) => { // `lado`: quantas câmaras de cada lado do poço
    const niveis = []; let y = 62, larg = 0;
    for (let i = 0; i < itens.length; i += lado * 2) {
      const l = itens.slice(i, i + lado * 2), x = [46, 46]; let alto = 0;
      const casas = l.map((c, k) => { const s = k % 2, folga = 40 + 16 * acaso(soma(c.id), 3), desce = 26 * acaso(soma(c.id), 5) + (k >> 1) * 14, cx = x[s] + c.w / 2; x[s] += c.w + folga; alto = Math.max(alto, desce + c.h + c.filas * 47 + 14); return { c, cx: s ? cx : -cx, topo: y + desce }; });
      larg = Math.max(larg, x[0], x[1]); niveis.push({ y, casas }); y += alto + 34;
    }
    return { niveis, larg, fundo: y };
  };
  let melhor = null, nota = 0;
  for (let l = 1; l <= 4; l++) { const m = montar(l), z = Math.min(aspecto / (m.larg * 2 + 60), 1 / (m.fundo + 110)); if (z > nota * 1.04) { nota = z; melhor = m; } }

  const nos = [], arestas = [], tuneis = [], camaras = new Map(), no = (x, y) => nos.push({ x, y, v: [] }) - 1;
  const liga = (a, b, pts) => { pts ??= [nos[a], nos[b]]; const e = { pts, d: comprimento(pts) }; arestas.push(e); nos[a].v.push([b, e, 1]); nos[b].v.push([a, e, -1]); return e; };
  const tunel = (a, b, pts, w = PE * 2 + 3) => tuneis.push({ pts: liga(a, b, pts).pts, w });
  const casa = ({ c, cx, topo }) => {
    const chao = topo + c.h, eixo = chao - PE, s = soma(c.id), k = { ...c, cx, topo, chao, seed: s, assentos: [], alcovas: [] }, meia = c.w / 2, p = [];
    for (let i = 0; i <= 22; i++) { const a = Math.PI * (1 + i / 22), co = Math.cos(a), si = -Math.sin(a), r = 1 + 0.05 * Math.sin(i * 0.9 + s % 7) + 0.03 * acaso(s, i); p.push({ x: cx + Math.sign(co) * Math.abs(co) ** 0.72 * meia, y: chao - Math.abs(si) ** 0.7 * c.h * r }); }
    for (let i = 12; i >= 0; i--) p.push({ x: cx - meia + (c.w * i) / 12, y: chao + acaso(s, i + 40) * 0.8 });
    k.forma = suave(p);
    const paradas = [], ponto = (x) => { const n = no(x, eixo); paradas.push(n); return n; };
    k.esq = ponto(cx - meia + 8); k.dir = ponto(cx + meia - 8);
    if (c.tipo === "projeto") {
      k.monte = ponto(cx + meia - 62); const x0 = cx - meia + 54;
      for (let i = 0; i < c.col; i++) k.assentos.push(ponto(x0 + i * PASSO));
      c.agentes.forEach((id, i) => {
        const col = i % POR_FILA, fila = Math.floor(i / POR_FILA), acima = fila ? k.alcovas[i - POR_FILA] : k.assentos[col], n = no(nos[k.assentos[col]].x + (acaso(s, i + 90) - 0.5) * 10, chao + 33 + fila * 47 + acaso(s, i + 70) * 6);
        k.alcovas.push(n); tunel(acima, n, null, 19);
      });
    } else { k.meio = ponto(cx); k.pega = [-52, -18, 18, 52].map((d) => ponto(cx + d)); }
    paradas.sort((a, b) => nos[a].x - nos[b].x).forEach((n, i) => i && liga(paradas[i - 1], n)); camaras.set(c.id, k); return k;
  };
  // Superfície: um caminho com paradas a cada 40 passos, para ninguém voltar à entrada só para andar no capim.
  const meiaS = Math.max(melhor.larg + 40, 420), sup = [], nS = Math.ceil(meiaS / 40);
  for (let i = -nS; i <= nS; i++) { const x = i * 40; sup.push(no(x, relevo(x) - PE)); if (i > -nS) liga(sup.at(-2), sup.at(-1), Array.from({ length: 6 }, (_, j) => { const v = x - 40 + j * 8; return { x: v, y: relevo(v) - PE }; })); }
  let antes = sup[nS], ant = null;
  melhor.niveis.forEach((nv, i) => {
    const casas = nv.casas.map(casa), y = nv.y + 40 + 14 * acaso(i, 9), j = no(14 * (i % 2 ? 1 : -1) * (0.5 + acaso(i, 2)), y), A = nos[antes], J = nos[j], dy = J.y - A.y;
    tunel(antes, j, curva(A, { x: A.x + (i ? 22 * (i % 2 ? -1 : 1) : 0), y: A.y + dy * 0.35 }, { x: J.x, y: J.y - dy * 0.35 }, J));
    const portas = [j, j];
    casas.forEach((k, q) => { const s = q % 2, de = portas[s], a = s ? k.esq : k.dir, P = nos[de], Q = nos[a], dx = (Q.x - P.x) * 0.5; tunel(de, a, curva(P, { x: P.x + dx, y: P.y + (de === j ? 6 : 0) }, { x: Q.x - dx, y: Q.y }, Q)); portas[s] = s ? k.dir : k.esq; });
    // As câmaras das pontas também se ligam por fora, de um andar ao outro.
    if (ant) for (const s of [0, 1]) if (ant[s] !== antes && portas[s] !== j && Math.abs(nos[ant[s]].x - nos[portas[s]].x) < 170) { const P = nos[ant[s]], Q = nos[portas[s]], sg = s ? 1 : -1, fora = sg * (Math.max(Math.abs(P.x), Math.abs(Q.x)) + 46); tunel(ant[s], portas[s], curva(P, { x: fora, y: P.y + 4 }, { x: fora, y: Q.y - 4 }, Q)); }
    ant = portas; antes = j;
  });
  return { nos, tuneis, camaras, sup, meiaS, larg: melhor.larg + 50, fundo: melhor.fundo };
}

export class Vista {
  constructor(el, op = {}) {
    this.el = el; this.op = op; this.formigas = new Map(); this.montes = new Map(); this.falas = new Map(); this.imgs = new Map(); this.vagas = new Map();
    this.cam = { x: 0, y: 0, z: 1 }; this.alvo = null; this.livre = false; this.seguir = null; this.sobre = null; this.marcado = null; this.ids = []; this.tempo = 0; this.velho = true;
    el.classList.add("vt-formigueiro");
    this.tela = document.createElement("canvas"); this.tela.setAttribute("role", "img"); this.tela.setAttribute("aria-label", "Formigueiro com os agentes de cada projeto"); this.g = this.tela.getContext("2d");
    this.pedra = document.createElement("canvas"); this.gp = this.pedra.getContext("2d");
    this.camada = document.createElement("div"); this.camada.className = "vt-formigueiro-avisos"; el.append(this.tela, this.camada);
    this.fichas = { sobre: this.novaFicha(), marcado: this.novaFicha() };
    this.fim = new AbortController(); const o = { signal: this.fim.signal }, on = (a, n, f, x) => a.addEventListener(n, f, { ...o, ...x });
    on(window, "yggdrasil-aparencia", () => { this.cores(); this.pedir(); });
    on(window, "yggdrasil-imagens", () => { this.imgs.clear(); for (const f of Object.values(this.fichas)) f.id = null; this.velho = true; this.pedir(); });
    on(document, "visibilitychange", () => (document.hidden ? this.parar() : this.pedir()));
    on(this.tela, "pointerdown", (e) => { if (e.button > 1) return; this.pega = { x: e.clientX, y: e.clientY, mexeu: false }; try { this.tela.setPointerCapture(e.pointerId); } catch { /* ponteiro já solto */ } });
    on(this.tela, "pointermove", (e) => this.mover(e));
    on(this.tela, "pointerup", (e) => { const p = this.pega; this.pega = null; this.tela.classList.remove("arrasta"); if (p && !p.mexeu && e.button === 0) { const f = this.perto(e); if (f) this.op.escolher?.(f.id); } });
    on(this.tela, "pointercancel", () => { this.pega = null; this.tela.classList.remove("arrasta"); });
    on(this.tela, "pointerleave", () => { if (this.sobre && !this.pega) { this.sobre = null; this.pedir(); } });
    on(this.tela, "wheel", (e) => {
      e.preventDefault(); const r = this.tela.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top, c = this.alvo || this.cam, z = prende(c.z * Math.exp(-prende(e.deltaY * (e.deltaMode ? 30 : 1), -240, 240) * 0.0016), ...this.limites());
      const wx = c.x + (mx - this.w / 2) / c.z, wy = c.y + (my - this.a / 2) / c.z; this.seguir = null; this.livre = true; this.ir({ x: wx - (mx - this.w / 2) / z, y: wy - (my - this.a / 2) / z, z });
    }, { passive: false });
    this.olho = new ResizeObserver(() => this.medir()); this.olho.observe(el); this.cores(); this.medir();
  }

  // ---------- dados ----------
  carregar(d) {
    const ags = d?.agentes || [], grupos = new Map(); for (const a of ags) { const e = a.espaco || { id: "-", nome: "Sem projeto" }; if (!grupos.has(e.id)) grupos.set(e.id, { id: e.id, nome: e.nome || "Projeto", agentes: [] }); grupos.get(e.id).agentes.push(a.id); }
    const projetos = [...grupos.values()], sinal = JSON.stringify(projetos); this.ids = projetos.map((p) => p.id);
    const vivos = new Set(ags.map((a) => a.id)); for (const id of [...this.formigas.keys()]) if (!vivos.has(id)) { this.formigas.delete(id); this.calar(id); }
    ags.forEach((a, i) => { const f = this.formigas.get(a.id) || { id: a.id, estado: null, x: 0, y: 0, ang: 0, lado: 1, vira: 1, passo: 0, seed: soma(a.id), rota: null, k: 0, s: 0 }; f.a = a; f.ordem = i; f.pid = a.espaco?.id ?? "-"; this.formigas.set(a.id, f); });
    if (sinal === this.sinal) return this.pedir();
    this.sinal = sinal; this.projetos = projetos; this.planejar();
  }
  planejar() {
    if (!this.projetos) return;
    this.planta = cavar(this.projetos, this.formigas.size, this.w / Math.max(1, this.a)); this.vagas.clear();
    for (const p of this.projetos) p.agentes.forEach((id, i) => Object.assign(this.formigas.get(id), { casa: this.planta.camaras.get(p.id), vez: i, chave: null, rota: null, novo: true }));
    this.cores(); if (!this.livre) this.enquadrar(true); this.decidir(); this.pedir();
  }
  pulso(p) {
    for (const s of p?.agentes || []) {
      const f = this.formigas.get(s.id); if (!f) continue; const estado = NOMES[s.estado] ? s.estado : "livre";
      if (estado === "concluiu" && f.estado !== "concluiu") { if (f.estado == null) this.somar(f); else this.entregar(f); }
      f.estado = estado; f.texto = s.texto || NOMES[estado]; f.com = s.com || null;
    }
    this.decidir(); this.pedir();
  }
  falar(de, texto) {
    if (!this.formigas.has(de) || !texto) return; this.calar(de); const t = String(texto).trim(), el = document.createElement("div"); el.className = "vt-formigueiro-fala"; el.textContent = t.length > 140 ? `${t.slice(0, 139).trimEnd()}…` : t; this.camada.append(el);
    this.falas.set(de, { el, fim: setTimeout(() => { this.calar(de); this.pedir(); }, prende(2500 + t.length * 45, 3500, 8000)) }); this.pedir();
  }
  calar(id) { const f = this.falas.get(id); if (f) { clearTimeout(f.fim); f.el.remove(); this.falas.delete(id); } }
  festejar(id) { const f = this.formigas.get(id); if (f) { this.entregar(f); this.decidir(); this.pedir(); } }
  /** Uma tarefa terminada vale um grão, mesmo que o aviso chegue pelo estado e pela festa. */
  entregar(f) { const agora = performance.now(); if (f.grao || agora - (f.entregou ?? -1e9) < 15000) return; f.entregou = agora; f.grao = true; }
  somar(f) { this.montes.set(f.pid, (this.montes.get(f.pid) || 0) + 1); f.grao = false; f.entregou = performance.now(); this.velho = true; }
  marcar(id) { this.marcado = this.formigas.has(id) ? id : null; if (!id) this.seguir = null; this.pedir(); }
  focar(id) { const f = this.formigas.get(id); if (!f) return; this.livre = true; this.seguir = id; this.ir(this.naFormiga(f, Math.max(2.2, (this.alvo || this.cam).z))); }
  tudo() { this.livre = false; this.seguir = null; this.enquadrar(); this.pedir(); }
  fechar() { this.parar(); this.fechado = true; this.fim.abort(); this.olho.disconnect(); for (const id of [...this.falas.keys()]) this.calar(id); this.formigas.clear(); this.imgs.clear(); this.planta = null; this.tela.width = this.pedra.width = 0; this.tela.remove(); this.camada.remove(); this.el.classList.remove("vt-formigueiro"); }

  // ---------- para onde cada formiga vai ----------
  decidir() {
    if (!this.planta) return; const F = [...this.formigas.values()].sort((a, b) => a.ordem - b.ordem), P = this.planta, quieto = semMovimento(), reuniao = F.filter((f) => f.estado === "reuniao"), visitas = new Map(), usadas = new Set();
    const vaga = (f, chave) => { let v = this.vagas.get(f.id); if (!v || v.chave !== chave || usadas.has(v.n)) { let n = 0; while (usadas.has(n) || [...this.vagas].some(([id, o]) => id !== f.id && o.n === n && this.formigas.has(id) && ["livre", "comprando", "papo"].includes(this.formigas.get(id).estado))) n++; v = { chave, n }; this.vagas.set(f.id, v); } usadas.add(v.n); return v.n; };
    const fora = F.filter((f) => ["livre", "comprando", "papo"].includes(f.estado)).length, espaco = Math.min(92, ((P.meiaS - 90) * 2) / Math.max(1, fora + 1));
    const noCapim = (n, d, olha) => { const s = n % 2 ? 1 : -1, x = s * (104 + (n >> 1) * espaco) + d, i = prende(Math.round(x / 40) + (P.sup.length - 1) / 2, 0, P.sup.length - 1); return { no: P.sup[i], x, sup: true, olha }; };
    for (const f of F) {
      const c = f.casa; if (!c || !f.estado) continue; const senta = () => ({ no: c.assentos[f.vez % POR_FILA], d: Math.floor(f.vez / POR_FILA) * 9, olha: 1 }), outro = f.com && f.com !== f.id ? this.formigas.get(f.com) : null; let k = f.estado, para;
      if (f.grao) { k = "grao"; para = { no: c.monte, d: -26, olha: 1 }; }
      else if (f.estado === "trabalhando") { if (quieto) para = senta(); else { if (f.chave !== k) { f.chave = k; f.volta = f.leva ? 1 : 0; this.viagem(f); } continue; } }
      else if (f.estado === "dormindo") para = { no: c.alcovas[f.vez] };
      else if (f.estado === "reuniao") { const i = reuniao.indexOf(f), m = P.camaras.get("§reuniao"), s = i % 2 ? 1 : -1, passo = Math.min(52, (m.w / 2 - 86) / Math.max(1, Math.ceil(reuniao.length / 2) - 1)); para = { no: m.meio, d: s * (48 + (i >> 1) * passo), olha: -s }; }
      else if (f.estado === "conversando" && outro) {
        const mutuo = outro.com === f.id && outro.estado === "conversando", dono = mutuo && f.ordem < outro.ordem ? f : outro, o = dono.casa, base = o.assentos[dono.vez % POR_FILA];
        if (dono === f) para = { no: base, d: -15.5 * E, olha: 1 }; else { const q = visitas.get(dono.id) || 0; visitas.set(dono.id, q + 1); para = { no: base, d: 15.5 * E + q * 34, olha: -1 }; } k += dono.id;
      } else if (f.estado === "papo" && outro) { const par = [f.id, outro.id].sort().join(), primeiro = f.ordem < outro.ordem || outro.estado !== "papo", n = primeiro || !this.vagas.has(outro.id) ? vaga(f, par) : this.vagas.get(outro.id).n; const s = primeiro ? -1 : 1; para = noCapim(n, s * 25, -s); }
      else if (["papo", "livre", "comprando"].includes(f.estado)) para = noCapim(vaga(f, "só"), 0, f.seed % 2 ? 1 : -1);
      else if (f.estado === "concluiu") para = { no: c.monte, d: -26, olha: 1 };
      else para = senta();
      k += `:${para.no}:${Math.round(para.x ?? para.d ?? 0)}`; if (k === f.chave) continue;
      f.chave = k; f.olha = para.olha; f.leva = f.grao ? "grao" : null; this.rumo(f, para, quieto || f.novo); f.novo = false;
    }
    for (const id of [...this.vagas.keys()]) if (!["livre", "comprando", "papo"].includes(this.formigas.get(id)?.estado)) this.vagas.delete(id);
  }
  /** Ida e volta de quem trabalha: vazia até o depósito, carregada até a câmara. */
  viagem(f) {
    const dep = this.planta.camaras.get("§deposito"), indo = !f.volta; f.leva = indo ? null : f.seed % 3 ? "folha" : "semente"; f.olha = 0;
    this.rumo(f, indo ? { no: dep.pega[(f.seed >>> 3) % 4], d: (f.seed % 13) - 6 } : { no: f.casa.assentos[f.vez % POR_FILA], d: 0 }, false);
    if (f.novo) { f.novo = false; const total = comprimento(f.rota), meta = total * acaso(f.seed, 11); this.andar(f, meta); f.ang = f.rumoAng ?? 0; }
  }
  rumo(f, para, salta) {
    const P = this.planta, N = P.nos, fim = N[para.no], x = para.x ?? fim.x + (para.d || 0), cauda = [];
    if (para.sup) { const n = Math.max(1, Math.ceil(Math.abs(x - fim.x) / 8)); for (let i = 1; i <= n; i++) { const v = fim.x + ((x - fim.x) * i) / n; cauda.push({ x: v, y: relevo(v) - PE }); } } else if (Math.abs(x - fim.x) > 0.5) cauda.push({ x, y: fim.y });
    if (salta) { f.rota = [{ ...fim, n: para.no }, ...cauda]; f.k = f.rota.length - 1; f.s = 0; Object.assign(f, f.rota.at(-1)); this.chegou(f, true); return; }
    // De onde está, a formiga pode seguir até o próximo cruzamento ou voltar ao anterior: vale o caminho mais curto.
    const r = f.rota, saidas = [];
    if (!r) saidas.push({ n: f.casa.assentos[f.vez % POR_FILA], pre: [] });
    else { const aqui = { x: f.x, y: f.y }; for (const s of [-1, 1]) { const pre = [aqui]; let i = s < 0 ? f.k : f.k + 1; for (; r[i]; i += s) { pre.push({ x: r[i].x, y: r[i].y }); if (r[i].n != null) { saidas.push({ n: r[i].n, pre }); break; } } } }
    const dist = new Float64Array(N.length).fill(Infinity), de = new Array(N.length), feito = new Uint8Array(N.length); for (const s of saidas) { const d = comprimento(s.pre); if (d < dist[s.n]) { dist[s.n] = d; de[s.n] = { s }; } }
    for (;;) { let u = -1; for (let i = 0; i < N.length; i++) if (!feito[i] && dist[i] < (u < 0 ? Infinity : dist[u])) u = i; if (u < 0 || u === para.no) break; feito[u] = 1; for (const [v, e, s] of N[u].v) if (dist[u] + e.d < dist[v]) { dist[v] = dist[u] + e.d; de[v] = { u, e, s }; } }
    const partes = []; let v = para.no, q = de[v]; while (q && !q.s?.pre) { const p = (q.s > 0 ? q.e.pts : [...q.e.pts].reverse()).slice(1).map((a) => ({ x: a.x, y: a.y })); p.at(-1).n = v; partes.unshift(p); v = q.u; q = de[v]; }
    const pre = q?.s.pre.length ? q.s.pre.map((a) => ({ ...a })) : [{ x: N[v].x, y: N[v].y }]; pre.at(-1).n = v; f.rota = [...pre, ...partes.flat(), ...cauda]; f.k = 0; f.s = 0; f.x = f.rota[0].x; f.y = f.rota[0].y; f.anda = f.rota.length > 1; f.pausa = 0; if (!f.anda) this.chegou(f);
  }
  andar(f, passo) {
    const r = f.rota; while (passo > 0 && f.k < r.length - 1) { const a = r[f.k], b = r[f.k + 1], d = Math.hypot(b.x - a.x, b.y - a.y); if (d > 0.01) f.rumoAng = Math.atan2(b.y - a.y, b.x - a.x); const falta = d - f.s; if (passo < falta) { f.s += passo; passo = 0; } else { passo -= falta; f.k++; f.s = 0; } }
    const a = r[f.k], b = r[f.k + 1]; if (!b) { f.x = a.x; f.y = a.y; this.chegou(f); return; } const d = Math.hypot(b.x - a.x, b.y - a.y) || 1; f.x = a.x + ((b.x - a.x) * f.s) / d; f.y = a.y + ((b.y - a.y) * f.s) / d;
  }
  chegou(f, salto) {
    f.anda = false; if (f.olha) { f.rumoAng = f.olha > 0 ? 0 : Math.PI; f.lado = f.olha; if (salto) { f.ang = f.rumoAng; f.vira = f.lado; } }
    if (f.grao) { this.somar(f); f.leva = null; f.chave = null; this.replanejar = true; } else if (f.estado === "trabalhando") { if (semMovimento()) f.leva = "folha"; else f.pausa = 0.7 + acaso(f.seed, 4) * 0.8; }
  }

  // ---------- câmera ----------
  medir() { const r = this.el.getBoundingClientRect(), antes = this.w / this.a, tinha = this.w > 1 && this.a > 1; this.w = Math.max(1, r.width); this.a = Math.max(1, r.height); this.dpr = Math.min(3, window.devicePixelRatio || 1); for (const c of [this.tela, this.pedra]) { c.width = Math.round(this.w * this.dpr); c.height = Math.round(this.a * this.dpr); } this.velho = true; if (this.planta && (!tinha || Math.abs(Math.log(this.w / this.a / antes)) > 0.3)) this.planejar(); else if (!this.livre) this.enquadrar(true); if (this.planta) this.quadro(performance.now(), true); this.pedir(); }
  coberto() { return prende(Number(this.op.coberto?.()) || 0, 0, this.w * 0.7); }
  cheio() { const P = this.planta, util = this.w - this.coberto(), topo = -84, z = Math.min(util / (P.larg * 2), this.a / (P.fundo - topo + 4), 2.1); return { x: this.coberto() / 2 / z, y: (topo + P.fundo + 4) / 2, z }; }
  limites() { const z = this.planta ? this.cheio().z : 1; return [z * 0.6, Math.max(7, z * 4)]; }
  naFormiga(f, z) { return { x: f.x + this.coberto() / 2 / z, y: f.y, z }; }
  enquadrar(ja) { if (this.planta) this.ir(this.cheio(), ja); }
  ir(c, ja) { const P = this.planta; if (P) { c.x = prende(c.x, -P.larg - 200, P.larg + 200 + this.coberto() / c.z); c.y = prende(c.y, -140, P.fundo + 60); } if (ja || semMovimento()) { this.cam = c; this.alvo = null; this.velho = true; } else this.alvo = c; this.pedir(); }
  mover(e) {
    const p = this.pega; if (p) { const dx = e.clientX - p.x, dy = e.clientY - p.y; if (!p.mexeu && Math.hypot(dx, dy) < 5) return; p.mexeu = true; p.x = e.clientX; p.y = e.clientY; this.tela.classList.add("arrasta"); this.livre = true; this.seguir = null; this.sobre = null; const c = this.cam; this.ir({ x: c.x - dx / c.z, y: c.y - dy / c.z, z: c.z }, true); return; }
    const id = this.perto(e)?.id ?? null; if (id !== this.sobre) { this.sobre = id; this.tela.classList.toggle("toca", !!id); this.pedir(); }
  }
  perto(e) { const r = this.tela.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top; let m = null, d = Math.max(16, 21 * this.cam.z); for (const f of this.formigas.values()) { const [a, b] = this.naTela(f.x, f.y), q = Math.hypot(a - x, b - y); if (q < d) { d = q; m = f; } } return m; }
  naTela(x, y) { const c = this.cam; return [(x - c.x) * c.z + this.w / 2, (y - c.y) * c.z + this.a / 2]; }

  // ---------- laço ----------
  pedir() { if (this.fechado || this.laco || document.hidden) return; this.sujo = true; this.laco = requestAnimationFrame((t) => this.quadro(t)); }
  parar() { cancelAnimationFrame(this.laco); this.laco = 0; this.antes = 0; }
  quadro(t, ja) {
    if (!ja) this.laco = 0; if (this.fechado || !this.planta) return; const quieto = semMovimento(), dt = this.antes ? Math.min(0.1, (t - this.antes) / 1000) : 0.016;
    if (!ja && !this.sujo && !this.mexendo && t - this.antes < 32) { this.laco = requestAnimationFrame((x) => this.quadro(x)); return; }
    this.sujo = false; this.antes = t; if (!quieto) this.tempo += dt; let mexendo = false, vivo = false;
    if (quieto !== this.quieto) { this.quieto = quieto; for (const f of this.formigas.values()) { f.chave = null; if (quieto) f.leva = f.grao ? "grao" : null; } this.decidir(); }
    for (const f of this.formigas.values()) {
      if (!f.estado) continue;
      if (f.anda) { const v = 54 + (f.seed % 16); this.andar(f, v * dt); f.passo += (v * dt * 0.42) / E; mexendo = true; }
      else if (f.pausa > 0) { f.pausa -= dt; vivo = true; if (f.pausa <= 0 && f.estado === "trabalhando") { f.volta = f.volta ? 0 : 1; this.viagem(f); } }
      const pe = Math.sin((f.rumoAng ?? 0) + (f.lado * Math.PI) / 2); if (f.anda && Math.abs(Math.sin(f.rumoAng ?? 0)) < 0.72 && pe < 0) f.lado = -f.lado; // chão sempre embaixo; no poço vale qualquer parede
      const k = quieto ? 1 : 1 - Math.exp(-dt * 11); let da = (f.rumoAng ?? 0) - f.ang; da -= TAU * Math.round(da / TAU); if (Math.abs(da) > 2.4) { f.ang = f.rumoAng; f.vira = f.lado; } else f.ang += da * k; f.vira += (f.lado - f.vira) * k; if (f.estado !== "dormindo") vivo = true;
    }
    if (this.replanejar) { this.replanejar = false; this.decidir(); }
    if (this.seguir) { const f = this.formigas.get(this.seguir); if (f) this.alvo = this.naFormiga(f, (this.alvo || this.cam).z); }
    if (this.alvo) { const c = this.cam, a = this.alvo, k = quieto ? 1 : 1 - Math.exp(-dt * 9); c.z *= (a.z / c.z) ** k; c.x += (a.x - c.x) * k; c.y += (a.y - c.y) * k; this.velho = true; if (Math.hypot(a.x - c.x, a.y - c.y) * c.z < 0.3 && Math.abs(a.z / c.z - 1) < 0.001) { this.cam = { ...a }; this.alvo = null; } else mexendo = true; }
    this.mexendo = mexendo; this.pintar(); if (!quieto && (mexendo || vivo) && !this.laco && !document.hidden) this.laco = requestAnimationFrame((x) => this.quadro(x));
  }

  // ---------- cores ----------
  cores() {
    const e = getComputedStyle(this.el), g = this.g, v = (n, r) => { g.fillStyle = r; g.fillStyle = e.getPropertyValue(`--${n}`).trim() || r; return /^#/.test(g.fillStyle) ? g.fillStyle : r; }, bg = v("bg", "#DDE1DC"), txt = v("text", "#1E2523"), claro = contraste("#000000", bg) >= contraste("#FFFFFF", bg);
    const oco = claro ? mistura(bg, "#FFFFFF", 0.62) : mistura(bg, "#000000", 0.3), terra = mistura(mistura(bg, txt, claro ? 0.13 : 0.12), "#8A5E3C", claro ? 0.2 : 0.08), afasta = (c, min) => { for (let k = 0; k < 1; k += 0.05) { const m = mistura(c, claro ? "#000000" : "#FFFFFF", k); if (contraste(m, oco) >= min && contraste(m, bg) >= Math.min(min, 3)) return m; } return txt; };
    this.c = { bg, txt, claro, oco, terra, camadas: [0.05, 0.1, 0.16].map((k) => mistura(terra, txt, claro ? k : k * 0.6)), borda: mistura(terra, txt, 0.5), grao: mistura(terra, txt, 0.24), dim: v("text-dim", "#4A5551"), acao: v("acao", "#1F4E79"), chama: v("chama", "#D9A32B"), chamaTinta: v("chama-tinta", "#1E2523"), folha: afasta(v("ok", "#365E32"), 3), capim: mistura(v("ok", "#365E32"), bg, 0.3), capim2: mistura(v("ok", "#365E32"), bg, 0.55), semente: mistura(oco, txt, 0.55) };
    this.tintas = new Map(this.ids.map((id) => { const c = afasta(tinta(id, this.ids), 4.5); return [id, { c, longe: mistura(c, oco, 0.42), risco: mistura(c, oco, 0.5), sono: mistura(c, oco, 0.3) }]; }));
    this.letra = e.getPropertyValue("--font-body").trim() || "sans-serif"; this.etiq = Number(e.getPropertyValue("--etiquetas")) || 1; this.velho = true;
  }
  imagem(tipo, id) { const url = imagemDe(tipo, id); if (!url) return null; let i = this.imgs.get(url); if (!i) { i = new Image(); i.onload = () => { if (!this.fechado) { this.velho = true; this.pedir(); } }; i.src = url; this.imgs.set(url, i); } return i.complete && i.naturalWidth ? i : null; }

  // ---------- desenho ----------
  pintar() {
    const g = this.g, c = this.cam, d = this.dpr; if (this.velho) { this.velho = false; this.pintarTerra(); }
    g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(this.pedra, 0, 0); g.setTransform(d * c.z, 0, 0, d * c.z, d * (this.w / 2 - c.x * c.z), d * (this.a / 2 - c.y * c.z)); g.lineCap = g.lineJoin = "round";
    const F = [...this.formigas.values()].filter((f) => f.estado), peso = (f) => (f.id === this.marcado || f.id === this.sobre ? 3 : f.estado === "precisa" ? 2 : f.anda ? 1 : 0); F.sort((a, b) => peso(a) - peso(b) || a.ordem - b.ordem);
    for (const f of F) this.formiga(g, f); this.etiquetas(g, F); this.avisos();
  }
  pintarTerra() {
    const g = this.gp, { cam: c, dpr: d, planta: P, c: C } = this, x0 = c.x - this.w / 2 / c.z, x1 = c.x + this.w / 2 / c.z, y0 = c.y - this.a / 2 / c.z, y1 = c.y + this.a / 2 / c.z, linha = (f, p) => { for (let x = x0 - 8; x <= x1 + 8; x += 8) p.lineTo(x, f(x)); };
    g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = C.bg; g.fillRect(0, 0, this.pedra.width, this.pedra.height); g.setTransform(d * c.z, 0, 0, d * c.z, d * (this.w / 2 - c.x * c.z), d * (this.a / 2 - c.y * c.z)); g.lineCap = g.lineJoin = "round";
    this.capim(g, x0, x1, 0);
    const solo = (f, cor) => { g.beginPath(); linha(f, g); g.lineTo(x1 + 8, Math.max(y1, 0) + 80); g.lineTo(x0 - 8, Math.max(y1, 0) + 80); g.fillStyle = cor; g.fill(); }; solo(relevo, C.terra);
    C.camadas.forEach((cor, i) => { const y = [P.fundo * 0.3, P.fundo * 0.63, P.fundo + 6][i]; if (y < y1 + 20) solo((x) => y + 9 * Math.sin(x / (120 + i * 40) + i * 2) + 5 * Math.sin(x / 47 + i), cor); });
    // Pontilhado e pedrinhas, como nas gravuras: cada um tem lugar fixo no mundo.
    const cel = c.z < 0.55 ? 34 : 17; g.fillStyle = C.grao; g.beginPath(); for (let i = Math.floor(x0 / cel); i <= x1 / cel; i++) for (let j = Math.max(0, Math.floor(y0 / cel)); j <= y1 / cel; j++) { const a = acaso(i, j); if (a > 0.62) continue; const x = (i + acaso(i, j + 999)) * cel, y = (j + acaso(i + 999, j)) * cel; if (y < relevo(x) + 5) continue; const r = 0.5 + a * 0.9; g.moveTo(x + r, y); g.arc(x, y, r, 0, TAU); } g.fill();
    g.strokeStyle = C.grao; g.lineWidth = 1.1; for (let i = Math.floor(x0 / 110) - 1; i <= x1 / 110 + 1; i++) for (let j = 0; j <= y1 / 90; j++) { if (acaso(i + 7, j + 31) > 0.42) continue; const x = (i + acaso(i, j + 55)) * 110, y = 24 + (j + acaso(i + 55, j)) * 90, r = 5 + 8 * acaso(i, j + 77), n = 7; g.fillStyle = mistura(C.terra, C.claro ? "#FFFFFF" : C.txt, 0.16); const p = suave(Array.from({ length: n }, (_, k) => { const a = (k / n) * TAU, q = r * (0.8 + 0.4 * acaso(i * 13 + k, j)); return { x: x + Math.cos(a) * q * 1.35, y: y + Math.sin(a) * q * 0.8 }; })); g.fill(p); g.stroke(p); }
    g.strokeStyle = C.borda; g.lineWidth = 1.6; g.beginPath(); linha(relevo, g); g.stroke();
    // Contorno de tudo primeiro, miolo depois: câmaras e túneis viram um vão só.
    const tubos = (cor, mais) => { g.strokeStyle = cor; for (const t of P.tuneis) { g.lineWidth = t.w + mais; g.beginPath(); const p = t.pts; g.moveTo(p[0].x, p[0].y); for (let i = 1; i < p.length - 1; i++) g.quadraticCurveTo(p[i].x, p[i].y, (p[i].x + p[i + 1].x) / 2, (p[i].y + p[i + 1].y) / 2); g.lineTo(p.at(-1).x, p.at(-1).y); g.stroke(); } g.fillStyle = cor; for (const k of P.camaras.values()) { if (mais) { g.lineWidth = mais; g.stroke(k.forma); } g.fill(k.forma); g.beginPath(); for (const n of k.alcovas) { const q = P.nos[n], r = 18.5 + mais / 2; g.moveTo(q.x + r + 1.5, q.y); g.ellipse(q.x, q.y, r + 1.5, r, 0, 0, TAU); } g.fill(); } }; tubos(C.borda, Math.min(3, 5 / c.z)); tubos(C.oco, 0);
    // A boca do poço abre para o céu: some o que passou do chão e o montinho ganha dois lábios.
    g.fillStyle = C.bg; g.beginPath(); g.moveTo(-34, relevo(34) - 60); g.lineTo(34, relevo(34) - 60); for (let x = 34; x >= -34; x -= 2) g.lineTo(x, relevo(x) - (Math.abs(x) > 15 ? 0.8 : 0)); g.fill();
    g.strokeStyle = C.borda; g.lineWidth = 1.6; for (const s of [-1, 1]) { g.beginPath(); for (let x = 15; x <= 36; x += 3) g.lineTo(s * x, relevo(s * x) - (x === 15 ? -1 : 0)); g.stroke(); }
    for (const k of P.camaras.values()) this.recheio(g, k); this.capim(g, x0, x1, 1);
  }
  capim(g, x0, x1, frente) {
    const C = this.c, passo = this.cam.z < 0.5 ? 9 : 5; g.lineWidth = 1.3; g.strokeStyle = frente ? C.capim : C.capim2; g.beginPath();
    for (let i = Math.floor(x0 / passo); i <= x1 / passo; i++) { const x = (i + acaso(i, 3 + frente)) * passo, tufo = 0.5 + 0.5 * Math.sin(x / 61 + frente * 2) * Math.sin(x / 23); if (Math.abs(x) < 40 || acaso(i, 8 + frente) > 0.35 + tufo * 0.6) continue; const h = frente ? 3 + 5 * tufo * acaso(i, 12) : 9 + 25 * tufo * acaso(i, 13), t = (acaso(i, 17) - 0.45) * h * 0.7, y = relevo(x) + 1; g.moveTo(x, y); g.quadraticCurveTo(x + t * 0.2, y - h * 0.6, x + t, y - h); } g.stroke();
    if (frente) return; g.fillStyle = C.capim; g.strokeStyle = C.capim; g.lineWidth = 1.2; // hastes com espiga
    for (let i = Math.floor(x0 / 74) - 1; i <= x1 / 74 + 1; i++) { if (acaso(i, 21) > 0.5) continue; const x = (i + acaso(i, 22)) * 74; if (Math.abs(x) < 50) continue; const y = relevo(x), h = 34 + 18 * acaso(i, 23), t = (acaso(i, 24) - 0.5) * 22; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x, y - h * 0.6, x + t, y - h); g.stroke(); for (let k = 0; k < 7; k++) { const q = 1 - k * 0.045, px = x + t * q * q, py = y - h * q - 1; g.beginPath(); g.ellipse(px + (k % 2 ? 1.7 : -1.7), py, 1.2, 2.6, k % 2 ? 0.5 : -0.5, 0, TAU); g.fill(); } }
  }
  recheio(g, k) {
    const C = this.c;
    if (k.tipo === "deposito") { // monte cheio, de cima para baixo, para as peças da frente cobrirem as de trás
      const alt = (u) => 40 * (1 - Math.abs(u) ** 1.7), L = 88; g.fillStyle = mistura(C.folha, C.oco, 0.62); g.beginPath(); g.moveTo(k.cx - L, k.chao); for (let i = -20; i <= 20; i++) g.lineTo(k.cx + (i / 20) * L, k.chao - alt(i / 20) * 0.92); g.lineTo(k.cx + L, k.chao); g.fill();
      for (let fila = 7; fila >= 0; fila--) for (let i = 0; i < 21; i++) { const u = (i + (fila % 2) / 2 + 0.3 * acaso(i, fila + 60)) / 10.4 - 1, y = fila * 5.6 + 2.5; if (Math.abs(u) > 1.02 || y > alt(u) + 3) continue; const x = k.cx + u * L, a = acaso(i + 3, fila + 80); if (a < 0.76) this.folha(g, x, k.chao - y, (a * 9 - 3.4) * 0.5, 1.25, mistura(C.folha, C.oco, [0.42, 0.5, 0.58][(i + fila) % 3])); else this.semente(g, x, k.chao - y, a * 3, 1.3, C.semente); }
    }
    if (k.tipo === "reuniao") { g.fillStyle = mistura(C.oco, C.terra, 0.75); g.strokeStyle = C.borda; g.lineWidth = 1.2; g.beginPath(); g.roundRect(k.cx - 17, k.chao - 9, 34, 5, 2.5); g.moveTo(k.cx - 7, k.chao); g.lineTo(k.cx - 5, k.chao - 4); g.lineTo(k.cx + 5, k.chao - 4); g.lineTo(k.cx + 7, k.chao); g.fill(); g.stroke(); }
    const n = Math.min(45, this.montes.get(k.id) || 0); if (n && k.monte != null) { const x = this.planta.nos[k.monte].x + 16, t = this.tintas.get(k.id); let base = 1; while ((base * (base + 1)) / 2 < n) base++; let i = 0; for (let l = 0; l < base; l++) for (let q = 0; q < base - l && i < n; q++, i++) this.semente(g, x + (q - (base - l - 1) / 2) * 7, k.chao - 3 - l * 5.4, 0.2 * (acaso(i, 5) - 0.5), 1.25, t?.c || C.semente); }
  }
  folha(g, x, y, a, s, cor) { g.save(); g.translate(x, y); g.rotate(a); g.scale(s, s); g.fillStyle = cor; g.beginPath(); g.moveTo(-5, 1.5); g.quadraticCurveTo(-3, -4.5, 3, -3.6); g.quadraticCurveTo(5.8, -1.5, 4.6, 2); g.quadraticCurveTo(1.6, 0.8, 0, 2.6); g.quadraticCurveTo(-2.4, 3.4, -5, 1.5); g.fill(); g.strokeStyle = this.c.oco; g.lineWidth = 0.6; g.beginPath(); g.moveTo(-3.8, 1); g.lineTo(3.4, -1.6); g.stroke(); g.restore(); }
  semente(g, x, y, a, s, cor) { g.fillStyle = cor; g.strokeStyle = this.c.oco; g.lineWidth = 0.7; g.beginPath(); g.ellipse(x, y, 3.1 * s, 2.4 * s, a, 0, TAU); g.fill(); g.stroke(); }

  formiga(g, f) {
    const t = this.tintas.get(f.pid); if (!t) return; const T = this.tempo + (f.seed % 97), quieto = this.quieto; g.save(); g.translate(f.x, f.y);
    if (f.estado === "dormindo" && !f.anda) { g.scale(E * 0.95, E * 0.95); this.enrolada(g, t); g.restore(); return; }
    // f.vira passa por zero quando a formiga troca de parede: ela gira em vez de saltar.
    const v = f.vira, ca = Math.cos(f.ang), sa = Math.sin(f.ang); g.transform(ca * E, sa * E, -sa * v * E, ca * v * E, -sa * PE * v, ca * PE * v);
    const descansa = !f.anda && (f.estado === "papo" || f.estado === "livre" || f.estado === "comprando"), b = descansa ? 1.7 : 0, conversa = f.estado === "conversando" && !f.anda, par = conversa && this.formigas.get(f.com), junto = par && !par.anda && par.com === f.id && Math.abs(par.x - f.x) < 34 * E;
    const pernas = (cor, fase, larg) => { g.strokeStyle = cor; g.lineWidth = larg; g.beginPath(); [[-0.8, -8.5, -5], [1.6, 0.5, 0.8], [3.8, 9, 6.6]].forEach(([qx, px, jx], i) => { const w = f.passo + fase + i * Math.PI, ox = f.anda ? Math.cos(w) * 2.7 : fase ? 1.3 : -0.4, oy = f.anda ? Math.max(0, Math.sin(w)) * 2.3 : 0; g.moveTo(qx, -5 + b); g.lineTo((jx + ox * 0.55) * (descansa ? 1.12 : 1), -8 + b * 1.4 - oy * 0.7); g.lineTo(px + ox, -oy); g.lineTo(px + ox + (i ? 1.3 : -1.3), -oy); }); g.stroke(); };
    pernas(t.longe, Math.PI, 0.95);
    g.fillStyle = t.c; const oval = (x, y, a, h, r) => { g.beginPath(); g.ellipse(x, y + b, a, h, r, 0, TAU); g.fill(); };
    g.beginPath(); g.moveTo(-3.4, -6 + b); g.bezierCurveTo(-5, -11.6 + b, -12.6, -12.4 + b, -16.2, -6.2 + b); g.bezierCurveTo(-14, -2.4 + b, -6, -1.8 + b, -3.4, -6 + b); g.fill(); // abdome, em gota
    g.strokeStyle = t.risco; g.lineWidth = 0.75; g.beginPath(); for (const [x, h] of [[-7.2, 3.6], [-10, 3.7], [-12.8, 2.6]]) { g.moveTo(x + 0.7, -6.9 - h + b + 0.5); g.quadraticCurveTo(x - 1.1, -6.6 + b, x + 0.5, -6.6 + h + b - 0.5); } g.stroke();
    oval(-2.5, -6.2, 1.25, 1.75, 0.2); oval(0.4, -6.4, 2.6, 2.1, -0.1); oval(3.5, -7.2, 2.7, 2.4, -0.25); oval(6, -7.7, 1.3, 1.1, 0);
    g.beginPath(); g.moveTo(5.9, -8.6 + b); g.bezierCurveTo(6.2, -11.6 + b, 10.2, -11.6 + b, 11.6, -8.6 + b); g.quadraticCurveTo(12.3, -6.4 + b, 10.8, -5.6 + b); g.quadraticCurveTo(7, -4.9 + b, 5.9, -8.6 + b); g.fill(); // cabeça
    g.strokeStyle = t.c; g.lineWidth = 1.05; g.beginPath(); g.moveTo(11, -6.4 + b); g.quadraticCurveTo(13.4, -6.2 + b, 13, -4.6 + b); g.moveTo(10.6, -5.8 + b); g.quadraticCurveTo(12, -5 + b, 11.6, -4 + b); g.stroke();
    pernas(t.c, 0, 1.2);
    g.fillStyle = this.c.oco; g.beginPath(); g.arc(9.4, -8.9 + b, 0.85, 0, TAU); g.fill();
    // Antenas: em cotovelo. Na conversa de verdade as pontas se tocam; no papo ficam soltas.
    const q = quieto ? 0 : junto ? Math.sin(T * 7) * 0.9 : f.anda ? Math.sin(T * 5) * 0.8 : Math.sin(T * 1.3) * 0.6; g.strokeStyle = t.c; g.lineWidth = 0.95; g.beginPath();
    if (junto) { g.moveTo(10, -10.4 + b); g.lineTo(12, -15 + b); g.lineTo(16 + q * 0.4, -12.6 + b + q); g.moveTo(10.8, -9.6 + b); g.lineTo(13, -12 + b); g.lineTo(16 - q * 0.4, -9.4 + b - q); } else { g.moveTo(9.4, -10.6 + b); g.lineTo(10.4, -15 + b + q * 0.4); g.lineTo(14.6, -16.4 + b + q); g.moveTo(10.6, -10 + b); g.lineTo(12.9, -13.6 + b - q * 0.3); g.lineTo(17, -13 + b - q); } g.stroke();
    if (f.leva === "folha") this.folha(g, 15.2, -9.4, -0.75, 1.55, this.c.folha); else if (f.leva) this.semente(g, 14.8, -5.6, 0.2, 1.25, f.leva === "grao" ? t.c : this.c.semente);
    g.restore(); if (f.estado === "precisa") this.bandeira(g, f);
  }
  enrolada(g, t) {
    g.fillStyle = t.sono; g.strokeStyle = t.sono; const oval = (x, y, a, h, r) => { g.beginPath(); g.ellipse(x, y, a, h, r, 0, TAU); g.fill(); };
    oval(-4.2, 2.6, 6.3, 4.7, 0.5); oval(1.8, 6.6, 1.2, 1.5, 0.8); oval(4.6, 5.2, 2.7, 2.2, -0.6); oval(6.6, 1.7, 2.2, 2.2, 0); oval(5, -2.3, 3.4, 2.8, 0.6);
    g.lineWidth = 1; g.beginPath(); g.moveTo(3, -4); g.quadraticCurveTo(-1.5, -6.6, -4.6, -3.4); g.moveTo(2.4, -2.4); g.quadraticCurveTo(-0.6, -4, -2.6, -2.2); for (const [x, y] of [[4.6, 4], [5.6, 2.6], [5.8, 1.2]]) { g.moveTo(x, y); g.lineTo(x - 4, y - 1.6); g.lineTo(x - 4.6, y + 0.8); } g.stroke();
    g.strokeStyle = this.c.oco; g.lineWidth = 0.8; g.beginPath(); g.moveTo(-6, -0.8); g.quadraticCurveTo(-4.6, 2.6, -7, 6); g.moveTo(-2.6, -0.8); g.quadraticCurveTo(-1.4, 3, -3.4, 6.6); g.moveTo(4.2, -2.6); g.lineTo(6.2, -2); g.stroke();
  }
  /** Ocre e em pé, qualquer que seja o rumo da formiga; de longe não encolhe junto com ela. */
  bandeira(g, f) { const s = Math.max(1, 1.25 / this.cam.z), C = this.c; g.save(); g.translate(f.x - 3 * Math.cos(f.ang), f.y); g.scale(s, s); g.strokeStyle = C.txt; g.lineWidth = 1.5; g.beginPath(); g.moveTo(0, 3); g.lineTo(0, -31); g.stroke(); g.fillStyle = C.chama; g.lineWidth = 1; g.beginPath(); g.moveTo(0, -31); g.lineTo(20, -25.5); g.lineTo(0, -18); g.closePath(); g.fill(); g.stroke(); g.restore(); }

  /** Letras em pontos da tela, fora da escala da câmera: nunca borram nem somem com o zoom. */
  etiquetas(g, F) {
    const C = this.c, z = this.cam.z, d = this.dpr, e = this.etiq; g.setTransform(d, 0, 0, d, 0, 0); g.textAlign = "center"; g.textBaseline = "middle";
    const corta = (s, max) => { if (g.measureText(s).width <= max) return s; while (s.length > 1 && g.measureText(`${s}…`).width > max) s = s.slice(0, -1); return `${s.trimEnd()}…`; };
    const parte = (s, max) => { const p = s.split(" "); let n = 0; while (n < p.length - 1 && g.measureText(p.slice(0, n + 1).join(" ")).width <= max) n++; return n ? [p.slice(0, n).join(" "), p.slice(n).join(" ")] : null; };
    const px = 13 * e, h = px * 1.6, placa = (f) => { g.font = `600 ${px}px ${this.letra}`; const [x, y] = this.naTela(f.x, f.y), w = g.measureText(f.a.nome).width + 12, pede = f.estado === "precisa"; return { x: x - w / 2, w, h, y: pede ? y - 33 * Math.max(z, 1.25) - h : f.estado === "dormindo" ? y + 20 * z : y - 20 * z - h }; }, bate = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
    const ocres = F.filter((f) => f.estado === "precisa").map(placa); this.placas = [];
    for (const k of this.planta.camaras.values()) { let [x, y] = this.naTela(k.cx, k.topo); if (x < -400 || x > this.w + 400 || y < -40 || y > this.a + 40) continue; const px = Math.max(12, prende(15 * z, 14, 20)) * e, proj = k.tipo === "projeto", im = proj ? this.imagem("projeto", k.id) : null, lado = px * 1.5; g.font = `${proj ? 700 : 500} ${px}px ${this.letra}`; g.fillStyle = proj ? C.txt : C.dim; const max = Math.max(60, k.w * z * 0.78 - (im ? lado + 6 : 0)), duas = g.measureText(k.nome).width > max && k.h * z > px * 2.9 && parte(k.nome, max), linhas = duas ? [duas[0], corta(duas[1], max)] : [corta(k.nome, max)], w = Math.max(...linhas.map((l) => g.measureText(l).width)), meio = (linhas.length - 1) * px * 0.58; y += Math.max(k.h * z * 0.2, px * 1.05) + meio; const desvio = im ? (lado + 6) / 2 : 0, larg = w + desvio * 2 + 12, cabe = (dx) => !ocres.some((o) => bate(o, { x: x + dx - larg / 2, y: y - px / 2 - meio, w: larg, h: px + meio * 2 })); x += [0, -0.12, 0.12, -0.22, 0.22, -0.3, 0.3].map((q) => q * k.w * z).find(cabe) ?? 0; this.placas.push({ x: x - larg / 2, y: y - px / 2 - meio, w: larg, h: px + meio * 2 }); linhas.forEach((l, i) => g.fillText(l, x + desvio, y + (i ? meio : -meio))); if (im) this.quadradinho(g, im, x + desvio - w / 2 - 6 - lado, y - lado / 2, lado); }
    g.font = `600 ${px}px ${this.letra}`;
    for (const f of [...F].reverse()) { // quem precisa sempre tem nome; os outros, só de perto e se couber
      const pede = f.estado === "precisa"; if (f.id === this.sobre || f.id === this.marcado || (!pede && (z < 1.4 || this.falas.has(f.id)))) continue; const r = placa(f);
      if (!pede && this.placas.some((p) => bate(r, p))) continue; this.placas.push(r); g.fillStyle = pede ? C.chama : C.oco; g.beginPath(); g.roundRect(r.x, r.y, r.w, h, 3); g.fill(); g.fillStyle = pede ? C.chamaTinta : C.txt; g.fillText(f.a.nome, r.x + r.w / 2, r.y + h / 2 + 0.5);
    }
  }
  quadradinho(g, im, x, y, l) { const m = Math.min(im.naturalWidth, im.naturalHeight); g.save(); g.beginPath(); g.roundRect(x, y, l, l, 3); g.clip(); g.drawImage(im, (im.naturalWidth - m) / 2, (im.naturalHeight - m) / 2, m, m, x, y, l, l); g.restore(); }
  novaFicha() { const el = document.createElement("div"); el.className = "vt-formigueiro-ficha"; el.hidden = true; this.camada.append(el); return { el, id: null }; }
  avisos() {
    for (const [tipo, ficha] of Object.entries(this.fichas)) {
      const id = tipo === "sobre" ? this.sobre : this.marcado === this.sobre ? null : this.marcado, f = id && this.formigas.get(id), el = ficha.el; el.hidden = !f; if (!f) { ficha.id = null; continue; }
      const com = f.com && this.formigas.get(f.com)?.a.nome, linha = com && (f.estado === "conversando" || f.estado === "papo") ? `${NOMES[f.estado]} com ${com}` : f.texto || NOMES[f.estado] || "", sinal = `${id}|${f.a.nome}|${linha}|${f.a.espaco?.nome}`;
      if (ficha.id !== sinal) { ficha.id = sinal; const b = document.createElement("b"), s = document.createElement("span"), p = document.createElement("span"), t = document.createElement("div"); b.textContent = f.a.nome; s.textContent = linha; p.textContent = f.a.espaco?.nome || ""; t.append(b, s, p); el.replaceChildren(t); const url = imagemDe("agente", id); if (url) { const i = new Image(); i.alt = ""; i.src = url; el.prepend(i); } }
      el.classList.toggle("escolhido", id === this.marcado); el.classList.toggle("precisa", f.estado === "precisa"); this.pousar(el, f);
    }
    for (const [id, a] of this.falas) { const f = this.formigas.get(id); if (f) this.pousar(a.el, f, id === this.sobre || id === this.marcado); }
  }
  pousar(el, f, baixo) { const [x, y] = this.naTela(f.x, f.y), w = el.offsetWidth, h = el.offsetHeight, alto = (f.estado === "precisa" ? 34 * Math.max(this.cam.z, 1.25) : 20 * this.cam.z) + 6; let ty = y - alto - h; if (baixo || ty < 4) ty = y + 19 * this.cam.z + 6; const fora = x < -20 || x > this.w + 20 || y < -20 || y > this.a + 20; el.style.visibility = fora ? "hidden" : ""; el.style.transform = `translate(${Math.round(prende(x - w / 2, 6, Math.max(6, this.w - this.coberto() - w - 6)))}px, ${Math.round(ty)}px)`; }
}
