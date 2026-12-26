// Cena viva: câmera, luz, agentes, a pessoa que joga e as etiquetas. Recebe o pulso do servidor e nunca inventa estado.
import { T } from "./malha.js";
import { h } from "../ui.js";
import { planejar, caminho, bloqueio, muro, grade, PONTE, raioCosta } from "./mapa.js";
import { encaixar, giraLivre, montarQuarto, paraMundo, paraQuarto, posicionar, solidosDoQuarto } from "./meuquarto.js";
import { erguer, mobiliar, materiais, ALT } from "./construcao.js";
import { Personagem } from "./personagem.js";
import { corReino } from "./ilha.js";
import { Estudio } from "./retrato.js";
import { Imagem } from "./imagem.js";
import { Ceu } from "./ceu.js";
import { Fogo } from "./fogo.js";
import { Vida } from "./vida.js";
import { Aro, aoAlcance, lugares, mirar, trompa } from "./pontos.js";
import { aparencia, semMovimento } from "../aparencia.js";
import { imagemDe } from "../imagens.js";

const GERAL = 150, INCL = 0.47, GIRO = Math.PI - 0.45, HORAS = { noite: 22.5, amanhecer: 6.35, dia: 12.5, entardecer: 18.35 },
  mix = (a, b, k) => a + (b - a) * k, suave = (v, a, b) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const hash = (s) => { let x = 2166136261; for (let i = 0; i < s.length; i++) x = Math.imul(x ^ s.charCodeAt(i), 16777619); return x >>> 0; };
const euDe = (v) => ({ id: "voce", numero: 0, skills: [], roupa: v.roupa, persona: { cores: v.aparencia.cores, corpo: v.aparencia } });

export class Cena {
  constructor(el, op = {}) {
    this.el = el; this.op = op; this.ag = new Map(); this.estado = new Map(); this.teclas = new Set(); this.vagas = new Map(); this.disp = [];
    const r = this.r = new T.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    r.shadowMap.enabled = true; r.shadowMap.type = T.PCFShadowMap; r.shadowMap.autoUpdate = false; r.toneMapping = T.LinearToneMapping; r.toneMappingExposure = 1;
    this.cv = r.domElement; this.cv.tabIndex = 0; this.cv.setAttribute("aria-label", "Ilha em 3D"); this.etq = h("div.mu-etiquetas", { "aria-hidden": "true" }); el.append(this.cv, this.etq);
    this.cena = new T.Scene(); this.cam = new T.PerspectiveCamera(42, 1, 0.1, 1100);
    this.hemi = new T.HemisphereLight("#FFF4E2", "#B9A78C", 1.25); this.sol = new T.DirectionalLight("#FFE7C4", 2.6); this.sol.castShadow = true; this.sol.shadow.bias = -0.0004; this.sol.shadow.normalBias = 0.05; this.sol.shadow.radius = 2.2; this.cena.add(this.hemi, this.sol, this.sol.target);
    this.modo = "visao"; this.foco = new T.Vector3(4, 0, -6); this.alvoFoco = this.foco.clone(); this.dist = this.alvoDist = GERAL; this.giro = this.alvoGiro = GIRO; this.incl = this.alvoIncl = INCL; this.tempo = { value: 0 }; this.ambiente = { hora: "real", clima: "limpo" };
    this.mat = materiais(); this.ceu = new Ceu(); this.aro = new Aro(this.tempo); this.cena.fog = new T.Fog("#D5DEDC", 60, 260); this.cena.add(this.ceu.obj, this.aro.o);
    this.imagem = new Imagem(r, this.cena, this.cam, (v, n) => this.capricho(v, n)); this.imagem.escolher(aparencia().qualidade); this.quando = aparencia().qualidade; this.liga(window, "yggdrasil-aparencia", (e) => { if (e.detail.qualidade !== this.quando) { this.quando = e.detail.qualidade; this.imagem.escolher(e.detail.qualidade); } this.medidas = null; });
    this.entrada(); this.ro = new ResizeObserver(() => this.tamanho()); this.ro.observe(el); this.tamanho();
    this.ultimo = performance.now(); this.vivo = true; const laco = (t) => { if (!this.vivo) return; this.raf = requestAnimationFrame(laco); if (this.parada || document.hidden) { this.ultimo = t; return; } const ms = t - this.ultimo, foco = document.hasFocus(), vivo = this.agitada > 0; if (ms < (vivo ? 13 : foco ? 30 : 60)) return; this.ultimo = t; this.agitada = Math.max(0, (this.agitada || 0) - ms); this.quadro(Math.min(0.1, ms / 1000)); if (foco && vivo) this.imagem.medir(ms); }; this.raf = requestAnimationFrame(laco);
  }
  /** Com um painel aberto, o assunto fica no meio da parte livre da tela. */
  enquadrar(dt) {
    const quer = this.op.coberto?.() || 0, x = this.desvio || 0, n = Math.abs(quer - x) < 1 ? quer : x + (quer - x) * Math.min(1, dt * 8);
    if (n === x && this.larguraVista === this.w) return; this.desvio = n; this.larguraVista = this.w;
    if (n) this.cam.setViewOffset(this.w, this.h, n / 2, 0, this.w, this.h); else this.cam.clearViewOffset();
  }
  tamanho() { const w = this.el.clientWidth || 1, a = this.el.clientHeight || 1; this.w = w; this.h = a; this.imagem.tamanho(w, a); this.medidas = null; this.cam.aspect = w / a; this.cam.updateProjectionMatrix(); }
  /** A qualidade mudou: ajusta a sombra. */
  capricho(v, nome) { const s = this.sol?.shadow; if (s && s.mapSize.x !== v.sombra) { s.mapSize.set(v.sombra, v.sombra); s.map?.dispose(); s.map = null; } this.r.shadowMap.needsUpdate = true; this.op.qualidade?.(nome); }
  /** Hora e clima do cenário, escolhidos pela pessoa. Não mudam a rotina dos agentes. */
  setAmbiente(a) { Object.assign(this.ambiente, a); this.r.shadowMap.needsUpdate = true; }
  liga(t, ev, f, o) { t.addEventListener(ev, f, o); this.disp.push(() => t.removeEventListener(ev, f, o)); }

  // ---------------------------------------------------------------- montagem
  carregar(d) {
    const planta = JSON.stringify([d.departamentos.map((x) => x.id), d.agentes.map((a) => [a.id, a.depto, a.numero, a.espaco])]);
    this.d = d; this.itens = new Map(d.loja.map((i) => [i.id, i])); this.por = new Map(d.agentes.map((a) => [a.id, a]));
    if (planta !== this.chavePlanta) {
      this.chavePlanta = planta; for (const p of [this.partes, this.fogo, this.vida]) if (p) { this.cena.remove(p.raiz); this.limpar(p.raiz); }
      this.planta = planejar(d); this.partes = erguer(this.planta, this.mat); this.cena.add(this.partes.raiz); this.vagas.clear(); this.fogo = new Fogo(this.planta, this.tempo); this.vida = new Vida(this.planta, this.tempo, this.imagem.v.vida); this.cena.add(this.fogo.raiz, this.vida.raiz);
      const sp = Math.sin(PONTE), cp = Math.cos(PONTE), rp = raioCosta(this.planta.costa, sp, cp) - 5.5; this.lugares = lugares(this.planta, { x: sp * rp, z: cp * rp }); this.serp = { id: "serpente", nome: "Jörmungandr", dica: "Espantar a serpente", raio: 5.5, perto: 0, x: 0, y: 3, z: 0 }; this.aves = this.vida.corvos.map((c) => ({ id: `corvo:${c.i}`, nome: c.nome, dica: "Acompanhar o voo", soDeCima: true, raio: 2.4, perto: 0, x: 0, y: 0, z: 0, c })); this.lugares.push(this.serp, ...this.aves);
      this.mesa = new Map(); for (const dep of d.departamentos) d.agentes.filter((a) => a.depto === dep.id).sort((a, b) => a.numero - b.numero).forEach((a, i) => this.mesa.set(a.id, this.planta.lugares.mesas[dep.id][i]));
      this.chips?.forEach((c) => c.el.remove()); this.chips = this.planta.predios.map((p) => { const el = h("button.mu-predio", { type: "button", tabindex: "-1", onclick: () => this.verPredio(p.id) }, h("i", { style: { background: p.cor } }), h("span", p.nome, p.mito && h("small", p.mito))); this.etq.append(el); return { p, el, v: new T.Vector3((p.x0 + p.x1) / 2, 2.4, (p.z0 + p.z1) / 2) }; });
      this.placasReino?.forEach((c) => c.el.remove()); this.placasReino = this.planta.reinos.map((r) => { const n = h("small", ""), el = h("button.mu-predio.mu-reino", { type: "button", tabindex: "-1", title: `Projeto ${r.nome}`, onclick: () => { this.verReino(r.id); this.op.reino?.(r); } }, h("i", { style: { background: corReino(r) } }), h("span", r.nome, n)); this.etq.append(el); return { r, el, n, v: new T.Vector3(r.x, r.y + 9.4, r.z) }; });
      if (!this.eu) { this.eu = new Personagem(euDe(d.voce), this.itens, d.categorias); this.chaveEu = JSON.stringify([d.voce.aparencia, d.voce.roupa]); this.eu.colocar({ x: 0, z: 9.5, r: Math.PI }); this.eu.raiz.visible = false; this.cena.add(this.eu.raiz); }
      this.aplicarModo(); this.recolocar = true; this.chaveMeu = null;
    }
    this.atualizarVoce(d.voce);
    const quartos = JSON.stringify(d.agentes.map((a) => [a.id, a.quarto, a.persona.cores]));
    if (quartos !== this.chaveQuartos) { this.chaveQuartos = quartos; if (this.quartos) { this.cena.remove(this.quartos); this.limpar(this.quartos); } this.quartos = mobiliar(this.planta, d, this.mat); this.quartos.visible = this.partes.dentro.visible; this.cena.add(this.quartos); }
    for (const [id, p] of this.ag) if (!this.por.has(id)) { this.cena.remove(p.raiz); p.et.remove(); this.ag.delete(id); }
    for (const a of d.agentes) {
      const ch = JSON.stringify([a.roupa, a.skills.map((s) => s.nome), a.persona.cores, a.persona.corpo]); let p = this.ag.get(a.id);
      if (!p) { p = new Personagem(a, this.itens, d.categorias); p.ch = ch; p.novo = true; p.et = h("button.mu-nome", { type: "button", tabindex: "-1", onclick: () => this.op.escolher?.(a.id) }); this.etq.append(p.et); this.ag.set(a.id, p); this.cena.add(p.raiz); }
      else if (p.ch !== ch) { p.ch = ch; p.vestir(a, this.itens, d.categorias); }
      p.a = a;
    }
    this.placar();
    if (this.ultimoPulso) this.pulso(this.ultimoPulso);
  }
  limpar(o) { o.traverse((x) => { x.geometry?.dispose(); if (x.material?.map && !Object.values(this.mat.pisos).includes(x.material)) { x.material.map.dispose(); x.material.dispose(); } }); }

  // ---------------------------------------------------------------- a pessoa e o quarto dela
  get baseQuarto() { return this.planta.lugares.quartos.voce.base; }
  meuItem(id) { return this.meus.get(id); }
  atualizarVoce(v) {
    this.d.voce = v; this.meus ||= new Map([...this.itens, ...v.basicos.map((i) => [i.id, i])]);
    const eu = JSON.stringify([v.aparencia, v.roupa]); if (eu !== this.chaveEu) { this.chaveEu = eu; this.eu.vestir(euDe(v), this.itens, this.d.categorias); }
    const ch = JSON.stringify([v.moveis, v.parede, v.piso]); if (ch === this.chaveMeu || this.arrasto) return; this.chaveMeu = ch;
    if (this.quartoMeu) { this.cena.remove(this.quartoMeu); this.limpar(this.quartoMeu); }
    this.quartoMeu = montarQuarto(this.baseQuarto, v, this.meus, this.mat); this.cena.add(this.quartoMeu);
    this.planta.solidosVoce = solidosDoQuarto(this.baseQuarto, v.moveis, this.meus); this.planta.grade = grade(this.planta); this.marcar(this.movelSel);
  }
  decorar(liga) { if (!!this.decorando === liga) return; this.decorando = liga; this.cancelarArrasto(); if (liga) { this.verQuarto("voce"); this.alvoDist = 8.6; this.alvoGiro = this.giro = 0; this.alvoIncl = 0.98; } else this.marcar(null); }
  /** Arrasto interrompido (Esc, troca de câmera): o móvel volta para onde estava salvo. */
  cancelarArrasto() { if (!this.arrasto) return; this.arrasto = null; this.chaveMeu = null; this.atualizarVoce(this.d.voce); }
  /** Contorno no móvel escolhido. */
  marcar(id) {
    const o = id && this.quartoMeu?.children.find((x) => x.userData.item === id); this.movelSel = o ? id : null;
    if (this.contorno) { this.cena.remove(this.contorno); this.contorno.geometry.dispose(); this.contorno.material.dispose(); this.contorno = null; }
    if (o) { o.updateMatrixWorld(true); this.contorno = new T.BoxHelper(o, "#1F4E79"); this.contorno.material.toneMapped = false; this.cena.add(this.contorno); }
  }
  raio(e) { const r = this.cv.getBoundingClientRect(), rc = new T.Raycaster(); this.cam.updateMatrixWorld(); rc.setFromCamera(new T.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), this.cam); return rc; }
  pegarMovel(e) {
    const toque = this.raio(e).intersectObjects(this.quartoMeu.children.filter((x) => x.userData.item), true)[0], o = toque?.object.parent; if (!o) return false;
    const m = this.d.voce.moveis.find((x) => x.item === o.userData.item); if (!m) return false;
    // Arrasta no plano da altura em que o móvel foi tocado: ele não pula para baixo do cursor.
    const p = paraQuarto(this.baseQuarto, toque.point.x, toque.point.z); this.arrasto = { o, m: { ...m }, it: this.meuItem(m.item), y: toque.point.y, dx: m.x - p.x, dz: m.z - p.z, mudou: false }; this.marcar(m.item); this.op.movel?.(m.item); return true;
  }
  arrastarMovel(e) {
    const a = this.arrasto, p = this.raio(e).ray.intersectPlane(new T.Plane(new T.Vector3(0, 1, 0), -a.y), new T.Vector3()); if (!p) return; const q = paraQuarto(this.baseQuarto, p.x, p.z);
    Object.assign(a.m, encaixar(a.it, { x: q.x + a.dx, z: q.z + a.dz, r: a.m.r })); a.mudou = true; posicionar(a.o, this.baseQuarto, a.m); a.o.updateMatrixWorld(true); this.contorno?.update();
  }
  soltarMovel() { const a = this.arrasto; this.arrasto = null; if (a?.mudou) this.op.moveu?.(a.m); }
  girado(id) { return this.d.voce.moveis.map((m) => { const it = this.meuItem(m.item); return m.item === id && giraLivre(it) ? { item: id, ...encaixar(it, { ...m, r: m.r + Math.PI / 4 }) } : m; }); }
  podeGirar(id) { const it = this.meuItem(id); return !!it && giraLivre(it); }
  entrarNoQuarto() { this.setModo("terceira"); const b = this.baseQuarto, pontos = [[0.7, -0.9], [0, -0.9], [0.7, 0], [1.2, -1.7], [0, 0.4], [-1.2, -1.5], [1.2, -2.9]].map(([x, z]) => paraMundo(b, { x, z, r: 0 })), p = pontos.find((q) => !bloqueio(this.planta.grade, q.x, q.z)) || pontos.at(-1); this.eu.colocar(p); this.olhoGiro = b.r - 0.35; this.olhoIncl = -0.25; }
  fotoMinha(cv) { (this.estudio ||= new Estudio(this.r, this.mat)).inteiro(euDe(this.d.voce), this.itens, this.d.categorias, cv); }

  placar() {
    if (!this.telaPlacar) { const c = document.createElement("canvas"); c.width = 1400; c.height = 480; const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; this.telaPlacar = new T.Mesh(new T.PlaneGeometry(7, 2.4), new T.MeshBasicMaterial({ map: t, toneMapped: false })); this.telaPlacar.cv = c; }
    const o = this.planta.moveis.find((m) => m.t === "placar"); if (!o) return;
    const k = this.telaPlacar.cv.getContext("2d"); const letra = "'Schibsted Grotesk', sans-serif"; k.fillStyle = "#3D3029"; k.fillRect(0, 0, 1400, 480); k.fillStyle = "#F0F2EE"; k.font = `700 46px ${letra}`; k.fillText("Placar geral", 44, 70);
    const l = [...this.d.agentes].filter((a) => a.pontos > 0).sort((a, b) => b.pontos - a.pontos).slice(0, 10);
    if (!l.length) { k.font = `30px ${letra}`; k.fillStyle = "#C9CFCA"; k.fillText("Os primeiros pontos aparecem quando um agente concluir uma tarefa.", 44, 150); }
    l.forEach((a, i) => { const x = i < 5 ? 44 : 720, y = 140 + (i % 5) * 68; k.fillStyle = "#C9CFCA"; k.font = `700 34px ${letra}`; k.fillText(`${i + 1}`, x, y); k.fillStyle = "#F0F2EE"; k.font = `600 34px ${letra}`; k.fillText(a.nome, x + 60, y, 330); k.textAlign = "right"; k.fillText(`${a.pontos}`, x + 560, y); k.textAlign = "left"; });
    this.telaPlacar.material.map.needsUpdate = true; this.telaPlacar.position.set(o.x + Math.sin(o.r) * 0.03, 1.55, o.z + Math.cos(o.r) * 0.03); this.telaPlacar.rotation.y = o.r; this.cena.add(this.telaPlacar);
  }

  // ---------------------------------------------------------------- pulso: onde cada um deve estar
  vaga(id, lugar, lista) {
    const atual = [...this.vagas].find(([k, v]) => v === id && k.startsWith(lugar + ":")); if (atual) return lista[+atual[0].split(":")[1]];
    this.soltar(id); const n = lista.length, i0 = hash(id + lugar) % n;
    for (let k = 0; k < n; k++) { const i = (i0 + k * 7) % n, j = this.vagas.has(`${lugar}:${i}`) ? (i0 + k) % n : i; if (!this.vagas.has(`${lugar}:${j}`)) { this.vagas.set(`${lugar}:${j}`, id); return lista[j]; } }
    const b = lista[i0]; return { ...b, x: b.x + 0.7, z: b.z + 0.7, sentado: false };
  }
  soltar(id) { for (const [k, v] of this.vagas) if (v === id) this.vagas.delete(k); }
  destino(e, p) {
    const L = this.planta.lugares, mesa = this.mesa.get(e.id);
    if (["mesa", "junto", "reuniao", "quarto"].includes(e.lugar)) this.soltar(e.id);
    if (e.lugar === "quarto") { const q = L.quartos[e.id]; return e.estado === "dormindo" ? q.dormir : hash(e.id) % 2 ? q.sentar : q.pe; }
    if (e.lugar === "reuniao") { const g = p.agentes.filter((x) => x.lugar === "reuniao" && x.sala === e.sala).map((x) => x.id).sort(); return L.reuniao[e.sala]?.[g.indexOf(e.id) % 6] || mesa; }
    if (e.lugar === "junto") { const o = this.estado.get(e.com); return o?.lugar === "mesa" ? this.mesa.get(e.com)?.lado || mesa : mesa; }
    if (e.estado === "papo") { const h0 = hash([e.id, e.com].sort().join()), vago = (i) => { const q = this.vagas.get(`cafe:${i}`); return !q || q === e.id || q === e.com; }; let n = (h0 % 6) * 2; for (let k = 0; k < 6; k++) { const i = ((h0 + k) % 6) * 2; if (vago(i) && vago(i + 1)) { n = i; break; } } this.soltar(e.id); const l = L.cafe[n + (e.id < e.com ? 0 : 1)]; this.vagas.set(`cafe:${L.cafe.indexOf(l)}`, e.id); return l; }
    if (e.lugar === "passeio") { this.soltar(e.id); return L.passeio[(hash(e.id) + (e.passo || 0)) % L.passeio.length]; }
    if (L[e.lugar]?.length) return this.vaga(e.id, e.lugar, L[e.lugar]);
    return mesa;
  }
  pulso(p) {
    this.ultimoPulso = p; this.hora = p.hora; if (!this.planta) return;
    this.estado = new Map(p.agentes.map((e) => [e.id, e]));
    for (const e of p.agentes) {
      const g = this.ag.get(e.id); if (!g) continue;
      const alvo = this.destino(e, p) || { x: 0, z: 6, r: 0 }; g.estado = e.estado; g.olhar = null;
      const chave = `${alvo.x.toFixed(2)},${alvo.z.toFixed(2)},${alvo.deitado ? 1 : 0}`;
      if (g.novo || this.recolocar) { g.novo = false; g.chave = chave; g.colocar(alvo); }
      else if (g.chave !== chave && !g.comigo) { g.chave = chave; const c = caminho(this.planta.grade, g.pos, alvo); if (c && c.length > 1) g.andar(c, alvo, null, e.lugar === "passeio"); else g.colocar(alvo); }
      const outro = e.com && this.ag.get(e.com); if (outro && !g.pontos && !outro.pontos && g.pos.distanceTo(outro.pos) < 3) { if (g.pose !== "senta" || e.estado === "papo") g.olhar = outro.pos; if (e.estado === "conversando") g.falando = Math.max(g.falando, 1.6); }
    }
    this.recolocar = false;
    // Fumaça na chaminé = alguém trabalhando ali dentro agora.
    const ativos = new Set(); for (const e of p.agentes) if (["trabalhando", "conversando", "reuniao"].includes(e.estado)) { const a = this.destino(e, p), q = a && this.planta.predios.find((x) => a.x > x.x0 && a.x < x.x1 && a.z > x.z0 && a.z < x.z1); if (q) ativos.add(q.id); } this.fogo.fumegar(ativos);
    const conta = new Map(); for (const e of p.agentes) if (["trabalhando", "conversando", "reuniao"].includes(e.estado)) { const r = this.por.get(e.id)?.espaco.id; conta.set(r, (conta.get(r) || 0) + 1); }
    for (const c of this.placasReino) { const n = conta.get(c.r.id) || 0, t = n ? `${n} trabalhando` : `${c.r.agentes.length} ${c.r.agentes.length === 1 ? "agente" : "agentes"}`; if (c.n.textContent !== t) { c.n.textContent = t; this.medidas = null; } c.vivo = n > 0; }
    for (const r of p.reunioes) if (r.falando) { const g = this.ag.get(r.falando); if (g && !g.pontos) g.falando = 1.8; }
  }
  falar(id, texto, ms = Math.min(14000, 3500 + texto.length * 45)) { const g = id === "voce" ? this.eu : this.ag.get(id); if (!g) return; g.falando = Math.min(ms / 1000, 9); g.balao?.remove(); g.balao = h("div.mu-balao", texto.length > 220 ? texto.slice(0, 217) + "…" : texto); this.etq.append(g.balao); clearTimeout(g.tb); g.tb = setTimeout(() => { g.balao?.remove(); g.balao = null; }, ms); }
  festejar(id) { const g = this.ag.get(id); if (g) g.festa = 2.4; }

  // ---------------------------------------------------------------- câmera e controles
  setModo(m) { this.abertura = null; this.voo = null; this.levantar(); this.modo = m; if (m !== "visao") { this.cancelarArrasto(); if (this.movelSel) { this.marcar(null); this.op.movel?.(null); } } this.aplicarModo(); this.op.modo?.(m); }
  aplicarModo() {
    if (!this.partes) return; const v = this.modo === "visao"; this.eu.raiz.visible = this.modo === "terceira"; this.predioAtual = null; this.partes.teto.visible = !v; this.telhar(true);
    if (!v) { this.olhoGiro ??= Math.PI; this.olhoIncl ??= -0.2; }
    this.cam.fov = v ? 44 : 62; if (!v) this.cam.near = 0.12; this.cam.updateProjectionMatrix();
  }
  /** De longe, a vila com telhados; de perto, eles baixam e mostram quem está dentro. A copa também abre caminho. */
  telhar(ja) {
    const v = this.modo === "visao", quer = v ? suave(this.dist, 92, 118) : 1; if (!ja && quer === this.telha) return; this.telha = quer;
    const P = this.partes, k = 0.4 + 0.6 * quer; P.dentro.visible = !(v && quer > 0.98); if (this.quartos) this.quartos.visible = P.dentro.visible; P.paredes.scale.y = k; P.cobertura.visible = quer > 0.02; P.cobertura.scale.y = Math.max(0.02, quer); P.cobertura.position.y = ALT * k; for (const s of P.placas) s.position.y = v && quer < 0.5 ? 1.55 : ALT * k + 0.3;
  }
  verReino(id) { const r = this.planta.reinos.find((x) => x.id === id); if (!r) return; if (this.modo !== "visao") this.setModo("visao"); this.seguindo = null; this.alvoFoco.set(r.x * 0.96, r.y, r.z * 0.96); this.alvoDist = 34; this.alvoIncl = 0.5; this.alvoGiro = this.giro + Math.atan2(Math.sin(r.a - this.giro), Math.cos(r.a - this.giro)); }
  verPredio(id) { const p = this.planta.predios.find((x) => x.id === id); if (!p) return; if (this.modo !== "visao") { this.eu.colocar({ x: p.porta[0], z: p.porta[1], r: 0 }); const dx = (p.x0 + p.x1) / 2 - p.porta[0], dz = (p.z0 + p.z1) / 2 - p.porta[1]; this.olhoGiro = Math.atan2(dx, dz); return; } this.seguindo = null; this.alvoFoco.set((p.x0 + p.x1) / 2, 0, (p.z0 + p.z1) / 2); this.alvoDist = Math.max(p.x1 - p.x0, p.z1 - p.z0) * 1.25 + 6; this.alvoIncl = 0.92; }
  verAgente(id) { const g = this.ag.get(id); if (!g) return; if (this.modo !== "visao") { const ld = g.pose === "senta" && !g.pontos && this.estado.get(id)?.lugar === "mesa" ? this.mesa.get(id)?.lado : null; if (ld) { this.eu.colocar({ x: ld.x, z: ld.z, r: 0 }); this.olhoGiro = Math.atan2(g.pos.x - ld.x, g.pos.z - ld.z); this.olhoIncl = -0.25; return; } const x = g.pos.x + Math.sin(g.raiz.rotation.y) * 1.8, z = g.pos.z + Math.cos(g.raiz.rotation.y) * 1.8; const c = bloqueio(this.planta.grade, x, z) ? caminho(this.planta.grade, { x: 0, z: 9.5 }, g.pos)?.at(-2) : { x, z }; if (c) this.eu.colocar({ x: c.x, z: c.z, r: 0 }); this.olhoGiro = Math.atan2(g.pos.x - this.eu.pos.x, g.pos.z - this.eu.pos.z); return; } this.seguindo = id; this.alvoDist = 9; this.alvoIncl = 0.8; }
  verQuarto(id) { const q = this.planta.lugares.quartos[id]; if (!q) return; if (this.modo !== "visao") this.setModo("visao"); this.seguindo = null; this.alvoFoco.set((q.x0 + q.x1) / 2, 0.4, (q.z0 + q.z1) / 2); this.alvoDist = 11; this.alvoIncl = 0.95; }
  foto(id, cv) { const a = this.por.get(id); if (a) (this.estudio ||= new Estudio(this.r, this.mat)).agente(a, this.itens, this.d.categorias, cv); }
  fotoItem(id, cv) { const i = this.itens.get(id); if (i) (this.estudio ||= new Estudio(this.r, this.mat)).item(i, this.itens, this.d.categorias, cv); }
  tudo() { this.seguindo = this.voo = null; this.alvoFoco.set(4, 0, -6); this.alvoDist = GERAL; this.alvoIncl = INCL; this.alvoGiro = this.giro + Math.atan2(Math.sin(GIRO - this.giro), Math.cos(GIRO - this.giro)); }
  /** Chegada: a câmera vem do mar até a ilha. Qualquer toque interrompe. */
  abrir() { if (semMovimento()) return; this.abertura = 0; }
  irPara(x, z) { if (this.modo === "visao") { this.seguindo = this.voo = null; this.alvoFoco.set(x, 0, z); this.alvoDist = Math.min(this.alvoDist, 60); } else if (!bloqueio(this.planta.grade, x, z)) { this.levantar(); this.eu.colocar({ x, z, r: this.eu.raiz.rotation.y }); } }
  /** PNG do que está na tela, sem os painéis. */
  capturar() { this.imagem.desenhar(); return new Promise((ok) => this.cv.toBlob(ok, "image/png")); }

  // ---------------------------------------------------------------- lugares que respondem
  usar(l) {
    const [k, i] = l.id.split(":");
    if (k === "arvore") this.partes.ilha.tocar();
    else if (k === "fogo") this.fogo.aticar(+i);
    else if (k === "banco") { this.sentar(l); return; }
    else if (k === "reino") this.verReino(l.reino.id);
    else if (k === "serpente") { if (!this.vida.mergulhar()) return; }
    else if (k === "corvo") { this.voo = l.c; this.seguindo = null; this.alvoDist = 17; this.alvoIncl = 0.32; }
    else if (k === "ponte") trompa();
    else if (k === "predio" && this.modo === "visao") this.verPredio(l.predio.id);
    this.op.usar?.(l);
  }
  sentar(l) { this.eu.pontos = null; this.sentado = l; this.eu.colocar({ x: l.x + Math.sin(l.r) * 0.12, z: l.z + Math.cos(l.r) * 0.12, r: l.r, sentado: true }); this.olhoGiro = l.r; }
  levantar() { const l = this.sentado; if (!l) return; this.sentado = null; this.eu.colocar({ x: l.x + Math.sin(l.r) * 1.1, z: l.z + Math.cos(l.r) * 1.1, r: l.r }); }
  agenteSob(rc) { let m = null; for (const [id, g] of this.ag) { const c = g.pos.clone(); c.y = 0.9; const d = rc.ray.distanceSqToPoint(c), t = c.distanceTo(this.cam.position); if (d < 0.45 && (!m || t < m.t)) m = { id, t }; } return m; }
  /** O que está sob o mouse: agente primeiro, depois lugar. */
  sob(e) { const rc = this.raio(e), a = this.agenteSob(rc), longe = this.modo !== "visao", l = this.decorando ? null : mirar(this.lugares, rc, a ? a.t : longe ? 26 : 1e9, longe); return { a, l: a ? null : l, rc }; }
  chao(rc) { const p = rc.ray.intersectPlane(new T.Plane(new T.Vector3(0, 1, 0), 0), new T.Vector3()); return p && Math.hypot(p.x, p.z) < raioCosta(this.planta.costa, p.x, p.z) - 2 ? p : null; }
  /** Realce: na vista de cima segue o mouse; andando, mostra o que a tecla E alcança. */
  realcar(dt) {
    const visao = this.modo === "visao"; if (this.mouse && (this.tMouse = (this.tMouse || 0) - dt) < 0 && !this.arrasto && !this.segura) { this.tMouse = 0.07; const { a, l } = this.sob(this.mouse); this.sobAgente = a?.id || null; this.sobLugar = l; this.cv.style.cursor = a || l ? "pointer" : ""; }
    if (!this.mouse) this.sobLugar = this.sobAgente = null; this.alcance = visao || this.sentado ? null : aoAlcance(this.lugares, this.eu.pos); const l = this.sobLugar || this.alcance; this.aro.passo(l, dt); const ch = `${l?.id}|${this.alcance?.id}|${!!this.sentado}`; if (ch !== this.chDica) { this.chDica = ch; this.op.dica?.(l, !!l && l === this.alcance, !!this.sentado); }
  }
  entrada() {
    let b = null; const cv = this.cv;
    this.liga(cv, "pointerdown", (e) => { this.abertura = null; this.segura = true; cv.focus({ preventScroll: true }); cv.setPointerCapture(e.pointerId); if (this.decorando && this.modo === "visao" && e.button === 0 && !e.shiftKey && this.pegarMovel(e)) return; b = { x: e.clientX, y: e.clientY, bt: e.button, mov: 0, shift: e.shiftKey }; });
    this.liga(cv, "pointerleave", () => { this.mouse = null; }); this.liga(cv, "pointermove", (e) => { this.mouse = { clientX: e.clientX, clientY: e.clientY }; if (this.arrasto) { this.arrastarMovel(e); return; } if (!b) return; const dx = e.clientX - b.x, dy = e.clientY - b.y; b.x = e.clientX; b.y = e.clientY; b.mov += Math.abs(dx) + Math.abs(dy);
      if (this.modo !== "visao") { this.olhoGiro -= dx * 0.005; this.olhoIncl = clamp(this.olhoIncl - dy * 0.004, -1.1, 0.7); return; }
      if (b.bt === 2 || b.shift) { this.alvoGiro -= dx * 0.006; this.alvoIncl = clamp(this.alvoIncl + dy * 0.005, 0.16, 1.45); }
      else if (b.mov > 5) { this.seguindo = this.voo = null; const k = this.dist * 0.00125, s = Math.sin(this.giro), c = Math.cos(this.giro); this.alvoFoco.x += (-dx * c - dy * s) * k; this.alvoFoco.z += (dx * s - dy * c) * k; const L = this.planta?.limites; if (L) { this.alvoFoco.x = clamp(this.alvoFoco.x, L.x0, L.x1); this.alvoFoco.z = clamp(this.alvoFoco.z, L.z0, L.z1); } } });
    const fim = (e) => { this.segura = false; if (this.arrasto) { this.soltarMovel(); return; } if (b && b.mov < 6 && b.bt === 0 && e.type === "pointerup") this.clique(e); b = null; }; this.liga(cv, "pointerup", fim); this.liga(cv, "pointercancel", fim); this.liga(cv, "contextmenu", (e) => e.preventDefault());
    this.liga(cv, "dblclick", (e) => { if (this.modo !== "visao" || this.decorando) return; const { a, l, rc } = this.sob(e); if (a || (l && !l.predio)) return; const p = this.chao(rc); if (p && !bloqueio(this.planta.grade, p.x, p.z)) { this.eu.colocar({ x: p.x, z: p.z, r: this.giro + Math.PI }); this.olhoGiro = this.giro + Math.PI; this.setModo("terceira"); } });
    this.liga(cv, "wheel", (e) => { e.preventDefault(); this.abertura = null; if (this.modo === "visao") this.alvoDist = clamp(this.alvoDist * Math.exp(e.deltaY * 0.001), 4, 230); else if (e.deltaY > 0 && this.modo === "primeira") this.setModo("terceira"); else this.recuo = clamp((this.recuo || 4) * Math.exp(e.deltaY * 0.001), 1.8, 7); }, { passive: false });
    const dig = (e) => /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || document.querySelector("dialog[open]");
    this.liga(window, "keydown", (e) => { if (this.parada || dig(e) || e.ctrlKey || e.altKey || e.metaKey) return; const c = e.code; if (/^(Key[WASDQE]|Arrow|Shift)/.test(c)) { this.abertura = null; this.teclas.add(c); if (c.startsWith("Arrow")) e.preventDefault(); } if (this.modo !== "visao" && !e.repeat && !(e.target.tagName === "BUTTON" && c === "Space")) { if (c === "KeyE") { if (this.sentado) this.levantar(); else if (this.alcance) this.usar(this.alcance); } if (c === "Space" && !this.sentado) { e.preventDefault(); if (!this.altura) this.sobe = 4.6; } if (c === "KeyG") this.eu.falando = 1.8; if (c === "KeyH") this.eu.festa = 2.4; } if (c === "KeyN") this.mostrar = true; this.op.tecla?.(e); });
    this.liga(window, "keyup", (e) => { if (e.code === "KeyN") this.mostrar = false; this.teclas.delete(e.code); this.op.teclaSolta?.(e); }); this.liga(window, "blur", () => { this.teclas.clear(); this.mostrar = false; });
  }
  clique(e) {
    if (this.decorando && this.modo === "visao") { this.marcar(null); this.op.movel?.(null); return; }
    const { a, l, rc } = this.sob(e); if (a) { this.op.escolher?.(a.id); return; } if (l) { this.usar(l); return; } if (this.modo === "visao") return;
    // Andando: clicar no chão leva você até lá.
    const p = this.chao(rc), c = p && !bloqueio(this.planta.grade, p.x, p.z) && caminho(this.planta.grade, this.eu.pos, p); if (c && c.length > 1) { this.levantar(); this.eu.andar(c, { x: p.x, z: p.z, r: Math.atan2(p.x - c.at(-2).x, p.z - c.at(-2).z) }); this.eu.vel = 4.4; }
  }

  /** Agentes ao alcance da voz, do mais perto para o mais longe, sem atravessar parede. */
  perto(raio = 4.2, max = 3) { if (this.modo === "visao" || !this.eu) return []; return [...this.ag].map(([id, g]) => ({ id, d: Math.hypot(g.pos.x - this.eu.pos.x, g.pos.z - this.eu.pos.z), g })).filter((x) => x.d < raio && !muro(this.planta.grade, this.eu.pos.x, this.eu.pos.z, x.g.pos.x, x.g.pos.z)).sort((a, b) => a.d - b.d).slice(0, max).map((x) => x.id); }

  luz(dt) {
    const d = new Date(), real = this.hora ?? d.getHours() + d.getMinutes() / 60, hr = HORAS[this.ambiente.hora] ?? real, visao = this.modo === "visao", neve = this.ambiente.clima === "neve", nevoa = this.ambiente.clima === "nevoa";
    const quer = clamp(Math.sin(((hr - 5.6) / 13.2) * Math.PI) * 1.9, 0, 1), ocaso = Math.exp(-(((hr - 18.3) / 1.1) ** 2)) + Math.exp(-(((hr - 6.3) / 1.1) ** 2)), vai = this.dia === undefined ? 1 : Math.min(1, dt * 1.6); this.dia = mix(this.dia ?? quer, quer, vai); this.ocaso = mix(this.ocaso ?? ocaso, ocaso, vai); this.bruma = mix(this.bruma ?? 0, nevoa ? 1 : neve ? 0.45 : 0, Math.min(1, dt)); const dia = this.dia, n = (this.escuro = 1 - dia), oc = this.ocaso, C = (this.cores ||= [0, 1, 2, 3, 4].map(() => new T.Color())), cor = (i, a, b) => C[i].set(a).lerp(C[4].set(b), dia);
    // De dia o sol cruza o céu; à noite a lua fica baixa, do outro lado da ilha, e desenha sombras compridas.
    const ang = clamp((hr - 6) / 12.5, 0.07, 0.93) * Math.PI, dir = (this.dirLuz ||= new T.Vector3(-0.42, 0.46, 0.78)), alvo = (this.dirAlvo ||= new T.Vector3()); if (quer > 0.03) alvo.set(-Math.cos(ang) * 0.8 - 0.35, 0.62, 0.72); else alvo.set(-0.62, 0.58, 0.66); alvo.normalize(); if (dir.distanceToSquared(alvo) > 1e-6) { dir.lerp(alvo, vai).normalize(); this.r.shadowMap.needsUpdate = true; }
    const s = this.sol, c = visao ? this.foco : this.eu?.pos || this.foco, m = visao ? clamp(this.dist * 0.66, 14, 96) : 34, g = m / 24, bx = Math.round(c.x / g) * g, bz = Math.round(c.z / g) * g; s.target.position.set(bx, 0, bz); s.position.set(bx, 0, bz).addScaledVector(dir, 170); const sc = s.shadow.camera; if (Math.abs(sc.right - m) > 1.5) { sc.left = sc.bottom = -m; sc.right = sc.top = m; sc.near = 1; sc.far = 360; sc.updateProjectionMatrix(); this.r.shadowMap.needsUpdate = true; }
    s.intensity = mix(1.55, 3.1, dia) * (1 - this.bruma * 0.5) * (visao ? 1 - (this.dentro || 0) * 0.22 : 1); s.color.copy(cor(0, "#A9C0D6", "#FFE3B0")).lerp(C[4].set("#FF9A55"), oc * 0.6 * Math.min(1, dia * 2 + 0.2));
    const dentro = !visao && this.predioAtual ? 1 : visao ? 1 - (this.telha ?? 1) : 0; this.dentro = mix(this.dentro || 0, dentro, 0.08); const longe = visao ? suave(this.dist, 60, 150) : 0; this.hemi.intensity = mix(1.75, 1.75, dia) + this.dentro * (visao ? mix(0.7, 0.05, dia) : 0.3) + this.bruma * 0.35; this.hemi.color.copy(cor(1, "#7F96AB", "#D3DDE0")).lerp(C[4].set("#F3E3C6"), this.dentro * mix(0.6, 0.3, dia)); this.hemi.groundColor.copy(cor(2, "#46524C", "#A29D84")).lerp(C[4].set("#8A6A48"), this.dentro * 0.6);
    const u = this.ceu.u; u.uN.value = n; u.uOcaso.value = oc * (0.35 + 0.65 * Math.min(1, dia * 3)); u.uLuz.value.copy(dir); u.uAlto.value.set("#1B2A3A").lerp(C[4].set("#7FA9C4"), dia); u.uBaixo.value.set("#4A6272").lerp(C[4].set("#D5DEDC"), dia).lerp(C[4].set("#2B3B55"), this.bruma * n * 0.7).lerp(C[4].set("#C4CCD2"), this.bruma * dia * 0.7);
    const f = this.cena.fog; f.color.copy(u.uBaixo.value).lerp(C[4].set("#E79A66"), oc * 0.28 * Math.min(1, dia * 3)); const base = visao ? this.dist : 0; f.near = base + mix(visao ? 90 : 55, visao ? 5 : 8, this.bruma); f.far = base + mix(visao ? 520 : 430, visao ? 190 : 95, this.bruma);
    const v = this.mat.vidro; v.emissive.set("#F2B65A"); v.emissiveIntensity = n * 0.85; v.opacity = 0.24 + n * 0.3; const p = this.partes.pocas; p.visible = n > 0.03; p.material.opacity = n * 0.28;
  }
  quadro(dt) {
    if (!this.planta || document.hidden) return; this.tempo.value += dt;
    if (this.modo === "visao") {
      const t = this.teclas, a = (t.has("KeyD") || t.has("ArrowRight") ? 1 : 0) - (t.has("KeyA") || t.has("ArrowLeft") ? 1 : 0), f = (t.has("KeyS") || t.has("ArrowDown") ? 1 : 0) - (t.has("KeyW") || t.has("ArrowUp") ? 1 : 0), v = this.dist * dt * 0.8; if (a || f) { this.seguindo = null; this.alvoFoco.x += (a * Math.cos(this.giro) + f * Math.sin(this.giro)) * v; this.alvoFoco.z += (-a * Math.sin(this.giro) + f * Math.cos(this.giro)) * v; } this.alvoGiro += ((t.has("KeyQ") ? 1 : 0) - (t.has("KeyE") ? 1 : 0)) * dt * 1.4;
      if (this.abertura != null) { this.abertura += dt / 5.5; const k = suave(this.abertura, 0, 1); this.dist = this.alvoDist = mix(330, GERAL, k); this.giro = this.alvoGiro = GIRO + (1 - k) * 1.15; this.incl = this.alvoIncl = mix(0.1, INCL, k); if (this.abertura >= 1) this.abertura = null; }
      if (this.voo) this.alvoFoco.copy(this.voo.position);
      const g = this.seguindo && this.ag.get(this.seguindo); if (g) this.alvoFoco.set(g.pos.x, 0.8, g.pos.z);
      const k = 1 - Math.exp(-dt * 6); this.foco.lerp(this.alvoFoco, k); this.dist += (this.alvoDist - this.dist) * k; this.giro += (this.alvoGiro - this.giro) * k; this.incl += (this.alvoIncl - this.incl) * k;
      const c = Math.cos(this.incl) * this.dist; this.cam.position.set(this.foco.x + Math.sin(this.giro) * c, this.foco.y + Math.sin(this.incl) * this.dist, this.foco.z + Math.cos(this.giro) * c); const mira = this.foco.clone(); mira.y += Math.max(0, this.dist - 60) * 0.2 * clamp(1.2 - this.incl, 0, 1); this.cam.lookAt(mira); const pt = Math.max(0.3, this.dist * 0.12); if (Math.abs(this.cam.near - pt) > pt * 0.1) { this.cam.near = pt; this.cam.updateProjectionMatrix(); }
    } else this.passear(dt);
    this.telhar(); this.partes.ilha.transparencia(this.modo === "visao" ? (this.dist > 98 ? 1 : 0) : 1, dt); this.partes.ilha.passo(dt, this.escuro || 0);
    this.atencao(); this.enquadrar(dt); this.luz(dt); this.realcar(dt); this.agentes(dt);
    const n = this.escuro; this.agitar(); this.fogo.passo(dt, n, (this.telha ?? 1) > 0.6); this.vida.passo(dt, this.ambiente.clima === "neve"); this.ceu.passo(this.cam);
    this.serp.x = this.vida.cabeca.position.x; this.serp.y = this.vida.cabeca.position.y; this.serp.z = this.vida.cabeca.position.z; for (const a of this.aves) { a.x = a.c.position.x; a.y = a.c.position.y; a.z = a.c.position.z; }
    this.quadros = (this.quadros || 0) + 1; if (this.quadros % (this.mexeu ? this.imagem.v.cada : 45) === 0) this.r.shadowMap.needsUpdate = true; this.imagem.cronometrar(() => this.imagem.desenhar()); this.etiquetas();
  }
  /** Quem está longe da câmera se atualiza menos vezes: ninguém nota, e sobra computador. */
  agentes(dt) {
    this.mexeu = !!(this.eu.pontos || this.eu.pose === "anda" || this.altura || this.arrasto); for (const g of this.ag.values()) { g.espera = (g.espera || 0) + dt; if (g.pontos) this.mexeu = true; const d = this.cam.position.distanceToSquared(g.pos); if (g.espera < (d > 6400 ? 0.1 : d > 1600 ? 0.05 : 0)) continue; g.passo(Math.min(0.2, g.espera)); g.espera = 0; }
    // Telhado posto, vista de cima: quem está dentro de um salão não aparece mesmo.
    const tampa = !this.partes.dentro.visible; for (const g of this.ag.values()) g.raiz.visible = !(tampa && this.planta.predios.some((p) => g.pos.x > p.x0 && g.pos.x < p.x1 && g.pos.z > p.z0 && g.pos.z < p.z1));
  }
  /** Câmera ou pessoa em movimento: quadros cheios por meio segundo. Parado: metade. */
  agitar() { const p = this.cam.position, a = (this.camAntes ||= new T.Vector3()), q = (this.quatAntes ||= new T.Quaternion()); if (a.distanceToSquared(p) > 1e-5 || Math.abs(q.dot(this.cam.quaternion)) < 0.9999999 || this.teclas.size || this.segura || this.modo !== "visao") this.agitada = 500; a.copy(p); q.copy(this.cam.quaternion); }
  /** Quem está livre (ou respondendo a você) para e olha quando você chega perto. Quem trabalha segue o caminho. */
  atencao() {
    const andando = this.modo !== "visao", e = this.eu?.pos;
    for (const [id, g] of this.ag) {
      const d = andando ? Math.hypot(g.pos.x - e.x, g.pos.z - e.z) : 99, comigo = this.op.comigo?.(id), quer = comigo || ["livre", "concluiu", "comprando"].includes(g.estado);
      const vem = quer && d < (g.parado || comigo ? 4.2 : 2.8) && !muro(this.planta.grade, e.x, e.z, g.pos.x, g.pos.z);
      g.comigo = vem; g.parado = vem && g.pontos ? e : null; if (vem && !g.pontos && g.pose === "pe") g.olhar = e; else if (g.olhar === e) g.olhar = null;
    }
  }
  passear(dt) {
    const t = this.teclas, e = this.eu, f = (t.has("KeyW") || t.has("ArrowUp") ? 1 : 0) - (t.has("KeyS") || t.has("ArrowDown") ? 1 : 0), l = (t.has("KeyD") ? 1 : 0) - (t.has("KeyA") ? 1 : 0); this.olhoGiro += ((t.has("ArrowLeft") || t.has("KeyQ") ? 1 : 0) - (t.has("ArrowRight") ? 1 : 0)) * dt * 2.2;
    const G = this.olhoGiro, gr = this.planta.grade;
    if ((f || l) && this.sentado) this.levantar(); if (f || l) { e.pontos = null; const n = Math.hypot(f, l), v = (t.has("ShiftLeft") || t.has("ShiftRight") ? 7 : 3.6) * dt, dx = ((Math.sin(G) * f - Math.cos(G) * l) / n) * v, dz = ((Math.cos(G) * f + Math.sin(G) * l) / n) * v; const pode = (x, z) => !bloqueio(gr, x, z) || bloqueio(gr, e.pos.x, e.pos.z); if (pode(e.pos.x + dx, e.pos.z)) e.pos.x += dx; if (pode(e.pos.x, e.pos.z + dz)) e.pos.z += dz; e.virar(Math.atan2(dx, dz), dt * 12); e.pose = "anda"; e.vel = v / dt; e.destino = null; } else if (e.pose === "anda" && !e.pontos) { e.pose = "pe"; e.destino = { r: e.raiz.rotation.y }; }
    e.passo(dt); if (this.sobe || this.altura) { this.altura = Math.max(0, (this.altura || 0) + this.sobe * dt); this.sobe = this.altura ? this.sobe - 13 * dt : 0; } e.pos.y = this.altura || 0;
    const p = this.planta.predios.find((q) => e.pos.x > q.x0 - 0.4 && e.pos.x < q.x1 + 0.4 && e.pos.z > q.z0 - 0.4 && e.pos.z < q.z1 + 0.4), sala = p?.salas.filter((s) => e.pos.x > s.x0 && e.pos.x < s.x1 && e.pos.z > s.z0 && e.pos.z < s.z1).at(-1); this.predioAtual = p?.id;
    const onde = p ? (sala ? `${p.nome}, ${sala.nome}` : p.nome) : Math.hypot(e.pos.x, e.pos.z) < 14 ? "Praça" : "Ilha"; if (onde !== this.onde) { this.onde = onde; this.op.onde?.(onde); }
    const dir = new T.Vector3(Math.sin(G) * Math.cos(this.olhoIncl), Math.sin(this.olhoIncl), Math.cos(G) * Math.cos(this.olhoIncl)), olho = new T.Vector3(e.pos.x, (this.sentado ? 1.25 : 1.62) + (this.altura || 0) * 0.8, e.pos.z);
    if (this.modo === "primeira") { this.cam.position.copy(olho); this.cam.lookAt(olho.clone().add(dir)); return; }
    let r = this.recuo || 4; const ombro = olho.clone().add(new T.Vector3(-Math.cos(G) * 0.8, 0.15, Math.sin(G) * 0.8)); for (let k = 0.4; k <= r; k += 0.15) if (bloqueio(gr, ombro.x - dir.x * k, ombro.z - dir.z * k) === 2) { r = Math.max(0.5, k - 0.45); break; } this.eu.raiz.visible = r > 1.1;
    const q = ombro.clone().addScaledVector(dir, -r); q.y = clamp(q.y, 0.4, p ? 2.75 : 9); this.recuoReal = this.recuoReal === undefined ? r : this.recuoReal + (r - this.recuoReal) * Math.min(1, dt * 12); this.cam.position.lerp(q, 1 - Math.exp(-dt * 16)); this.cam.lookAt(ombro.addScaledVector(dir, 6));
  }
  /** Placas dos salões e projetos: quem está mais perto fica no lugar; as que bateriam sobem um pouco ou somem. */
  placas3d(visao) {
    const l = [...this.chips.map((c) => ({ c, lim: visao && (this.mostrar || this.sobLugar?.id === `predio:${c.p.id}`) ? 600 : 0, id: `predio:${c.p.id}` })), ...this.placasReino.map((c) => ({ c, lim: visao && (this.mostrar || c.vivo || this.sobLugar?.id === `reino:${c.r.id}`) ? 600 : 0, id: `reino:${c.r.id}` }))], v = new T.Vector3(), postas = []; if (!this.medidas) { this.medidas = true; for (const { c } of l) { c.el.hidden = false; c.w = c.el.offsetWidth; c.a = c.el.offsetHeight; } }
    for (const q of l) { const { c } = q; v.copy(c.v); q.d = v.distanceTo(this.cam.position); v.project(this.cam); q.x = ((v.x + 1) / 2) * this.w; q.y = ((1 - v.y) / 2) * this.h; q.ok = q.lim && v.z < 1 && q.x > c.w / 2 + 4 && q.x < this.w - c.w / 2 - 4 && q.y > 6 + c.a && q.y < this.h - 20 && !this.fotografando; q.quente = this.sobLugar?.id === q.id; }
    for (const q of l.sort((a, b) => b.quente - a.quente || a.d - b.d)) { const { c } = q; if (q.ok) { let livre = false; for (const dy of [0, -c.a * 0.6, c.a * 0.6, -c.a * 1.15]) { const r = [q.x - c.w / 2 - 3, q.y + dy - c.a - 3, q.x + c.w / 2 + 3, q.y + dy + 3]; if (postas.some((p) => r[0] < p[2] && r[2] > p[0] && r[1] < p[3] && r[3] > p[1])) continue; postas.push(r); q.y += dy; livre = true; break; } q.ok = livre; } if (c.el.hidden === !!q.ok) c.el.hidden = !q.ok; if (q.quente !== c.quente) { c.quente = q.quente; c.el.classList.toggle("quente", q.quente); } if (q.ok) c.el.style.transform = `translate(-50%,-100%) translate(${q.x.toFixed(1)}px,${q.y.toFixed(1)}px)`; }
  }
  etiquetas() {
    const v = new T.Vector3(), visao = this.modo === "visao", por = (el, x, y, z, lim, topo) => { v.set(x, y, z); const d = v.distanceTo(this.cam.position); v.project(this.cam); const ok = v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1 && !this.fotografando && d < lim && (!topo || v.y < 1 - 160 / this.h); if (el.hidden === ok) el.hidden = !ok; if (ok) el.style.transform = `translate(-50%,-100%) translate(${(((v.x + 1) / 2) * this.w).toFixed(1)}px,${(((1 - v.y) / 2) * this.h).toFixed(1)}px)`; return ok; };
    this.etq.classList.toggle("longe", visao && this.dist > 110); this.placas3d(visao);
    const gr = this.planta.grade;
    for (const [id, g] of this.ag) { const e = this.estado.get(id); if (!e) continue; const imp = e.estado === "precisa", lim = imp || this.mostrar || id === this.escolhido || id === this.sobAgente ? 500 : visao ? (e.estado === "dormindo" ? 12 : 30) : 10, oculto = !visao && !imp && muro(gr, this.eu.pos.x, this.eu.pos.z, g.pos.x, g.pos.z); const foto = imagemDe("agente", id), ch = `${g.a.nome}|${e.estado}|${e.texto}|${foto}`; if (g.chEt !== ch) { g.chEt = ch; g.et.className = `mu-nome ${e.estado}`; g.et.replaceChildren(...(foto ? [h("img", { src: foto, alt: "" })] : []), h("b", g.a.nome), h("span", imp ? "precisa de você" : e.texto)); } por(g.et, g.pos.x, g.topo() + 0.2, g.pos.z, g.balao || oculto ? 0 : lim); if (g.balao) por(g.balao, g.pos.x, g.topo() + 0.15, g.pos.z, 60); }
    if (this.eu.balao) por(this.eu.balao, this.eu.pos.x, 2, this.eu.pos.z, this.modo === "primeira" ? 0 : 60);
  }
  fechar() { this.vivo = false; cancelAnimationFrame(this.raf); this.ro.disconnect(); this.disp.forEach((f) => f()); this.limpar(this.cena); this.r.dispose(); this.r.forceContextLoss(); this.cv.remove(); this.etq.remove(); }
}
