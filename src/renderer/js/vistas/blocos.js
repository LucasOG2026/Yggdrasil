// Vista "blocos": uma ilha feita de cubos, com a Yggdrasil no meio e uma casa por projeto. Contrato em LEIA.md.
// Tudo é desenhado aqui: as texturas são telas de 16 x 16 pixels e o terreno é uma malha só, com apenas as faces que aparecem.
import * as T from "../../vendor/three.module.min.js";
import { aparencia, semMovimento } from "../aparencia.js";
import { mistura } from "../paleta.js";
import { TINTAS, tinta, trama } from "../trama.js";

let imagemDe = () => null;
import("../imagens.js").then((m) => { imagemDe = m.imagemDe; window.dispatchEvent(new Event("yggdrasil-imagens")); }).catch(() => {});

const CHAO = 3, RUA = 7, MURO = 9, VAO = [7, 7, 13, 9]; // altura do piso; faixa de passagem; onde começam as casas; espaço ao lado da árvore (sul e norte; a copa cobre mais o noroeste)
const NOMES = { trabalhando: "Trabalhando", conversando: "Conversando", reuniao: "Em reunião", precisa: "Precisa de você", concluiu: "Terminou", papo: "De papo", comprando: "Na venda", livre: "Livre", dormindo: "Dormindo" };
const soma = (s) => { let x = 2166136261; for (const c of String(s)) x = Math.imul(x ^ c.codePointAt(0), 16777619); return x >>> 0; };
const sorte = (n) => { let s = (n >>> 0) % 2147483646 + 1; return () => (s = (s * 16807) % 2147483647) / 2147483647; };
const acaso = (x, z, k = 0) => { let h = Math.imul(x * 374761393 + z * 668265263 + k * 69069, 1274126177); h ^= h >>> 15; h = Math.imul(h, 2246822519); return ((h ^ (h >>> 13)) >>> 0) / 4294967296; };
/** Ruído suave, para a margem da ilha não sair reta. */
const onda = (x, z) => { const i = Math.floor(x), j = Math.floor(z), u = x - i, v = z - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v); return (acaso(i, j) * (1 - a) + acaso(i + 1, j) * a) * (1 - b) + (acaso(i, j + 1) * (1 - a) + acaso(i + 1, j + 1) * a) * b; };

// ---------------------------------------------------------------- texturas
const AZ = 8, desenhos = []; // o atlas tem 8 x 8 azulejos de 16 pixels
const azulejo = (f) => desenhos.push(f) - 1;
const pontos = (...cores) => (p, r) => { for (let j = 0; j < 16; j++) for (let i = 0; i < 16; i++) p(i, j, cores[Math.floor(r() ** 1.5 * cores.length)]); };
const tabuas = (a, b, risco) => (p, r) => { for (let j = 0; j < 16; j++) for (let i = 0; i < 16; i++) p(i, j, j % 4 === 3 ? risco : r() > 0.72 ? b : a); for (let k = 0; k < 4; k++) { const x = (k * 7 + 3) % 16; for (let j = 0; j < 3; j++) p(x, k * 4 + j, risco); } };
const fibras = (a, b, c) => (p, r) => { for (let i = 0; i < 16; i++) { const t = [a, a, b, c][Math.floor(r() * 4)]; for (let j = 0; j < 16; j++) p(i, j, r() > 0.86 ? b : t); } };
const pedras = (tons, junta) => (p, r) => { for (let j = 0; j < 16; j++) for (let i = 0; i < 16; i++) p(i, j, junta); [[0, 0, 6, 4], [7, 0, 8, 4], [0, 5, 4, 5], [5, 5, 6, 5], [12, 5, 4, 5], [0, 11, 8, 4], [9, 11, 6, 4]].forEach(([x, y, w, h], k) => { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) p(x + i, y + j, r() > 0.85 ? tons[(k + 1) % tons.length] : tons[k % tons.length]); }); };
const pano = (cor) => (p) => { const a = mistura(cor, "#FFFFFF", 0.09), b = mistura(cor, "#000000", 0.12); for (let j = 0; j < 16; j++) for (let i = 0; i < 16; i++) p(i, j, (i + j * 2) % 4 === 0 ? b : (i + j) % 4 === 0 ? a : cor); };
const V = ["#7C9445", "#879F4C", "#718A3E", "#93A955"], A = {
  grama: azulejo(pontos(...V)),
  gramaLado: azulejo((p, r) => { pontos("#7A5B40", "#846547", "#6E5138")(p, r); for (let i = 0; i < 16; i++) { const h = 3 + (i % 5 === 1 ? 2 : i % 3 === 0 ? 1 : 0); for (let j = 0; j < h; j++) p(i, j, V[Math.floor(r() * 3)]); } }),
  terra: azulejo(pontos("#7A5B40", "#846547", "#6E5138", "#94765A")), areia: azulejo(pontos("#DACDA2", "#D2C396", "#E3D8B2")),
  agua: azulejo((p, r) => { pontos("#5E9A98", "#639F9C", "#5A9593")(p, r); for (const [x, y, n] of [[2, 3, 5], [9, 7, 4], [4, 12, 6]]) for (let i = 0; i < n; i++) p(x + i, y, "#86B8B0"); }),
  mar: azulejo((p, r) => { pontos("#2F6F86", "#32738A", "#2C6A81")(p, r); for (const [x, y, n] of [[8, 4, 5], [1, 11, 4]]) for (let i = 0; i < n; i++) p(x + i, y, "#437F95"); }),
  rocha: azulejo(pontos("#7D8580", "#868E88", "#747C77", "#6B736E")), pedra: azulejo(pedras(["#9AA09A", "#8C938D", "#A5ABA3", "#828983"], "#666E69")), laje: azulejo(pedras(["#BDB59D", "#B2A98F", "#C7BFA8"], "#958C74")),
  tabua: azulejo(tabuas("#A9794C", "#B38356", "#7F5835")), piso: azulejo(tabuas("#C19A6B", "#CAA578", "#A27E54")), tora: azulejo(fibras("#5B3F2B", "#4B3322", "#69492F")), toraTopo: azulejo((p) => { for (let j = 0; j < 16; j++) for (let i = 0; i < 16; i++) { const d = Math.max(Math.abs(i - 7.5), Math.abs(j - 7.5)); p(i, j, d > 7 ? "#4B3322" : Math.floor(d) % 3 ? "#B08A5C" : "#8D6A43"); } }),
  casca: azulejo(fibras("#74503A", "#5E3F2C", "#836046")), turfa: azulejo(pontos("#66773D", "#5C6C37", "#718244", "#7F6A45")), turfaLado: azulejo((p, r) => { for (let j = 0; j < 16; j++) for (let i = 0; i < 16; i++) p(i, j, j % 5 === 4 ? "#4A3B2A" : r() > 0.7 ? "#6E5A3E" : ["#62703C", "#7A6242", "#5A6636"][Math.floor(j / 5) % 3]); }),
  folha: azulejo(pontos("#567A35", "#49692D", "#648B3E", "#3D5926")), folhaB: azulejo(pontos("#7A9340", "#6B8437", "#8BA44B", "#566C2C")), pinho: azulejo(pontos("#3F6142", "#365539", "#4A6F4C", "#2C472F")),
  bancada: azulejo((p, r) => { tabuas("#8A5E3C", "#956845", "#5F3F27")(p, r); for (let i = 3; i < 9; i++) p(i, 5, "#C9CFCA"); for (let j = 8; j < 13; j++) p(11, j, "#4A5551"); p(10, 8, "#4A5551"); p(12, 8, "#4A5551"); }), bancadaLado: azulejo((p, r) => { tabuas("#7F5536", "#8A5E3C", "#5F3F27")(p, r); for (let j = 3; j < 16; j++) for (const i of [0, 1, 14, 15]) p(i, j, "#5F3F27"); }),
  lencol: azulejo(pontos("#EDEBE0", "#E4E1D3", "#F4F2EA")), cinza: azulejo(pontos("#5A5C58", "#6A6C67", "#4B4D4A", "#8A8C85")), la: TINTAS.map((c) => azulejo(pano(c))) };
// Blocos: lados, topo e altura (menor que 1 para água, cama e mesa).
const B = [null], bloco = (lado, topo = lado, alt = 1) => B.push({ lado, topo, alt }) - 1;
const b = { grama: bloco(A.gramaLado, A.grama), terra: bloco(A.terra), areia: bloco(A.areia), agua: bloco(A.agua, A.agua, 0.8), mar: bloco(A.mar, A.mar, 0.8), rocha: bloco(A.rocha), pedra: bloco(A.pedra), laje: bloco(A.gramaLado, A.laje), tabua: bloco(A.tabua), piso: bloco(A.terra, A.piso), tora: bloco(A.tora, A.toraTopo), casca: bloco(A.casca), turfa: bloco(A.turfaLado, A.turfa),
  folha: bloco(A.folha), folhaB: bloco(A.folhaB), pinho: bloco(A.pinho), bancada: bloco(A.bancadaLado, A.bancada, 0.85), mesa: bloco(A.bancadaLado, A.tabua, 0.75), banco: bloco(A.tora, A.toraTopo, 0.4), brasa: bloco(A.cinza, A.cinza, 0.2), lencol: bloco(A.tora, A.lencol, 0.45), la: TINTAS.map((_, i) => bloco(A.la[i])), cama: TINTAS.map((_, i) => bloco(A.tora, A.la[i], 0.45)) };
const COPA = new Set(); b.copa = [bloco(A.folha), bloco(A.folhaB)]; b.copa.forEach((x) => COPA.add(x));

const filtro = (c, cor = true) => { const t = new T.CanvasTexture(c); t.magFilter = T.NearestFilter; t.minFilter = T.NearestMipmapLinearFilter; if (cor) t.colorSpace = T.SRGBColorSpace; return t; };
function atlas() {
  const c = document.createElement("canvas"); c.width = c.height = AZ * 16; const k = c.getContext("2d");
  desenhos.forEach((f, n) => { const x = (n % AZ) * 16, y = Math.floor(n / AZ) * 16; f((i, j, cor) => { k.fillStyle = cor; k.fillRect(x + i, y + j, 1, 1); }, sorte(n * 7919 + 13)); });
  return filtro(c);
}

// ---------------------------------------------------------------- terreno
const FACES = [{ n: [1, 0, 0], c: [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]] }, { n: [-1, 0, 0], c: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]] }, { n: [0, 1, 0], c: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]] }, { n: [0, 0, 1], c: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]] }, { n: [0, 0, -1], c: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]] }];
const UV = [[0, 0], [1, 0], [1, 1], [0, 1]], SOMBRA = [0.56, 0.72, 0.86, 1];

class Grade {
  constructor(x0, z0, w, d, h = 26) { Object.assign(this, { x0, z0, w, d, h }); this.v = new Uint8Array(w * d * h); }
  i(x, y, z) { x -= this.x0; z -= this.z0; return x < 0 || z < 0 || y < 0 || x >= this.w || z >= this.d || y >= this.h ? -1 : x + this.w * (z + this.d * y); }
  ler(x, y, z) { const i = this.i(x, y, z); return i < 0 ? 0 : this.v[i]; }
  por(x, y, z, t) { const i = this.i(x, y, z); if (i >= 0) this.v[i] = t; }
  /** Malha só com as faces visíveis e os cantos escurecidos. `copa` separa a folhagem da Yggdrasil, que some quando a câmera passa por baixo. */
  malha(copa) {
    const pos = [], nor = [], uv = [], cor = [], idx = [], cheio = (x, y, z) => { const t = this.ler(x, y, z); return t && B[t].alt === 1 && (copa || !COPA.has(t)); };
    for (let y = 0; y < this.h; y++) for (let z = this.z0; z < this.z0 + this.d; z++) for (let x = this.x0; x < this.x0 + this.w; x++) {
      const t = this.ler(x, y, z); if (!t || COPA.has(t) !== copa) continue;
      const { lado, topo, alt } = B[t], tom = 0.95 + acaso(x, z, y) * 0.08;
      for (const { n, c } of FACES) {
        const X = x + n[0], Y = y + n[1], Z = z + n[2], viz = this.ler(X, Y, Z);
        if (n[1] ? alt === 1 && cheio(X, Y, Z) : cheio(X, Y, Z) || (alt < 1 && viz && B[viz].alt >= alt)) continue;
        const q = n[1] ? topo : lado, q0 = pos.length / 3, luz = [];
        c.forEach((p, k) => {
          const t1 = n[0] ? [0, p[1] * 2 - 1, 0] : [p[0] * 2 - 1, 0, 0], t2 = n[2] ? [0, p[1] * 2 - 1, 0] : [0, 0, p[2] * 2 - 1];
          const s1 = cheio(X + t1[0], Y + t1[1], Z + t1[2]) ? 1 : 0, s2 = cheio(X + t2[0], Y + t2[1], Z + t2[2]) ? 1 : 0, s3 = cheio(X + t1[0] + t2[0], Y + t1[1] + t2[1], Z + t1[2] + t2[2]) ? 1 : 0, o = s1 && s2 ? 0 : 3 - s1 - s2 - s3, l = SOMBRA[o] * tom; luz.push(o);
          pos.push(x + p[0], y + p[1] * alt, z + p[2]); nor.push(...n); cor.push(l, l, l);
          uv.push((q % AZ + 0.004 + UV[k][0] * 0.992) / AZ, 1 - (Math.floor(q / AZ) + 1 - (0.004 + UV[k][1] * 0.992 * (n[1] ? 1 : alt))) / AZ);
        });
        idx.push(...(luz[0] + luz[2] >= luz[1] + luz[3] ? [0, 1, 2, 0, 2, 3] : [1, 2, 3, 1, 3, 0]).map((k) => q0 + k));
      }
    }
    const g = new T.BufferGeometry(), f = (a, k) => new T.BufferAttribute(new Float32Array(a), k); g.setAttribute("position", f(pos, 3)); g.setAttribute("normal", f(nor, 3)); g.setAttribute("uv", f(uv, 2)); g.setAttribute("color", f(cor, 3)); g.setIndex(idx); return g;
  }
}

/** Distribui as casas dos dois lados da praça e devolve o mapa: casas, ruas, fogueiras, mesa e venda. */
function planejar(agentes) {
  const ids = [...new Set(agentes.map((a) => a.espaco?.id ?? ""))], P = ids.length, filas = P > 8 ? 4 : 2, lados = filas * 2;
  const casas = ids.map((id, i) => { const gente = agentes.filter((a) => (a.espaco?.id ?? "") === id), n = gente.length, cols = Math.min(n, Math.ceil(Math.sqrt(n * 1.5))), fil = Math.ceil(n / cols), nome = gente[0].espaco?.nome || "Sem projeto", cor = Math.max(0, TINTAS.indexOf(tinta(id, ids))); return { id, nome, i, cor, gente: gente.map((a) => a.id), cols, fil, w: cols * 3 + 2, d: fil * 4 + 3, vaga: i % lados }; });
  const fundo = Math.max(0, ...casas.filter((c) => c.vaga < 4).map((c) => c.d)), faixas = [-RUA, RUA];
  for (let v = 0; v < lados; v++) {
    const norte = v % 4 > 1, esq = v % 2 === 0, fora = v >= 4, base = MURO + (fora ? fundo + 5 : 0); let x = VAO[v % 4];
    if (fora) { const f = (norte ? -1 : 1) * (base - 2); if (!faixas.includes(f)) faixas.push(f); }
    for (const c of casas.filter((k) => k.vaga === v)) { c.x = esq ? -x - c.w + 1 : x; c.z = norte ? -base - c.d + 1 : base; c.norte = norte; c.fora = fora; c.rua = (norte ? -1 : 1) * (base - 2); c.corredor = norte ? c.z + c.d - 2 : c.z + 1; c.porta = c.x + 2 + 3 * Math.floor((c.cols - 1) / 2); x += c.w + 3; }
  }
  const n = agentes.length, fogos = [10, 17, 24].slice(0, n <= 24 ? 1 : n <= 50 ? 2 : 3).map((x) => [x, 0]);
  return { ids, casas, faixas, fogos, mesa: [-11, 0], venda: [-18, -1] };
}

function construir(m) {
  const usados = [...m.casas.map((c) => [c.x, c.z, c.x + c.w - 1, c.z + c.d - 1]), [-19, -RUA, Math.max(...m.fogos.map((f) => f[0])) + 3, RUA]];
  for (const f of m.faixas) { const c = m.casas.filter((k) => k.rua === f); if (c.length) usados.push([Math.min(-5, ...c.map((k) => k.x)), f - 1, Math.max(5, ...c.map((k) => k.x + k.w)), f + 1]); }
  if (m.faixas.length > 2) usados.push([-7, Math.min(...m.faixas), 7, Math.max(...m.faixas)]);
  const [x0, z0, x1, z1] = usados.reduce((a, u) => [Math.min(a[0], u[0]), Math.min(a[1], u[1]), Math.max(a[2], u[2]), Math.max(a[3], u[3])], [0, 0, 0, 0]), M = 9;
  const g = new Grade(x0 - M, z0 - M, x1 - x0 + 1 + M * 2, z1 - z0 + 1 + M * 2), dist = (x, z) => Math.min(...usados.map(([a, c, d, e]) => Math.hypot(Math.max(a - x, 0, x - d), Math.max(c - z, 0, z - e))));
  const livre = new Map(), k = (x, z) => x * 4096 + z, ocupa = (x, z) => livre.delete(k(x, z));
  for (let z = g.z0; z < g.z0 + g.d; z++) for (let x = g.x0; x < g.x0 + g.w; x++) {
    const d = dist(x, z) + (onda(x / 6 + 40, z / 6 + 40) - 0.5) * 3.4; g.por(x, 0, z, b.rocha);
    if (d < 4) { g.por(x, 1, z, b.terra); g.por(x, 2, z, b.grama); livre.set(k(x, z), d); } else g.por(x, 1, z, d < 5.9 ? b.areia : d < 7.6 ? b.agua : b.mar);
  }
  const chao = (x, z, t) => { if (g.ler(x, 2, z)) g.por(x, 2, z, t); ocupa(x, z); }, caixa = (x, y, z, w, h, d, t) => { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) for (let l = 0; l < d; l++) { g.por(x + i, y + j, z + l, t); ocupa(x + i, z + l); } };
  // Caminhos: a volta da árvore, as ruas e a ligação até cada porta
  for (let z = -6; z <= 6; z++) for (let x = -6; x <= 6; x++) { const r = Math.hypot(x, z); if (r < 6.6 && r > 3.4) chao(x, z, b.laje); }
  for (const f of m.faixas) { const c = m.casas.filter((q) => q.rua === f); if (!c.length) continue; const a = Math.min(-5, ...c.map((q) => q.porta)), e = Math.max(5, ...c.map((q) => q.porta + 1)); for (let x = a; x <= e; x++) chao(x, f, b.laje); }
  { const z = m.faixas.filter((f) => m.casas.some((q) => q.rua === f)); for (let i = Math.min(0, ...z); i <= Math.max(0, ...z); i++) for (const x of [-5, 5]) chao(x, i, b.laje); }
  // Casas: base de pedra, parede baixa na frente e fundo com a beira do telhado
  for (const c of m.casas) {
    const X = c.x + c.w - 1, Z = c.z + c.d - 1, F = b.la[c.cor], parede = [b.tabua, b.pedra, b.turfa][c.i % 3], vao = (x) => x === c.porta || x === c.porta + 1, dz = c.norte ? Z : c.z;
    for (let z = c.z; z <= Z; z++) for (let x = c.x; x <= X; x++) chao(x, z, b.piso);
    const alto = (x, z) => (z === c.z ? (c.norte ? 3 : 2) : z === Z ? 1 : z <= c.z + 2 && c.norte ? 2 : 1);
    for (let z = c.z; z <= Z; z++) for (let x = c.x; x <= X; x++) { if (x !== c.x && x !== X && z !== c.z && z !== Z) continue; if (z === dz && vao(x)) continue; const h = alto(x, z); for (let y = 0; y < h; y++) g.por(x, CHAO + y, z, h > 1 && y === h - 1 ? F : parede); }
    for (const x of [c.x, X]) for (const z of [c.z, Z]) { const h = z === c.z ? (c.norte ? 4 : 3) : 2; for (let y = 0; y < h; y++) g.por(x, CHAO + y, z, b.tora); }
    if (c.norte) for (let x = c.x - 1; x <= X + 1; x++) { g.por(x, CHAO + 3, c.z - 1, parede === b.turfa ? b.turfa : F); ocupa(x, c.z - 1); g.por(x, CHAO + 4, c.z, parede === b.turfa ? b.turfa : F); }
    if (!c.norte && c.w > 7) for (const x of [c.porta - 1, c.porta + 2]) if (x > c.x && x < X) g.por(x, CHAO + 2, c.z, b.tora);
    for (const x of [c.porta, c.porta + 1]) for (let z = Math.min(dz, c.rua); z <= Math.max(dz, c.rua); z++) chao(x, z, z === dz ? b.piso : b.laje);
    c.gente.forEach((_, n) => { const x = c.x + 1 + (n % c.cols) * 3, z = c.z + 2 + Math.floor(n / c.cols) * 4; g.por(x, CHAO, z, b.lencol); g.por(x, CHAO, z + 1, b.cama[c.cor]); g.por(x + 2, CHAO, z + 2, b.bancada); });
  }
  // Praça: fogueiras, mesa de reunião e venda
  for (const [x, z] of m.fogos) { for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) if (Math.abs(i) + Math.abs(j) < 4) chao(x + i, z + j, i || j ? b.terra : b.pedra); g.por(x, CHAO, z, b.brasa); for (const [i, j] of ASSENTOS) g.por(x + i, CHAO, z + j, b.banco); }
  { const [x, z] = m.mesa; for (let i = -4; i <= 4; i++) for (let j = -2; j <= 3; j++) if (Math.abs(i) + Math.abs(j - 0.5) < 5.5) chao(x + i, z + j, b.laje); caixa(x - 2, CHAO, z, 5, 1, 2, b.mesa); }
  { const [x, z] = m.venda; caixa(x - 1, CHAO, z, 3, 1, 1, b.mesa); for (const i of [-1, 1]) caixa(x + i, CHAO, z - 2, 1, 3, 1, b.tora); for (let i = -1; i <= 1; i++) for (let j = -2; j <= -1; j++) g.por(x + i, CHAO + 3, z + j, i ? b.la[1] : b.lencol); }
  // Yggdrasil: raízes, tronco e copa em tufos
  const cheia = (cx, cy, cz, rx, ry) => { for (let y = -Math.ceil(ry); y <= ry; y++) for (let z = -Math.ceil(rx); z <= rx; z++) for (let x = -Math.ceil(rx); x <= rx; x++) if ((x * x + z * z) / (rx * rx) + (y * y) / (ry * ry) < 0.8 + acaso(cx + x, cz + z, cy + y) * 0.4 && !g.ler(cx + x, cy + y, cz + z)) g.por(cx + x, cy + y, cz + z, b.copa[acaso(cx + x, cz + z, cy + y + 50) > 0.7 ? 1 : 0]); };
  caixa(-1, CHAO, -1, 3, 10, 3, b.casca); for (const [x, z, h] of [[2, 0, 3], [3, 0, 1], [-2, 1, 3], [-3, 1, 1], [0, 2, 2], [0, 3, 1], [-1, -2, 3], [-1, -3, 1], [2, 1, 1], [1, 2, 1], [-2, 0, 1], [2, -1, 2]]) caixa(x, CHAO, z, 1, h, 1, b.casca);
  for (const [dx, dz, n] of [[1, 0, 5], [-1, 0, 5], [0, 1, 4], [0, -1, 4]]) for (let i = 2; i <= n; i++) g.por(dx * i, CHAO + 7 + Math.floor(i / 2), dz * i, b.casca);
  for (const [x, y, z, r, h] of [[0, 15, 0, 4.8, 3.2], [5, 13, 1, 3, 2.3], [-5, 13, 0, 3, 2.3], [1, 13, 4, 3.2, 2.2], [-1, 13, -4, 3, 2.3], [1, 18, 0, 2.8, 2]]) cheia(x, y, z, r, h);
  // Árvores só onde não escondem ninguém: nada de uso logo atrás delas, vistas do sul
  const r = sorte(m.casas.length * 131 + g.w), plantas = [], uso = (x, z) => dist(x, z) < 0.5;
  for (const [q, d] of livre) {
    const x = Math.round(q / 4096), z = q - x * 4096; if (d < 0.6 || !livre.has(q) || r() > 0.16 || Math.hypot(x, z) < 9) continue;
    let esconde = false; for (let j = 1; j < 8 && !esconde; j++) for (let i = -4; i <= 3; i++) if (uso(x + i, z - j)) { esconde = true; break; }
    if (plantas.some(([a, c, e]) => Math.hypot(a - x, c - z) < (esconde || e ? 3 : 4)) || dist(x, z) < (esconde ? 1.5 : 2)) continue; plantas.push([x, z, esconde]);
    if (esconde) { g.por(x, CHAO, z, r() > 0.25 ? b.folhaB : b.rocha); continue; }
    if (r() > 0.45) { for (let y = 0; y < 2; y++) g.por(x, CHAO + y, z, b.tora); [2, 1, 1, 0].forEach((R, y) => { for (let i = -R; i <= R; i++) for (let j = -R; j <= R; j++) if (Math.abs(i) + Math.abs(j) <= R + (y === 1 ? 1 : 0)) g.por(x + i, CHAO + 1 + y + (y > 1 ? 0 : 0), z + j, b.pinho); }); g.por(x, CHAO + 5, z, b.pinho); }
    else { for (let y = 0; y < 3; y++) g.por(x, CHAO + y, z, b.tora); for (let y = 2; y < 5; y++) for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if (y < 4 || Math.abs(i) + Math.abs(j) < 2) g.por(x + i, CHAO + y, z + j, b.folha); }
  }
  return { g, caixa: [x0 - 4, z0 - 4, x1 + 5, z1 + 5] };
}
const ASSENTOS = [[2, -1], [2, 1], [1, 2], [-1, 2], [-2, 1], [-2, -1], [-1, -2], [1, -2]];

// ---------------------------------------------------------------- gente
const PELES = ["#E8B998", "#D49A73", "#B87B55", "#8D5A3B", "#F0CDB4"], CABELOS = ["#3A2A20", "#6B4226", "#B5652E", "#D9B25F", "#8D8F8C", "#23211F"], LADO = 64;
const corDe = (c, r) => (/^#[0-9a-f]{6}$/i.test(c || "") ? c : r);
const pele = (a) => corDe(a.persona?.corpo?.pele, PELES[soma(a.id) % PELES.length]);
/** Oito azulejos por pessoa: rosto, lado, nuca e topo, com os olhos abertos e depois fechados. */
function rosto(k, x, y, a, img) {
  const s = LADO / 16, h = soma(a.id + a.nome), P = pele(a), C = corDe(a.persona?.corpo?.corCabelo, CABELOS[(h >>> 4) % CABELOS.length]), C2 = mistura(C, "#000000", 0.2), P2 = mistura(P, "#5A2A18", 0.22), barba = (h >>> 8) % 3 === 0, franja = (h >>> 10) % 3;
  for (let q = 0; q < 8; q++) {
    const p = (i, j, w, l, cor) => { k.fillStyle = cor; k.fillRect(x + (q * 16 + i) * s, y + j * s, w * s, l * s); }, t = q % 4; p(0, 0, 16, 16, t === 0 || t === 1 ? P : C);
    if (t > 1) { for (let i = 0; i < 16; i += 3) p(i, (i * 5) % 7, 1, 8, C2); if (t === 2) p(3, 14, 10, 2, P); }
    if (t === 1) { p(0, 0, 16, 6, C); p(0, 6, 7, 6, C); p(9, 7, 3, 4, P2); if (barba) p(10, 11, 6, 5, C); }
    if (t === 0) {
      p(0, 0, 16, 3, C); if (franja === 0) p(0, 3, 10, 2, C); else if (franja === 1) { p(0, 3, 3, 4, C); p(13, 3, 3, 4, C); } else for (let i = 0; i < 16; i += 4) p(i, 3, 2, 2, C);
      if (barba) { p(1, 11, 14, 5, C); p(5, 12, 6, 1, P2); } else p(6, 13, 4, 1, "#8C4A3A"); p(7, 9, 2, 2, P2);
      if (q === 0) for (const i of [3, 11]) { p(i, 7, 2, 3, "#26221F"); p(i, 7, 1, 1, "#F6F4EC"); } else for (const i of [3, 11]) p(i, 9, 2, 1, "#26221F");
    }
  }
  if (img) for (const q of [0, 4]) { const l = Math.min(img.naturalWidth, img.naturalHeight); k.drawImage(img, (img.naturalWidth - l) / 2, (img.naturalHeight - l) / 2, l, l, x + q * LADO, y, LADO, LADO); }
}
const CORPO = 1.18, PARTES = 16; // peças por pessoa no máximo
const ZERO = new T.Matrix4().makeScale(0, 0, 0), m1 = new T.Matrix4(), m2 = new T.Matrix4(), corpo = new T.Matrix4(), qt = new T.Quaternion(), eu = new T.Euler(0, 0, 0, "YXZ"), v1 = new T.Vector3(), v2 = new T.Vector3(), UM = new T.Vector3(1, 1, 1), tom = new T.Color();

export class Vista {
  constructor(el, op = {}) {
    this.el = el; this.op = op; this.gente = new Map(); this.lista = []; this.cam = { x: 0, z: 0, d: 60, az: 0.2, el: 0.84 }; this.voo = null; this.marcado = this.sobre = null; this.t = 0; this.falas = new Map(); this.fotos = new Map(); this.sujo = true; this.primeiro = true; this.projetos = [];
    this.raiz = document.createElement("div"); this.raiz.className = "vt-blocos"; this.nomes = document.createElement("div"); this.nomes.className = "vt-blocos-nomes"; el.append(this.raiz);
    const leve = aparencia().qualidade === "leve", r = (this.r = new T.WebGLRenderer({ antialias: !leve, alpha: true, powerPreference: "low-power" })); r.setClearColor(0, 0); r.setPixelRatio(Math.min(devicePixelRatio, leve ? 1 : 1.5)); r.shadowMap.enabled = true; r.shadowMap.type = T.PCFShadowMap; r.shadowMap.autoUpdate = false; this.raiz.append(r.domElement, this.nomes);
    this.cena = new T.Scene(); this.lente = new T.PerspectiveCamera(28, 1, 1, 900); this.sol = new T.DirectionalLight("#FFF2DC", 3); this.ceu = new T.HemisphereLight("#DDEBF2", "#9A8A68", 1.6); this.sol.castShadow = true; this.sol.shadow.mapSize.set(leve ? 1024 : 2048, leve ? 1024 : 2048); this.sol.shadow.bias = -0.0006; this.sol.shadow.normalBias = 0.05; this.cena.add(this.sol, this.sol.target, this.ceu);
    this.azulejos = atlas(); this.fosco = new T.MeshLambertMaterial({ map: this.azulejos, vertexColors: true, shadowSide: T.FrontSide });
    { const c = document.createElement("canvas"); c.width = c.height = 16; const k = c.getContext("2d"), s = sorte(5); for (let j = 0; j < 16; j++) for (let i = 0; i < 16; i++) { const v = 226 + Math.floor(s() * 4) * 9; k.fillStyle = `rgb(${v},${v},${v})`; k.fillRect(i, j, 1, 1); } this.tecido = filtro(c); }
    { const c = document.createElement("canvas"); c.width = c.height = 16; const k = c.getContext("2d"); k.fillStyle = "#fff"; k.fillRect(0, 0, 16, 16); k.fillStyle = "#1E2523"; k.fillRect(6, 2, 4, 7); k.fillRect(6, 11, 4, 3); this.aviso = filtro(c); }
    this.cubo = new T.BoxGeometry(1, 1, 1); this.matPeca = new T.MeshLambertMaterial({ map: this.tecido }); this.matAviso = new T.MeshBasicMaterial({ map: this.aviso }); this.matMarca = new T.MeshBasicMaterial();
    this.marca = new T.InstancedMesh(this.cubo, this.matMarca, 4); this.marca.frustumCulled = false; this.marca.visible = false; this.cena.add(this.marca);
    this.ouvir(); this.lerCores(); this.medir();
  }

  // ---------- dados
  carregar(d) {
    const ag = d.agentes || [], chave = JSON.stringify(ag.map((a) => [a.id, a.espaco?.id])), novo = chave !== this.chave; this.chave = chave; this.lista = ag;
    for (const id of this.gente.keys()) if (!ag.some((a) => a.id === id)) { this.gente.get(id).nome.remove(); this.gente.delete(id); }
    ag.forEach((a, i) => { let g = this.gente.get(a.id); if (!g) { g = { id: a.id, estado: a.estado || "livre", texto: "", com: null, x: 0, z: 0, r: 0, y: 0, rota: null, pulo: 0, fase: (soma(a.id) % 628) / 100, nome: this.etiqueta("vt-blocos-nome") }; this.gente.set(a.id, g); } g.a = a; g.i = i; });
    if (novo) this.montar(); else this.mapa.casas.forEach((c) => { c.nome = ag.find((a) => (a.espaco?.id ?? "") === c.id)?.espaco?.nome || c.nome; });
    this.vestir(); this.rotular(); if (novo) { this.primeiro = true; this.destinos(); this.tudo(true); } this.acordar();
  }
  montar() {
    for (const o of [this.terra, this.copa]) if (o) { this.cena.remove(o); o.geometry.dispose(); }
    this.terra = this.copa = null; if (!this.lista.length) { this.mapa = { ids: [], casas: [], faixas: [-RUA, RUA], fogos: [[10, 0]], mesa: [-11, 0], venda: [-18, -1] }; } else this.mapa = planejar(this.lista);
    const { g, caixa } = construir(this.mapa); this.caixa = caixa;
    this.terra = new T.Mesh(g.malha(false), this.fosco); this.copa = new T.Mesh(g.malha(true), this.fosco); for (const o of [this.terra, this.copa]) { o.castShadow = o.receiveShadow = true; o.matrixAutoUpdate = false; this.cena.add(o); }
    const w = g.w, d = g.d, cx = g.x0 + w / 2, cz = g.z0 + d / 2, R = Math.hypot(w, d) / 2 + 2, s = this.sol.shadow.camera; this.sol.target.position.set(cx, 0, cz); this.sol.position.set(cx - R * 0.95, R * 1.15, cz + R * 0.5); s.left = s.bottom = -R; s.right = s.top = R; s.near = 1; s.far = R * 4; s.updateProjectionMatrix(); this.sol.target.updateMatrixWorld();
    for (const c of this.mapa.casas) c.gente.forEach((id, n) => { const p = this.gente.get(id), x = c.x + 1 + (n % c.cols) * 3, z = c.z + 2 + Math.floor(n / c.cols) * 4; p.casa = c; p.cama = [x + 0.5, z + 2, 0]; p.posto = [x + 2.5, z + 1.42, 0]; p.lado = [x + 1.5, z + 1.42, Math.PI / 2]; });
  }
  vestir() {
    const n = Math.max(1, this.lista.length), lin = Math.ceil(n / 4), tela = document.createElement("canvas"); tela.width = LADO * 32; tela.height = LADO * lin; const k = tela.getContext("2d"); k.imageSmoothingQuality = "high";
    this.lista.forEach((a, i) => { const url = imagemDe("agente", a.id), img = url && this.foto(url); rosto(k, (i % 4) * LADO * 8, Math.floor(i / 4) * LADO, a, img); });
    for (const o of [this.cabecas, this.pecas, this.avisos]) if (o) { this.cena.remove(o); o.dispose(); } this.geoCabeca?.dispose(); this.matCabeca?.map.dispose(); this.matCabeca?.dispose();
    const g = (this.geoCabeca = new T.BoxGeometry(1, 1, 1)), uv = g.attributes.uv, cel = new Float32Array(n * 2); [1, 1, 3, 3, 0, 2].forEach((q, f) => { for (let v = 0; v < 4; v++) { const i = f * 4 + v; uv.setXY(i, (q + 0.01 + uv.getX(i) * 0.98) / 32, 1 - (1 - (0.01 + uv.getY(i) * 0.98)) / lin); } }); g.setAttribute("aCel", new T.InstancedBufferAttribute(cel, 2)); this.lin = lin;
    this.matCabeca = new T.MeshLambertMaterial({ map: filtro(tela) }); this.matCabeca.onBeforeCompile = (s) => { s.vertexShader = "attribute vec2 aCel;\n" + s.vertexShader.replace("#include <uv_vertex>", "#include <uv_vertex>\nvMapUv += aCel;"); };
    this.cabecas = new T.InstancedMesh(g, this.matCabeca, n); this.pecas = new T.InstancedMesh(this.cubo, this.matPeca, n * PARTES + this.mapa.fogos.length * 6); this.avisos = new T.InstancedMesh(this.cubo, this.matAviso, n); this.pecas.setColorAt(0, tom.set("#fff")); this.lerCores();
    for (const o of [this.cabecas, this.pecas]) { o.castShadow = o.receiveShadow = true; } for (const o of [this.cabecas, this.pecas, this.avisos]) { o.frustumCulled = false; this.cena.add(o); } this.sujo = true;
  }
  /** Imagem escolhida pela pessoa; quando termina de carregar, os rostos são refeitos. */
  foto(url) { let f = this.fotos.get(url); if (!f) { f = new Image(); f.onload = () => { f.pronta = true; if (!this.fim && this.lista.length) { this.vestir(); this.acordar(); } }; f.src = url; this.fotos.set(url, f); } return f.pronta ? f : null; }
  pulso(p) {
    let mudou = this.primeiro; for (const e of p.agentes || []) { const g = this.gente.get(e.id); if (!g) continue; g.texto = e.texto || ""; if (g.estado !== e.estado || g.com !== (e.com || null)) { if (e.estado === "concluiu" && g.estado !== "concluiu" && !this.primeiro) this.festejar(g.id); g.estado = e.estado; g.com = e.com || null; mudou = true; } }
    this.muitos = [...this.gente.values()].filter((g) => g.estado === "precisa").length > 5; for (const g of this.gente.values()) this.escrever(g); // com muitos pedidos, a cor ocre já diz tudo
    if (!!p.noite !== !!this.noite) { this.noite = !!p.noite; this.lerCores(); mudou = true; }
    if (mudou) { this.destinos(); this.primeiro = false; this.acordar(); }
  }

  // ---------- lugares e caminhos
  /** Diz onde cada um deve estar. Pares que conversam ou papeiam ficam sempre juntos. */
  destinos() {
    const m = this.mapa, feito = new Set(), usoCasa = new Map(), tel = !!(this.primeiro || semMovimento()), ir = (g, x, z, r, pose = "pe") => { feito.add(g.id); this.mandar(g, x, z, r, pose, tel); }, todos = this.lista.map((a) => this.gente.get(a.id)), par = (g) => { const o = g.com && this.gente.get(g.com); return o && o.com === g.id && o.estado === g.estado ? o : null; };
    const papo = todos.filter((g) => g.estado === "papo"), fila = []; for (const g of papo) if (!fila.includes(g)) { const o = par(g); if (o) { fila.push(g, o); } } for (const g of papo) if (!fila.includes(g)) fila.push(g);
    fila.forEach((g, i) => { const total = m.fogos.length * 8, [fx, fz] = m.fogos[Math.floor((i % total) / 8)], [x, z] = ASSENTOS[i % 8], k = 1 + Math.floor(i / total) * 0.6; ir(g, fx + 0.5 + x * k, fz + 0.5 + z * k, Math.atan2(-x, -z), i < total ? "senta" : "pe"); });
    let mesa = 0, venda = 0, praca = 0; const [mx, mz] = m.mesa, volta = []; for (let a = 1; a < 5; a++) { const w = 2.5 + a * 0.95, h = 1 + a * 0.95; for (let i = 0; i < 5; i++) volta.push([-2 + i, h], [-2 + i, -h]); for (const j of [-0.5, 0.5]) volta.push([-w, j], [w, j]); }
    for (const g of todos) {
      if (feito.has(g.id)) continue; const o = par(g), s = g.estado;
      if (s === "conversando" && o) { const c = g.casa, n = usoCasa.get(c) || 0, v = Math.max(1, Math.floor(c.w / 3.4)), x = c.x + c.w / 2 + ((n % v) - (v - 1) / 2) * 3.4, z = c.rua + 0.5 + (c.norte ? 1 : -1) * ((c.fora ? 0.2 : 2) + (Math.floor(n / v) % 3) * 1.2); usoCasa.set(c, n + 1); ir(g, x - 0.62, z, Math.PI / 2); ir(o, x + 0.62, z, -Math.PI / 2); }
      else if (s === "conversando" && g.com && this.gente.has(g.com)) { const q = this.gente.get(g.com); ir(g, q.lado[0], q.lado[1], q.lado[2]); }
      else if (s === "reuniao") { const [x, z] = volta[mesa++ % volta.length]; ir(g, mx + 0.5 + x, mz + 1 + z, Math.atan2(Math.abs(x) > 2.6 ? -x : 0, Math.abs(x) > 2.6 ? 0 : -z)); }
      else if (s === "comprando") { ir(g, m.venda[0] - 0.4 + (venda % 3) * 0.9, m.venda[1] + 1.6 + Math.floor(venda / 3) * 0.9, Math.PI); venda++; }
      else if (s === "livre") { const n = praca++, volta2 = Math.floor(n / 9), a = -1.35 + ((n * 4) % 9) * 0.3375, R = 4.9 + (volta2 % 3) * 1.05; ir(g, 0.5 + Math.sin(a) * R, 0.5 + Math.cos(a) * R, a); }
      else if (s === "dormindo") ir(g, ...g.cama, "deita");
      else ir(g, ...g.posto, s === "trabalhando" ? "trabalha" : "pe");
    }
    this.sujo = true;
  }
  mandar(g, x, z, r, pose, tel) {
    const f = g.fim; if (f && Math.abs(f.x - x) + Math.abs(f.z - z) < 0.01 && !tel) { f.r = r; f.pose = pose; if (!g.rota) { g.r = r; g.pose = pose; } return; }
    const de = [g.pose === "deita" ? g.cama[0] : g.x, g.pose === "deita" ? g.cama[1] - 1 : g.z]; g.fim = { x, z, r, pose };
    if (tel) { Object.assign(g, { x, z, r, pose, rota: null }); return; }
    if (g.pose === "deita") { [g.x, g.z] = de; } g.pose = "anda"; g.rota = this.caminho(de, pose === "deita" ? [x, z - 1] : [x, z]); g.passo = 0; let c = 0, p = de; for (const q of g.rota) { c += Math.hypot(q[0] - p[0], q[1] - p[1]); p = q; } g.vel = Math.max(3.2, Math.min(9, c / 7));
  }
  /** Pontos até a rua mais próxima: de dentro da casa sai pela porta; de fora vai direto. */
  saida([x, z]) {
    const c = this.mapa.casas.find((k) => x > k.x && x < k.x + k.w && z > k.z && z < k.z + k.d); if (!c) { const f = this.mapa.faixas.reduce((a, q) => (Math.abs(q + 0.5 - z) < Math.abs(a + 0.5 - z) ? q : a)); return { c: null, f: f + 0.5, p: [[x, f + 0.5]] }; }
    const col = c.x + 2.5 + 3 * Math.max(0, Math.min(c.cols - 1, Math.floor((x - c.x - 1) / 3))); return { c, col, f: c.rua + 0.5, p: [[col, z], [col, c.corredor + 0.5], [c.porta + 0.5, c.corredor + 0.5], [c.porta + 0.5, c.rua + 0.5]] };
  }
  caminho(a, d) {
    const s = this.saida(a), e = this.saida(d); let p;
    if (s.c && s.c === e.c) p = [s.p[0], s.p[1], [e.col, s.p[1][1]], e.p[0], d];
    else if (!s.c && !e.c && s.f === e.f && Math.hypot(a[0] - d[0], a[1] - d[1]) < 4) p = [d];
    else { const lado = a[0] + d[0] < 0 ? -4.5 : 5.5; p = [...s.p, ...(s.f === e.f ? [] : [[lado, s.f], [lado, e.f]]), ...e.p.reverse(), d]; }
    return p.filter((q, i) => { const o = i ? p[i - 1] : a; return Math.hypot(q[0] - o[0], q[1] - o[1]) > 0.02; });
  }

  // ---------- etiquetas
  etiqueta(cl) { const e = document.createElement("div"); e.className = cl; this.nomes.append(e); return e; }
  escrever(g) {
    const aberto = this.sobre === g.id || this.marcado === g.id, fala = this.falas.get(g.id), chave = `${g.a.nome}|${g.estado}|${aberto ? g.texto : ""}|${aberto}${this.muitos}|${fala || ""}`; if (g.chave === chave) return; g.chave = chave;
    const n = document.createElement("b"); n.textContent = g.a.nome; g.nome.replaceChildren(n); const extra = fala || (g.estado === "precisa" && (aberto || !this.muitos) ? NOMES.precisa : aberto ? g.texto || NOMES[g.estado] || g.estado : ""); if (extra) { const s = document.createElement("span"); s.textContent = extra; g.nome.append(s); }
    g.nome.classList.toggle("precisa", g.estado === "precisa"); g.nome.classList.toggle("fala", !!fala); g.lw = 0; this.sujo = true;
  }
  rotular() {
    for (const p of this.projetos) p.e.remove();
    this.projetos = this.mapa.casas.map((c) => { const e = this.etiqueta("vt-blocos-projeto"), u = imagemDe("projeto", c.id), n = document.createElement("span"); let s; if (u) { s = new Image(); s.src = u; s.alt = ""; s.className = "vt-blocos-foto"; } else s = trama(c.id, this.mapa.ids); n.textContent = c.nome; e.append(s, n); return { e, c, w: 0 }; });
    for (const g of this.gente.values()) { g.chave = ""; this.escrever(g); }
  }
  /** Põe os nomes no lugar. Quem é mais importante entra primeiro; nome que cobriria outro não aparece. */
  posicionar() {
    const W = this.W, H = this.H, postos = [], perto = H / (2 * Math.tan(0.244) * this.cam.d) > 30, por = (e, o, x, y, z, forca, baixo, tentar = [0]) => {
      v1.set(x, y, z).project(this.lente); const X = Math.round((v1.x + 1) * W / 2), Y = Math.round((1 - v1.y) * H / 2); let ve = v1.z < 1 && X > -80 && X < W + 80 && Y > -40 && Y < H + 60;
      if (ve) { if (!o.lw) { e.hidden = false; o.lw = e.offsetWidth; o.lh = e.offsetHeight; } let q; ve = false; for (const n of tentar) { const y0 = (baixo ? Y : Y - o.lh) + n * (o.lh + 4); q = [X - o.lw / 2, y0, X + o.lw / 2, y0 + o.lh]; ve = forca || !postos.some((p) => p[0] < q[2] + 3 && q[0] < p[2] + 3 && p[1] < q[3] + 2 && q[1] < p[3] + 2); if (ve) break; } if (ve) { postos.push(q); e.style.transform = `translate(${Math.round(q[0])}px, ${Math.round(q[1])}px)`; } }
      if (e.hidden === ve) e.hidden = !ve; };
    const nota = (g) => (g.id === this.sobre ? 5 : g.id === this.marcado ? 4 : this.falas.has(g.id) ? 3 : g.estado === "precisa" ? 2 : 0), gs = [...this.gente.values()].sort((a, c) => nota(c) - nota(a)), nome = (g) => { const alto = g.pose === "deita" ? 1.5 : g.estado === "precisa" ? 2.75 + this.tamAviso : 2.7; por(g.nome, g, g.x, CHAO + alto + g.y, g.pose === "deita" ? g.z - 1.6 : g.z, nota(g) > 2); g.nome.style.zIndex = nota(g); };
    for (const g of gs) if (nota(g)) nome(g);
    for (const p of this.projetos) { const c = p.c; por(p.e, p, c.x + c.w / 2, c.norte ? CHAO + 5.4 : CHAO, c.norte ? c.z : c.z + c.d + 0.4, false, !c.norte, c.norte ? [0, -1, -2, 1, 2] : [0, 1, 2, -1]); }
    for (const g of gs) if (!nota(g)) { if (perto) nome(g); else if (!g.nome.hidden) g.nome.hidden = true; }
  }

  // ---------- desenho
  lerCores() {
    const c = getComputedStyle(document.documentElement), v = (n, r) => corDe(c.getPropertyValue(n).trim(), r); this.cores = { chama: v("--chama", "#D9A32B"), acao: v("--acao", "#1F4E79") };
    const fundo = tom.set(v("--bg", "#DDE1DC")), escuro = 0.2126 * fundo.r + 0.7152 * fundo.g + 0.0722 * fundo.b < 0.18; this.matAviso.color.set(this.cores.chama); this.matMarca.color.set(this.cores.acao);
    const noite = this.noite; this.sol.color.set(noite ? "#A9C0DE" : escuro ? "#F6DDBB" : "#FFF2DC"); this.sol.intensity = noite ? 1.3 : escuro ? 2.2 : 3; this.ceu.color.set(noite ? "#7F98B8" : "#DDEBF2"); this.ceu.intensity = noite ? 1.1 : escuro ? 1.15 : 1.5; this.sujo = true;
  }
  /** Uma peça presa a um pivô do corpo: gira no pivô e fica `dy` abaixo dele. */
  peca(x, y, z, rx, rz, dy, w, h, d, cor, dz = 0) { m1.compose(v1.set(x, y, z), qt.setFromEuler(eu.set(rx, 0, rz)), UM); m2.compose(v1.set(0, dy, dz), qt.identity(), v2.set(w, h, d)); this.pecas.setMatrixAt(this.np, m1.premultiply(corpo).multiply(m2)); this.pecas.setColorAt(this.np++, tom.set(cor)); }
  gesticular(g, dt, mexe) {
    const t = this.t + g.fase, s = Math.sin; let y = 0, pE = 0, pD = 0, bE = 0, bD = 0, cx = 0, cy = 0, base = 0, martelo = false;
    if (g.rota && mexe) { let resta = g.vel * dt; while (resta > 0 && g.rota.length) { const [x, z] = g.rota[0], dx = x - g.x, dz = z - g.z, d = Math.hypot(dx, dz); if (d > 0.01) g.r = Math.atan2(dx, dz); if (d <= resta) { g.x = x; g.z = z; resta -= d; g.rota.shift(); } else { g.x += (dx / d) * resta; g.z += (dz / d) * resta; resta = 0; } } g.passo += dt * g.vel * 2.6; if (!g.rota.length) { g.rota = null; Object.assign(g, g.fim); } }
    const anda = !!g.rota, pose = g.pose;
    if (anda) { const f = s(g.passo); pE = f * 0.7; pD = -pE; bE = -pE * 0.8; bD = -bE; y = Math.abs(f) * 0.04; }
    else if (pose === "trabalha") { const f = (t * 1.5) % 1, k = mexe ? (f < 0.6 ? f / 0.6 : 1 - (f - 0.6) / 0.14 < 0 ? 0 : 1 - (f - 0.6) / 0.14) : 0.35; bD = -1.05 - k * 1.35; bE = -0.85; cx = 0.22; martelo = true; }
    else if (pose === "senta") { pE = pD = -1.5; base = -0.16; bE = bD = -0.5; cy = s(t * 0.5) * 0.25 * mexe; }
    else if (g.estado === "conversando") { const vez = s(t * 0.8) > 0 ? 1 : 0; bD = vez ? -0.9 + s(t * 5) * 0.25 * mexe : -0.1; cx = vez ? s(t * 4) * 0.06 * mexe : 0; }
    else if (g.estado === "reuniao") { bE = bD = -0.45; } else if (g.estado === "precisa") bD = -2.9;
    if (g.pulo > 0) { g.pulo = Math.max(0, g.pulo - dt); const f = 1 - g.pulo / 0.7; y += Math.sin(Math.PI * f) * 1.1; bE = bD = -2.8; } g.y = y;
    const deita = pose === "deita" && !anda; eu.set(deita ? -Math.PI / 2 : 0, g.r, 0); corpo.compose(v1.set(g.x, CHAO + y + base + (deita ? 0.6 : 0), g.z), qt.setFromEuler(eu), v2.setScalar(CORPO));
    const c1 = corDe(g.a.persona?.cores?.[0], TINTAS[soma(g.id) % 8]), c2 = corDe(g.a.persona?.cores?.[1], "#4A5551"), P = pele(g.a), bota = "#3B2E25", i0 = this.np;
    for (const [q, x] of [[pE, -0.14], [pD, 0.14]]) { this.peca(x, 0.56, 0, q, 0, -0.2, 0.25, 0.4, 0.26, c2); this.peca(x, 0.56, 0, q, 0, -0.48, 0.26, 0.16, 0.32, bota, 0.03); }
    this.peca(0, 0.56, 0, 0, 0, 0.3, 0.56, 0.6, 0.32, c1); this.peca(0, 0.56, 0, 0, 0, 0.05, 0.58, 0.1, 0.34, bota);
    for (const [q, x, z] of [[bE, -0.38, -0.05], [bD, 0.38, 0.05]]) { this.peca(x, 1.1, 0, q, z, -0.17, 0.19, 0.4, 0.24, mistura(c1, "#000000", 0.14)); this.peca(x, 1.1, 0, q, z, -0.45, 0.18, 0.17, 0.22, P); }
    if (martelo) { m1.compose(v1.set(0.38, 1.1, 0), qt.setFromEuler(eu.set(bD, 0, 0)), UM); this.peca(0.38, 1.1, 0, bD, 0, -0.47, 0.08, 0.08, 0.62, "#8A5E3C", 0.22); this.peca(0.38, 1.1, 0, bD, 0, -0.5, 0.2, 0.34, 0.2, "#7D868E", 0.52); }
    if (deita) this.peca(0, 0.5, 0, 0, 0, -0.04, 0.8, 1.12, 0.42, TINTAS[g.casa.cor]);
    while (this.np < i0 + PARTES) this.pecas.setMatrixAt(this.np++, ZERO);
    m1.compose(v1.set(0, 1.46, 0), qt.setFromEuler(eu.set(cx, cy, 0)), v2.set(0.6, 0.58, 0.56)); this.cabecas.setMatrixAt(g.i, m1.premultiply(corpo)); this.geoCabeca.attributes.aCel.setXY(g.i, ((g.i % 4) * 8 + (deita ? 4 : 0)) / 32, -Math.floor(g.i / 4) / this.lin);
    if (g.estado === "precisa") { const k = this.tamAviso; m1.compose(v1.set(g.x, CHAO + 2.4 + k / 2 + (mexe ? s(t * 2) * 0.08 : 0), g.z), qt.setFromEuler(eu.set(0, Math.atan2(this.lente.position.x - g.x, this.lente.position.z - g.z), 0)), v2.set(k, k, k)); this.avisos.setMatrixAt(g.i, m1); } else this.avisos.setMatrixAt(g.i, ZERO);
  }
  /** Alguma coisa ainda se mexe? Sem isso o laço para. */
  vivo() { if (this.voo) return 2; if (semMovimento()) return 0; let k = 0; for (const g of this.gente.values()) { if (g.rota || g.pulo > 0) return 2; if (["trabalhando", "conversando", "papo", "precisa"].includes(g.estado)) k = 1; } return k; }
  acordar() { this.sujo = true; if (!this.quadro && !this.fim && !document.hidden) { this.antes = 0; this.quadro = requestAnimationFrame(this.laco); } }
  laco = (agora) => {
    this.quadro = 0; if (this.fim || document.hidden) return; const k = this.vivo(), pressa = k === 2 || this.arrasto;
    if (this.antes && !pressa && agora - this.antes < 31) { this.quadro = requestAnimationFrame(this.laco); return; }
    const dt = this.antes ? Math.min(0.1, (agora - this.antes) / 1000) : 0.016; this.antes = agora; if (k || this.sujo) this.desenhar(dt, k); if (k || this.sujo || this.arrasto) this.quadro = requestAnimationFrame(this.laco);
  };
  desenhar(dt, k) {
    if (!this.terra || !this.W) { this.sujo = false; return; } this.sujo = false; const mexe = semMovimento() ? 0 : 1; this.t += dt * mexe;
    if (this.voo) { const v = this.voo; v.t = mexe ? Math.min(1, v.t + dt / 0.6) : 1; const f = 1 - (1 - v.t) ** 3; for (const q of ["x", "z", "d", "az", "el"]) this.cam[q] = v.de[q] + (v.ate[q] - v.de[q]) * f; if (v.t === 1) this.voo = null; }
    this.mirar(); this.tamAviso = Math.max(0.6, Math.min(1.5, this.cam.d / 46)); this.np = 0; for (const a of this.lista) this.gesticular(this.gente.get(a.id), dt, mexe);
    // A fogueira só acende com gente de papo em volta
    const n = [...this.gente.values()].filter((g) => g.estado === "papo" && !g.rota).length; corpo.identity(); this.mapa.fogos.forEach(([x, z], i) => { const X = x + 0.5, Z = z + 0.5; for (const r of [0.6, 2.2]) { eu.set(0, r, 0); m1.compose(v1.set(X, CHAO + 0.28, Z), qt.setFromEuler(eu), v2.set(0.9, 0.18, 0.2)); this.pecas.setMatrixAt(this.np, m1); this.pecas.setColorAt(this.np++, tom.set("#5B3F2B")); } const acesa = n > i * 8; [[0, 0, 0.5, 0.55, "#C2562B"], [0.12, 0.05, 0.32, 0.85, "#D9812B"], [-0.1, -0.06, 0.24, 1.1, "#E3B04A"]].forEach(([a, c, w, h, cor], j) => { if (!acesa) { this.pecas.setMatrixAt(this.np++, ZERO); return; } const H = h * (1 + Math.floor(Math.sin(this.t * 9 + j * 2 + i) * 2) * 0.09 * mexe); m1.makeScale(w, H, w).setPosition(X + a, CHAO + 0.3 + H / 2, Z + c); this.pecas.setMatrixAt(this.np, m1); this.pecas.setColorAt(this.np++, tom.set(cor)); }); }); while (this.np < this.pecas.count) this.pecas.setMatrixAt(this.np++, ZERO);
    const g = this.gente.get(this.marcado); this.marca.visible = !!g; if (g) { const L = 1.3, z = g.pose === "deita" ? g.z - 1 : g.z, y = CHAO + (g.pose === "deita" ? 0.5 : 0.04), D = g.pose === "deita" ? 2.1 : L; [[0, D / 2, L + 0.12, 0.12], [0, -D / 2, L + 0.12, 0.12], [L / 2, 0, 0.12, D], [-L / 2, 0, 0.12, D]].forEach(([a, c, w, d], i) => this.marca.setMatrixAt(i, m1.makeScale(w, 0.08, d).setPosition(g.x + a, y, z + c))); this.marca.instanceMatrix.needsUpdate = true; }
    for (const o of [this.cabecas, this.pecas, this.avisos]) o.instanceMatrix.needsUpdate = true; this.pecas.instanceColor.needsUpdate = true; this.geoCabeca.attributes.aCel.needsUpdate = true;
    this.r.shadowMap.needsUpdate = !this.arrasto || k > 0; this.r.render(this.cena, this.lente); this.posicionar();
  }

  // ---------- câmera
  mirar() {
    const c = this.cam, l = this.lente, cb = Math.max(0, Math.min(this.W * 0.6, this.op.coberto?.() || 0)); l.aspect = this.W / this.H; l.setViewOffset(this.W, this.H, cb / 2, 0, this.W, this.H);
    l.position.set(c.x + Math.sin(c.az) * Math.cos(c.el) * c.d, CHAO + Math.sin(c.el) * c.d, c.z + Math.cos(c.az) * Math.cos(c.el) * c.d); l.lookAt(c.x, CHAO, c.z); l.updateMatrixWorld();
    if (this.copa) { v1.set(0.5, 14, 0.5); v2.set(c.x, CHAO + 1, c.z); const d = new T.Line3(l.position, v2).closestPointToPoint(v1, true, new T.Vector3()).distanceTo(v1); this.copa.visible = d > 7 || c.d > 48; }
  }
  raio(X, Y) { this.mirar(); this.lanca ||= new T.Raycaster(); this.lanca.setFromCamera(new T.Vector2((X / this.W) * 2 - 1, 1 - (Y / this.H) * 2), this.lente); return this.lanca.ray; }
  chaoEm(X, Y) { const r = this.raio(X, Y), p = new T.Vector3(); return r.direction.y < -0.02 && r.intersectPlane(new T.Plane(new T.Vector3(0, 1, 0), -CHAO), p) ? p : null; }
  quemEm(X, Y) { const r = this.raio(X, Y), cx = new T.Box3(), p = new T.Vector3(); let q = null, m = Infinity; for (const g of this.gente.values()) { const deita = g.pose === "deita", f = Math.max(0.45, this.cam.d / 130); cx.min.set(g.x - f, CHAO, deita ? g.z - 2 : g.z - f); cx.max.set(g.x + f, CHAO + (deita ? 1.1 : g.estado === "precisa" ? 2.4 + this.tamAviso : 2.2), deita ? g.z : g.z + f); if (r.intersectBox(cx, p)) { const d = p.distanceTo(r.origin) + Math.abs(r.distanceToPoint(v1.set(g.x, CHAO + 0.9, g.z))) * 3; if (d < m) { m = d; q = g.id; } } } return q; }
  prender() { const c = this.cam, b0 = this.caixa; if (!b0) return; c.x = Math.max(b0[0], Math.min(b0[2], c.x)); c.z = Math.max(b0[1], Math.min(b0[3], c.z)); c.d = Math.max(9, Math.min(this.longe * 1.5 || 200, c.d)); c.el = Math.max(0.3, Math.min(1.45, c.el)); }
  voar(ate) { this.voo = { t: semMovimento() ? 1 : 0, de: { ...this.cam }, ate: { ...this.cam, ...ate } }; this.acordar(); }
  tudo(ja) {
    if (!this.caixa || !this.W) return; const [x0, z0, x1, z1] = this.caixa, antes = { ...this.cam }, cb = Math.max(0, this.op.coberto?.() || 0), util = Math.max(0.35, 1 - cb / this.W), alvo = { x: (x0 + x1) / 2, z: (z0 + z1) / 2, az: 0.2, el: 0.84 }; Object.assign(this.cam, alvo);
    const cantos = [x0, x1].flatMap((x) => [z0, z1].map((z) => [x, 1, z])).concat([[0, 20, -2]], this.mapa.casas.filter((c) => c.norte).flatMap((c) => [[c.x, CHAO + 7, c.z], [c.x + c.w, CHAO + 7, c.z]])), meio = 1 - util; let a = 10, d = 600;
    const cabe = () => { this.mirar(); return cantos.every((p) => { v1.set(...p).project(this.lente); return Math.abs(v1.x + meio) < util * 0.97 && v1.y < 0.86 && v1.y > -0.97; }); };
    for (let volta = 0; volta < 5; volta++) { // acha a distância e depois centraliza o que sobrou de cada lado
      for (a = 10, d = 600; d - a > 0.05;) { this.cam.d = (a + d) / 2; if (cabe()) d = this.cam.d; else a = this.cam.d; } this.cam.d = d; this.mirar(); if (volta === 4) break;
      let e = 9, l = -9, bx = 9, t = -9; for (const p of cantos) { v1.set(...p).project(this.lente); e = Math.min(e, v1.x); l = Math.max(l, v1.x); bx = Math.min(bx, v1.y); t = Math.max(t, v1.y); } const k = d * 0.249, dx = ((e + l) / 2 + meio) * k * this.W / this.H, dz = ((bx + t) / 2 + 0.055) * k / Math.sin(alvo.el), sa = Math.sin(alvo.az), ca = Math.cos(alvo.az); this.cam.x += dx * ca - dz * sa; this.cam.z -= dx * sa + dz * ca; }
    alvo.x = this.cam.x; alvo.z = this.cam.z; alvo.d = this.longe = d; if (ja === true) { this.cam = alvo; this.voo = null; this.acordar(); } else { this.cam = antes; this.voar(alvo); }
  }
  focar(id) { const g = this.gente.get(id); if (!g) return; const f = g.fim || g; this.voar({ x: f.x, z: f.pose === "deita" ? f.z - 1 : f.z, d: Math.min(this.cam.d, 21), el: Math.min(this.cam.el, 0.6) }); }
  marcar(id) { const antes = this.marcado; this.marcado = id && this.gente.has(id) ? id : null; for (const q of [antes, this.marcado]) if (this.gente.has(q)) this.escrever(this.gente.get(q)); this.acordar(); }
  pairar(id) { if (id === this.sobre) return; const antes = this.sobre; this.sobre = id; this.r.domElement.style.cursor = id ? "pointer" : ""; for (const q of [antes, id]) if (this.gente.has(q)) this.escrever(this.gente.get(q)); this.acordar(); }
  falar(de, texto) { const g = this.gente.get(de); if (!g || !texto) return; this.relogios ||= new Map(); clearTimeout(this.relogios.get(de)); this.falas.set(de, String(texto).slice(0, 140)); this.escrever(g); this.relogios.set(de, setTimeout(() => { this.falas.delete(de); if (this.gente.has(de)) this.escrever(g); this.acordar(); }, 6000)); this.acordar(); }
  festejar(id) { const g = this.gente.get(id); if (g && !semMovimento()) { g.pulo = 0.7; this.acordar(); } }

  // ---------- entrada
  medir() { const w = this.el.clientWidth, h = this.el.clientHeight; if (!w || !h) return; const cresceu = !this.W; this.W = w; this.H = h; this.r.setSize(w, h); if (cresceu && this.caixa) this.tudo(true); this.acordar(); }
  ouvir() {
    this.fios = new AbortController(); const o = { signal: this.fios.signal }, c = this.r.domElement, em = (e) => { const r = c.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    c.addEventListener("contextmenu", (e) => e.preventDefault(), o);
    c.addEventListener("pointerdown", (e) => { if (e.button > 2 || this.arrasto) return; try { c.setPointerCapture(e.pointerId); } catch { /* ponteiro já solto */ } const [X, Y] = em(e); this.voo = null; this.arrasto = { gira: e.button === 2, X, Y, X0: X, Y0: Y, chao: this.chaoEm(X, Y), andou: false, botao: e.button }; this.acordar(); }, o);
    c.addEventListener("pointermove", (e) => {
      const [X, Y] = em(e), a = this.arrasto; if (!a) { this.pairar(this.quemEm(X, Y)); return; }
      if (!a.andou && Math.hypot(X - a.X0, Y - a.Y0) < 5) return; if (!a.andou) { a.andou = true; this.pairar(null); c.style.cursor = a.gira ? "move" : "grabbing"; }
      if (a.gira) { this.cam.az -= (X - a.X) * 0.006; this.cam.el += (Y - a.Y) * 0.005; } else { const p = this.chaoEm(X, Y); if (p && a.chao) { this.cam.x += a.chao.x - p.x; this.cam.z += a.chao.z - p.z; } } a.X = X; a.Y = Y; this.prender(); this.acordar();
    }, o);
    const solta = (e) => { const a = this.arrasto; if (!a) return; this.arrasto = null; c.style.cursor = ""; const [X, Y] = em(e); if (e.type === "pointerup" && !a.andou && a.botao === 0) { const id = this.quemEm(X, Y); if (id) this.op.escolher?.(id); } this.acordar(); }; c.addEventListener("pointerup", solta, o); c.addEventListener("pointercancel", solta, o);
    c.addEventListener("pointerleave", () => { if (!this.arrasto) this.pairar(null); }, o);
    c.addEventListener("wheel", (e) => { e.preventDefault(); const [X, Y] = em(e), a = this.chaoEm(X, Y); this.voo = null; this.cam.d *= Math.exp(Math.max(-240, Math.min(240, e.deltaY * (e.deltaMode ? 30 : 1))) * 0.0013); this.prender(); const p = this.chaoEm(X, Y); if (a && p) { this.cam.x += a.x - p.x; this.cam.z += a.z - p.z; this.prender(); } this.acordar(); }, { ...o, passive: false });
    document.addEventListener("visibilitychange", () => { if (document.hidden) { cancelAnimationFrame(this.quadro); this.quadro = 0; } else this.acordar(); }, o);
    window.addEventListener("yggdrasil-aparencia", () => { this.lerCores(); for (const x of [...this.gente.values(), ...this.projetos]) x.lw = 0; if (semMovimento()) for (const g of this.gente.values()) { if (g.rota) Object.assign(g, g.fim, { rota: null }); g.pulo = 0; } this.acordar(); }, o);
    window.addEventListener("yggdrasil-imagens", () => { if (this.lista.length) { this.vestir(); this.rotular(); this.acordar(); } }, o);
    document.fonts?.ready.then(() => { if (this.fim) return; for (const x of [...this.gente.values(), ...this.projetos]) x.lw = 0; this.acordar(); });
    this.olho = new ResizeObserver(() => this.medir()); this.olho.observe(this.el);
  }
  fechar() {
    if (this.fim) return; this.fim = true; cancelAnimationFrame(this.quadro); this.quadro = 0; this.fios.abort(); this.olho.disconnect(); for (const t of this.relogios?.values() || []) clearTimeout(t); for (const f of this.fotos.values()) f.onload = null;
    for (const o of [this.cabecas, this.pecas, this.avisos, this.marca]) o?.dispose(); for (const o of [this.terra?.geometry, this.copa?.geometry, this.cubo, this.geoCabeca, this.azulejos, this.tecido, this.aviso, this.matCabeca?.map, this.fosco, this.matPeca, this.matAviso, this.matMarca, this.matCabeca, this.sol.shadow]) o?.dispose();
    this.r.dispose(); this.r.forceContextLoss(); this.raiz.remove(); this.gente.clear(); this.lista = [];
  }
}
