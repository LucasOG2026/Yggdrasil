/** Endereços que podem sair do aplicativo para o navegador padrão. */

/** true se o endereço é da própria tela do Yggdrasil (origem inteira: esquema, host e porta). */
export function mesmaOrigem(url: string, app: string): boolean {
  try { return new URL(url).origin === new URL(app).origin; } catch { return false; }
}

/** Endereço pronto para o navegador, ou null. Só http e https: outros esquemas (file:, ms-*: etc.) abririam programas do computador. */
export function linkExterno(url: string, app: string): string | null {
  let u: URL;
  try { u = new URL(url); } catch { return null; }
  if ((u.protocol !== "http:" && u.protocol !== "https:") || mesmaOrigem(url, app)) return null;
  return u.href;
}
