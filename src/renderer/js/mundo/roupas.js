// Peças da loja com forma própria. Peça nova = uma função no grupo certo e uma linha em catalogo.ts.
// Tronco: raio perto de 0,17, ombros em y = 0,5. Cabeça: centro em y = 0,17, raio 0,2.
const OURO = "#D9B23C", CREME = "#FFF8EC", PRETO = "#1D1C20";
const lados = (f) => { for (const s of [-1, 1]) f(s); };
const volta = (n, f) => { for (let i = 0; i < n; i++) f((i / n) * Math.PI * 2, i); };

export const TRONCO = {
  xadrez(t, o) { for (let i = 0; i < 4; i++) t.toro(0, 0.18 + i * 0.09, 0, 0.165, 0.009, o.cor2, Math.PI / 2); volta(10, (a) => t.cx(Math.sin(a) * 0.168, 0.31, Math.cos(a) * 0.168, 0.016, 0.3, 0.012, o.cor2, a, 0.002)); lados((s) => t.cx(s * 0.045, 0.545, 0.105, 0.075, 0.045, 0.04, o.cor, 0, 0.01, 0.4, s * -0.35)); },
  sueter(t, o) { t.toro(0, 0.555, 0, 0.088, 0.034, o.cor, Math.PI / 2); t.toro(0, 0.15, 0, 0.158, 0.024, o.cor2, Math.PI / 2); volta(12, (a, i) => { t.esf(Math.sin(a) * 0.17, 0.35 + (i % 2) * 0.04, Math.cos(a) * 0.17, 0.02, o.cor2, 1, 1, 1, 6); t.esf(Math.sin(a) * 0.17, 0.24, Math.cos(a) * 0.17, 0.012, CREME, 1, 1, 1, 6); }); },
  florida(t, o) { for (let i = 0; i < 16; i++) { const a = i * 2.4, y = 0.18 + ((i * 5) % 9) * 0.038; for (let k = 0; k < 4; k++) t.esf(Math.sin(a) * 0.17 + Math.sin(k * 1.57) * 0.016 * Math.cos(a), y + Math.cos(k * 1.57) * 0.016, Math.cos(a) * 0.17, 0.013, i % 2 ? o.cor2 : CREME, 1, 1, 0.8, 5); } lados((s) => t.cx(s * 0.055, 0.53, 0.115, 0.085, 0.045, 0.03, o.cor, 0, 0.01, 0.5, s * -0.5)); },
  quimono(t, o) { t.cil(0, 0.03, 0, 0.172, 0.215, 0.3, o.cor, 18); t.cil(0, 0.17, 0, 0.192, 0.192, 0.1, o.cor2, 22); lados((s) => t.cx(s * 0.045, 0.4, 0.165, 0.045, 0.34, 0.03, o.cor2, 0, 0.008, 0, s * 0.33)); t.cx(0, 0.18, -0.2, 0.2, 0.14, 0.07, o.cor2, 0, 0.02); },
  vestido(t, o) { t.cil(0, -0.02, 0, 0.165, 0.3, 0.4, o.cor, 22); t.toro(0, 0.17, 0, 0.165, 0.018, o.cor2, Math.PI / 2); t.cil(0, -0.205, 0, 0.299, 0.303, 0.03, o.cor2, 22); lados((s) => t.esf(s * 0.045, 0.17, 0.185, 0.03, o.cor2, 1.2, 0.8, 0.6, 8)); },
  couraca(t, o) { t.cap(0, 0.33, 0, 0.183, 0.14, o.cor); t.cx(0, 0.34, 0.182, 0.024, 0.28, 0.02, o.cor2, 0, 0.006); t.toro(0, 0.17, 0, 0.18, 0.024, o.cor2, Math.PI / 2); lados((s) => { t.esf(s * 0.205, 0.5, 0, 0.1, o.cor, 1, 0.75, 1.05, 12); t.toro(s * 0.205, 0.475, 0, 0.09, 0.012, o.cor2, Math.PI / 2); }); },
  regata(t, o) { t.toro(0, 0.17, 0, 0.165, 0.014, o.cor2, Math.PI / 2); t.toro(0, 0.55, 0, 0.09, 0.016, o.cor2, Math.PI / 2); t.cx(0, 0.34, 0.17, 0.03, 0.13, 0.012, o.cor2, 0, 0.002); t.cx(-0.022, 0.39, 0.168, 0.03, 0.03, 0.012, o.cor2, 0, 0.002); },
};
/** Cor da manga quando ela não acompanha o tronco. */
export const manga = (o, pele) => (o.modelo === "regata" || o.modelo === "vestido" ? pele : o.modelo === "colete" ? "#F4EEE2" : o.modelo === "couraca" ? "#5A5F68" : o.cor);

export const PERNAS = {
  bermuda(p, o, pele) { p.cap(0, -0.25, 0, 0.066, 0.3, pele); p.cil(0, -0.15, 0, 0.08, 0.092, 0.28, o.cor, 14); if (o.cor2) p.cil(0, -0.275, 0, 0.093, 0.094, 0.025, o.cor2, 14); },
  faixa(p, o) { p.cap(0, -0.25, 0, 0.077, 0.3, o.cor); lados((s) => p.cx(s * 0.076, -0.25, 0, 0.012, 0.36, 0.035, o.cor2, 0, 0.003)); },
  saia(p, o, pele) { p.cap(0, -0.25, 0, 0.066, 0.3, pele); },
};
/** Parte da peça de baixo que fica presa no tronco. */
export const CINTURA = { saia(t, o) { t.cil(0, -0.03, 0, 0.165, 0.275, 0.3, o.cor, 22); if (o.cor2) t.cil(0, -0.165, 0, 0.273, 0.278, 0.03, o.cor2, 22); } };

export const PES = {
  "bota-alta"(p, o) { p.cx(0, -0.5, 0.035, 0.14, 0.1, 0.25, o.cor, 0, 0.035); p.cil(0, -0.4, 0, 0.09, 0.08, 0.22, o.cor, 14); p.cil(0, -0.3, 0, 0.096, 0.094, 0.035, o.cor2, 14); p.cx(0, -0.545, 0.035, 0.145, 0.024, 0.26, PRETO, 0, 0.008); },
  chinelo(p, o, pele) { p.cx(0, -0.512, 0.035, 0.115, 0.06, 0.22, pele, 0, 0.028); p.cx(0, -0.545, 0.035, 0.14, 0.024, 0.26, o.cor, 0, 0.01); p.cx(0, -0.485, 0.075, 0.128, 0.022, 0.035, o.cor2, 0, 0.006); },
  patins(p, o) { p.cx(0, -0.45, 0.02, 0.135, 0.13, 0.22, o.cor, 0, 0.035); p.cil(0, -0.36, 0, 0.088, 0.082, 0.1, o.cor, 14); p.cx(0, -0.4, 0.115, 0.07, 0.04, 0.02, o.cor2, 0, 0.005); lados((a) => lados((b) => p.cil(a * 0.045, -0.53, 0.02 + b * 0.075, 0.028, 0.028, 0.03, o.cor2, 10, 0, Math.PI / 2))); },
};

/** Chapéus que escondem o alto do cabelo. */
export const COBRE = new Set(["gorro", "capacete", "bone", "chapeu", "viking", "mago", "cartola", "cozinheiro", "abobora", "touca-bicho", "cowboy"]);
export const CABECA = {
  viking(c, o) { c.esf(0, 0.255, -0.015, 0.224, o.cor, 1, 0.78, 1, 18); c.toro(0, 0.245, -0.01, 0.212, 0.02, o.cor2, Math.PI / 2 + 0.05); c.cx(0, 0.215, 0.208, 0.03, 0.1, 0.022, o.cor2, 0, 0.006); lados((s) => { for (let i = 0; i < 8; i++) c.esf(s * (0.2 + Math.sin(i * 0.28) * 0.09), 0.3 + i * 0.026, -0.015, 0.042 - i * 0.0046, i > 5 ? "#C9B78C" : "#F4EAD0", 1, 1, 1, 8); }); },
  mago(c, o) { c.cil(0, 0.29, -0.01, 0.35, 0.37, 0.022, o.cor, 28, -0.05); c.cil(0, 0.4, -0.02, 0.12, 0.205, 0.22, o.cor, 20); c.cil(0.015, 0.575, -0.04, 0.055, 0.12, 0.15, o.cor, 16, -0.15, -0.12); c.cil(0.06, 0.69, -0.07, 0.004, 0.055, 0.14, o.cor, 12, -0.35, -0.5); c.cil(0, 0.325, -0.012, 0.202, 0.208, 0.045, o.cor2, 20); for (const [x, y, z] of [[-0.06, 0.44, 0.135], [0.08, 0.5, 0.085], [0.02, 0.6, 0.05]]) c.esf(x, y, z, 0.02, o.cor2, 1, 1, 0.6, 5); },
  cartola(c, o) { c.cil(0, 0.31, -0.01, 0.29, 0.3, 0.022, o.cor, 28); c.cil(0, 0.45, -0.01, 0.205, 0.185, 0.27, o.cor, 24); c.cil(0, 0.35, -0.01, 0.19, 0.19, 0.055, o.cor2, 24); },
  cowboy(c, o) { c.cil(0, 0.3, -0.01, 0.27, 0.29, 0.022, o.cor, 26); lados((s) => c.esf(s * 0.27, 0.325, -0.01, 0.07, o.cor, 0.9, 0.55, 2.5, 12)); c.cil(0, 0.385, -0.01, 0.145, 0.2, 0.17, o.cor, 20); lados((s) => c.esf(s * 0.07, 0.465, -0.01, 0.075, o.cor, 0.9, 0.5, 1.5, 10)); c.cil(0, 0.33, -0.01, 0.2, 0.206, 0.035, o.cor2, 20); },
  cozinheiro(c, o) { c.cil(0, 0.34, -0.01, 0.2, 0.2, 0.13, o.cor, 22); volta(7, (a) => c.esf(Math.sin(a) * 0.12, 0.46, Math.cos(a) * 0.12 - 0.01, 0.105, o.cor, 1, 0.9, 1, 10)); c.esf(0, 0.51, -0.01, 0.13, o.cor, 1, 0.8, 1, 12); },
  "touca-bicho"(c, o) { c.esf(0, 0.255, -0.015, 0.222, o.cor, 1, 0.78, 1, 18); c.toro(0, 0.25, -0.01, 0.2, 0.03, o.cor2, Math.PI / 2 + 0.08); lados((s) => { c.cil(s * 0.12, 0.445, -0.01, 0.004, 0.065, 0.13, o.cor, 8, 0, -s * 0.3); c.cil(s * 0.12, 0.435, 0.018, 0.003, 0.038, 0.09, o.cor2, 8, 0, -s * 0.3); }); },
  abobora(c, o) { volta(10, (a) => c.esf(Math.sin(a) * 0.1, 0.36, Math.cos(a) * 0.1 - 0.01, 0.13, o.cor, 1, 0.95, 1, 10)); c.cil(0, 0.5, -0.01, 0.018, 0.03, 0.09, o.cor2, 8, 0.2); lados((s) => c.cil(s * 0.055, 0.375, 0.215, 0.003, 0.03, 0.02, PRETO, 3, Math.PI / 2)); c.cx(0, 0.315, 0.215, 0.11, 0.022, 0.02, PRETO, 0, 0.004); },
  flores(c, o) { volta(11, (a, i) => { const x = Math.sin(a) * 0.205, z = Math.cos(a) * 0.195 - 0.015; c.esf(x, 0.31, z, 0.036, i % 2 ? o.cor : o.cor2, 1, 1, 1, 8); c.esf(x * 1.13, 0.318, z * 1.13, 0.014, "#F2D37A", 1, 1, 1, 6); c.esf(Math.sin(a + 0.28) * 0.205, 0.3, Math.cos(a + 0.28) * 0.195 - 0.015, 0.024, "#6E8F4E", 1, 0.7, 1, 6); }); },
  laco(c, o) { c.toro(0, 0.19, -0.02, 0.222, 0.012, o.cor, 0, 0, Math.PI); lados((s) => c.esf(s * 0.07, 0.425, 0.0, 0.062, o.cor, 1.25, 0.85, 0.55, 10)); c.esf(0, 0.425, 0.01, 0.03, o.cor2, 1, 1, 0.9, 8); },
};

export const ROSTO = {
  monoculo(c, o) { c.toro(0.074, 0.175, 0.195, 0.05, 0.009, o.cor); for (let i = 0; i < 6; i++) c.esf(0.128 + i * 0.008, 0.15 - i * 0.027, 0.165 - i * 0.012, 0.006, o.cor, 1, 1, 1, 5); },
  bigode(c, o) { lados((s) => { c.cap(s * 0.036, 0.128, 0.19, 0.016, 0.045, o.cor, 0, s * 1.25); c.esf(s * 0.075, 0.13, 0.176, 0.013, o.cor, 1, 1, 1, 7); c.esf(s * 0.086, 0.146, 0.17, 0.009, o.cor, 1, 1, 1, 6); }); },
  "tapa-olho"(c, o) { c.esf(-0.072, 0.176, 0.176, 0.05, o.cor, 1, 1.05, 0.45, 10); c.toro(0, 0.2, 0, 0.202, 0.008, o.cor, Math.PI / 2 + 0.12, -0.28); },
  "oculos-coracao"(c, o) { lados((s) => { const x = s * 0.074; lados((b) => c.esf(x + b * 0.021, 0.19, 0.198, 0.03, o.cor, 1, 1, 0.4, 9)); c.cx(x, 0.168, 0.199, 0.046, 0.046, 0.02, o.cor, 0, 0.006, 0, Math.PI / 4); c.cx(s * 0.155, 0.185, 0.1, 0.01, 0.012, 0.2, o.cor, 0, 0.002); }); c.cx(0, 0.186, 0.202, 0.04, 0.01, 0.01, o.cor, 0, 0.002); },
  "oculos-pixel"(c, o) { c.cx(0, 0.2, 0.202, 0.25, 0.022, 0.02, o.cor, 0, 0); lados((s) => { c.cx(s * 0.072, 0.178, 0.202, 0.1, 0.03, 0.02, o.cor, 0, 0); c.cx(s * 0.072, 0.154, 0.202, 0.06, 0.022, 0.02, o.cor, 0, 0); c.cx(s * 0.072 - 0.025, 0.184, 0.214, 0.018, 0.018, 0.004, "#FFFFFF", 0, 0); c.cx(s * 0.155, 0.2, 0.1, 0.01, 0.018, 0.2, o.cor, 0, 0); }); },
  pintura(c, o) { lados((s) => { for (let i = 0; i < 2; i++) c.cx(s * 0.105, 0.128 - i * 0.026, 0.158 - i * 0.006, 0.062, 0.013, 0.02, i ? o.cor2 : o.cor, s * 0.55, 0.003); }); },
};

export const ACESSORIO = {
  asas(t, o) { lados((s) => { for (let i = 0; i < 6; i++) t.cap(s * (0.13 + i * 0.05), 0.5 - i * 0.012, -0.22 - i * 0.008, 0.032, 0.36 - i * 0.045, i % 2 ? o.cor2 : o.cor, 0, s * (0.35 + i * 0.2)); t.esf(s * 0.1, 0.42, -0.19, 0.06, o.cor, 1, 1.2, 0.7, 9); }); },
  borboleta(t, o) { lados((s) => t.esf(s * 0.05, 0.525, 0.15, 0.042, o.cor, 1.2, 0.85, 0.5, 10)); t.cx(0, 0.525, 0.165, 0.032, 0.042, 0.03, o.cor2, 0, 0.008); },
  cracha(t, o) { lados((s) => t.cx(s * 0.055, 0.45, 0.158, 0.014, 0.22, 0.012, o.cor, 0, 0.003, 0, s * -0.42)); t.cx(0, 0.3, 0.185, 0.1, 0.13, 0.012, "#FBFAF5", 0, 0.004); t.cx(0, 0.35, 0.193, 0.1, 0.03, 0.006, o.cor, 0, 0); t.esf(-0.02, 0.305, 0.193, 0.018, o.cor2, 1, 1, 0.4, 8); },
  aljava(t, o) { t.cil(0.05, 0.36, -0.23, 0.07, 0.06, 0.42, o.cor, 14, 0, -0.35); t.cx(0, 0.35, 0.168, 0.04, 0.44, 0.02, o.cor, 0, 0.005, 0, 0.75); for (let i = 0; i < 4; i++) { const x = 0.11 + (i % 2) * 0.045, z = -0.25 + ((i / 2) | 0) * 0.045; t.cil(x + 0.02, 0.6, z, 0.006, 0.006, 0.16, "#C9A57A", 5, 0, -0.35); t.cx(x + 0.045, 0.67, z, 0.03, 0.07, 0.008, o.cor2, 0, 0.002, 0, -0.35); } },
  colar(t, o) { volta(20, (a, i) => { const y = 0.5 - 0.05 * Math.cos(a), r = Math.sqrt(0.0289 - (y - 0.42) ** 2) + 0.008; t.esf(Math.sin(a) * r, y, Math.cos(a) * r, 0.02, i % 2 ? o.cor : o.cor2, 1, 1, 1, 7); }); t.esf(0, 0.405, 0.18, 0.034, o.cor, 0.8, 1.2, 0.5, 8); },
};
