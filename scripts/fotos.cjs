// Fotografa o Yggdrasil sem abrir janela. Variáveis: FOTOS_URL, FOTOS_PASTA, FOTOS_ROTEIRO (e TAMANHO, ex.: 1600x950; MIC_WAV usa um arquivo como microfone).
// O roteiro é uma função async (foto, js, espera) => {}.
const { app, BrowserWindow } = require("electron");
const fs = require("node:fs"), path = require("node:path");
const { FOTOS_URL: url, FOTOS_PASTA: pasta, FOTOS_ROTEIRO: roteiro } = process.env; // o Electron recusa URL na linha de comando
app.setPath("userData", path.join(pasta, "_perfil"));
const LOG = path.join(pasta, "_log.txt"); fs.writeFileSync(LOG, ""); const log = console.log; console.log = (...a) => { fs.appendFileSync(LOG, a.map((x) => x?.stack || String(x)).join(" ") + "\n"); log(...a); };
process.on("uncaughtException", (e) => { console.log("ERRO", e); app.exit(1); });
app.commandLine.appendSwitch("disable-features", "CalculateNativeWinOcclusion");
if (process.env.MIC_WAV) { for (const c of ["use-fake-ui-for-media-stream", "use-fake-device-for-media-stream"]) app.commandLine.appendSwitch(c); app.commandLine.appendSwitch("use-file-for-fake-audio-capture", process.env.MIC_WAV); }
app.whenReady().then(async () => {
  const [w, h] = (process.env.TAMANHO || "1600x950").split("x").map(Number);
  const win = new BrowserWindow({ width: w, height: h, x: -4000, y: 0, show: false, frame: false, focusable: false, skipTaskbar: true, webPreferences: { backgroundThrottling: false } });
  win.showInactive(); // fora da tela: escondida, o Windows reduz a animação a 1 quadro por segundo
  win.webContents.on("console-message", (e) => { if (e.level === "error" || e.level === "warning") console.log(`[${e.level}]`, e.message, e.sourceId?.split("/").pop(), e.lineNumber); });
  const espera = (ms) => new Promise((r) => setTimeout(r, ms));
  const js = (c) => win.webContents.executeJavaScript(`(async()=>{${c}})()`, true);
  const foto = async (nome) => { const i = await win.webContents.capturePage(); fs.writeFileSync(path.join(pasta, `${nome}.png`), i.toPNG()); console.log("foto", nome); };
  try { await win.loadURL(url); await espera(2500); await eval(fs.readFileSync(roteiro, "utf-8"))(foto, js, espera, win); } catch (e) { console.log("ERRO", e); }
  app.exit(0);
});
