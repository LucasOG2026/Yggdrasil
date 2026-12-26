/** Leitura e gravação dos dados do mundo em <DATA_DIR>/mundo (gravação atômica; históricos em JSONL). */
import fs from "node:fs";
import path from "node:path";
import { DATA_DIR } from "../../core/paths";

export const MUNDO_DIR = path.join(DATA_DIR, "mundo");

export function lerJson<T>(arquivo: string, padrao: T): T {
  let texto: string;
  try { texto = fs.readFileSync(arquivo, "utf-8"); } catch { return padrao; }
  try { return JSON.parse(texto) as T; } catch {
    // Arquivo danificado: guarda a cópia em vez de sobrescrever o histórico.
    try { fs.copyFileSync(arquivo, `${arquivo}.danificado-${Date.now()}`); } catch { /* sem espaço */ }
    return padrao;
  }
}

export const gravarJson = (arquivo: string, dados: unknown): void => gravarTexto(arquivo, JSON.stringify(dados));

export function gravarTexto(arquivo: string, texto: string): void {
  fs.mkdirSync(path.dirname(arquivo), { recursive: true });
  const tmp = `${arquivo}.tmp`;
  fs.writeFileSync(tmp, texto, "utf-8");
  fs.renameSync(tmp, arquivo);
}

export function lerLinhas<T>(arquivo: string): T[] {
  let texto: string;
  try { texto = fs.readFileSync(arquivo, "utf-8"); } catch { return []; }
  const out: T[] = [];
  for (const l of texto.split("\n")) if (l.trim()) { try { out.push(JSON.parse(l)); } catch { /* linha cortada */ } }
  return out;
}

export function somarLinha(arquivo: string, item: unknown): void {
  fs.mkdirSync(path.dirname(arquivo), { recursive: true });
  fs.appendFileSync(arquivo, JSON.stringify(item) + "\n", "utf-8");
}
