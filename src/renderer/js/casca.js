// Casca do aplicativo: a barra no alto, igual nas duas telas. Cada tela coloca nela o lugar atual e os próprios botões.
import { clear, h } from "./ui.js";
import { painelAparencia } from "./aparencia.js";

export const VISTAS = [["mundo", "Mundo"], ["oficina", "Oficina"]];
export const vistaAtual = () => { try { return JSON.parse(localStorage.getItem("yggdrasil.modo")) === "oficina" ? "oficina" : "mundo"; } catch { return "mundo"; } };
const el = () => document.getElementById("barra");
export function irPara(v) { if (v === vistaAtual() && el().dataset.vista === v) return; try { localStorage.setItem("yggdrasil.modo", JSON.stringify(v)); } catch { /* segue só nesta sessão */ } window.dispatchEvent(new Event("yggdrasil-modo")); }

export function botaoBarra({ nome, dica, id, onClick }) { return h("button", { type: "button", title: dica || nome, dataset: id ? { k: id } : {}, onclick: onClick }, nome); }
/** Conteúdo da tela na barra. `onde`: texto ou elementos ao lado do nome da tela. `itens`: botões à direita (até cinco). Devolve os dois lugares. */
export function naBarra({ onde = [], itens = [] } = {}) { const b = el(), a = b.querySelector(".barra-onde"), c = b.querySelector(".barra-itens"); clear(a, onde); clear(c, itens); return { onde: a, itens: c }; }

export function montarBarra() {
  const v = vistaAtual(), b = el(); b.dataset.vista = v;
  clear(b, h("div.barra-vistas", VISTAS.map(([k, n], i) => { const x = botaoBarra({ nome: n, dica: `${n} (Alt+${i ? "O" : "M"})`, onClick: () => irPara(k) }); if (k === v) x.setAttribute("aria-current", "page"); return x; })), h("div.barra-onde"), h("div.barra-itens", botaoBarra({ nome: "Aparência", onClick: painelAparencia })));
}
window.addEventListener("keydown", (e) => { if (!e.altKey || e.ctrlKey || e.shiftKey) return; const v = { KeyM: "mundo", KeyO: "oficina" }[e.code]; if (v) { e.preventDefault(); irPara(v); } }, true);
