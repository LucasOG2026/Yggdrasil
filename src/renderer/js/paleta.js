// A pessoa escolhe só a cor de fundo; daqui saem as outras, sempre com contraste suficiente para ler.
export const FUNDOS = [["#DDE1DC", "Lã"], ["#E8DFC9", "Areia"], ["#C9D6C3", "Musgo"], ["#C7D8E2", "Fiorde"], ["#E6D0CF", "Urze"], ["#D5CEE0", "Lavanda"], ["#2A312F", "Escuro"], ["#1F2C3A", "Noite"], ["#3A2A26", "Alcatrão"]];
const rgb = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)), hex = (v) => `#${v.map((x) => Math.round(Math.max(0, Math.min(255, x))).toString(16).padStart(2, "0")).join("")}`.toUpperCase();
export const mistura = (a, b, k) => { const x = rgb(a), y = rgb(b); return hex(x.map((v, i) => v + (y[i] - v) * k)); };
const lum = (c) => { const [r, g, b] = rgb(c).map((v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contraste = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const pior = (c, fundos) => Math.min(...fundos.map((f) => contraste(c, f)));
/** Leva `c` na direção do texto até atingir o contraste pedido em todos os fundos. */
const ajustar = (c, alvo, fundos, min) => { for (let k = 0; k <= 1; k += 0.05) { const m = mistura(c, alvo, k); if (pior(m, fundos) >= min) return m; } return alvo; };

export function paleta(fundo) {
  const claro = contraste("#000000", fundo) >= contraste("#FFFFFF", fundo), P = "#000000", B = "#FFFFFF";
  // Quanto mais no meio da escala, menos os painéis se afastam do fundo: sem isso o texto deixaria de ser legível em algum deles.
  const bg = fundo, raised = claro ? mistura(bg, B, 0.55) : lum(bg) > 0.06 ? mistura(bg, P, 0.12) : mistura(bg, B, 0.055), sunk = claro ? mistura(bg, B, 0.27) : mistura(bg, P, 0.14), barra = mistura(bg, claro ? B : P, claro ? 0.12 : 0.2), hover = claro ? mistura(bg, B, 0.34) : mistura(bg, P, 0.28);
  const barraF = claro && lum(bg) > 0.5 ? mistura(bg, P, 0.085) : barra, hoverF = claro && lum(bg) > 0.5 ? mistura(bg, P, 0.05) : hover, F = [bg, raised, sunk, barraF, hoverF];
  const puro = claro ? P : B, texto = ajustar(claro ? "#1E2523" : "#E6E9E3", puro, F, 7), dim = ajustar(mistura(texto, bg, 0.3), texto, F, 4.6), acao = ajustar(claro ? "#1F4E79" : "#8DB4D6", puro, F, 4.5);
  return { tema: claro ? "claro" : "escuro", cores: {
    bg, "bg-raised": raised, "bg-sunk": sunk, "bg-hover": hoverF, barra: barraF, line: mistura(bg, texto, 0.27), "line-strong": ajustar(mistura(bg, texto, 0.5), texto, [bg, raised], 3), text: texto, "text-dim": dim, "text-faint": dim,
    acao, "acao-forte": mistura(acao, claro ? P : B, 0.2), "acao-tinta": contraste("#FFFFFF", acao) > contraste("#10171C", acao) ? "#FFFFFF" : "#10171C", "acao-veu": mistura(bg, acao, 0.15), ok: ajustar(claro ? "#365E32" : "#A9C08A", puro, F, 4.5), err: ajustar(claro ? "#9E2B25" : "#EE9A8D", puro, F, 4.5), "err-veu": mistura(raised, claro ? "#9E2B25" : "#EE9A8D", 0.13) } };
}
