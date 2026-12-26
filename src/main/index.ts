/**
 * Processo principal do Electron: instância única, janela, bandeja e ciclo de vida.
 * O servidor HTTP/WS roda neste mesmo processo (ver app.ts); a janela só carrega http://127.0.0.1:<porta>/.
 */
import fs from "node:fs";
import path from "node:path";
import { app, BrowserWindow, dialog, Menu, nativeImage, session, shell, Tray } from "electron";
import { linkExterno, mesmaOrigem } from "./core/links";
import { DATA_DIR, ICONS_DIR, PORT } from "./core/paths";
import { startApp, stopApp, type YggdrasilApp } from "./app";

let win: BrowserWindow | null = null;
let tray: Tray | null = null;
let yggdrasil: YggdrasilApp | null = null;
let quitting = false;
let trayHintShown = false;

const BOUNDS_FILE = path.join(DATA_DIR, "window.json");

function loadBounds(): Electron.Rectangle & { maximized?: boolean } | null {
  try { return JSON.parse(fs.readFileSync(BOUNDS_FILE, "utf-8")); } catch { return null; }
}
function saveBounds() {
  if (!win) return;
  try { fs.writeFileSync(BOUNDS_FILE, JSON.stringify({ ...win.getNormalBounds(), maximized: win.isMaximized() })); } catch { /* ignora */ }
}

function icon(): Electron.NativeImage {
  for (const f of ["yggdrasil.ico", "yggdrasil.png"]) {
    const p = path.join(ICONS_DIR, f);
    if (fs.existsSync(p)) return nativeImage.createFromPath(p);
  }
  return nativeImage.createEmpty();
}

/** Único caminho para o navegador padrão. */
function abrirFora(url: string): void {
  const link = linkExterno(url, yggdrasil?.url ?? "");
  if (link) void shell.openExternal(link);
}

function createWindow() {
  const b = loadBounds();
  win = new BrowserWindow({
    width: b?.width ?? 1440, height: b?.height ?? 900, x: b?.x, y: b?.y,
    minWidth: 900, minHeight: 600, title: "Yggdrasil", icon: icon(), backgroundColor: "#DDE1DC",
    autoHideMenuBar: true, show: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false },
  });
  if (b?.maximized) win.maximize();
  win.once("ready-to-show", () => win?.show());
  win.loadURL(yggdrasil!.url);

  // Links externos abrem no navegador padrão; a janela nunca navega para fora do app.
  win.webContents.setWindowOpenHandler(({ url }) => { abrirFora(url); return { action: "deny" }; });
  win.webContents.on("will-navigate", (e, url) => { if (!mesmaOrigem(url, yggdrasil?.url ?? "")) { e.preventDefault(); abrirFora(url); } });

  win.on("close", (e) => {
    saveBounds();
    if (quitting) return;
    e.preventDefault();                    // fechar = ir para a bandeja; agentes continuam rodando
    win?.hide();
    if (!trayHintShown && tray) {
      trayHintShown = true;
      tray.displayBalloon({ title: "O Yggdrasil continua rodando", content: "Os agentes seguem ativos. Use o ícone na bandeja para abrir ou sair." });
    }
  });
}

function showWindow() {
  if (!win) createWindow();
  if (win!.isMinimized()) win!.restore();
  win!.show();
  win!.focus();
}

function buildTray() {
  tray = new Tray(icon());
  tray.setToolTip("Yggdrasil");
  const menu = () => Menu.buildFromTemplate([
    { label: "Abrir o Yggdrasil", click: showWindow },
    { type: "separator" },
    { label: "Iniciar com o Windows", type: "checkbox", checked: app.getLoginItemSettings().openAtLogin,
      click: (item) => { app.setLoginItemSettings({ openAtLogin: item.checked, args: ["--hidden"] }); } },
    { label: "Abrir pasta de dados", click: () => { void shell.openPath(DATA_DIR); } },
    { type: "separator" },
    { label: "Sair do Yggdrasil (encerra os agentes)", click: () => { quitting = true; app.quit(); } },
  ]);
  tray.setContextMenu(menu());
  tray.on("click", showWindow);
  tray.on("right-click", () => tray?.setContextMenu(menu()));
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", showWindow);
  app.setAppUserModelId("io.github.imperiumprimusdev-dev.yggdrasil");

  app.whenReady().then(async () => {
    Menu.setApplicationMenu(null);
    // Nenhuma permissão do navegador (câmera, microfone, notificações etc.) é concedida automaticamente.
    // Exceção: o microfone, só para a própria tela do Yggdrasil (conversa por voz no mundo 3D; o áudio não sai do PC).
    const daqui = (u: string | undefined) => !!yggdrasil && !!u && u.startsWith(yggdrasil.url);
    session.defaultSession.setPermissionRequestHandler((_wc, perm, cb, d: any) => cb(perm === "clipboard-sanitized-write" || (perm === "pointerLock" && daqui(d.requestingUrl))
      || (perm === "media" && daqui(d.requestingUrl) && Array.isArray(d.mediaTypes) && d.mediaTypes.length > 0 && d.mediaTypes.every((t: string) => t === "audio"))));
    try {
      yggdrasil = await startApp();
    } catch (err: any) {
      dialog.showErrorBox("O Yggdrasil não iniciou", err?.code === "EADDRINUSE"
        ? `A porta do Yggdrasil (${PORT}) já está em uso por outro programa.`
        : String(err?.stack || err));
      app.exit(1);
      return;
    }
    buildTray();
    if (!process.argv.includes("--hidden")) createWindow();
  });

  app.on("window-all-closed", () => { /* continua na bandeja */ });

  app.on("before-quit", (e) => {
    quitting = true;
    if (!yggdrasil) return;
    e.preventDefault();
    const b = yggdrasil;
    yggdrasil = null;
    void stopApp(b).finally(() => app.exit(0));
  });
}
