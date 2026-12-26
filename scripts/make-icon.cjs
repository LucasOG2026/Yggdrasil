// Gera resources/icons/yggdrasil.png (512) e yggdrasil.ico (16..256, entradas PNG) a partir do SVG.
// Uso: npx electron scripts/make-icon.cjs
const { app, BrowserWindow } = require("electron");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const svg = fs.readFileSync(path.join(root, "src/renderer/assets/yggdrasil-mark.svg"), "utf-8");
const outDir = path.join(root, "resources/icons");
const SIZES = [16, 24, 32, 48, 64, 128, 256];

async function render(win, size) {
  const html = `<html><body style="margin:0;background:transparent">
    <img src="data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}" width="${size}" height="${size}"></body></html>`;
  await win.loadURL("data:text/html;base64," + Buffer.from(html).toString("base64"));
  await new Promise((r) => setTimeout(r, 150));
  const img = await win.webContents.capturePage({ x: 0, y: 0, width: size, height: size });
  return img.resize({ width: size, height: size, quality: "best" }).toPNG();
}

function ico(pngs) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(pngs.length, 4);
  const dir = Buffer.alloc(16 * pngs.length);
  let offset = 6 + dir.length;
  pngs.forEach(({ size, data }, i) => {
    const o = i * 16;
    dir.writeUInt8(size >= 256 ? 0 : size, o); dir.writeUInt8(size >= 256 ? 0 : size, o + 1);
    dir.writeUInt8(0, o + 2); dir.writeUInt8(0, o + 3);
    dir.writeUInt16LE(1, o + 4); dir.writeUInt16LE(32, o + 6);
    dir.writeUInt32LE(data.length, o + 8); dir.writeUInt32LE(offset, o + 12);
    offset += data.length;
  });
  return Buffer.concat([header, dir, ...pngs.map((p) => p.data)]);
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 512, height: 512, show: false, transparent: true, frame: false,
    useContentSize: true, webPreferences: { offscreen: true } });
  fs.mkdirSync(outDir, { recursive: true });
  win.setContentSize(512, 512);
  fs.writeFileSync(path.join(outDir, "yggdrasil.png"), await render(win, 512));
  const pngs = [];
  for (const s of SIZES) { win.setContentSize(s, s); pngs.push({ size: s, data: await render(win, s) }); }
  fs.writeFileSync(path.join(outDir, "yggdrasil.ico"), ico(pngs));
  console.log("ícones gerados em", outDir);
  app.quit();
});
