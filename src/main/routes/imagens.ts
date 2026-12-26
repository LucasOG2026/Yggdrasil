/**
 * Imagens próprias de agentes e projetos. Exigem o token como toda /api: um <img> não envia cabeçalho, então a tela busca
 * os bytes com fetch e usa um endereço blob:, já permitido em img-src.
 */
import { HttpError } from "../core/errors";
import { Raw, type AppServer } from "../core/http";
import { MAX_IMAGEM, type Imagens } from "../services/imagens";

export function registerImagensRoutes(server: AppServer, ctx: { imagens: Imagens }): void {
  server.get("/api/ygg/imagens", () => ({ itens: ctx.imagens.listar() }));
  server.get("/api/ygg/imagens/:tipo/:id", ({ params }) => {
    const { dados, mime } = ctx.imagens.ler(params.tipo, params.id);
    return new Raw(dados, mime, 200, { "Cache-Control": "no-store" });
  });
  server.put("/api/ygg/imagens/:tipo/:id", ({ params, body }) => {
    const b64 = typeof body?.dados === "string" ? body.dados : "";
    if (b64.length > Math.ceil(MAX_IMAGEM / 3) * 4) throw new HttpError(413, "A imagem passa de 512 KB.");
    return ctx.imagens.guardar(params.tipo, params.id, Buffer.from(b64, "base64"));
  });
  server.delete("/api/ygg/imagens/:tipo/:id", ({ params }) => { ctx.imagens.apagar(params.tipo, params.id); return { ok: true }; });
}
