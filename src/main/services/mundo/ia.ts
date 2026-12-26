/**
 * Pequenas decisões dos agentes fora do trabalho (personalidade, compras, conversa de corredor). Usa o Claude Code já
 * instalado e logado, no modelo leve, sem ferramentas e sem carregar projeto nem hooks. Tem limite diário.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { which } from "../workspaces";
import { MUNDO_DIR } from "./arquivo";

export type Pensar = (sistema: string, pedido: string) => Promise<string>;

export const pensarComClaude = (exe: () => string): Pensar => (sistema, pedido) => new Promise((ok, falha) => {
  const prog = exe() || which("claude");
  if (!prog) return falha(new Error("Claude Code não encontrado."));
  fs.mkdirSync(MUNDO_DIR, { recursive: true });
  const arq = path.join(MUNDO_DIR, `sistema-${process.pid}-${Math.random().toString(36).slice(2)}.txt`);
  fs.writeFileSync(arq, sistema, "utf-8");
  const args = ["-p", "--model", "haiku", "--no-session-persistence", "--setting-sources", '""', "--strict-mcp-config", "--tools", '""',
    "--disable-slash-commands", "--output-format", "text", "--system-prompt-file", `"${arq}"`];
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^(YGG_|CLAUDECODE|CLAUDE_CODE_|ELECTRON_RUN_AS_NODE)/i.test(k)) delete env[k];
  // shell: o claude do npm é um .cmd. Só caminhos nossos entram na linha; o texto variável vai pela entrada padrão.
  const p = spawn(`"${prog}"`, args, { shell: true, windowsHide: true, cwd: os.tmpdir(), env });
  let saida = "", erro = "";
  const fim = (e?: Error) => {
    clearTimeout(prazo);
    try { fs.unlinkSync(arq); } catch { /* já saiu */ }
    if (e) falha(e); else ok(saida.trim());
  };
  const prazo = setTimeout(() => { if (p.pid) spawn("taskkill.exe", ["/PID", String(p.pid), "/T", "/F"], { windowsHide: true }); }, 90_000);
  p.stdout.setEncoding("utf-8").on("data", (d) => { saida += d; });
  p.stderr.setEncoding("utf-8").on("data", (d) => { erro += d; });
  p.on("error", fim);
  p.on("close", (c) => fim(c === 0 && saida.trim() ? undefined : new Error((erro || saida || `saiu com código ${c}`).slice(0, 300))));
  p.stdin.on("error", () => { /* processo já fechou */ });
  p.stdin.end(pedido, "utf-8");
});

/** Primeiro objeto ou lista JSON dentro do texto. */
export function extrairJson(t: string): any {
  const a = t.search(/[[{]/);
  const b = Math.max(t.lastIndexOf("]"), t.lastIndexOf("}"));
  if (a < 0 || b <= a) throw new Error("A IA não devolveu JSON.");
  return JSON.parse(t.slice(a, b + 1));
}
