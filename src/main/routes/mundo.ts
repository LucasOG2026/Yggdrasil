/** Rotas do mundo 3D (/api/mundo/*). Só acrescenta: nenhuma rota antiga mudou. */
import { BadRequest, PreconditionRequired } from "../core/errors";
import type { EventBus } from "../core/events";
import { Raw, type AppServer } from "../core/http";
import { checkId } from "../core/ids";
import { CONFIRMATIONS } from "../core/security";
import type { Mundo, Voz } from "../services/mundo";

export function registerMundoRoutes(server: AppServer, ctx: { mundo: Mundo; voz: Voz; events: EventBus }): void {
  const m = ctx.mundo;
  const ids = (v: unknown) => (Array.isArray(v) ? v : []).map((x) => checkId(String(x)));
  const confirma = (nonce: unknown, alvo: string) => {
    if (!CONFIRMATIONS.consume(typeof nonce === "string" ? nonce : null, "yggdrasil_skills", alvo)) throw new PreconditionRequired("Confirme a operação novamente.");
  };
  server.get("/api/mundo", () => ({ ...m.retrato(), seq: ctx.events.seq }));
  server.get("/api/mundo/pulso", ({ query }) => {
    const [seq, ev] = ctx.events.since(Number(query.get("depois")) || 0);
    return { seq, ...m.pulso(), eventos: ev.filter((e) => e.kind === "mundo" || e.kind === "doc") };
  });
  server.get("/api/mundo/agentes/:id", ({ params }) => m.detalhe(checkId(params.id)));
  server.put("/api/mundo/agentes/:id", ({ params, body }) => { m.editar(checkId(params.id), body); return { ok: true }; });
  server.post("/api/mundo/agentes/:id/acordar", async ({ params }) => { await m.acordar(checkId(params.id)); return { ok: true }; });
  server.post("/api/mundo/agentes/:id/skills", ({ params, body }) => {
    const id = checkId(params.id); m.achar(id);
    if (body?.acao === "instalar") m.skills.instalar(id, String(body.nome));
    else if (body?.acao === "remover") m.skills.remover(id, String(body.nome));
    else throw new BadRequest("Ação inválida.");
    ctx.events.emit("mundo", { tipo: "skills", agente: id });
    return { ok: true };
  });
  server.post("/api/mundo/agentes/:id/loja", ({ params }) => m.irALoja(checkId(params.id)));
  server.put("/api/mundo/voce", ({ body }) => m.editarMim(body));
  server.post("/api/mundo/voce/comprar", ({ body }) => m.comprarParaMim(String(body?.item ?? "")));
  server.put("/api/mundo/config", ({ body }) => m.configurar(body));
  server.post("/api/mundo/falar", ({ body }) => m.falar(ids(body?.para), String(body?.texto ?? ""), body?.acordar === true));
  server.get("/api/mundo/reunioes", () => ({ itens: [...m.reunioes].reverse().slice(0, 60) }));
  server.post("/api/mundo/reunioes", ({ body }) => m.reunir(ids(body?.participantes), String(body?.tema ?? "")));
  server.get("/api/mundo/livro", () => ({ transacoes: m.transacoes.slice(-200).reverse(), tarefas: m.tarefas.slice(-100).reverse() }));
  server.get("/api/mundo/skills", () => ({ itens: m.skills.listar(), central: m.skills.central }));
  server.get("/api/mundo/skills/plano", () => m.skills.plano());
  server.post("/api/mundo/skills/organizar", ({ body }) => { confirma(body?.nonce, "organizar"); return m.skills.organizar(); });
  server.post("/api/mundo/skills/desfazer", ({ body }) => { confirma(body?.nonce, "desfazer"); return m.skills.desfazer(); });
  server.get("/api/mundo/voz", () => ctx.voz.info());
  server.post("/api/mundo/voz/ligar", () => { ctx.voz.ligar(); return ctx.voz.info(); });
  server.post("/api/mundo/voz/desligar", () => { ctx.voz.desligar(); return ctx.voz.info(); });
  server.post("/api/mundo/voz/falar", async ({ body }) => new Raw(await ctx.voz.falar(String(body?.texto ?? ""), m.achar(checkId(String(body?.agente))).reg.persona.voz), "audio/wav"));
  server.post("/api/mundo/voz/ouvir", async ({ body }) => ({ texto: await ctx.voz.ouvir(Buffer.from(String(body?.wav ?? ""), "base64")) }));
}
