/**
 * Servidor HTTP + WebSocket do Yggdrasil.
 *
 * - Host precisa ser 127.0.0.1/localhost na porta do app (defesa contra DNS rebinding).
 * - /api/* exige o cabeçalho X-Ygg-Token.
 * - Métodos que alteram estado rejeitam Origin diferente da própria (origem inteira: esquema, host e porta).
 * - WebSockets conferem Host, Origin e ?token= antes de olhar a rota. Host ou Origin errado derruba a conexão sem resposta;
 *   só o token errado termina em 4403, porque a tela usa esse código para renovar o token depois de reiniciar.
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { WebSocketServer, type WebSocket } from "ws";
import { BadRequest, HttpError, NotFound, toHttpError } from "./errors";
import { allowedHosts, checkToken, SESSION_TOKEN } from "./security";

export type Params = Record<string, string>;

export interface Ctx {
  req: http.IncomingMessage;
  params: Params;
  query: URLSearchParams;
  body: any;
  headers: http.IncomingHttpHeaders;
}

/** Resposta não-JSON (arquivo, HTML, binário). */
export class Raw {
  constructor(public body: Buffer | string, public contentType: string, public status = 200,
              public headers: Record<string, string> = {}) {}
}

type Handler = (ctx: Ctx) => unknown | Promise<unknown>;
type WsHandler = (ws: WebSocket, params: Params, req: http.IncomingMessage) => void;

interface Route { method: string; re: RegExp; keys: string[]; handler: Handler }
interface WsRoute { re: RegExp; keys: string[]; handler: WsHandler }

function compile(pattern: string): { re: RegExp; keys: string[] } {
  const keys: string[] = [];
  const src = pattern.replace(/[.+*?^$()[\]\\|]/g, "\\$&").replace(/:([A-Za-z_]+)/g, (_, k) => { keys.push(k); return "([^/]+)"; });
  return { re: new RegExp(`^${src}$`), keys };
}

/** decodeURIComponent e new URL lançam exceção com texto malformado: aqui isso vira erro 400. */
function decodificar(s: string): string {
  try { return decodeURIComponent(s); } catch { throw new BadRequest("Endereço inválido."); }
}
function lerUrl(alvo: string | undefined, host: string): URL {
  try { return new URL(alvo || "/", `http://${host}`); } catch { throw new BadRequest("Endereço inválido."); }
}
function parametros(keys: string[], m: RegExpExecArray): Params {
  const out: Params = {};
  keys.forEach((k, i) => { out[k] = decodificar(m[i + 1]); });
  return out;
}

const MAX_BODY = 32 * 1024 * 1024;

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon",
  ".woff2": "font/woff2", ".ttf": "font/ttf", ".json": "application/json", ".txt": "text/plain; charset=utf-8", ".map": "application/json",
};

export class AppServer {
  private routes: Route[] = [];
  private wsRoutes: WsRoute[] = [];
  readonly hosts: Set<string>;
  readonly origins: Set<string>;
  server: http.Server;
  private wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 * 1024 });

  constructor(public port: number, private rendererDir: string) {
    this.hosts = allowedHosts(port);
    this.origins = new Set([...this.hosts].map((h) => `http://${h}`));
    this.server = http.createServer((req, res) => { void this.handle(req, res); });
    this.server.on("upgrade", (req, socket, head) => this.upgrade(req, socket, head));
  }

  get(p: string, h: Handler) { this.add("GET", p, h); }
  post(p: string, h: Handler) { this.add("POST", p, h); }
  put(p: string, h: Handler) { this.add("PUT", p, h); }
  delete(p: string, h: Handler) { this.add("DELETE", p, h); }
  ws(p: string, h: WsHandler) { const { re, keys } = compile(p); this.wsRoutes.push({ re, keys, handler: h }); }

  private add(method: string, p: string, handler: Handler) {
    const { re, keys } = compile(p);
    this.routes.push({ method, re, keys, handler });
  }

  listen(host: string): Promise<void> {
    return new Promise((resolve, reject) => {
      this.server.once("error", reject);
      // exclusive: uma única instância por porta.
      this.server.listen({ port: this.port, host, exclusive: true }, () => resolve());
    });
  }

  close(): Promise<void> {
    for (const c of this.wss.clients) c.terminate();
    return new Promise((r) => this.server.close(() => r()));
  }

  // -- HTTP ---------------------------------------------------------------
  private send(res: http.ServerResponse, status: number, body: Buffer | string, type: string, extra: Record<string, string> = {}) {
    res.writeHead(status, {
      "Content-Type": type,
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Referrer-Policy": "no-referrer",
      "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
        + "img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self' ws://127.0.0.1:* ws://localhost:*; "
        + "frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
      ...extra,
    });
    res.end(body);
  }

  private json(res: http.ServerResponse, status: number, data: unknown) {
    this.send(res, status, JSON.stringify(data ?? null), "application/json");
  }

  private async readBody(req: http.IncomingMessage): Promise<any> {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const c of req) {
      size += (c as Buffer).length;
      if (size > MAX_BODY) throw new HttpError(413, "Corpo da requisição grande demais.");
      chunks.push(c as Buffer);
    }
    if (!chunks.length) return {};
    const text = Buffer.concat(chunks).toString("utf-8");
    try { return JSON.parse(text); } catch { throw new HttpError(422, "JSON inválido."); }
  }

  private async handle(req: http.IncomingMessage, res: http.ServerResponse) {
    try {
      const host = req.headers.host || "";
      if (!this.hosts.has(host)) return this.json(res, 403, { detail: "Host não permitido." });
      const url = lerUrl(req.url, host);
      const p = url.pathname;
      const method = req.method || "GET";

      if (p.startsWith("/api/")) {
        if (!checkToken(req.headers["x-ygg-token"] as string)) {
          return this.json(res, 401, { detail: "Token ausente ou inválido. Recarregue o painel." });
        }
      }
      if ((p.startsWith("/api/") || p.startsWith("/agent-api/")) && !["GET", "HEAD", "OPTIONS"].includes(method)) {
        const origin = req.headers.origin;
        if (origin !== undefined && !this.origins.has(origin)) {
          return this.json(res, 403, { detail: "Origem não permitida." });
        }
      }

      if (method === "GET" && (p === "/" || p === "/index.html")) return this.index(res);
      if (method === "GET" && p === "/favicon.svg") return this.file(res, path.join(this.rendererDir, "assets", "yggdrasil-mark.svg"));
      if (method === "GET" && p.startsWith("/static/")) return this.static(res, p.slice("/static/".length));

      for (const r of this.routes) {
        if (r.method !== method) continue;
        const m = r.re.exec(p);
        if (!m) continue;
        const params = parametros(r.keys, m);
        const body = ["POST", "PUT", "PATCH"].includes(method) ? await this.readBody(req) : {};
        const out = await r.handler({ req, params, query: url.searchParams, body, headers: req.headers });
        if (out instanceof Raw) return this.send(res, out.status, out.body, out.contentType, out.headers);
        return this.json(res, 200, out);
      }
      throw new NotFound("Rota não encontrada.");
    } catch (err) {
      const e = toHttpError(err);
      if (e.status >= 500) console.error("[yggdrasil] erro", err);
      if (!res.headersSent) this.json(res, e.status, { detail: e.message });
      else res.end();
    }
  }

  /**
   * Limite conhecido: a página leva o token da sessão, então qualquer programa que já rode neste computador (os agentes
   * inclusive) consegue lê-lo com um GET / e usar /api/*. O token protege contra sites abertos no navegador, que não
   * conseguem ler esta resposta; não separa programas locais entre si. Ver SECURITY.md.
   */
  private index(res: http.ServerResponse) {
    const html = fs.readFileSync(path.join(this.rendererDir, "index.html"), "utf-8").replace("__YGG_TOKEN__", SESSION_TOKEN);
    this.send(res, 200, html, "text/html; charset=utf-8", { "Cache-Control": "no-store" });
  }

  private static(res: http.ServerResponse, rel: string) {
    const full = path.resolve(this.rendererDir, decodificar(rel));
    if (!full.toLowerCase().startsWith(path.resolve(this.rendererDir).toLowerCase() + path.sep)) throw new NotFound();
    this.file(res, full, { "Cache-Control": "no-cache" });
  }

  private file(res: http.ServerResponse, full: string, extra: Record<string, string> = {}) {
    if (!fs.existsSync(full) || !fs.statSync(full).isFile()) throw new NotFound();
    this.send(res, 200, fs.readFileSync(full), MIME[path.extname(full).toLowerCase()] || "application/octet-stream", extra);
  }

  // -- WebSocket ----------------------------------------------------------
  private upgrade(req: http.IncomingMessage, socket: import("node:stream").Duplex, head: Buffer) {
    socket.on("error", () => socket.destroy());
    try {
      const host = req.headers.host || "", origin = req.headers.origin;
      if (!this.hosts.has(host) || (origin !== undefined && !this.origins.has(origin))) { socket.destroy(); return; }
      const url = lerUrl(req.url, host);
      const autorizado = checkToken(url.searchParams.get("token"));
      let rota: WsRoute | undefined, params: Params = {};
      if (autorizado) for (const r of this.wsRoutes) {
        const m = r.re.exec(url.pathname);
        if (m) { rota = r; params = parametros(r.keys, m); break; }
      }
      this.wss.handleUpgrade(req, socket, head, (ws) => {
        ws.on("error", () => ws.terminate()); // quadro malformado: sem ouvinte, a exceção derrubaria o processo
        if (!autorizado) return ws.close(4403, "forbidden");
        if (!rota) return ws.close(4404, "not found");
        try { rota.handler(ws, params, req); } catch (e) { ws.close(4400, String((e as Error).message).slice(0, 100)); }
      });
    } catch { socket.destroy(); }
  }
}
