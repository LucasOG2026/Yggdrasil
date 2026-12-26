// Planta do mundo. Transforma a lista de prédios e agentes em paredes, móveis, lugares e grade de caminhada.
// Medidas em metros. Cada prédio é desenhado com a porta para o sul (+z) e depois girado para a sua posição.
export const CEL = 0.5;
const PASSO_MESA = 3.05;

/** Desenha dentro de um prédio, em coordenadas locais, e grava em coordenadas do mundo. */
class Lote {
  constructor(planta, predio, x, z, giro, larg, prof) {
    Object.assign(this, { planta, predio, x, z, giro, larg, prof });
    this.c = Math.round(Math.cos(giro)); this.s = Math.round(Math.sin(giro));
    const [a, b] = [this.p(-larg / 2, -prof / 2), this.p(larg / 2, prof / 2)];
    this.reg = { ...predio, x0: Math.min(a[0], b[0]), x1: Math.max(a[0], b[0]), z0: Math.min(a[1], b[1]), z1: Math.max(a[1], b[1]), porta: this.p(0, prof / 2 + 1.6), salas: [] };
    planta.predios.push(this.reg);
  }
  p(x, z) { return [this.x + x * this.c + z * this.s, this.z - x * this.s + z * this.c]; }
  ret(x0, z0, x1, z1) { const a = this.p(x0, z0), b = this.p(x1, z1); return { x0: Math.min(a[0], b[0]), z0: Math.min(a[1], b[1]), x1: Math.max(a[0], b[0]), z1: Math.max(a[1], b[1]) }; }
  piso(x0, z0, x1, z1, tipo, cor) { this.planta.pisos.push({ ...this.ret(x0, z0, x1, z1), tipo, cor, nivel: tipo === "carpete" ? 2 : this.base ? 1 : 0 }); this.base = true; }
  sala(nome, x0, z0, x1, z1) { this.reg.salas.push({ nome, ...this.ret(x0, z0, x1, z1) }); }
  /** Parede reta com vãos de porta: vaos = [[centro, largura], ...] medidos no eixo da parede. */
  parede(x0, z0, x1, z1, { vaos = [], tipo = "cheia", cor } = {}) {
    const horiz = Math.abs(x1 - x0) > Math.abs(z1 - z0);
    let de = horiz ? Math.min(x0, x1) : Math.min(z0, z1);
    const ate = horiz ? Math.max(x0, x1) : Math.max(z0, z1);
    const trecho = (a, b) => { if (b - a > 0.05) this.planta.paredes.push({ ...(horiz ? this.ret(a, z0 - 0.09, b, z0 + 0.09) : this.ret(x0 - 0.09, a, x0 + 0.09, b)), tipo, cor: cor || this.predio.cor, predio: this.predio.id }); };
    for (const [c, l] of [...vaos].sort((a, b) => a[0] - b[0])) { trecho(de, c - l / 2); de = c + l / 2; }
    trecho(de, ate);
  }
  /** Móvel: `solido` = [largura, profundidade] que ninguém atravessa. */
  movel(t, x, z, giro = 0, extra = {}) {
    const [mx, mz] = this.p(x, z);
    this.planta.moveis.push({ t, x: mx, z: mz, r: giro + this.giro, cor: this.predio.cor, ...extra });
    if (extra.solido) this.solido(x, z, giro, extra.solido);
  }
  solido(x, z, giro, [l, p]) {
    const v = Math.abs(Math.round(Math.sin(giro))) === 1 ? [p, l] : [l, p];
    this.planta.solidos.push(this.ret(x - v[0] / 2, z - v[1] / 2, x + v[0] / 2, z + v[1] / 2));
  }
  lugar(x, z, giro = 0, extra = {}) { const [mx, mz] = this.p(x, z); return { x: mx, z: mz, r: giro + this.giro, ...extra }; }
}

function departamento(l, n) {
  const { larg: W, prof: D, planta } = l, a = W / 2, f = D / 2, cor = l.predio.cor;
  const mesas = planta.lugares.mesas[l.predio.id] = [];
  l.piso(-a, -f, a, f, "madeira", "#D8BE9C");
  l.parede(-a, f, a, f, { vaos: [[0, 2.6]], tipo: "janela" });
  l.parede(-a, -f, a, -f, { tipo: "janela" }); l.parede(-a, -f, -a, f, { tipo: "janela" }); l.parede(a, -f, a, f, { tipo: "janela" });
  // recepção
  const zr = f - 5.5;
  l.sala("Recepção", -a, zr, a, f);
  l.movel("recepcao", -4.6, f - 3.4, 0, { solido: [3, 0.9] });
  l.movel("sofa", 6.4, f - 1.1, Math.PI, { solido: [2.2, 0.9] }); l.movel("mesinha", 6.4, f - 2.7, 0, { solido: [1, 0.6] });
  l.movel("planta", -a + 0.8, f - 0.8, 0, { solido: [0.6, 0.6] }); l.movel("planta", a - 0.8, f - 0.8, 0, { solido: [0.6, 0.6] });
  l.movel("quadro", -a + 0.14, f - 2.8, Math.PI / 2, { cor2: cor }); l.movel("bebedouro", a - 0.5, zr + 0.6, 0, { solido: [0.5, 0.5] });
  l.piso(3.9, f - 3.9, 8.9, f - 0.6, "carpete", cor);
  // corredor e salas
  const fileiras = Math.round((D - 5.5) / 7);
  l.piso(-1.5, -f, 1.5, zr, "ladrilho", "#EDE6D8");
  let k = 0;
  for (let r = 0; r < fileiras; r++) for (const lado of [-1, 1]) {
    const z1 = zr - r * 7, z0 = z1 - 7, zc = (z0 + z1) / 2, x0 = lado < 0 ? -a : 1.5, x1 = lado < 0 ? -1.5 : a, xc = (x0 + x1) / 2;
    l.parede(x0, z1, x1, z1, { tipo: "divisoria" });
    l.parede(lado * 1.5, z0, lado * 1.5, z1, { vaos: [[z1 - 1.5, 1.8]], tipo: "vidro" });
    if (r === fileiras - 1 && lado === 1) { salaTema(l, xc, zc, x1 - x0, 7); l.sala(TEMAS[l.predio.tema] || "Sala", x0, z0, x1, z1); continue; }
    l.sala(`Sala ${++k}`, x0, z0, x1, z1);
    l.piso(x0 + 0.4, z0 + 0.4, x1 - 0.4, z1 - 0.4, "carpete", cor);
    for (let i = 0; i < 6; i++) {
      const mx = xc + ((i % 3) - 1) * PASSO_MESA, mz = zc + (i < 3 ? 1.35 : -1.75);
      l.movel("mesa", mx, mz, 0, { solido: [1.7, 0.75], n: mesas.length });
      l.movel("cadeira", mx, mz + 0.85, 0);
      mesas.push(l.lugar(mx, mz + 0.85, Math.PI, { sentado: true, lado: l.lugar(mx + 1.15, mz + 0.7, -Math.PI * 0.6) }));
    }
    l.movel("estante", lado * (a - 0.25), z0 + 1.4, lado < 0 ? Math.PI / 2 : -Math.PI / 2, { solido: [1.6, 0.4] });
    l.movel("planta", lado * (a - 0.6), z1 - 0.6, 0, { solido: [0.5, 0.5] });
    l.movel("luminaria-teto", xc, zc, 0);
  }
  l.movel("planta", 0, -f + 0.7, 0, { solido: [0.6, 0.6] });
  l.movel("quadro", 0, -f + 0.14, 0, { cor2: "#F0E4D0" });
}
const TEMAS = { conselho: "Sala do Conselho", monitoramento: "Central de Monitoramento", biblioteca: "Biblioteca de Skills", estudio: "Estúdio de Gravação", laboratorio: "Laboratório de Testes", atelie: "Ateliê", servidores: "Sala de Servidores" };

function salaTema(l, x, z, w, d) {
  const t = l.predio.tema, m = (tipo, dx, dz, r = 0, e = {}) => l.movel(tipo, x + dx, z + dz, r, e);
  if (t === "servidores") { for (let i = 0; i < 4; i++) for (const k of [-1.9, 0.6]) m("rack", -2.6 + i * 1.9, k, 0, { solido: [0.9, 1.1] }); m("bancada", 0, -3, 0, { solido: [3, 0.6] }); }
  if (t === "conselho") { m("mesa-reuniao", 0, 0, 0, { solido: [4.4, 1.5], larg: 4.4 }); for (let i = 0; i < 4; i++) for (const s of [-1, 1]) m("cadeira", -1.65 + i * 1.1, s * 1.15, s > 0 ? 0 : Math.PI); m("tela", 0, -d / 2 + 0.16, 0, { larg: 3 }); m("globo", 3.8, -2.4, 0, { solido: [0.6, 0.6] }); }
  if (t === "monitoramento") { m("paredao", 0, -d / 2 + 0.2, 0, { larg: 7 }); for (const i of [-1, 1]) { m("bancada", i * 2, -0.4, 0, { solido: [3, 0.6] }); m("cadeira", i * 2, 0.5); } m("cofre", 4, 2.2, -Math.PI / 2, { solido: [1, 1] }); }
  if (t === "biblioteca") { for (let i = 0; i < 4; i++) for (const k of [-1.4, 0.8]) m("estante", -3 + i * 2, k, 0, { solido: [1.6, 0.4], alta: true }); m("poltrona", -3.4, 2.6, Math.PI, { solido: [0.8, 0.8] }); m("luminaria", -2.5, 2.8); }
  if (t === "estudio") { m("fundo", 0, -d / 2 + 0.3, 0, { larg: 4.4 }); m("camera", 0, 0.9, 0, { solido: [0.7, 0.7] }); m("refletor", -2.3, 0, 0.5, { solido: [0.5, 0.5] }); m("refletor", 2.3, 0, -0.5, { solido: [0.5, 0.5] }); m("bancada", 3, 2.7, Math.PI, { solido: [3, 0.6] }); }
  if (t === "laboratorio") { for (const i of [-2.4, 2.2]) for (const k of [-1.6, 0.9]) m("bancada", i, k, 0, { solido: [3, 0.6], frascos: true }); m("tela", 0, -d / 2 + 0.16, 0, { larg: 2.6 }); }
  if (t === "atelie") { for (let i = 0; i < 3; i++) m("cavalete", -2.8 + i * 2.4, -1.4, 0.25 * (i - 1), { solido: [0.8, 0.6], n: i }); m("bancada", 0, 1.4, 0, { solido: [3, 0.6], tintas: true }); m("amostras", 0, -d / 2 + 0.14, 0, { larg: 5 }); }
}

function reunioes(l, salas) {
  const { larg: W, prof: D, planta } = l, a = W / 2, f = D / 2;
  l.piso(-a, -f, a, f, "madeira", "#CDB08B");
  l.parede(-a, f, a, f, { vaos: [[0, 2.6]], tipo: "janela" }); l.parede(-a, -f, a, -f, { tipo: "janela" }); l.parede(-a, -f, -a, f, { tipo: "janela" }); l.parede(a, -f, a, f, { tipo: "janela" });
  l.sala("Espera", -a, f - 4, a, f);
  for (const s of [-1, 1]) { l.movel("sofa", s * 6.5, f - 1.1, Math.PI, { solido: [2.2, 0.9] }); l.movel("planta", s * (a - 0.7), f - 0.8, 0, { solido: [0.6, 0.6] }); }
  l.piso(-1.5, -f, 1.5, f - 4, "ladrilho", "#EDE6D8");
  const h = (D - 4) / Math.ceil(salas / 2);
  planta.lugares.reuniao = [];
  for (let i = 0; i < salas; i++) {
    const lado = i % 2 ? 1 : -1, z1 = f - 4 - Math.floor(i / 2) * h, z0 = z1 - h, xc = lado * (a + 1.5) / 2, zc = (z0 + z1) / 2;
    l.parede(lado * 1.5, z1, lado * a, z1, { tipo: "divisoria" });
    l.parede(lado * 1.5, z0, lado * 1.5, z1, { vaos: [[z1 - 1.5, 1.8]], tipo: "vidro" });
    l.sala(`Reunião ${i + 1}`, ...(lado < 0 ? [-a, z0, -1.5, z1] : [1.5, z0, a, z1]));
    l.piso(xc - 3.8, zc - 2.7, xc + 3.8, zc + 2.7, "carpete", ["#7D6B91", "#6A8E7F", "#B5838D", "#4F7CAC"][i % 4]);
    l.movel("mesa-reuniao", xc, zc, 0, { solido: [4, 1.6], larg: 4 });
    l.movel("tela", lado * (a - 0.16), zc, lado < 0 ? Math.PI / 2 : -Math.PI / 2, { larg: 2.4, reuniao: i });
    const cad = [];
    for (const [dx, dz, r] of [[-1.2, 1.25, 0], [1.2, -1.25, Math.PI], [1.2, 1.25, 0], [-1.2, -1.25, Math.PI], [0, 1.25, 0], [0, -1.25, Math.PI]]) {
      l.movel("cadeira", xc + dx, zc + dz, r); cad.push(l.lugar(xc + dx, zc + dz, r + Math.PI, { sentado: true }));
    }
    planta.lugares.reuniao.push(cad);
    l.movel("luminaria-teto", xc, zc, 0);
  }
}

function cafe(l) {
  const { larg: W, prof: D, planta } = l, a = W / 2, f = D / 2, L = planta.lugares.cafe = [];
  l.piso(-a, -f, a, f, "ladrilho", "#E9D9C0");
  l.parede(-a, f, a, f, { vaos: [[0, 3.2]], tipo: "janela" }); l.parede(-a, -f, a, -f); l.parede(-a, -f, -a, f, { tipo: "janela" }); l.parede(a, -f, a, f, { tipo: "janela" });
  l.sala("Salão", -a, -f, a, f);
  l.movel("balcao-cafe", 0, -f + 2.1, 0, { solido: [7, 0.8] }); l.movel("prateleira", 0, -f + 0.3, 0, { larg: 7 });
  for (const [x, z] of [[-6, 3.4], [6, 3.4], [-6, 0], [6, 0], [-2.7, 1], [2.7, 1]]) {
    l.movel("mesa-redonda", x, z, 0, { solido: [0.8, 0.8] });
    for (const s of [-1, 1]) { l.movel("cadeira", x + s * 0.95, z, s * Math.PI / 2, { madeira: true }); L.push(l.lugar(x + s * 0.95, z, -s * Math.PI / 2, { sentado: true, cafe: true })); }
  }
  for (const x of [-2, 0, 2]) L.push(l.lugar(x, -f + 3.1, Math.PI, { cafe: true }));
  for (const s of [-1, 1]) l.movel("planta", s * (a - 0.7), f - 0.8, 0, { solido: [0.6, 0.6] });
  l.movel("lousa", -a + 0.14, -2.4, Math.PI / 2);
}

function loja(l) {
  const { larg: W, prof: D, planta } = l, a = W / 2, f = D / 2, L = planta.lugares.loja = [];
  l.piso(-a, -f, a, f, "madeira", "#E3CDAE");
  l.parede(-a, f, a, f, { vaos: [[0, 2.8]], tipo: "vidro" }); l.parede(-a, -f, a, -f); l.parede(-a, -f, -a, f); l.parede(a, -f, a, f);
  l.sala("Vitrine", -a, -f, a, f);
  for (const s of [-1, 1]) { l.movel("manequim", s * 3.2, f - 1, 0, { solido: [0.6, 0.6], n: s + 1 }); l.movel("manequim", s * 5, f - 1, 0, { solido: [0.6, 0.6], n: s + 4 }); }
  for (const [x, z] of [[-3.8, 1.6], [3.8, 1.6], [-3.8, -1.4], [3.8, -1.4]]) { l.movel("arara", x, z, 0, { solido: [2.2, 0.5], n: x + z }); L.push(l.lugar(x, z + 1, Math.PI)); }
  l.movel("vitrine", 0, 0, 0, { solido: [1.6, 0.9] }); L.push(l.lugar(0, 1.1, Math.PI));
  l.movel("caixa-loja", 0, -f + 1.9, 0, { solido: [2.6, 0.7] }); L.push(l.lugar(0, -f + 3, Math.PI));
  l.movel("estante-loja", -4.6, -f + 0.3, 0, { solido: [3.4, 0.5] }); l.movel("estante-loja", 4.6, -f + 0.3, 0, { solido: [3.4, 0.5] });
  l.movel("espelho", a - 0.15, 0, -Math.PI / 2);
  l.piso(-1.6, -2, 1.6, 2, "carpete", "#C98B5E");
}

function galeria(l) {
  const { larg: W, prof: D, planta } = l, a = W / 2, f = D / 2;
  l.piso(-a, -f, a, f, "marmore", "#EFEAE0");
  l.parede(-a, f, a, f, { vaos: [[0, 3.4]] }); l.parede(-a, -f, a, -f); l.parede(-a, -f, -a, f, { tipo: "janela" }); l.parede(a, -f, a, f, { tipo: "janela" });
  l.sala("Salão dos feitos", -a, -f, a, f);
  l.movel("placar", 0, -f + 0.2, 0, { larg: 7 });
  l.movel("podio", 0, -f + 2.6, 0, { solido: [3.6, 1.2] });
  for (const s of [-1, 1]) for (const z of [2.6, -0.4]) l.movel("pedestal", s * (a - 1.6), z, 0, { solido: [0.7, 0.7], n: s + z });
  l.piso(-0.9, -f + 3.4, 0.9, f, "carpete", "#A8433A");
  planta.lugares.galeria = [-2.4, -1.2, 0, 1.2, 2.4].map((x, i) => l.lugar(x, 0.4 + (i % 2) * 0.8, Math.PI));
}

const QL = 4.5, QP = 4.6, QC = 2.6, COLS = 6;
export const tamanhoResidencial = (n) => { const alas = Math.max(1, Math.ceil(n / (COLS * 4))); return { larg: COLS * 2 * QL + 3.2, prof: alas * (2 * QP + QC) + 3.4, alas }; };
function residencial(l, agentes) {
  const { larg: W, prof: D, planta } = l, a = W / 2, f = D / 2, { alas } = tamanhoResidencial(agentes.length), zr = f - 3.4;
  l.piso(-a, -f, a, f, "madeira", "#CBAE88");
  l.parede(-a, f, a, f, { vaos: [[0, 3]], tipo: "janela" }); l.parede(-a, -f, a, -f, { tipo: "janela" });
  l.parede(-a, -f, -a, f, { tipo: "janela" }); l.parede(a, -f, a, f, { tipo: "janela" });
  l.sala("Saguão", -a, zr, a, f); l.piso(-1.6, -f, 1.6, f, "carpete", "#8FA3AD");
  for (const s of [-1, 1]) { l.movel("sofa", s * 6, f - 1, Math.PI, { solido: [2.2, 0.9] }); l.movel("planta", s * 2.6, f - 0.8, 0, { solido: [0.6, 0.6] }); }
  planta.lugares.quartos = {};
  const vagas = [];
  for (let w = 0; w < alas; w++) for (const fila of [0, 1]) for (let c = 0; c < COLS * 2; c++) vagas.push([w, fila, c]);
  vagas.forEach(([w, fila, c], i) => {
    const topo = zr - w * (2 * QP + QC), z1 = fila ? topo - QP - QC : topo, z0 = z1 - QP;
    const x0 = c < COLS ? -a + c * QL : 1.6 + (c - COLS) * QL, x1 = x0 + QL, xc = (x0 + x1) / 2, zc = (z0 + z1) / 2, porta = fila ? z1 : z0, dir = fila ? -1 : 1;
    if (c === 0 && !fila) l.piso(-a, topo - QP - QC, a, topo - QP, "ladrilho", "#E8DFCF");
    l.parede(x0, porta, x1, porta, { vaos: [[xc + 1.2, 1.4]], tipo: "divisoria" });
    l.parede(x0, z0, x0, z1, { tipo: "divisoria" });
    if (c === COLS - 1 || c === COLS * 2 - 1) l.parede(x1, z0, x1, z1, { tipo: "divisoria" });
    if (!fila) l.parede(x0, z1, x1, z1, { tipo: "divisoria" });
    const ag = agentes[i];
    if (!ag) return;
    const o = fila ? Math.PI : 0; // fundo do quarto fica do lado oposto à porta
    const pt = (dx, dz) => [xc + dx, zc + dir * dz];
    // Cabeceira e tela do notebook ficam para a parede do fundo: por isso cama e mesa giram meia volta.
    const q = { id: ag.id, ...l.ret(x0, z0, x1, z1), itens: {}, base: l.lugar(xc, zc, o) };
    const por = (nome, dx, dz, r, solido) => { const [x, z] = pt(dx, dz); q.itens[nome] = l.lugar(x, z, r + o); if (solido && ag.id !== "voce") l.solido(x, z, r + o, solido); };
    por("cama", -1.45, 1.05, Math.PI, [1.3, 2.1]); por("mesa", 1.35, 1.75, Math.PI, [1.4, 0.7]); por("cadeira", 1.35, 0.95, Math.PI); por("luz", -0.35, 1.9, 0);
    por("quadro", 0.1, 2.2, Math.PI); por("tapete", 0.35, -0.2, 0); por("planta", -1.9, -1.8, 0, [0.5, 0.5]); por("estante", -1.98, -0.75, dir * Math.PI / 2, [1.4, 0.4]); por("pessoal", 1.8, 0.0, -dir * Math.PI / 2, [0.6, 0.6]);
    const [cx, cz] = pt(-1.45, 1.05);
    q.dormir = l.lugar(cx, cz, o + Math.PI, { deitado: true }); const [px, pz] = pt(0.35, -0.2); q.pe = l.lugar(px, pz, o + Math.PI); q.sentar = l.lugar(...pt(1.35, 0.95), o, { sentado: true });
    l.sala(ag.id === "voce" ? "Seu quarto" : `Quarto de ${ag.nome}`, x0, z0, x1, z1);
    planta.lugares.quartos[ag.id] = q;
  });
}

export function planejar(dados) {
  const planta = { predios: [], pisos: [], paredes: [], moveis: [], solidos: [], lugares: { mesas: {}, praca: [] } };
  const quantos = (id) => dados.agentes.filter((a) => a.depto === id).length;
  const prof = (id) => 5.5 + 7 * Math.max(2, Math.ceil((quantos(id) + 1) / 12 + 0.5));
  const LARG = 22, PASSO = 26, frente = 17, SUL = 20.5;
  const deps = [...dados.departamentos], ordem = ["operacoes", "engenharia", "direcao", "design", "qualidade", "seguranca", "conteudo"];
  deps.sort((a, b) => (ordem.indexOf(a.id) + 99) % 99 - (ordem.indexOf(b.id) + 99) % 99);
  const comum = Object.fromEntries(dados.comuns.map((c) => [c.id, c]));
  // Quatro salões ao norte da árvore, dois ao sul (ao lado das moradias) e os demais numa segunda fileira ao norte.
  const fila = [...deps, comum.reunioes], fundo = (p) => (p.id === "reunioes" ? 4 + 7 * Math.ceil(dados.salas / 2) : prof(p.id));
  const moradores = [{ id: "voce", nome: "Você" }, ...[...dados.agentes].sort((a, b) => a.numero - b.numero)], res = tamanhoResidencial(moradores.length);
  const NORTE = 4, borda = (NORTE * PASSO) / 2 - 2, zTras = frente + Math.max(...fila.slice(0, NORTE).map(fundo)) + 6, tras = fila.length - NORTE - 2, xSul = res.larg / 2 + 3.4 + LARG / 2;
  fila.forEach((p, i) => {
    const d = fundo(p), sul = i >= NORTE && i < NORTE + 2, atras = i >= NORTE + 2;
    const x = sul ? (i === NORTE ? -xSul : xSul) : atras ? (i - NORTE - 2 - (tras - 1) / 2) * PASSO : (i - (NORTE - 1) / 2) * PASSO, z0 = atras ? zTras : sul ? SUL : frente;
    const l = new Lote(planta, p, x, sul ? z0 + d / 2 : -z0 - d / 2, sul ? Math.PI : 0, LARG, d);
    if (p.id === "reunioes") reunioes(l, dados.salas); else departamento(l, quantos(p.id));
  });
  cafe(new Lote(planta, comum.cafe, -borda + 7, 0, Math.PI / 2, 17, 13));
  loja(new Lote(planta, comum.loja, borda - 7, -8.2, -Math.PI / 2, 14.5, 13));
  galeria(new Lote(planta, comum.galeria, borda - 7, 8.2, -Math.PI / 2, 14.5, 13));
  // A pessoa mora no primeiro quarto; os agentes vêm em seguida.
  residencial(new Lote(planta, comum.residencial, 0, SUL + res.prof / 2, Math.PI, res.larg, res.prof), moradores);

  // a ilha: costa em volta de tudo, com a árvore no centro
  planta.costa = costa(planta.predios); const R = Math.max(...planta.costa);
  planta.limites = { x0: -R, x1: R, z0: -R, z1: R };
  planta.reinos = reinos(dados.agentes, planta.costa);
  const rua = (x0, z0, x1, z1) => planta.pisos.push({ x0, z0, x1, z1, tipo: "pedra", cor: "#C9C2B4", rua: true });
  rua(-borda - 2, -frente, borda + 2, -13.2); rua(-xSul - 9, 15.8, xSul + 9, SUL); rua(-3, -frente, 3, SUL); rua(-borda + 13.5, -1.8, borda - 13.5, 1.8);
  rua(borda - 17, -13.2, borda - 13.5, 15.8); if (tras > 0) { rua(-1.8, -zTras, 1.8, -frente); rua(-(tras * PASSO) / 2, -zTras, (tras * PASSO) / 2, -zTras + 3.4); }
  const solto = (t, x, z, r, e = {}) => { planta.moveis.push({ t, x, z, r, cor: "#6A8E7F", ...e }); if (e.solido) planta.solidos.push({ x0: x - e.solido[0] / 2, x1: x + e.solido[0] / 2, z0: z - e.solido[1] / 2, z1: z + e.solido[1] / 2 }); };
  // Poço de Urd, onde a árvore bebe: três retângulos cobrem o círculo de raio 5,6.
  for (const [l, p] of [[11.2, 5], [5, 11.2], [8.6, 8.6]]) planta.solidos.push({ x0: -l / 2, x1: l / 2, z0: -p / 2, z1: p / 2 });
  for (let i = 0; i < 8; i++) {
    const g = (i + 0.5) * Math.PI / 4, x = Math.sin(g) * 9.2, z = Math.cos(g) * 9.2;
    solto("banco", x, z, g + Math.PI, { solido: [1.3, 0.9] });
    planta.lugares.praca.push({ x: x + Math.sin(g + Math.PI) * 0.12 + Math.cos(g) * 0.4, z: z + Math.cos(g + Math.PI) * 0.12 - Math.sin(g) * 0.4, r: g + Math.PI, sentado: true });
    planta.lugares.praca.push({ x: Math.sin(g + 0.39) * 6.8, z: Math.cos(g + 0.39) * 6.8, r: g + 0.39 + Math.PI });
  }
  // áreas de tempo livre em volta da praça, e a volta que os caminhantes fazem
  const area = (cx, cz, lx, lz, tipo, cor) => planta.pisos.push({ x0: cx - lx / 2, x1: cx + lx / 2, z0: cz - lz / 2, z1: cz + lz / 2, tipo, cor, rua: true });
  const AX = Math.min(22, borda - 24), P = planta.lugares;
  area(-AX, 7.6, 12, 6.4, "pedra", "#E3D3B4"); P.jogos = [];
  for (const k of [-1, 0, 1]) { const x = -AX + k * 3.9; solto("mesa-jogo", x, 7.6, 0, { solido: [0.8, 0.8], n: k + 1 }); for (const q of [-1, 1]) { solto("cadeira", x + q * 0.95, 7.6, q * Math.PI / 2, { madeira: true }); P.jogos.push({ x: x + q * 0.95, z: 7.6, r: -q * Math.PI / 2, sentado: true, acao: "jogar" }); } }
  for (const q of [-1, 1]) solto("poste", -AX + q * 5.6, 4.9, 0, { solido: [0.3, 0.3] });
  area(-AX, -7.4, 12, 6.4, "pedra", "#CDB896"); P.jardim = [];
  for (const k of [-1, 0, 1]) { const x = -AX + k * 3.9; solto("canteiro", x, -7.4, 0, { solido: [2.4, 1.3], n: k + 1 }); for (const q of [-1, 1]) P.jardim.push({ x: x + q * 0.4, z: -7.4 + q * 1.35, r: q > 0 ? Math.PI : 0, acao: "regar" }); }
  area(AX, -7.4, 11, 6.4, "madeira", "#D8BE9C"); P.alongar = [];
  for (let i = 0; i < 6; i++) { const x = AX - 3.4 + (i % 3) * 3.4, z = -8.9 + ((i / 3) | 0) * 3; solto("esteira", x, z, 0, { n: i }); P.alongar.push({ x, z, r: 0, acao: "alongar" }); }
  area(AX, 7.4, 11, 6.4, "pedra", "#D9CFBE"); P.leitura = [];
  for (let i = 0; i < 6; i++) { const q = i < 3 ? -1 : 1, x = AX - 3.4 + (i % 3) * 3.4, z = 7.4 + q * 2; solto("poltrona", x, z, q < 0 ? 0 : Math.PI, { solido: [0.8, 0.8], cor: ["#6A8E7F", "#B5714A", "#4F7CAC"][i % 3] }); P.leitura.push({ x, z: z - q * 0.1, r: q < 0 ? 0 : Math.PI, sentado: true, acao: "ler" }); }
  solto("estante", AX, 7.4, 0, { solido: [1.6, 0.4] }); solto("poste", AX - 5, 7.4, 0, { solido: [0.3, 0.3] });
  P.passeio = []; for (let x = -borda + 10; x < borda - 16; x += 15) P.passeio.push({ x, z: -15, r: Math.PI / 2 });
  P.passeio.push({ x: borda - 15.2, z: -4, r: 0 }, { x: borda - 15.2, z: 8, r: 0 }); for (let x = borda - 18; x > -borda + 8; x -= 15) P.passeio.push({ x, z: 17.6, r: -Math.PI / 2 }); P.passeio.push({ x: -borda + 15, z: 0, r: Math.PI });
  let s = 7; const al = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const livre = (x, z, m) => !planta.predios.some((p) => x > p.x0 - m && x < p.x1 + m && z > p.z0 - m && z < p.z1 + m) && !planta.pisos.some((p) => p.rua && x > p.x0 - 1 && x < p.x1 + 1 && z > p.z0 - 1 && z < p.z1 + 1) && Math.hypot(x, z) > 14 && Math.hypot(x, z) < raioCosta(planta.costa, x, z) - 7;
  const L = planta.limites;
  for (let i = 0; i < 760; i++) { const x = L.x0 + al() * (L.x1 - L.x0), z = L.z0 + al() * (L.z1 - L.z0); if (livre(x, z, 1.7)) solto(["pinheiro", "pinheiro", "arvore", "pinheiro", "arbusto", "pinheiro", "rocha"][i % 7], x, z, al() * 6, { solido: [0.7, 0.7], esc: 0.75 + al() * 0.6, n: i }); }
  // Braseiros nas portas e pedras rúnicas nos cruzamentos.
  for (const p of planta.predios) { const [x, z] = p.porta, lado = Math.abs(x - (p.x0 + p.x1) / 2) > Math.abs(z - (p.z0 + p.z1) / 2); for (const q of [-2.5, 2.5]) solto("braseiro", x + (lado ? -Math.sign(x - (p.x0 + p.x1) / 2) * 0.7 : q), z + (lado ? q : -Math.sign(z - (p.z0 + p.z1) / 2) * 0.7), 0, { solido: [0.6, 0.6] }); }
  for (const [x, z] of [[-12.6, -11.4], [12.6, -11.4], [-12.6, 11.6], [12.6, 11.6]]) solto("runa", x, z, Math.atan2(-x, -z), { solido: [1.2, 0.8], n: Math.abs((x + z * 3) | 0) });
  for (let x = -borda + 16; x <= borda - 20; x += 9) for (const z of [-12.6, 15.2]) if (Math.abs(x) > 4) solto("poste", x, z, 0, { solido: [0.3, 0.3] });
  planta.grade = grade(planta);
  return planta;
}

// ---------------------------------------------------------------- ilha
/** Raio da costa em cada direção: envolve todos os salões com folga e um recorte irregular, sempre o mesmo. */
export const DIR = 180;
function costa(predios) {
  const pts = predios.flatMap((p) => [[p.x0, p.z0], [p.x1, p.z0], [p.x0, p.z1], [p.x1, p.z1]]);
  return Array.from({ length: DIR }, (_, i) => { const a = (i / DIR) * Math.PI * 2, s = Math.sin(a), c = Math.cos(a); return Math.max(30, ...pts.map(([x, z]) => x * s + z * c)) + 12 + Math.sin(a * 3 + 1) * 1.6 + Math.sin(a * 7 + 2) * 1.3 + Math.sin(a * 13) * 0.8; });
}
export function raioCosta(c, x, z) { const t = (((Math.atan2(x, z) / (Math.PI * 2)) % 1) + 1) % 1 * c.length, i = Math.floor(t) % c.length; return c[i] + (c[(i + 1) % c.length] - c[i]) * (t - Math.floor(t)); }
/** Direção da ponte Bifröst: nenhum reino fica na frente dela. */
export const PONTE = Math.PI * 1.25;
/** Cada projeto é um reino flutuante em volta da ilha, ligado à árvore. */
function reinos(agentes, c) {
  const m = new Map(); for (const a of agentes) { const r = m.get(a.espaco.id) || { ...a.espaco, agentes: [] }; r.agentes.push(a.id); m.set(a.espaco.id, r); }
  const l = [...m.values()].sort((a, b) => a.nome.localeCompare(b.nome)), passo = (Math.PI * 2) / (l.length + 1);
  return l.map((r, i) => { const a = PONTE + passo * (i + 1), x = Math.sin(a), z = Math.cos(a), d = raioCosta(c, x, z) + 19; return { ...r, n: i, a, x: x * d, z: z * d, y: 7 + (i % 3) * 2.2 }; });
}

// ---------------------------------------------------------------- caminhada (A* em grade de 0,5 m)
export function grade(pl) {
  const { x0, z0, x1, z1 } = pl.limites, w = Math.ceil((x1 - x0) / CEL), h = Math.ceil((z1 - z0) / CEL), g = new Uint8Array(w * h);
  const marca = (r, folga, v) => {
    for (let j = Math.max(0, Math.floor((r.z0 - folga - z0) / CEL)); j < h && z0 + j * CEL < r.z1 + folga; j++) for (let i = Math.max(0, Math.floor((r.x0 - folga - x0) / CEL)); i < w && x0 + i * CEL < r.x1 + folga; i++) {
      const cx = x0 + (i + 0.5) * CEL, cz = z0 + (j + 0.5) * CEL;
      if (cx > r.x0 - folga && cx < r.x1 + folga && cz > r.z0 - folga && cz < r.z1 + folga) g[j * w + i] = Math.max(g[j * w + i], v);
    }
  };
  for (const s of [...pl.solidos, ...(pl.solidosVoce || [])]) marca(s, 0.12, 1);
  for (const p of pl.paredes) marca(p, 0.2, 2);
  if (pl.costa) for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const x = x0 + (i + 0.5) * CEL, z = z0 + (j + 0.5) * CEL; if (!g[j * w + i] && Math.hypot(x, z) > raioCosta(pl.costa, x, z) - 2.5) g[j * w + i] = 1; }
  return { x0, z0, w, h, g };
}
export const celula = (gr, x, z) => { const i = Math.floor((x - gr.x0) / CEL), j = Math.floor((z - gr.z0) / CEL); return i < 0 || j < 0 || i >= gr.w || j >= gr.h ? -1 : j * gr.w + i; };
export const bloqueio = (gr, x, z) => { const c = celula(gr, x, z); return c < 0 ? 2 : gr.g[c]; };
function livrePerto(gr, x, z) {
  const c = celula(gr, x, z); if (c >= 0 && !gr.g[c]) return c;
  let melhor = -1, md = 1e9;
  for (let r = 1; r < 8 && melhor < 0; r++) for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
    const cx = x + di * CEL, cz = z + dj * CEL, k = celula(gr, cx, cz); if (k < 0 || gr.g[k]) continue;
    // Não atravessa parede para achar a célula livre.
    if (muro(gr, x, z, cx, cz)) continue;
    const d = di * di + dj * dj; if (d < md) { md = d; melhor = k; }
  }
  return melhor;
}
export function muro(gr, x0, z0, x1, z1, nivel = 2) {
  const n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 0.2);
  for (let i = 1; i <= n; i++) if (bloqueio(gr, x0 + ((x1 - x0) * i) / n, z0 + ((z1 - z0) * i) / n) >= nivel) return true;
  return false;
}
export function caminho(gr, de, para) {
  const a = livrePerto(gr, de.x, de.z), b = livrePerto(gr, para.x, para.z);
  if (a < 0 || b < 0) return null;
  const { w, h, g } = gr, N = w * h, custo = new Float32Array(N).fill(Infinity), pai = new Int32Array(N).fill(-1), feito = new Uint8Array(N), bx = b % w, bz = (b / w) | 0;
  const pilha = [], pf = [];
  const poe = (c, f) => { let i = pilha.length; pilha.push(c); pf.push(f); while (i) { const p = (i - 1) >> 1; if (pf[p] <= pf[i]) break; [pf[p], pf[i]] = [pf[i], pf[p]]; [pilha[p], pilha[i]] = [pilha[i], pilha[p]]; i = p; } };
  const tira = () => { const c = pilha[0], uc = pilha.pop(), uf = pf.pop(); if (pilha.length) { pilha[0] = uc; pf[0] = uf; let i = 0; for (;;) { let m = i; const l = 2 * i + 1; if (l < pf.length && pf[l] < pf[m]) m = l; if (l + 1 < pf.length && pf[l + 1] < pf[m]) m = l + 1; if (m === i) break; [pf[m], pf[i]] = [pf[i], pf[m]]; [pilha[m], pilha[i]] = [pilha[i], pilha[m]]; i = m; } } return c; };
  const est = (i, j) => { const dx = Math.abs(i - bx), dz = Math.abs(j - bz); return Math.max(dx, dz) + 0.414 * Math.min(dx, dz); };
  custo[a] = 0; poe(a, est(a % w, (a / w) | 0));
  while (pilha.length) {
    const c = tira(); if (c === b) break; if (feito[c]) continue; feito[c] = 1;
    const i = c % w, j = (c / w) | 0;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      if (!di && !dj) continue; const x = i + di, z = j + dj; if (x < 0 || z < 0 || x >= w || z >= h) continue;
      const k = z * w + x; if (g[k] || feito[k] || (di && dj && (g[j * w + x] || g[z * w + i]))) continue;
      const nc = custo[c] + (di && dj ? 1.414 : 1); if (nc < custo[k]) { custo[k] = nc; pai[k] = c; poe(k, nc + est(x, z)); }
    }
  }
  if (a !== b && pai[b] < 0) return null;
  const cel = []; for (let c = b; c >= 0; c = pai[c]) cel.push({ x: gr.x0 + (c % w + 0.5) * CEL, z: gr.z0 + (((c / w) | 0) + 0.5) * CEL });
  cel.reverse();
  // Puxa a corda: tira os pontos do meio quando dá para ir reto.
  const out = [cel[0]]; let i = 0;
  while (i < cel.length - 1) { let k = Math.min(cel.length - 1, i + 60); while (k > i + 1 && muro(gr, cel[i].x, cel[i].z, cel[k].x, cel[k].z, 1)) k--; out.push(cel[k]); i = k; }
  out.push({ x: para.x, z: para.z });
  return out;
}
