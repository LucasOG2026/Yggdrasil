// Empacota o processo principal (Electron) e a CLI `ygg` com esbuild.
// Módulos nativos (node-pty) e o próprio electron ficam de fora do bundle.
import { build } from "esbuild";

const common = {
  bundle: true,
  platform: "node",
  target: "node22",
  format: "cjs",
  sourcemap: true,
  external: ["electron", "node-pty"],
  logLevel: "info",
};

await build({ ...common, entryPoints: ["src/main/index.ts"], outfile: "out/main/index.js" });
await build({ ...common, entryPoints: ["src/main/server-only.ts"], outfile: "out/main/server-only.js" });
await build({ ...common, entryPoints: ["src/cli/ygg.ts"], outfile: "resources/cli/ygg.js", sourcemap: false });
