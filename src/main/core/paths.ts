/**
 * Caminhos do Yggdrasil.
 *
 * - DATA_DIR: dados do usuário (workspaces, scrollback, itens, backups). Padrão %LOCALAPPDATA%\Yggdrasil.
 *   Pode ser trocado por YGG_DATA_DIR (usado pelos testes).
 * - RESOURCES_DIR: arquivos que acompanham o app (renderer, cli, ícones). No app instalado é
 *   process.resourcesPath; em desenvolvimento é a raiz do projeto.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const isPackaged = typeof process.resourcesPath === "string" && !process.defaultApp
  && fs.existsSync(path.join(process.resourcesPath, "renderer"));

/** Raiz do projeto em desenvolvimento (out/main/index.js -> ../..). */
const PROJECT_ROOT = path.resolve(__dirname, "..", "..");

/** App instalado: resources\renderer e resources\cli. Desenvolvimento: src\renderer e resources\cli. */
export const RENDERER_DIR = isPackaged
  ? path.join(process.resourcesPath, "renderer")
  : path.join(PROJECT_ROOT, "src", "renderer");

export const CLI_DIR = isPackaged
  ? path.join(process.resourcesPath, "cli")
  : path.join(PROJECT_ROOT, "resources", "cli");

export const ICONS_DIR = isPackaged
  ? path.join(process.resourcesPath, "icons")
  : path.join(PROJECT_ROOT, "resources", "icons");

export function defaultDataDir(): string {
  const base = process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
  return path.join(base, "Yggdrasil");
}

export const DATA_DIR = process.env.YGG_DATA_DIR || defaultDataDir();
export const YGG_DIR = DATA_DIR;
export const WS_DIR = path.join(YGG_DIR, "workspaces");
export const SCROLLBACK_DIR = path.join(YGG_DIR, "scrollback");
export const HOOKS_FILE = path.join(YGG_DIR, "claude-hooks.json");

export const HOST = "127.0.0.1";
export const PORT = Number(process.env.YGG_PORT || 8740);

export function ensureDir(p: string): string {
  fs.mkdirSync(p, { recursive: true });
  return p;
}

ensureDir(DATA_DIR);
