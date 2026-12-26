// A trama de cada projeto: um pano de tear com duas tinturas. Aparece igual na lista, na oficina e nas vistas do mundo.
export const TINTAS = ["#1F4E79", "#9E2B25", "#365E32", "#7A5C86", "#8A5E3C", "#2F6F86", "#A8553A", "#4A5551"];
const FIOS = ["#D9A32B", "#DDE1DC", "#C9CFCA", "#E3C77A"], ARES = [
  '<path d="M0 0h10v10H0zM10 10h10v10H10z"/>', '<path d="M0 3h20v4H0zM0 13h20v4H0z"/>', '<path d="M0 10L10 0h6L0 16zM20 10L10 20H4L20 4z"/>', '<path d="M10 2l8 8-8 8-8-8z"/>', '<path d="M3 0h4v20H3zM13 0h4v20h-4z"/>', '<path d="M0 5L5 0l5 5 5-5 5 5v5l-5-5-5 5-5-5-5 5z"/>'];
const CHAVE = "yggdrasil.tramas"; let mapa;
const ler = () => { try { const m = JSON.parse(localStorage.getItem(CHAVE)); return m && typeof m === "object" ? m : {}; } catch { return {}; } };
/** Cada projeto guarda o seu número: a cor é a mesma em toda tela e não muda quando outro projeto entra ou sai. */
function numero(id) {
  mapa ||= ler(); if (Number.isInteger(mapa[id])) return mapa[id];
  mapa = { ...ler(), ...mapa }; if (!Number.isInteger(mapa[id])) { const usados = new Set(Object.values(mapa)); let i = 0; while (usados.has(i)) i++; mapa[id] = i; try { localStorage.setItem(CHAVE, JSON.stringify(mapa)); } catch { /* vale só agora */ } } return mapa[id];
}
/** Tinta principal do projeto. `lista` (ids na ordem) só garante que os números saiam nessa ordem na primeira vez. */
export function tinta(id, lista) { if (lista) for (const x of lista) numero(x); return TINTAS[numero(id) % TINTAS.length]; }
let n = 0;
/** Elemento SVG da trama do projeto. */
export function trama(id, lista) {
  const cor = tinta(id, lista), i = numero(id), k = `tr${++n}`, d = document.createElement("div");
  d.innerHTML = `<svg class="trama" viewBox="0 0 30 30" aria-hidden="true"><defs><pattern id="${k}" width="20" height="20" patternUnits="userSpaceOnUse" patternTransform="scale(.5)"><rect width="20" height="20" fill="${cor}"/><g fill="${FIOS[(i + (i >> 3)) % FIOS.length]}">${ARES[(i + (i >> 3)) % ARES.length]}</g></pattern></defs><rect width="30" height="30" fill="url(#${k})"/></svg>`;
  return d.firstChild;
}
