// Ergue o cenário: chão, pisos, paredes, telhados, móveis e quartos.
import { T, Malha, texturaPiso } from "./malha.js";
import { MOVEIS } from "./moveis.js";
import { Ilha } from "./ilha.js";

export const ALT = 2.9;
const clarear = (c, f) => new T.Color(c).lerp(new T.Color("#FBF6EC"), f).getStyle();

export function materiais() {
  const v = ({ roughness, metalness, ...o } = {}) => new T.MeshLambertMaterial({ vertexColors: true, ...o });
  return { fosco: v(), parede: v({ roughness: 0.95 }), brilho: new T.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
    vidro: v({ transparent: true, opacity: 0.24, roughness: 0.1, depthWrite: false, side: T.DoubleSide }), agua: v({ transparent: true, opacity: 0.8, roughness: 0.08 }), pisos: {} };
}

const OURO = "#4A3A30", PEDRA = "#A5A69E", TORA = "#8A5E3C", VIGA = "#3D3029";
/** Cabeça de dragão entalhada, olhando para +x. */
function dragao(m, x, y, z, giro, esc = 1) {
  m.em(x, y, z, giro, (q) => { for (let i = 0; i < 5; i++) q.cx(i * 0.2, i * 0.27, 0, 0.42 - i * 0.03, 0.36, 0.26 - i * 0.015, i % 2 ? "#7A5534" : "#8B623C", 0, 0.05, 0, -0.55); q.cx(1.08, 1.3, 0, 0.62, 0.26, 0.27, "#8B623C", 0, 0.06, 0, -0.1); q.cx(1.12, 1.1, 0, 0.46, 0.09, 0.2, "#7A5534", 0, 0.03, 0, -0.28);
    for (const s of [-1, 1]) { q.cil(0.72, 1.55, s * 0.1, 0.008, 0.055, 0.42, OURO, 6, 0, 0.7); q.esf(1.12, 1.39, s * 0.12, 0.045, OURO, 1, 1, 1, 6); } }, esc);
}
/** Duas águas com fiadas de telha, cumeeira dourada e dragões nas pontas. A cumeeira corre no eixo x. */
function telhado(m, comp, vao, cor) {
  const beira = 0.55, meia = vao / 2 + beira, alt = Math.min(7.5, meia * 0.5), ang = Math.atan2(alt, meia), l = Math.hypot(alt, meia), n = Math.max(6, Math.round(l / 0.95)), passo = l / n, C = new T.Color(), L = comp + beira * 2;
  m.cx(0, 0.06, 0, comp + 0.1, 0.12, vao + 0.1, "#8A6242", 0, 0);
  for (const s of [-1, 1]) for (let i = 0; i < n; i++) { const t = (i + 0.5) / n, z = s * meia * (1 - t), y = alt * t; C.copy(cor).offsetHSL(0, 0, i % 2 ? 0.01 : -0.012); m.cx(0, y + 0.1, z, L, 0.12, passo * 1.12, `#${C.getHexString()}`, 0, 0.03, s * (ang + 0.05)); }
  // oitões de madeira
  const g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute([0, 0, -vao / 2, 0, 0, vao / 2, 0, alt * (vao / 2 / meia), 0], 3)); g.setAttribute("normal", new T.Float32BufferAttribute([1, 0, 0, 1, 0, 0, 1, 0, 0], 3));
  m.geo(g, comp / 2, 0.05, 0, "#9A7048", 0, Math.PI, 0); m.geo(g, comp / 2, 0.05, 0, "#9A7048"); m.geo(g, -comp / 2, 0.05, 0, "#9A7048", 0, Math.PI, 0); m.geo(g, -comp / 2, 0.05, 0, "#9A7048"); g.dispose();
  for (const s of [-1, 1]) { for (const q of [-1, 1]) m.cx(s * (L / 2 + 0.04), alt / 2 + 0.14, q * meia / 2, 0.16, 0.34, l + 0.3, OURO, 0, 0.03, q * ang); dragao(m, s * (L / 2 - 0.35), alt + 0.15, 0, s > 0 ? 0 : Math.PI, 1.25); }
  m.cx(0, alt + 0.2, 0, L, 0.26, 0.42, OURO, 0, 0.06);
}

export function erguer(planta, mat) {
  const raiz = new T.Group(), partes = { raiz, paredes: new T.Group(), telhados: new Map(), placas: [] };
  const pisoMat = (t) => (mat.pisos[t] ||= new T.MeshLambertMaterial({ vertexColors: true, map: texturaPiso(t) }));
  partes.ilha = new Ilha(planta, mat, pisoMat("grama")); raiz.add(partes.ilha.raiz);
  const porTipo = {};
  planta.pisos.forEach((p, i) => { const m = (porTipo[p.tipo] ||= new Malha()); m.geo(new T.PlaneGeometry(p.x1 - p.x0, p.z1 - p.z0), (p.x0 + p.x1) / 2, p.rua ? 0.004 + (p.x1 - p.x0 > p.z1 - p.z0 ? 0.006 : 0) : 0.028 + (p.nivel || 0) * 0.006, (p.z0 + p.z1) / 2, p.tipo === "carpete" ? clarear(p.cor, 0.35) : p.cor, -Math.PI / 2); });
  for (const [t, m] of Object.entries(porTipo)) raiz.add(m.malha(pisoMat(t), false));

  // Paredes: ficam num grupo à parte, que a câmera de cima abaixa para mostrar o interior.
  const par = new Malha(), vid = new Malha(), predioDe = new Map(planta.predios.map((p) => [p.id, p]));
  for (const p of planta.predios) for (const [x, z] of [[p.x0, p.z0], [p.x1, p.z0], [p.x0, p.z1], [p.x1, p.z1]]) { par.cx(x, ALT / 2, z, 0.42, ALT, 0.42, VIGA, 0, 0.05); for (const y of [0.5, 2.5]) par.cx(x, y, z, 0.48, 0.12, 0.48, OURO, 0, 0.03); }
  for (const p of planta.paredes) {
    const w = p.x1 - p.x0, d = p.z1 - p.z0, x = (p.x0 + p.x1) / 2, z = (p.z0 + p.z1) / 2, horiz = w > d, comp = horiz ? w : d, cor = p.tipo === "divisoria" ? "#D9C3A0" : TORA;
    const cx = (y, h, c, e = 0) => par.cx(x, y, z, w + (horiz ? 0 : e), h, d + (horiz ? e : 0), c, 0, 0);
    if (p.tipo === "janela") {
      cx(0.2, 0.4, PEDRA, 0.12); cx(0.65, 0.5, cor); cx(2.65, 0.5, VIGA); cx(0.92, 0.06, VIGA, 0.12);
      const n = Math.max(1, Math.round(comp / 2.4)), passo = comp / n, pr = predioDe.get(p.predio), fora = horiz ? (Math.abs(z - pr.z0) < 0.2 ? -1 : Math.abs(z - pr.z1) < 0.2 ? 1 : 0) : Math.abs(x - pr.x0) < 0.2 ? -1 : Math.abs(x - pr.x1) < 0.2 ? 1 : 0;
      for (let i = 0; i <= n; i++) { const o = -comp / 2 + i * passo, l = i === 0 || i === n ? 0.24 : 0.3, oo = Math.max(-comp / 2 + 0.12, Math.min(comp / 2 - 0.12, o)), px = x + (horiz ? oo : 0), pz = z + (horiz ? 0 : oo); par.cx(px, 1.67, pz, horiz ? l : w, 1.46, horiz ? d : l, cor, 0, 0);
        // escudos do lado de fora, na cor do salão
        if (fora && i && i < n) { const e = fora * 0.16; par.em(px + (horiz ? 0 : e), 1.75, pz + (horiz ? e : 0), horiz ? 0 : Math.PI / 2, (q) => { q.cil(0, 0, 0, 0.42, 0.42, 0.07, OURO, 16, Math.PI / 2); q.cil(0, 0, 0, 0.36, 0.36, 0.1, i % 2 ? p.cor : "#EFE3C8", 16, Math.PI / 2); q.cx(0, 0, 0, 0.7, 0.1, 0.115, i % 2 ? "#EFE3C8" : p.cor, 0, 0); q.esf(0, 0, 0, 0.1, OURO, 1, 1, 1, 8); }); } }
      vid.cx(x, 1.67, z, horiz ? w : 0.03, 1.46, horiz ? 0.03 : d, "#BFDCE6", 0, 0);
    } else if (p.tipo === "vidro") {
      cx(0.3, 0.6, "#EADFCB"); cx(ALT - 0.08, 0.16, "#D9B68C"); vid.cx(x, 1.68, z, horiz ? w : 0.03, 2.16, horiz ? 0.03 : d, "#CFE6EA", 0, 0);
      const n = Math.max(1, Math.round(comp / 1.6)); for (let i = 0; i <= n; i++) { const o = Math.max(-comp / 2 + 0.03, Math.min(comp / 2 - 0.03, -comp / 2 + (i * comp) / n)); par.cx(x + (horiz ? o : 0), 1.68, z + (horiz ? 0 : o), 0.06, 2.16, 0.06, "#D9B68C", 0, 0); }
    } else { cx(ALT / 2, ALT, cor); if (p.tipo === "cheia") { cx(0.2, 0.4, PEDRA, 0.12); for (const y of [0.9, 1.5, 2.1]) cx(y, 0.05, VIGA, 0.03); } }
    if (p.tipo === "divisoria") cx(0.07, 0.14, VIGA, 0.03); cx(ALT + 0.02, 0.06, p.tipo === "divisoria" || p.tipo === "vidro" ? VIGA : OURO, 0.05);
  }
  partes.paredes.add(par.malha(mat.parede), vid.malha(mat.vidro, false)); partes.paredes.children[1].renderOrder = 2; raiz.add(partes.paredes);

  // O que fica dentro dos salões vai numa malha à parte: com os telhados postos, vista de cima, ela nem é desenhada.
  const camadas = [0, 1].map(() => [new Malha(), new Malha(), new Malha()]), luzes = new Malha(), coberto = (o) => planta.predios.some((p) => o.x > p.x0 && o.x < p.x1 && o.z > p.z0 && o.z < p.z1);
  for (const o of planta.moveis) { const [fos, bri, agu] = camadas[coberto(o) ? 1 : 0]; if (o.t === "luminaria-teto") { luzes.em(o.x, 0, o.z, o.r, (m) => MOVEIS[o.t](m, o, m)); continue; } const f = MOVEIS[o.t]; if (!f) { console.warn("[mundo] móvel sem forma:", o.t); continue; } for (const m of [fos, bri, agu]) m.pilha.push(m.base.clone().multiply(new T.Matrix4().makeRotationY(o.r).setPosition(o.x, 0.03, o.z)).scale(new T.Vector3().setScalar(o.esc || 1))); f(fos, o, bri, agu); for (const m of [fos, bri, agu]) m.pilha.pop(); }
  partes.dentro = new T.Group(); [raiz, partes.dentro].forEach((g, i) => { const [fos, bri, agu] = camadas[i]; g.add(fos.malha(mat.fosco), bri.malha(mat.brilho, false), agu.malha(mat.agua, false)); }); raiz.add(partes.dentro);

  // Luz dos postes no chão, à noite.
  const poca = document.createElement("canvas"); poca.width = poca.height = 128; const kp = poca.getContext("2d"), gp = kp.createRadialGradient(64, 64, 4, 64, 64, 64); gp.addColorStop(0, "rgba(255,214,140,.85)"); gp.addColorStop(0.45, "rgba(255,196,110,.32)"); gp.addColorStop(1, "rgba(255,190,100,0)"); kp.fillStyle = gp; kp.fillRect(0, 0, 128, 128);
  const postes = planta.moveis.filter((o) => ["poste", "braseiro", "luminaria-teto"].includes(o.t)), tp = new T.CanvasTexture(poca); tp.colorSpace = T.SRGBColorSpace;
  partes.pocas = new T.InstancedMesh(new T.PlaneGeometry(9, 9).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ map: tp, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false, toneMapped: false }), Math.max(1, postes.length)); partes.pocas.count = postes.length; partes.pocas.frustumCulled = false;
  postes.forEach((o, i) => partes.pocas.setMatrixAt(i, new T.Matrix4().makeTranslation(o.x, 0.07, o.z))); raiz.add(partes.pocas);
  partes.teto = new T.Group(); partes.teto.add(luzes.malha(mat.brilho, false)); partes.teto.visible = false; raiz.add(partes.teto);

  // Telhados de duas águas: na vista de cima baixam até sumir quando a câmera chega perto.
  partes.cobertura = new T.Group(); partes.cobertura.position.y = ALT; raiz.add(partes.cobertura);
  for (const p of planta.predios) {
    const m = new Malha(), w = p.x1 - p.x0, d = p.z1 - p.z0, x = (p.x0 + p.x1) / 2, z = (p.z0 + p.z1) / 2, c = new T.Color(["#3F3935", "#74854B", "#66737A", "#8E3B2C"][planta.predios.indexOf(p) % 4]);
    const comp = Math.max(w, d), vao = Math.min(w, d), naves = Math.max(1, Math.round(vao / 21)); // prédio muito fundo ganha várias naves lado a lado
    m.em(x, 0, z, w >= d ? 0 : Math.PI / 2, (q) => { for (let i = 0; i < naves; i++) q.em(0, 0, (i - (naves - 1) / 2) * (vao / naves), 0, (r) => telhado(r, comp, vao / naves, c)); });
    // chaminé: a fumaça sai daqui quando há gente trabalhando no salão
    { const larg = vao / naves, zn = -((naves - 1) / 2) * larg, alto = Math.min(7.5, (larg / 2 + 0.55) * 0.5), u = comp * 0.24, [cx, cz] = w >= d ? [x + u, z + zn] : [x + zn, z - u]; m.cx(cx, alto + 0.5, cz, 1.1, 2.4, 1.1, "#8F9088", 0, 0.05); m.cx(cx, alto + 1.75, cz, 1.35, 0.25, 1.35, "#6F706A", 0, 0.04); p.fumo = { x: cx, y: ALT + alto + 2, z: cz }; }
    const g = m.malha(mat.fosco); partes.telhados.set(p.id, g); partes.cobertura.add(g);
    // tábua com o nome do salão e a função
    const cv = document.createElement("canvas"); cv.width = 1024; cv.height = 208; const k = cv.getContext("2d"); k.fillStyle = "#3D3029"; k.fillRect(0, 0, 1024, 208);
    k.textAlign = "center"; k.textBaseline = "middle"; k.fillStyle = "#F0F2EE"; k.font = "700 88px 'Schibsted Grotesk', sans-serif"; k.fillText(p.nome, 512, p.mito ? 80 : 108, 940); if (p.mito) { k.fillStyle = "#C9CFCA"; k.font = "400 48px 'Schibsted Grotesk', sans-serif"; k.fillText(p.mito, 512, 160, 940); }
    const t = new T.CanvasTexture(cv); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8;
    const s = new T.Mesh(new T.PlaneGeometry(5.4, 1.1), new T.MeshBasicMaterial({ map: t, transparent: true, toneMapped: false })), dx = p.porta[0] - x, dz = p.porta[1] - z, lado = Math.abs(dx) > Math.abs(dz) ? [Math.sign(dx), 0] : [0, Math.sign(dz)];
    s.position.set(lado[0] ? (lado[0] > 0 ? p.x1 : p.x0) + lado[0] * 0.95 : x, ALT + 0.3, lado[1] ? (lado[1] > 0 ? p.z1 : p.z0) + lado[1] * 0.95 : z); s.rotation.y = Math.atan2(lado[0], lado[1]); partes.placas.push(s); raiz.add(s);
  }
  return partes;
}

/** Quartos: móveis simples de fábrica, trocados pelo que cada agente comprou. */
export function mobiliar(planta, dados, mat) {
  const f = new Malha(), b = new Malha(), a = new Malha(), it = new Map(dados.loja.map((i) => [i.id, i])), g = new T.Group();
  const por = (modelo, l, o) => { const fn = MOVEIS[modelo]; if (!fn) return; for (const m of [f, b, a]) m.pilha.push(new T.Matrix4().makeRotationY(l.r).setPosition(l.x, 0.05, l.z)); fn(f, o, b, a); for (const m of [f, b, a]) m.pilha.pop(); };
  for (const ag of dados.agentes) {
    const q = planta.lugares.quartos[ag.id]; if (!q) continue;
    const [c1, c2] = ag.persona.cores, tem = (e) => it.get(ag.quarto[e]), w = q.x1 - q.x0, d = q.z1 - q.z0;
    f.geo(new T.PlaneGeometry(w - 0.2, d - 0.2), (q.x0 + q.x1) / 2, 0.045, (q.z0 + q.z1) / 2, clarear(c1, 0.72), -Math.PI / 2);
    const usa = (e, padrao, op) => { const i = tem(e); if (i) por(i.modelo === "mesa" ? "mesa-quarto" : i.modelo, i.modelo === "poltrona" ? { ...q.itens[e], r: q.itens[e].r + Math.PI } : q.itens[e], { ...i, n: 1, x: ag.numero }); else if (padrao) por(padrao, q.itens[e], { n: 1, ...op }); };
    usa("cama", "cama", { cor: clarear(c1, 0.35), cor2: "#C9A57A" }); usa("mesa", "mesa-quarto", { cor: "#D9B68C" }); usa("cadeira", "cadeira", { madeira: true });
    usa("luz", "luminaria", {}); for (const e of ["quadro", "tapete", "planta", "estante", "pessoal"]) usa(e);
    // faixa pintada na parede do fundo com a cor da pessoa
    const l = q.itens.quadro; f.em(l.x, 0, l.z, l.r, (m) => m.cx(0, 0.62, -0.02, w - 0.24, 1.1, 0.03, clarear(c1, 0.3), 0, 0));
  }
  g.add(f.malha(mat.fosco), b.malha(mat.brilho, false), a.malha(mat.agua, false));
  return g;
}
