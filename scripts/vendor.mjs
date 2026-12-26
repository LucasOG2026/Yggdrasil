// Regera o three de src/renderer/vendor a partir do pacote do npm, com a licença dele.
// Uso: node scripts/vendor.mjs (só ao trocar a versão do three)
// Não regera xterm.js nem cm/: a versão exata com que foram gerados não foi registrada.
// Ao trocar algo em vendor, atualize também a licença ao lado, CREDITOS.md e THIRD_PARTY_NOTICES.txt.
import fs from "node:fs";

const V = "src/renderer/vendor";
fs.copyFileSync("node_modules/three/build/three.module.min.js", `${V}/three.module.min.js`);
fs.copyFileSync("node_modules/three/LICENSE", `${V}/three.LICENSE.txt`);
