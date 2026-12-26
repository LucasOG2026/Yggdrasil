/**
 * Controles de segurança.
 * - Token de sessão por execução, injetado no index.html servido pelo próprio app.
 * - Validação de Host (DNS rebinding) e de Origin.
 * - Nonce de confirmação de uso único ligado a (ação, alvo), válido por 120 s.
 * - Validação de caminhos dentro de diretórios autorizados.
 * - Redação de segredos antes de registrar em logs.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { PathNotAllowed } from "./errors";
import { tokenUrlsafe } from "./ids";

export const SESSION_TOKEN = process.env.YGG_TOKEN || tokenUrlsafe(32);

export function checkToken(value: string | undefined | null): boolean {
  if (!value) return false;
  const a = Buffer.from(value);
  const b = Buffer.from(SESSION_TOKEN);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function allowedHosts(port: number): Set<string> {
  return new Set([`127.0.0.1:${port}`, `localhost:${port}`, `[::1]:${port}`]);
}

// -- caminhos ---------------------------------------------------------------
export function normalize(p: string): string {
  if (p == null || String(p).trim() === "") throw new PathNotAllowed("Caminho vazio.");
  const s = String(p);
  if (s.includes("\0")) throw new PathNotAllowed("Caminho contém caractere nulo.");
  const abs = path.resolve(s);
  try { return fs.realpathSync.native(abs); } catch { return abs; }
}

export function isWithin(p: string, root: string): boolean {
  const a = path.normalize(p).toLowerCase();
  const r = path.normalize(root).toLowerCase().replace(/[\\/]+$/, "");
  return a === r || a.startsWith(r + path.sep);
}

export function ensureAllowed(p: string, roots: string[]): string {
  const n = normalize(p);
  for (const root of roots) {
    try { if (isWithin(n, normalize(root))) return n; } catch { /* root inválido */ }
  }
  throw new PathNotAllowed(`Caminho fora dos diretórios autorizados: ${n}`);
}

// -- confirmações -----------------------------------------------------------
export class ConfirmationStore {
  static TTL = 120;
  private items = new Map<string, { action: string; target: string; exp: number }>();

  issue(action: string, target: string): string {
    const nonce = tokenUrlsafe(18);
    const now = Date.now() / 1000;
    for (const [k, v] of this.items) if (v.exp <= now) this.items.delete(k);
    this.items.set(nonce, { action, target: String(target), exp: now + ConfirmationStore.TTL });
    return nonce;
  }

  consume(nonce: string | undefined | null, action: string, target: string): boolean {
    if (!nonce) return false;
    const item = this.items.get(nonce);
    this.items.delete(nonce);
    if (!item) return false;
    return item.action === action && item.target === String(target) && item.exp > Date.now() / 1000;
  }
}

export const CONFIRMATIONS = new ConfirmationStore();

// -- redação de segredos ----------------------------------------------------
const SIMPLE: RegExp[] = [/sk-[A-Za-z0-9_\-]{16,}/g, /\b(gh[pousr]_[A-Za-z0-9]{20,})/gi, /\b(xox[baprs]-[A-Za-z0-9-]{10,})/gi,
  /(eyJ[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,})/gi];

export function redact(text: string | null | undefined): string | null {
  if (text == null) return null;
  let out = String(text);
  for (const re of SIMPLE) out = out.replace(re, "•••");
  out = out.replace(/((?:password|passwd|senha|secret|token|api[_-]?key)\s*[=:]\s*)([^\s'";]+)/gi, "$1•••");
  out = out.replace(/(postgres(?:ql)?:\/\/[^:/\s]+:)([^@\s]+)(@)/gi, "$1•••$3");
  return out;
}
