// Cliente da API do Yggdrasil. Toda chamada leva o token da sessão, que o backend injeta no index.html.
let TOKEN = document.querySelector('meta[name="ygg-token"]')?.content || "";
let refreshing = null;

/** O token muda a cada reinício do servidor. Busca o novo no index.html sem recarregar a página,
 *  para não perder o que está na tela (áudios gerados, formulários, conversas). */
async function refreshToken() {
  refreshing ||= (async () => {
    try {
      const html = await (await fetch("/", { cache: "no-store" })).text();
      const m = html.match(/<meta name="ygg-token" content="([^"]+)"/);
      if (m && m[1] !== TOKEN) {
        TOKEN = m[1];
        document.querySelector('meta[name="ygg-token"]')?.setAttribute("content", TOKEN);
        return true;
      }
      return false;
    } catch { return false; } finally { setTimeout(() => { refreshing = null; }, 0); }
  })();
  return refreshing;
}

/** fetch com o token da sessão; se o servidor foi reiniciado (401), renova o token e tenta de novo uma vez. */
export async function authFetch(path, init = {}) {
  const send = () => fetch(path, { ...init, headers: { ...(init.headers || {}), "X-Ygg-Token": TOKEN } });
  let res = await send();
  if (res.status === 401 && await refreshToken()) res = await send();
  return res;
}

export class ApiError extends Error {
  constructor(status, detail) {
    super(detail || `Erro ${status}`);
    this.status = status;
  }
}

/** O token muda a cada reinício do servidor: recarrega a página uma vez para receber o novo. */
function reloadForNewToken() {
  try {
    const last = Number(sessionStorage.getItem("ygg-reload") || 0);
    if (Date.now() - last < 15000) return;      // evita laço de recarga
    sessionStorage.setItem("ygg-reload", String(Date.now()));
  } catch { return; }
  location.reload();
}

async function request(method, path, body, { signal } = {}) {
  let res;
  try {
    res = await authFetch(path, {
      method,
      signal,
      headers: body !== undefined ? { "Content-Type": "application/json" } : {},
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    if (err.name === "AbortError") throw err;
    throw new ApiError(0, "Sem resposta do backend do Yggdrasil. Verifique se o servidor está em execução.");
  }
  if (res.status === 401) reloadForNewToken();
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = { detail: text }; }
  if (!res.ok) {
    const detail = Array.isArray(data?.detail) ? data.detail.map((d) => d.msg).join("; ") : data?.detail;
    throw new ApiError(res.status, detail);
  }
  return data;
}

export const api = {
  get: (p, o) => request("GET", p, undefined, o),
  post: (p, b = {}, o) => request("POST", p, b, o),
  put: (p, b = {}, o) => request("PUT", p, b, o),
  patch: (p, b = {}, o) => request("PATCH", p, b, o),
  del: (p, o) => request("DELETE", p, undefined, o),
};

/** Lê uma resposta NDJSON em streaming e chama onItem para cada linha. Retorna ao terminar ou abortar. */
export async function stream(method, path, body, onItem, signal) {
  const res = await authFetch(path, {
    method,
    signal,
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    let detail = `Erro ${res.status}`;
    try { detail = (await res.json()).detail || detail; } catch { /* sem corpo */ }
    throw new ApiError(res.status, detail);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  try {
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let idx;
    while ((idx = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (line) {
        let item;
        try { item = JSON.parse(line); } catch (e) { console.warn("linha NDJSON inválida", e); continue; }
        onItem(item);
      }
    }
  }
  } catch (err) {
    reader.cancel().catch(() => {});
    throw err;
  }
}

/** Pede ao backend um nonce de confirmação para uma operação de alteração. */
export async function confirmNonce(action, target) {
  const r = await api.post("/api/confirm", { action, target: String(target) });
  return r.nonce;
}
