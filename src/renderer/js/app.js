// Entrada do aplicativo: abre o mundo 3D ou a oficina (canvas de terminais), conforme a última escolha.
import "./aparencia.js";
import { irPara, montarBarra, vistaAtual } from "./casca.js";
import { clear, errorBox, h } from "./ui.js";

window.addEventListener("yggdrasil-modo", () => abrir());

let fechar = null, vez = 0;
async function abrir() {
  const eu = ++vez, main = document.getElementById("main"), vista = vistaAtual();
  if (typeof fechar === "function") { try { fechar(); } catch (e) { console.error("Ao fechar a vista", e); } } fechar = null;
  montarBarra(); clear(main, h("div.loading", "Carregando…"));
  try {
    const mod = await import(vista === "oficina" ? "./views/canvas.js" : "./views/mundo.js"); if (eu !== vez) return;
    clear(main); const f = await mod.render(main); if (eu !== vez) { f?.(); return; } fechar = f;
  } catch (err) {
    console.error(err); if (eu !== vez) return; clear(main, errorBox(err, abrir));
    if (vista === "mundo") main.append(h("button.btn", { type: "button", style: { margin: "0 24px" }, onclick: () => irPara("oficina") }, "Abrir a oficina"));
  }
}
abrir();
