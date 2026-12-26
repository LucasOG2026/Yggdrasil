/**
 * O mundo dos agentes. Junta os terminais reais (AgentHub) com personalidade, moedas, loja, quartos e conquistas.
 *
 * Regra da casa: tudo que a tela mostra sai daqui, e daqui só sai o que aconteceu. Trabalhando = turno aberto no terminal;
 * conversa = `ygg ask` em andamento; reunião = pedido a dois ou mais ao mesmo tempo, ou reunião convocada; moeda =
 * turno concluído e medido no transcript; medalha = skill instalada no disco; `ligado` = terminal em execução.
 * Sem trabalho, o personagem segue a rotina (rotina.ts): de dia faz alguma coisa, de noite dorme. Isso não usa IA.
 */
import path from "node:path";
import { BadRequest, Conflict, NotFound } from "../../core/errors";
import type { EventBus } from "../../core/events";
import { newId, nowIso } from "../../core/ids";
import { redact } from "../../core/security";
import { clip, type AgentHub, type Ask } from "../agents";
import { truthy, type Doc, type Node } from "../workspaces";
import { MUNDO_DIR, gravarJson, gravarTexto, lerJson, lerLinhas, somarLinha } from "./arquivo";
import { CONQUISTAS, LOJA, feitosVazios, itemPorId, pontos, type Feitos, type ItemLoja } from "./catalogo";
import { COMUNS, DEPARTAMENTOS, SALAS_REUNIAO, classificar, deptoValido } from "./departamentos";
import { qualificacao, radicais, type Perfil } from "./especialistas";
import { extrairJson, type Pensar } from "./ia";
import { CABELOS, PELES, TINTAS, escreverPersonas, mesclar, personaBase, resumoPersona, sorteio, type Persona } from "./persona";
import { TempoLivre, ehNoite, horaAgora, horaDeDormir, relogio, sono } from "./rotina";
import { BibliotecaSkills, CATEGORIAS } from "./skills";
import { BASICOS, editarVoce, noLugar, suaParte, usar, vocePadrao, type Voce } from "./voce";
import { Turno, avaliar, dividir, type Metricas } from "./turnos";

export interface Compra { item: string; em: string; preco: number; motivo: string }
export interface Registro {
  nome: string; persona: Persona; depto?: string; inventario: Compra[]; roupa: Record<string, string>; quarto: Record<string, string>;
  numero: number; feitos: Feitos; conquistas: { id: string; em: string }[]; skillsUsadas: Record<string, number>; pensou: number; skillsIniciais?: boolean;
}
interface Transacao { id: string; em: string; agente: string; tipo: "recompensa" | "compra"; valor: number; descricao: string }
interface Parte { agente: string; peso: number; moedas: number }
interface Tarefa { id: string; em: string; agente: string; espaco: string; titulo: string; importancia: number; complexidade: number; minutos: number; arquivos: number; skills: string[]; equipe: Parte[] }
interface Fala { id: string; em: string; de: string; para: string; texto: string; tipo: "voce" | "agente" | "colega" | "social" }
interface Reuniao { id: string; tema: string; em: string; participantes: string[]; estado: "andamento" | "concluida" | "falhou"; falas: { agente: string; texto: string }[]; ata: string; falando: string | null; por: string; sala: number }
interface Config { autonomia: boolean; limiteDia: number; nome: string }
interface Estado { versao: 1; config: Config; voce?: Voce; agentes: Record<string, Registro>; ia: { dia: string; usadas: number; custo: number } }
interface Aberto { turno: Turno; pedidoDe: string | null; reuniao: string | null; ajudantes: { agente: string; m: Metricas; min: number }[] }

const ARQ = (n: string) => path.join(MUNDO_DIR, n);
const hoje = () => { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
/** Pessoa que usa o Yggdrasil: aparece como autora dos pedidos feitos no mundo. */
export const VOCE = "voce";

export class Mundo {
  estado: Estado;
  transacoes: Transacao[] = [];
  tarefas: Tarefa[] = [];
  falas: Fala[] = [];
  reunioes: Reuniao[] = [];
  private saldos = new Map<string, number>();
  private abertos = new Map<string, Aberto>();
  private fimTurno = new Map<string, number>();
  private avisos = new Map<string, string>();
  private naLoja = new Map<string, number>();
  private papo = new Map<string, { com: string; ate: number }>();
  private livre = new TempoLivre();
  /** Trocável nos testes. */
  hora: () => number = () => horaAgora();
  private timers: NodeJS.Timeout[] = [];
  private pensando = false;
  private sujo = false;

  constructor(public hub: AgentHub, public eventos: EventBus, public skills = new BibliotecaSkills(), public pensar: Pensar | null = null) {
    this.estado = this.carregar();
    this.abrirConta();
    hub.mundo = this;
  }

  /** Lê tudo do disco (na abertura e depois de restaurar um backup). */
  private carregar(): Estado {
    this.saldos.clear();
    const estado = lerJson<Estado>(ARQ("estado.json"), { versao: 1, config: { autonomia: true, limiteDia: 30, nome: "" }, agentes: {}, ia: { dia: "", usadas: 0, custo: 0 } });
    this.transacoes = lerLinhas(ARQ("transacoes.jsonl"));
    this.tarefas = lerLinhas(ARQ("tarefas.jsonl"));
    this.falas = lerLinhas<Fala>(ARQ("falas.jsonl")).slice(-2000);
    this.reunioes = lerJson<Reuniao[]>(ARQ("reunioes.json"), []);
    for (const r of this.reunioes) if (r.estado === "andamento") { r.estado = "falhou"; r.ata = "O Yggdrasil foi fechado durante a reunião."; r.falando = null; }
    for (const t of this.transacoes) this.saldos.set(t.agente, (this.saldos.get(t.agente) ?? 0) + t.valor);
    return estado;
  }

  /** Backup do mundo: entra se ainda não há histórico aqui, ou se a pessoa pediu para substituir. */
  restaurar(arquivos: Map<string, string>, substituir: boolean): boolean {
    if (!arquivos.size || (this.transacoes.length && !substituir)) return false;
    for (const [n, texto] of arquivos) { gravarTexto(ARQ(n), texto); }
    this.estado = this.carregar(); this.sujo = false;
    this.abrirConta();
    this.emitir("personas");
    return true;
  }

  /** Primeira vez da pessoa no mundo: recebe a parte dela das tarefas reais que já estavam no histórico. */
  private abrirConta(): void {
    if (this.transacoes.some((t) => t.agente === VOCE)) return;
    const soma = this.tarefas.reduce((s, t) => s + suaParte(t.equipe.reduce((q, e) => q + e.moedas, 0)), 0);
    if (soma) this.lancar(VOCE, "recompensa", soma, `Sua parte de ${this.tarefas.length} tarefas anteriores`);
  }

  iniciar(): void {
    const a = (ms: number, f: () => void) => { const t = setInterval(f, ms); t.unref?.(); this.timers.push(t); };
    a(1500, () => { for (const x of this.abertos.values()) x.turno.ler(); });
    a(5000, () => { if (this.sujo) this.salvar(); });
    a(45_000, () => { void this.viver(); });
    const t = setTimeout(() => { void this.viver(); }, 4000); t.unref?.(); this.timers.push(t);
  }
  parar(): void { for (const t of this.timers) clearInterval(t); this.timers = []; this.salvar(); }
  private salvar(): void { this.sujo = false; gravarJson(ARQ("estado.json"), this.estado); }
  private emitir(tipo: string, d: Record<string, unknown> = {}): void { this.eventos.emit("mundo", { tipo, ...d }); }

  // -- agentes -------------------------------------------------------------
  /** Todos os terminais de agente (de todos os espaços), com o registro criado na primeira vez. */
  agentes(): { doc: Doc; node: Node; reg: Registro; papel: string; textoPapel: string; depto: string }[] {
    const kinds = new Set(this.hub.presets().filter((p) => p.agent).map((p) => p.id));
    const out = [];
    for (const doc of this.hub.store.docs.values()) for (const node of doc.nodes || []) {
      if (node.type !== "terminal" || !kinds.has(node.kind)) continue;
      let papel = "", textoPapel = "";
      if (node.roleId) try { const r = this.hub.items.get("role", node.roleId); papel = String(r.name ?? ""); textoPapel = String(r.prompt ?? ""); } catch { /* papel removido */ }
      const reg = this.registro(node);
      if (!reg.skillsIniciais) {
        reg.skillsIniciais = true; this.sujo = true;
        for (const s of this.skills.citadas(textoPapel)) try { this.skills.instalar(node.id, s); } catch (e) { console.warn("[mundo] skill inicial", s, (e as Error).message); }
      }
      out.push({ doc, node, reg, papel, textoPapel, depto: reg.depto ?? classificar(papel, textoPapel, truthy(node.isManager)) });
    }
    return out;
  }

  private registro(node: Node): Registro {
    let r = this.estado.agentes[node.id];
    if (!r) {
      const n = Math.max(0, ...Object.values(this.estado.agentes).map((x) => x.numero)) + 1;
      r = this.estado.agentes[node.id] = { nome: String(node.title || "Agente"), persona: personaBase(node.id), inventario: [], roupa: {}, quarto: {},
        numero: n, feitos: feitosVazios(), conquistas: [], skillsUsadas: {}, pensou: 0 };
      this.sujo = true;
    }
    if (node.title && r.nome !== node.title) { r.nome = String(node.title); this.sujo = true; }
    return r;
  }

  achar(id: string) {
    const a = this.agentes().find((x) => x.node.id === id);
    if (!a) throw new NotFound("Agente não encontrado.");
    return a;
  }
  saldo(id: string): number { return this.saldos.get(id) ?? 0; }

  // -- onde cada um está ----------------------------------------------------
  private pedidosAbertos(): Ask[] { return [...this.hub.asks.values()].filter((a) => !a.done && !a.raw && (a.status === "delivered" || a.status === "running")); }

  pulso() {
    const pedidos = this.pedidosAbertos();
    const porAutor = new Map<string, string[]>();
    for (const p of pedidos) if (p.caller !== VOCE) porAutor.set(p.caller, [...(porAutor.get(p.caller) ?? []), p.target]);
    const sala = new Map<string, { id: string; sala: number; tema: string }>();
    const usadas = new Set<number>();
    for (const r of this.reunioes) if (r.estado === "andamento") { usadas.add(r.sala); for (const p of r.participantes) sala.set(p, { id: r.id, sala: r.sala, tema: r.tema }); }
    for (const [autor, alvos] of porAutor) {
      if (alvos.length < 2 || sala.has(autor)) continue;
      let n = 0; while (usadas.has(n) && n < SALAS_REUNIAO - 1) n++;
      usadas.add(n);
      const tema = `${this.estado.agentes[autor]?.nome ?? "Agente"} reuniu o time`;
      for (const p of [autor, ...alvos]) if (!sala.has(p)) sala.set(p, { id: `pedido-${autor}`, sala: n, tema });
    }
    const agora = Date.now(), hora = this.hora(), noite = ehNoite(hora);
    const lista = this.agentes().map(({ node, reg }) => {
      const id = node.id as string;
      const s = this.hub.terminals.get(id);
      const ligado = s?.status === "running";
      const base = { id, saldo: this.saldo(id), ligado };
      const aberto = this.abertos.get(id);
      const texto = aberto?.turno.acao || "Pensando";
      const re = sala.get(id);
      if (re) return { ...base, estado: "reuniao", lugar: "reuniao", sala: re.sala, reuniao: re.id, texto: re.tema };
      const aviso = this.avisos.get(id);
      if (aviso && ligado) return { ...base, estado: "precisa", lugar: "mesa", texto: aviso };
      const alvo = porAutor.get(id)?.[0];
      if (alvo) return { ...base, estado: "conversando", lugar: "junto", com: alvo, texto: `Falando com ${this.estado.agentes[alvo]?.nome ?? "um colega"}` };
      if (ligado && (aberto || s!.turnBusy || s!.info().busy)) {
        const de = pedidos.find((p) => p.target === id);
        const com = de && de.caller !== VOCE && porAutor.get(de.caller)?.length === 1 ? de.caller : undefined;
        return { ...base, estado: "trabalhando", lugar: "mesa", texto, ...(com ? { com } : {}) };
      }
      if ((this.naLoja.get(id) ?? 0) > agora) return { ...base, estado: "comprando", lugar: "loja", texto: "Na loja" };
      const so = sono(id, reg.persona), cama = horaDeDormir(so, hora);
      if (cama && agora - (this.fimTurno.get(id) ?? 0) >= 60_000) return { ...base, estado: "dormindo", lugar: "quarto", texto: `Dormindo até ${relogio(so.acorda)}` };
      const papo = this.papo.get(id);
      if (papo && papo.ate > agora && !cama && !this.abertos.has(papo.com)) return { ...base, estado: "papo", lugar: "cafe", com: papo.com, texto: `De papo com ${this.estado.agentes[papo.com]?.nome ?? "colega"}` };
      if (agora - (this.fimTurno.get(id) ?? 0) < 60_000) return { ...base, estado: "concluiu", lugar: "mesa", texto: "Acabou de terminar" };
      return { ...base, estado: "livre", ...this.livre.de(id, reg.persona, agora, noite) };
    });
    for (const a of lista) if (a.estado !== "livre") this.livre.largar(a.id);
    return { agentes: lista, reunioes: this.reunioes.filter((r) => r.estado === "andamento"), ia: this.iaHoje(), hora, noite };
  }

  // -- ouvinte do AgentHub --------------------------------------------------
  turnoInicio(node: Node, payload: Record<string, any>, ask: Ask | null): void {
    this.avisos.delete(node.id);
    const bruto = ask ? ask.prompt : String(payload.prompt ?? "");
    // No extrato aparece o que a pessoa disse, não o recado inteiro que levou a frase até o agente.
    const pedido = ask?.caller === VOCE ? /mundo 3D e disse: "([\s\S]*?)"\s*\n\s*Responda/.exec(bruto)?.[1] ?? bruto : bruto;
    const reuniao = ask ? this.reunioes.find((r) => r.estado === "andamento" && r.falando === node.id && ask.caller === VOCE)?.id ?? null : null;
    this.abertos.set(node.id, { turno: new Turno(String(payload.transcript_path ?? ""), pedido, ask ? (ask.caller === VOCE ? "mundo" : "agente") : "voce"),
      pedidoDe: ask && ask.caller !== VOCE ? ask.caller : null, reuniao, ajudantes: [] });
  }

  turnoFim(doc: Doc, node: Node, final = ""): void {
    this.avisos.delete(node.id);
    this.fimTurno.set(node.id, Date.now());
    const a = this.abertos.get(node.id);
    if (!a) return;
    this.abertos.delete(node.id);
    a.turno.ler();
    const min = (Date.now() - a.turno.inicio) / 60_000;
    if (final.trim() && !a.turno.final.trim().endsWith(final.trim().slice(-60))) void a.turno.lerAte(final).then(() => this.fechar(doc, node, a, min));
    else this.fechar(doc, node, a, min);
  }

  private fechar(doc: Doc, node: Node, a: Aberto, min: number): void {
    const reg = this.registro(node);
    for (const [s, n] of Object.entries(a.turno.m.skills)) reg.skillsUsadas[s] = (reg.skillsUsadas[s] ?? 0) + n;
    this.sujo = true;
    if (a.reuniao) return; // a reunião paga a equipe quando termina
    const chefe = a.pedidoDe ? this.abertos.get(a.pedidoDe) : null;
    if (chefe && avaliar(a.turno.m, min, "agente").vale) { chefe.ajudantes.push({ agente: node.id, m: a.turno.m, min }); return; }
    this.concluir(doc.name, a.turno.pedido, a.turno.origem, [{ agente: node.id, m: a.turno.m, min }, ...a.ajudantes]);
  }

  /** O terminal caiu no meio: quem já tinha ajudado recebe pela própria parte. */
  terminalCaiu(id: string): void {
    const a = this.abertos.get(id);
    this.abertos.delete(id); this.avisos.delete(id);
    for (const x of a?.ajudantes ?? []) this.concluir("", a!.turno.pedido, "agente", [x]);
  }

  aviso(node: Node, msg: string): void {
    if (/permission|permiss|approv|aprova/i.test(msg)) { this.avisos.set(node.id, "Precisa da sua autorização no terminal"); this.emitir("precisa", { agente: node.id }); }
  }

  /** Fecha uma tarefa real, calcula o prêmio e divide pela contribuição medida de cada um. */
  concluir(espaco: string, pedido: string, origem: string, equipe: { agente: string; m: Metricas; min: number }[]): Tarefa | null {
    const notas = equipe.map((e) => ({ ...e, n: avaliar(e.m, e.min, origem) })).filter((e, k) => e.n.vale || (k === 0 && equipe.length > 1));
    if (!notas.length || !notas.some((n) => n.n.vale)) return null;
    const soma = equipe.reduce<Metricas>((s, e) => ({ ...s, ferramentas: s.ferramentas + e.m.ferramentas, edicoes: s.edicoes + e.m.edicoes, comandos: s.comandos + e.m.comandos,
      leituras: s.leituras + e.m.leituras, web: s.web + e.m.web, delegacoes: s.delegacoes + e.m.delegacoes, verificacoes: s.verificacoes + e.m.verificacoes, tokens: s.tokens + e.m.tokens,
      arquivos: [...new Set([...s.arquivos, ...e.m.arquivos])], skills: { ...s.skills, ...e.m.skills } }),
      { ferramentas: 0, edicoes: 0, comandos: 0, leituras: 0, web: 0, delegacoes: 0, verificacoes: 0, erros: 0, tokens: 0, arquivos: [], skills: {} });
    const total = avaliar(soma, Math.max(...equipe.map((e) => e.min)), origem);
    const coletiva = notas.length > 1;
    const premio = Math.round(total.moedas * (coletiva ? 1 + 0.25 * (notas.length - 1) : 1));
    const pesos = notas.map((n) => Math.max(0.5, n.n.unidades));
    const partes = dividir(premio, pesos);
    const somaPesos = pesos.reduce((a, b) => a + b, 0);
    const limpo = redact(pedido.replace(/\s+/g, " ").trim()) || "Tarefa";
    const titulo = limpo.length > 110 ? `${limpo.slice(0, 109).trimEnd()}…` : limpo;
    const t: Tarefa = { id: newId(), em: nowIso(), agente: notas[0].agente, espaco, titulo, importancia: total.importancia, complexidade: total.complexidade,
      minutos: Math.round(Math.max(...equipe.map((e) => e.min)) * 10) / 10, arquivos: soma.arquivos.length, skills: Object.keys(soma.skills),
      equipe: notas.map((n, k) => ({ agente: n.agente, peso: Math.round((pesos[k] / somaPesos) * 100) / 100, moedas: partes[k] })) };
    this.tarefas.push(t); somarLinha(ARQ("tarefas.jsonl"), t);
    notas.forEach((n, k) => {
      const f = this.estado.agentes[n.agente]?.feitos;
      if (!f) return;
      const peso = pesos[k] / somaPesos;
      f.tarefas += 1; f.importancia += total.importancia * peso; f.complexidade += total.complexidade * peso; f.coletivas += coletiva ? 1 : 0;
      f.edicoes += n.m.edicoes; f.verificacoes += n.m.verificacoes; f.maiorComplexidade = Math.max(f.maiorComplexidade, total.complexidade);
      if (partes[k]) this.lancar(n.agente, "recompensa", partes[k], coletiva ? `${titulo} (${Math.round(peso * 100)}% da equipe)` : titulo);
      this.verConquistas(n.agente);
    });
    const sua = suaParte(partes.reduce((s, q) => s + q, 0));
    if (sua) this.lancar(VOCE, "recompensa", sua, `Sua parte: ${titulo}`);
    this.sujo = true;
    this.emitir("tarefa", { agentes: t.equipe, titulo, importancia: t.importancia, complexidade: t.complexidade });
    return t;
  }

  private lancar(agente: string, tipo: Transacao["tipo"], valor: number, descricao: string): void {
    const t: Transacao = { id: newId(), em: nowIso(), agente, tipo, valor, descricao };
    somarLinha(ARQ("transacoes.jsonl"), t); // grava antes de mudar o saldo: se o disco falhar, nada fica pela metade
    this.transacoes.push(t);
    this.saldos.set(agente, this.saldo(agente) + valor);
  }

  private verConquistas(id: string): void {
    const r = this.estado.agentes[id];
    for (const c of CONQUISTAS) if (!r.conquistas.some((x) => x.id === c.id) && c.quando(r.feitos)) {
      r.conquistas.push({ id: c.id, em: nowIso() }); this.sujo = true;
      this.emitir("conquista", { agente: id, conquista: c.id, nome: c.nome });
    }
  }

  // -- loja ------------------------------------------------------------------
  comprar(id: string, itemId: string, motivo: string): void {
    const it = itemPorId.get(itemId);
    const r = this.estado.agentes[id];
    if (!it || !r) throw new NotFound("Item ou agente não encontrado.");
    if (r.inventario.some((c) => c.item === itemId)) throw new Conflict("Esse item já foi comprado.");
    if (this.saldo(id) < it.preco) throw new Conflict("Saldo insuficiente.");
    this.lancar(id, "compra", -it.preco, it.nome);
    r.inventario.push({ item: itemId, em: nowIso(), preco: it.preco, motivo: clip(motivo, 200) });
    (it.tipo === "roupa" ? r.roupa : r.quarto)[it.espaco] = itemId;
    r.feitos.compras += 1;
    this.naLoja.set(id, Date.now() + 80_000);
    this.verConquistas(id);
    this.salvar();
    this.emitir("compra", { agente: id, item: itemId, nome: it.nome, motivo: clip(motivo, 200) });
  }

  // -- a pessoa: aparência, roupas e quarto ------------------------------------
  private get voce(): Voce { return (this.estado.voce ??= vocePadrao()); }
  minhaFicha() {
    return { ...this.voce, saldo: this.saldo(VOCE), basicos: BASICOS, opcoes: { peles: PELES, cabelos: CABELOS, tintas: TINTAS },
      lugares: Object.fromEntries([...BASICOS, ...LOJA.filter((i) => i.tipo === "quarto")].map((i) => [i.id, noLugar(i)])),
      transacoes: this.transacoes.filter((t) => t.agente === VOCE).slice(-40).reverse() };
  }
  comprarParaMim(itemId: string) {
    const it = itemPorId.get(itemId), v = this.voce;
    if (!it) throw new NotFound("Item não encontrado.");
    if (v.inventario.some((c) => c.item === itemId)) throw new Conflict("Você já tem esse item.");
    if (this.saldo(VOCE) < it.preco) throw new Conflict(`Faltam ${it.preco - this.saldo(VOCE)} moedas.`);
    this.lancar(VOCE, "compra", -it.preco, it.nome);
    v.inventario.push({ item: itemId, em: nowIso(), preco: it.preco });
    usar(v, it);
    this.salvar(); this.emitir("voce");
    return this.minhaFicha();
  }
  editarMim(d: any) {
    this.estado.voce = editarVoce(this.voce, d);
    this.salvar(); this.emitir("voce");
    return this.minhaFicha();
  }

  // -- vida própria: só escrever a personalidade (uma vez) e o convite à loja usam IA --------------------------------------------------
  iaHoje() { const d = hoje(); if (this.estado.ia.dia !== d) this.estado.ia = { dia: d, usadas: 0, custo: 0 }; return { usadas: this.estado.ia.usadas, limite: this.estado.config.limiteDia, ligada: this.estado.config.autonomia }; }
  private async usarIa<T>(f: (p: Pensar) => Promise<T>): Promise<T | null> {
    const h = this.iaHoje();
    if (!this.pensar || !h.ligada || h.usadas >= h.limite) return null;
    this.estado.ia.usadas += 1; this.sujo = true;
    try { return await f(this.pensar); } catch (e) { console.warn("[mundo] IA:", (e as Error).message); return null; }
  }

  async viver(): Promise<void> {
    if (this.pensando) return;
    this.pensando = true;
    try {
      const todos = this.agentes();
      const sem = todos.filter((a) => a.reg.persona.origem === "base").slice(0, 8);
      if (sem.length) {
        const r = await this.usarIa((p) => escreverPersonas(p, sem.map((a) => ({ id: a.node.id, nome: a.reg.nome, papel: a.papel || "Assistente geral",
          depto: DEPARTAMENTOS.find((d) => d.id === a.depto)!.nome, skills: this.skills.doAgente(a.node.id, this.hub.nodeCwd(a.doc, a.node)).map((s) => s.nome), resumo: a.textoPapel.replace(/\s+/g, " ") }))));
        for (const [id, d] of r ?? []) { const g = this.estado.agentes[id]; if (g.persona.origem === "base") g.persona = mesclar(g.persona, d, "ia"); }
        if (r?.size) { this.salvar(); this.emitir("personas"); }
      }
      const livres = new Set(this.pulso().agentes.filter((a) => a.estado === "livre" || a.estado === "concluiu").map((a) => a.id));
      const cand = todos.filter((a) => livres.has(a.node.id) && Date.now() - a.reg.pensou > 2 * 3600_000
        && LOJA.some((i) => i.preco <= this.saldo(a.node.id) && !a.reg.inventario.some((c) => c.item === i.id))).sort((a, b) => a.reg.pensou - b.reg.pensou)[0];
      if (cand && this.estado.config.autonomia) this.comprarPeloGosto(cand.node.id);
      this.juntarNoCafe(new Map(todos.map((a) => [a.node.id, a.doc.id])));
    } finally { this.pensando = false; }
  }

  /** Convite para ir à loja: a decisão continua sendo do agente. */
  async irALoja(id: string): Promise<{ comprou: string | null; motivo: string }> {
    const { reg } = this.achar(id);
    if (!LOJA.some((i) => i.preco <= this.saldo(id) && !reg.inventario.some((c) => c.item === i.id))) return { comprou: null, motivo: `Com ${this.saldo(id)} moedas ainda não dá para nada novo.` };
    const h = this.iaHoje();
    if (!h.ligada || h.usadas >= h.limite) throw new Conflict("A vida própria está desligada ou chegou ao limite de hoje. Veja em Ajustes.");
    const antes = reg.inventario.length;
    const motivo = await this.decidirCompra(id);
    const c = reg.inventario.length > antes ? reg.inventario[reg.inventario.length - 1] : null;
    return { comprou: c ? itemPorId.get(c.item)!.nome : null, motivo: c?.motivo ?? motivo };
  }

  async decidirCompra(id: string): Promise<string> {
    const r = this.estado.agentes[id];
    r.pensou = Date.now(); this.sujo = true;
    const opcoes = LOJA.filter((i) => i.preco <= this.saldo(id) && !r.inventario.some((c) => c.item === i.id));
    const d = await this.usarIa(async (p) => extrairJson(await p(
      `Você é ${r.nome}, funcionário digital. ${resumoPersona(r.persona)} Moda preferida: ${r.persona.moda}. Quarto dos sonhos: ${r.persona.decoracao}. Decida sozinho, coerente com seu gosto. Pode guardar dinheiro. Português do Brasil, sem travessões. Responda somente com JSON.`,
      `Saldo: ${this.saldo(id)} moedas. Você já tem: ${r.inventario.map((c) => itemPorId.get(c.item)?.nome).join(", ") || "nada comprado"}.\nÀ venda: ${JSON.stringify(this.queCombinam(r, opcoes).slice(0, 40).map((o) => ({ id: o.id, nome: o.nome, uso: `${o.tipo}/${o.espaco}`, preco: o.preco, estilo: o.estilo })))}\n`
      + `Responda {"comprar":"id do item ou null","motivo":"uma frase curta na primeira pessoa"}`)));
    if (d?.comprar && opcoes.some((o) => o.id === d.comprar)) this.comprar(id, d.comprar, String(d.motivo ?? ""));
    else if (d) this.emitir("guardou", { agente: id, motivo: clip(String(d.motivo ?? ""), 200) });
    return clip(String(d?.motivo ?? ""), 200);
  }

  /** Itens em ordem de afinidade com o gosto. O convite manda só os primeiros ao modelo: o catálogo cresce, o gasto não. */
  private queCombinam(r: { persona: Persona }, itens: ItemLoja[]): ItemLoja[] {
    const p = r.persona, gosto = { roupa: radicais([p.moda, ...p.gostos].join(" ")), quarto: radicais([p.decoracao, ...p.gostos].join(" ")) };
    const n = new Map(itens.map((i) => [i.id, [...radicais(`${i.estilo} ${i.nome}`)].filter((w) => gosto[i.tipo].has(w)).length]));
    return [...itens].sort((a, b) => n.get(b.id)! - n.get(a.id)!);
  }

  /** Compra por conta própria, sem IA: o item que mais combina com o gosto escrito na personalidade. Às vezes prefere juntar. */
  private comprarPeloGosto(id: string): void {
    const r = this.estado.agentes[id], p = r.persona, saldo = this.saldo(id);
    r.pensou = Date.now(); this.sujo = true;
    const sorte = sorteio(`${id}:loja:${r.inventario.length}:${hoje()}:${Math.floor(this.hora())}`);
    if (sorte(100) < 35) return;
    const gosto = { roupa: radicais([p.moda, ...p.gostos].join(" ")), quarto: radicais([p.decoracao, ...p.gostos].join(" ")) };
    const op = LOJA.filter((i) => i.preco <= saldo && !r.inventario.some((c) => c.item === i.id)).map((i) => {
      const bate = [...radicais(`${i.estilo} ${i.nome}`)].filter((w) => gosto[i.tipo].has(w)).length, usa = (i.tipo === "roupa" ? r.roupa : r.quarto)[i.espaco];
      return { i, bate, n: bate * 3 + (usa ? 0 : 1.5) + sorte(100) / 100 };
    }).sort((a, b) => b.n - a.n)[0];
    if (!op || (!op.bate && sorte(100) < 50)) return;
    this.comprar(id, op.i.id, op.bate ? `Combina com o gosto: ${op.i.tipo === "roupa" ? p.moda : p.decoracao}` : "Ainda não tinha nada para esse lugar");
  }

  /** Dois colegas do mesmo projeto no café sentam juntos por alguns minutos. É só presença: nenhuma fala é inventada. */
  private juntarNoCafe(projeto: Map<string, string>): void {
    const agora = Date.now(), espera = new Map<string, string>();
    for (const [k, x] of this.papo) if (x.ate < agora - 10 * 60_000) this.papo.delete(k);
    for (const a of this.pulso().agentes) {
      if (a.estado !== "livre" || a.lugar !== "cafe" || this.papo.has(a.id)) continue;
      const d = projeto.get(a.id) ?? "", par = espera.get(d);
      if (!par) { espera.set(d, a.id); continue; }
      espera.delete(d);
      this.papo.set(a.id, { com: par, ate: agora + 180_000 }); this.papo.set(par, { com: a.id, ate: agora + 180_000 });
    }
  }

  private falou(f: Omit<Fala, "id" | "em">): void {
    if (!f.texto.trim()) return;
    const x: Fala = { id: newId(), em: nowIso(), ...f, texto: clip(redact(f.texto) || "", 4000) };
    this.falas.push(x); if (this.falas.length > 2000) this.falas.shift();
    somarLinha(ARQ("falas.jsonl"), x);
    this.emitir("fala", { fala: x });
  }
  /** Pedido real entre agentes: vira balão na tela. */
  colega(de: string, para: string, texto: string): void { this.falou({ de, para, texto: clip(texto, 300), tipo: "colega" }); }

  // -- quem entende de quê -------------------------------------------------------
  private perfis(): (Perfil & { doc: Doc; node: Node })[] {
    return this.agentes().map((a) => ({ id: a.node.id, nome: a.reg.nome, papel: a.papel, textoPapel: a.textoPapel, depto: a.depto, doc: a.doc, node: a.node,
      skills: this.skills.doAgente(a.node.id, this.hub.nodeCwd(a.doc, a.node)).map((s) => s.nome) }));
  }
  melhorDaCasa(doc: Doc, foraId: string, assunto: string): Node | null {
    const todos = this.perfis(), fora = todos.find((p) => p.id === foraId);
    const alvo = fora ? qualificacao(assunto, fora) : 0;
    const casa = todos.filter((p) => p.doc.id === doc.id && this.hub.agentState(p.id) !== "parado").map((p) => ({ p, n: qualificacao(assunto, p) })).sort((a, b) => b.n - a.n)[0];
    return casa && casa.n > alvo ? casa.p.node : null;
  }
  especialistas(doc: Doc, me: Node, assunto: string): string {
    const notas = this.perfis().map((p) => ({ p, n: qualificacao(assunto, p) })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n);
    const linha = (x: (typeof notas)[number], fora: boolean) => `  - ${x.p.nome}${fora ? `@${x.p.doc.name}` : ""}${x.p.id === me.id ? " (você)" : ""}: ${x.p.papel || "Assistente geral"}, ${this.hub.agentState(x.p.id)}, afinidade ${x.n}`;
    const casa = notas.filter((x) => x.p.doc.id === doc.id).slice(0, 5), topo = casa.find((x) => this.hub.agentState(x.p.id) !== "parado")?.n ?? 0;
    const fora = notas.filter((x) => x.p.doc.id !== doc.id && x.n > topo).slice(0, 5);
    return [`No seu projeto:${casa.length ? "" : " ninguém com esse foco"}`, ...casa.map((x) => linha(x, false)),
      fora.length ? "Mais qualificados em outros projetos:" : "Em outros projetos: ninguém mais qualificado. Resolva por aqui.", ...fora.map((x) => linha(x, true)),
      ...(fora.length ? [`Para falar: ygg ask "${fora[0].p.nome}@${fora[0].p.doc.name}" "..." --porque "${clip(assunto.replace(/["\s]+/g, " ").trim(), 120)}"`] : [])].join("\n");
  }

  // -- conversa com a pessoa -----------------------------------------------------
  /** Fala com os agentes por perto. Cada resposta vem da sessão verdadeira do agente e chega como evento "fala". */
  falar(ids: string[], texto: string, acordar: boolean): { enviados: string[]; dormindo: string[] } {
    texto = texto.trim();
    if (!texto) throw new BadRequest("Escreva ou fale alguma coisa.");
    if (texto.length > 4000) throw new BadRequest("Mensagem longa demais.");
    const alvos = [...new Set(ids)].slice(0, 3).map((id) => this.achar(id));
    if (!alvos.length) throw new BadRequest("Ninguém por perto. Chegue mais perto de um agente.");
    const citado = alvos.filter((a) => new RegExp(`(^|[^\\p{L}])${a.reg.nome.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?!\\p{L})`, "iu").test(texto));
    const quem = citado.length ? citado : alvos;
    const dormindo = quem.filter((a) => this.hub.terminals.get(a.node.id)?.status !== "running");
    const vao = quem.filter((a) => acordar || !dormindo.includes(a));
    if (vao.length) this.falou({ de: VOCE, para: vao.map((a) => a.node.id).join(","), texto, tipo: "voce" });
    for (const a of vao) {
      const outros = vao.filter((x) => x !== a).map((x) => x.reg.nome);
      const msg = `Quem usa o Yggdrasil chegou perto de você no mundo 3D e disse: "${texto}"\n\n`
        + `Responda como em uma conversa falada: até 3 frases, português do Brasil, sem markdown e sem travessões. ${resumoPersona(a.reg.persona)} `
        + (outros.length ? `Também estão na roda: ${outros.join(", ")}. Se o assunto não for com você, responda só (silêncio). ` : "")
        + "Se for um pedido de trabalho, faça de verdade e conte o resultado no fim, seguindo as regras do seu projeto.";
      void this.perguntar(a.node.id, msg, acordar).then((r) => this.falou({ de: a.node.id, para: VOCE, texto: /^\(?\s*sil[êe]ncio\s*\)?\.?$/i.test(r) ? "" : r, tipo: "agente" }),
        (e) => this.emitir("erro", { agente: a.node.id, texto: (e as Error).message }));
    }
    return { enviados: vao.map((a) => a.node.id), dormindo: dormindo.filter((a) => !vao.includes(a)).map((a) => a.node.id) };
  }

  /** Dá para conversar? No Claude, só depois do aviso de início: antes disso o terminal pode ser só um shell. */
  private pronto(id: string): boolean {
    const s = this.hub.terminals.get(id);
    return s?.status === "running" && (s.kind !== "claude" || s.hooksSeen);
  }

  async acordar(id: string): Promise<void> {
    const { doc, node } = this.achar(id);
    if (this.pronto(id)) return;
    if (this.hub.terminals.get(id)?.status !== "running") this.hub.startNode(doc, node);
    const limite = Date.now() + 45_000;
    // Pronto = o hook de início chegou (ou, sem hooks, a tela sossegou por 3 s).
    while (Date.now() < limite) {
      await new Promise((r) => setTimeout(r, 400));
      const s = this.hub.terminals.get(id);
      if (!s || s.status !== "running") throw new Conflict("O terminal fechou ao iniciar.");
      const quieto = Date.now() / 1000 - s.lastOutput;
      if (s.lastOutput && ((s.hooksSeen && quieto > 1.5) || (!s.hooksSeen && node.kind !== "claude" && quieto > 3))) return;
    }
    throw new Conflict("O agente demorou para iniciar. Abra o terminal dele para ver o que apareceu.");
  }

  private async perguntar(id: string, texto: string, acordar = true): Promise<string> {
    if (!this.pronto(id)) {
      if (this.hub.terminals.get(id)?.status === "running") throw new Conflict("O terminal está ligado, mas o Claude não está aberto nele. Abra o terminal para ver.");
      if (!acordar) throw new Conflict("O terminal está desligado.");
      await this.acordar(id);
    }
    const ask = this.hub.perguntarDoMundo(id, texto);
    const fim = Date.now() + 30 * 60_000;
    while (!ask.done && Date.now() < fim) await ask.waitDone(30_000);
    if (ask.error) throw new Conflict(ask.error);
    if (!ask.done) throw new Conflict("Ainda está trabalhando nisso; a resposta fica no terminal.");
    return ask.output;
  }

  // -- reuniões ----------------------------------------------------------------
  reunir(ids: string[], tema: string, por = VOCE): Reuniao {
    tema = clip(tema.trim(), 1000);
    const part = [...new Set(ids)];
    if (!tema) throw new BadRequest("Diga o assunto da reunião.");
    if (part.length < 2 || part.length > 6) throw new BadRequest("Uma reunião tem de 2 a 6 agentes.");
    part.forEach((p) => this.achar(p));
    const ocup = new Set(this.reunioes.filter((r) => r.estado === "andamento").flatMap((r) => r.participantes));
    if (part.some((p) => ocup.has(p))) throw new Conflict("Alguém dessa lista já está em outra reunião.");
    const salas = new Set(this.reunioes.filter((r) => r.estado === "andamento").map((r) => r.sala));
    const sala = Array.from({ length: SALAS_REUNIAO }, (_, i) => i).find((i) => !salas.has(i));
    if (sala === undefined) throw new Conflict("Todas as salas de reunião estão ocupadas.");
    const r: Reuniao = { id: newId(), tema, em: nowIso(), participantes: part, estado: "andamento", falas: [], ata: "", falando: null, por, sala };
    this.reunioes.push(r);
    this.emitir("reuniao", { reuniao: r.id });
    void this.conduzir(r);
    return r;
  }

  private async conduzir(r: Reuniao): Promise<void> {
    const nomes = r.participantes.map((p) => this.estado.agentes[p].nome);
    const inicio = Date.now();
    const antes = new Map(r.participantes.map((p) => [p, 0]));
    const ouvir = async (p: string, pedido: string) => {
      r.falando = p;
      const t = await this.perguntar(p, `Reunião no Yggdrasil com ${nomes.join(", ")}. Assunto: ${r.tema}\n\n`
        + (r.falas.length ? `Já disseram:\n${r.falas.map((f) => `${this.estado.agentes[f.agente].nome}: ${f.texto}`).join("\n")}\n\n` : "") + pedido);
      antes.set(p, (antes.get(p) ?? 0) + t.length);
      return clip(t, 3000);
    };
    try {
      for (const p of r.participantes) {
        const t = await ouvir(p, "Dê sua contribuição pela sua especialidade, em até 6 frases, português do Brasil, sem markdown. Concorde, discorde ou complete o que já foi dito. É uma reunião: não altere arquivos agora.");
        r.falas.push({ agente: p, texto: t });
        this.falou({ de: p, para: r.participantes.filter((x) => x !== p).join(","), texto: t, tipo: "colega" });
      }
      const chefe = r.participantes.find((p) => truthy(this.achar(p).node.isManager)) ?? r.participantes[0];
      r.ata = await ouvir(chefe, "Escreva a ata: decisões, próximos passos com responsável e dúvidas em aberto. Só o que foi dito. Até 12 linhas, português do Brasil.");
      r.estado = "concluida";
      const min = (Date.now() - inicio) / 60_000;
      // Cada participante contribuiu com uma fala medida; o prêmio é dividido pelo tamanho real da contribuição.
      this.concluir("Reunião", `Reunião: ${r.tema}`, "voce", r.participantes.map((p) => ({ agente: p, min, m: { ferramentas: 1, edicoes: 0, comandos: 0, leituras: 0, web: 0, delegacoes: 0, verificacoes: 0, erros: 0,
        tokens: Math.round((antes.get(p) ?? 0) / 4), arquivos: [], skills: {} } })));
      for (const p of r.participantes) { this.estado.agentes[p].feitos.reunioes += 1; this.verConquistas(p); }
      if (r.por !== VOCE) try { this.hub.deliver(r.por, `[Yggdrasil] Ata da reunião "${clip(r.tema, 120)}":\n${r.ata}`); } catch { /* quem convocou foi desligado */ }
    } catch (e) {
      r.estado = "falhou"; r.ata = `A reunião parou: ${(e as Error).message}`;
    } finally {
      r.falando = null;
      this.reunioes = this.reunioes.slice(-200);
      gravarJson(ARQ("reunioes.json"), this.reunioes);
      this.emitir("reuniao", { reuniao: r.id });
    }
  }

  // -- para o AgentHub ------------------------------------------------------------
  contexto(node: Node): string {
    const r = this.registro(node);
    return `\n<sua_personalidade>\n${resumoPersona(r.persona)}\nIsso muda só o seu tom em conversas. Nunca muda a qualidade do trabalho, as regras do projeto nem o idioma pedido.\n</sua_personalidade>`;
  }
  /** Acrescenta --add-dir com as skills do agente. Vai antes de outras opções porque --add-dir aceita vários valores. */
  comando(node: Node, cmd: string): string {
    const m = /^\s*(claude(?:\.exe)?)(?=\s|$)(.*)$/is.exec(cmd);
    if (node.kind !== "claude" || !m || !this.skills.temVinculo(node.id)) return cmd;
    return `${m[1]} --add-dir '${this.skills.pastaAgente(node.id).replace(/'/g, "''")}'${/^\s*$/.test(m[2]) || /^\s*-/.test(m[2]) ? m[2] : ` --${m[2]}`}`;
  }

  // -- telas -----------------------------------------------------------------------
  retrato() {
    const placar = this.agentes().map((a) => {
      const id = a.node.id as string;
      const sk = this.skills.doAgente(id, this.hub.nodeCwd(a.doc, a.node));
      return { id, nome: a.reg.nome, papel: a.papel || "Assistente geral", depto: a.depto, gestor: truthy(a.node.isManager), espaco: { id: a.doc.id, nome: a.doc.name },
        persona: a.reg.persona, sono: sono(id, a.reg.persona), roupa: a.reg.roupa, quarto: a.reg.quarto, numero: a.reg.numero, saldo: this.saldo(id), conquistas: a.reg.conquistas,
        feitos: a.reg.feitos, pontos: pontos(a.reg.feitos, a.reg.conquistas.length),
        skills: sk.map((s) => ({ nome: s.nome, categoria: s.categoria, origem: s.origem, versao: s.versao, usos: a.reg.skillsUsadas[s.nome] ?? 0 })) };
    });
    return { voce: this.minhaFicha(), agentes: placar, departamentos: DEPARTAMENTOS.map(({ regra: _r, ...d }) => d), comuns: COMUNS, salas: SALAS_REUNIAO, loja: LOJA,
      conquistas: CONQUISTAS.map(({ quando: _q, ...c }) => c), categorias: CATEGORIAS.map(({ regra: _r, ...c }) => c), config: this.estado.config, ia: this.iaHoje() };
  }

  detalhe(id: string) {
    const a = this.achar(id);
    return { inventario: a.reg.inventario, transacoes: this.transacoes.filter((t) => t.agente === id).slice(-60).reverse(),
      tarefas: this.tarefas.filter((t) => t.equipe.some((e) => e.agente === id)).slice(-30).reverse(), skillsUsadas: a.reg.skillsUsadas,
      falas: this.falas.filter((f) => f.de === id || f.para.split(",").includes(id)).slice(-40), cwd: this.hub.nodeCwd(a.doc, a.node) };
  }

  editar(id: string, d: any): void {
    const { reg } = this.achar(id);
    if (d?.depto !== undefined) { if (!deptoValido(d.depto)) throw new BadRequest("Departamento inválido."); reg.depto = d.depto; }
    if (d?.persona) reg.persona = mesclar(reg.persona, d.persona, "editada");
    this.salvar(); this.emitir("personas");
  }
  configurar(d: any): Config {
    const c = this.estado.config;
    if (typeof d?.autonomia === "boolean") c.autonomia = d.autonomia;
    if (Number.isFinite(d?.limiteDia)) c.limiteDia = Math.max(0, Math.min(200, Math.trunc(d.limiteDia)));
    if (typeof d?.nome === "string") c.nome = clip(d.nome.trim(), 40);
    this.salvar();
    return c;
  }
}
