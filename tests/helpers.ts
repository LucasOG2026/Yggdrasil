/**
 * Isolamento dos testes: importe este arquivo ANTES de qualquer módulo de src/main.
 * Define YGG_DATA_DIR para uma pasta temporária própria do arquivo de teste (o vitest roda cada arquivo
 * num processo separado, pool "forks"), então paths.ts nunca aponta para os dados reais do usuário.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const TEST_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "yggdrasil-test-"));
process.env.YGG_DATA_DIR = TEST_DATA_DIR;

/** Pasta temporária nova (dentro da pasta de dados do teste). */
export function tmpDir(prefix = "t"): string {
  return fs.mkdtempSync(path.join(TEST_DATA_DIR, `${prefix}-`));
}

export function writeFile(p: string, content = ""): string {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content, "utf-8");
  return p;
}

export function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/** Espera até `cond()` ser verdadeiro ou estourar o prazo. */
export async function waitFor(cond: () => boolean, timeoutMs = 10000, stepMs = 100): Promise<boolean> {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (cond()) return true;
    await sleep(stepMs);
  }
  return cond();
}
