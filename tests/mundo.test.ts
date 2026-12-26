/** Mundo 3D: departamentos, medição do trabalho, moedas, loja, skills de verdade, reunião e conversa. Sem IA e sem terminal real. */
import { TEST_DATA_DIR, tmpDir, waitFor, writeFile } from "./helpers"; // precisa vir primeiro (YGG_DATA_DIR)
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { EventBus } from "../src/main/core/events";
import { AgentHub } from "../src/main/services/agents";
import { WorkspaceStore } from "../src/main/services/workspaces";
import { ItemStore } from "../src/main/services/items";
import * as data from "../src/main/services/data";
import { Mundo } from "../src/main/services/mundo";
import { CONQUISTAS, LOJA } from "../src/main/services/mundo/catalogo";
import { classificar } from "../src/main/services/mundo/departamentos";
import { ATIVIDADES, TempoLivre, ehNoite, horaDeDormir, sono } from "../src/main/services/mundo/rotina";
import { personaBase } from "../src/main/services/mundo/persona";
import { Cli } from "../src/main/services/cli";
import { BibliotecaSkills } from "../src/main/services/mundo/skills";
import { Turno, avaliar, dividir, metricasVazias } from "../src/main/services/mundo/turnos";

class Sessao { status = "running"; key = "k"; turnBusy = false; hooksSeen = true; focused = false; attention = false; cols = 80; rows = 24; lastOutput = 1; lastDelivery = 0; pendingAsk: string | null = null; escrito: string[] = [];
  constructor(public id: string, public kind = "claude") {} write(d: string) { this.escrito.push(d); } scrollback() { return ""; } info() { return { busy: false }; } }
class Terms { sessions = new Map<string, Sessao>(); get(t: string) { return this.sessions.get(t); } start() {} remove(t: string) { this.sessions.delete(t); } statuses() { return {}; } }

let m: Mundo, hub: AgentHub, terms: Terms, store: WorkspaceStore, items: ItemStore, ids: string[], doc: any, origem: string, central: string, ev: EventBus;
beforeEach(() => {
  fs.rmSync(path.join(TEST_DATA_DIR, "mundo"), { recursive: true, force: true });
  const raiz = tmpDir("mu"); ev = new EventBus(); items = new ItemStore(path.join(raiz, "items")); store = new WorkspaceStore(path.join(raiz, "ws")); terms = new Terms();
  hub = new AgentHub(store, terms as any, items, ev); hub.presets = () => [{ id: "claude", agent: true }, { id: "powershell", agent: false }] as any;
  origem = path.join(raiz, "skills"); central = path.join(raiz, "biblioteca");
  for (const n of ["threejs-luz", "copywriting", "impeccable"]) writeFile(path.join(origem, n, "SKILL.md"), `---\nname: ${n}\ndescription: Teste ${n}\nmetadata:\n  version: "1.2.0"\n  argument-hint: "[x]"\n---\ncorpo`);
  ids = [0, 1, 2].map(() => crypto.randomUUID());
  doc = store.create("Teste", "", null, "folder", { id: crypto.randomUUID(), name: "Teste", nodes: [...ids.map((id, i) => ({ id, type: "terminal", kind: "claude", title: ["Ana", "Beto", "Caio"][i], isManager: i === 0, x: 0, y: 0, w: 400, h: 300 })), { id: crypto.randomUUID(), type: "terminal", kind: "powershell", title: "Shell", x: 0, y: 0, w: 400, h: 300 }] } as any).doc;
  ids = doc.nodes.filter((n: any) => n.kind === "claude").map((n: any) => n.id); for (const id of ids) terms.sessions.set(id, new Sessao(id));
  m = new Mundo(hub, ev, new BibliotecaSkills(origem, central, path.join(raiz, "agentes")), null); m.hora = () => 14; m.agentes();
});
const no = (i: number) => doc.nodes.find((n: any) => n.id === ids[i]);
const metr = (d: object) => ({ ...metricasVazias(), ...d });
const eventos = (t: string) => ev.since(0)[1].map((e: any) => e.data ?? e).filter((e: any) => e.tipo === t);

describe("regras", () => {
  it("classifica pelo papel, e gestor sem papel vai para a direção", () => {
    expect(classificar("Sites · Segurança e LGPD", "", false)).toBe("seguranca"); expect(classificar("Curador de Skills", "", true)).toBe("operacoes"); expect(classificar("", "", true)).toBe("direcao"); expect(classificar("", "", false)).toBe("engenharia");
  });
  it("mede o turno só do ponto em que começou, sem contar tokens repetidos", () => {
    const f = writeFile(path.join(tmpDir("t"), "a.jsonl"), JSON.stringify({ type: "assistant", message: { id: "0", usage: { output_tokens: 999 }, content: [{ type: "tool_use", name: "Edit", input: {} }] } }) + "\n");
    const t = new Turno(f, "p", "voce"), l = (id: string, tk: number, c: any[]) => fs.appendFileSync(f, JSON.stringify({ type: "assistant", message: { id, usage: { output_tokens: tk }, content: c } }) + "\n");
    l("1", 10, [{ type: "tool_use", name: "Write", input: { file_path: "C:\\x\\ação.ts" } }]); l("1", 50, [{ type: "tool_use", name: "Bash", input: { command: "npm test" } }]); fs.appendFileSync(f, '{"type":"assistant","message":{"id":"2"'); t.ler();
    expect(t.m).toMatchObject({ edicoes: 1, comandos: 1, verificacoes: 1, tokens: 50, arquivos: ["ação.ts"] }); expect(t.acao).toBe("Rodando testes");
  });
  it("paga mais por mais trabalho e nada por conversa solta", () => {
    const pouco = avaliar(metr({ ferramentas: 1, leituras: 1 }), 1), muito = avaliar(metr({ ferramentas: 40, edicoes: 20, comandos: 15, verificacoes: 3 }), 30);
    expect(muito.moedas).toBeGreaterThan(pouco.moedas * 2); expect(muito.importancia).toBe(3); expect(avaliar(metr({ tokens: 90 }), 1).vale).toBe(false);
  });
  it("divide sem criar nem perder moeda", () => { for (const [t, p] of [[10, [1, 1, 1]], [97, [5, 2, 0.5]], [1, [1, 9]]] as [number, number[]][]) expect(dividir(t, p).reduce((a, b) => a + b, 0)).toBe(t); expect(dividir(90, [2, 1])).toEqual([60, 30]); });
});

describe("mundo", () => {
  it("mostra só terminais de agente; de dia, quem está com o terminal desligado também aproveita o tempo", () => {
    expect(m.retrato().agentes.map((a) => a.nome)).toEqual(["Ana", "Beto", "Caio"]); terms.sessions.delete(ids[1]); terms.get(ids[2])!.turnBusy = true;
    const p = new Map(m.pulso().agentes.map((a) => [a.id, a])); expect(p.get(ids[1])).toMatchObject({ estado: "livre", ligado: false }); expect(p.get(ids[2])!.estado).toBe("trabalhando"); expect(["livre", "concluiu"]).toContain(p.get(ids[0])!.estado);
  });
  it("equipe: prêmio dividido pela contribuição, histórico e saldo batem, e sobrevivem a reabrir", () => {
    const t = m.concluir("Teste", "Criar tela", "voce", [{ agente: ids[0], min: 5, m: metr({ ferramentas: 10, edicoes: 8 }) }, { agente: ids[1], min: 1, m: metr({ ferramentas: 2, leituras: 2 }) }])!;
    expect(t.equipe[0].moedas).toBeGreaterThan(t.equipe[1].moedas); expect(m.saldo(ids[0]) + m.saldo(ids[1])).toBe(t.equipe[0].moedas + t.equipe[1].moedas); expect(m.saldo(ids[2])).toBe(0); expect(m.estado.agentes[ids[0]].conquistas.map((c) => c.id)).toContain("primeira"); m.parar();
    const n = new Mundo(hub, ev, m.skills, null); expect(n.saldo(ids[0])).toBe(m.saldo(ids[0])); expect(n.tarefas).toHaveLength(1);
  });
  it("turno do começo ao fim: pedido no terminal vira tarefa paga; ajudante entra na divisão", async () => {
    const f = writeFile(path.join(tmpDir("t"), "a.jsonl")), g = writeFile(path.join(tmpDir("t"), "b.jsonl")), usa = (a: string, n: string) => fs.appendFileSync(a, JSON.stringify({ type: "assistant", message: { id: crypto.randomUUID(), usage: { output_tokens: 100 }, content: [{ type: "tool_use", name: n, input: { file_path: "a.ts" } }] } }) + "\n");
    await hub.hook(doc, no(0), "UserPromptSubmit", { prompt: "Arrume a tela", transcript_path: f }); usa(f, "Edit"); const c = [{ id: crypto.randomUUID(), a: ids[0], b: ids[1] }]; doc.connections = c; store.docs.get(doc.id)!.connections = c as any;
    const ask = hub.ask(doc, no(0), "Beto", "confere"); expect(m.pulso().agentes.find((a) => a.id === ids[0])).toMatchObject({ estado: "conversando", com: ids[1] });
    await hub.hook(doc, no(1), "UserPromptSubmit", { prompt: `[Yggdrasil] Mensagem de "Ana" (id ${ask.id}): confere`, transcript_path: g }); usa(g, "Read"); await hub.hook(doc, no(1), "Stop", { transcript_path: g }); expect(m.tarefas).toHaveLength(0);
    await hub.hook(doc, no(0), "Stop", { transcript_path: f }); expect(m.tarefas).toHaveLength(1); expect(m.tarefas[0].equipe.map((e) => e.agente)).toEqual([ids[0], ids[1]]); expect(m.tarefas[0].titulo).toBe("Arrume a tela");
  });
  it("loja: sem saldo não compra; comprando, desconta, veste e não repete", () => {
    const it0 = LOJA[0]; expect(() => m.comprar(ids[0], it0.id, "")).toThrow(/Saldo/);
    for (let i = 0; i < 6; i++) m.concluir("", "x", "voce", [{ agente: ids[0], min: 30, m: metr({ ferramentas: 60, edicoes: 30, comandos: 20, verificacoes: 4 }) }]);
    const antes = m.saldo(ids[0]); m.comprar(ids[0], it0.id, "combina comigo"); expect(m.saldo(ids[0])).toBe(antes - it0.preco); const a = m.retrato().agentes[0]; expect({ ...a.roupa, ...a.quarto }[it0.espaco]).toBe(it0.id); expect(() => m.comprar(ids[0], it0.id, "")).toThrow(/já foi/); expect(m.saldo(ids[0])).toBe(antes - it0.preco);
  });
  it("a pessoa ganha a parte dela, compra, veste, decora e só usa o que tem", () => {
    const caro = LOJA.find((i) => i.id === "cama-imperial")!, roupa = LOJA.find((i) => i.tipo === "roupa")!; expect(m.minhaFicha().saldo).toBe(0); expect(() => m.comprarParaMim(caro.id)).toThrow(/Faltam 180/); expect(() => m.comprarParaMim("nada")).toThrow(/não encontrado/);
    let premio = 0; for (let i = 0; i < 40; i++) premio += m.concluir("", "x", "voce", [{ agente: ids[0], min: 30, m: metr({ ferramentas: 60, edicoes: 30, comandos: 20, verificacoes: 4 }) }])!.equipe[0].moedas; expect(m.saldo(ids[0])).toBe(premio); const s = m.minhaFicha().saldo; expect(Math.abs(s - premio * 0.2)).toBeLessThan(21); expect(s).toBeGreaterThan(220);
    const v = m.comprarParaMim(caro.id); expect(v.saldo).toBe(s - 180); expect(v.moveis.map((x) => x.item)).toContain(caro.id); expect(v.moveis.map((x) => x.item)).not.toContain("basico-cama"); expect(() => m.comprarParaMim(caro.id)).toThrow(/já tem/); expect(m.comprarParaMim(roupa.id).roupa[roupa.espaco]).toBe(roupa.id);
    expect(() => m.editarMim({ roupa: { pes: "bota-couro" } })).toThrow(/ainda não tem/); expect(() => m.editarMim({ moveis: [{ item: "arcade", x: 0, z: 0, r: 0 }] })).toThrow(/ainda não tem/); expect(() => m.editarMim({ moveis: [{ item: "basico-cama", x: null, z: 0, r: 0 }] })).toThrow(/Posição/); expect(() => m.editarMim({ aparencia: { pele: "red;" } })).toThrow(/Cor/);
    m.editarMim({ roupa: {}, aparencia: { cabelo: "coque", altura: 9 }, moveis: [{ item: "basico-cama", x: 50, z: 0, r: 0 }], piso: "#112233" }); m.parar(); const n = new Mundo(hub, ev, m.skills, null).minhaFicha(); expect(n).toMatchObject({ roupa: {}, piso: "#112233", saldo: m.minhaFicha().saldo, aparencia: { cabelo: "coque", altura: 1.15 } }); expect(n.moveis).toEqual([{ item: "basico-cama", x: 2.15, z: 0, r: 0 }]); expect(m.retrato().agentes).toHaveLength(3);
  });
  it("quem já tinha histórico recebe a parte das tarefas antigas uma vez só", () => {
    m.concluir("", "x", "voce", [{ agente: ids[0], min: 30, m: metr({ ferramentas: 60, edicoes: 30 }) }]); m.parar(); const arq = path.join(TEST_DATA_DIR, "mundo", "transacoes.jsonl"), s = m.minhaFicha().saldo; fs.writeFileSync(arq, fs.readFileSync(arq, "utf-8").split("\n").filter((l) => !l.includes('"agente":"voce"')).join("\n"));
    for (let i = 0; i < 2; i++) expect(new Mundo(hub, ev, m.skills, null).minhaFicha().saldo).toBe(s); expect(s).toBeGreaterThan(0);
  });
  it("a decisão de compra é do agente e respeita o saldo, mesmo se a IA pedir algo caro", async () => {
    m.concluir("", "x", "voce", [{ agente: ids[0], min: 10, m: metr({ ferramentas: 60, edicoes: 30, comandos: 20, verificacoes: 4 }) }]); const s = m.saldo(ids[0]), caro = LOJA.find((i) => i.preco > s)!, ok = LOJA.find((i) => i.preco <= s)!;
    m.pensar = async () => JSON.stringify({ comprar: caro.id, motivo: "quero" }); expect((await m.irALoja(ids[0])).comprou).toBeNull(); expect(m.saldo(ids[0])).toBe(s);
    m.pensar = async () => `claro: {"comprar":"${ok.id}","motivo":"é a minha cara"}`; expect(await m.irALoja(ids[0])).toEqual({ comprou: ok.nome, motivo: "é a minha cara" }); expect(m.estado.ia.usadas).toBe(2); m.configurar({ limiteDia: 2 }); await expect(m.irALoja(ids[1])).resolves.toMatchObject({ comprou: null }); m.concluir("", "y", "voce", [{ agente: ids[1], min: 30, m: metr({ ferramentas: 60, edicoes: 30, verificacoes: 4 }) }]); await expect(m.irALoja(ids[1])).rejects.toThrow(/limite/);
  });
  it("conversa: quem dorme não recebe; quem está acordado responde pela própria sessão", async () => {
    terms.sessions.delete(ids[1]); const f = writeFile(path.join(tmpDir("t"), "a.jsonl"), JSON.stringify({ type: "assistant", message: { id: "1", content: [{ type: "text", text: "Oi, tudo certo." }] } }) + "\n");
    const r = m.falar([ids[0], ids[1]], "Bom dia", false); expect(r).toEqual({ enviados: [ids[0]], dormindo: [ids[1]] }); await waitFor(() => terms.get(ids[0])!.escrito.join("").includes("Bom dia")); const id = /\(id ([0-9a-f]{8})\)/.exec(terms.get(ids[0])!.escrito.join(""))![1];
    await hub.hook(doc, no(0), "UserPromptSubmit", { prompt: `[Yggdrasil] Conversa ao vivo (id ${id}):`, transcript_path: f }); await hub.hook(doc, no(0), "Stop", { transcript_path: f }); expect(await waitFor(() => m.falas.some((x) => x.de === ids[0] && x.texto === "Oi, tudo certo."))).toBe(true); expect(m.tarefas).toHaveLength(0);
  });
  it("transcript atrasado: espera o texto final para medir, e responde com a mensagem do aviso", async () => {
    const f = writeFile(path.join(tmpDir("t"), "a.jsonl")); await hub.hook(doc, no(0), "UserPromptSubmit", { prompt: "leia", transcript_path: f }); const a = hub.perguntarDoMundo(ids[0], "x"); a.status = "running"; await hub.hook(doc, no(0), "Stop", { transcript_path: f, last_assistant_message: "Pronto, li tudo." }); expect(a.output).toBe("Pronto, li tudo."); expect(m.tarefas).toHaveLength(0);
    fs.appendFileSync(f, JSON.stringify({ type: "assistant", message: { id: "1", content: [{ type: "tool_use", name: "Read", input: {} }, { type: "text", text: "Pronto, li tudo." }] } }) + "\n"); expect(await waitFor(() => m.tarefas.length === 1)).toBe(true);
  });
  it("com o Claude fechado no terminal, a mensagem não é digitada no shell", async () => {
    await hub.hook(doc, no(0), "SessionEnd", {}); m.falar([ids[0]], "apague tudo", false); expect(await waitFor(() => eventos("erro").length > 0)).toBe(true); expect(terms.get(ids[0])!.escrito).toEqual([]);
  });
  it("mensagem que entrou no meio de um turno é respondida quando ele termina", async () => {
    const f = writeFile(path.join(tmpDir("t"), "a.jsonl")); await hub.hook(doc, no(0), "UserPromptSubmit", { prompt: "longa", transcript_path: f }); const a = hub.perguntarDoMundo(ids[0], "e aí?"), b = hub.perguntarDoMundo(ids[0], "outra");
    fs.appendFileSync(f, JSON.stringify({ type: "attachment", texto: `(id ${a.id}):` }) + "\n" + JSON.stringify({ type: "assistant", message: { id: "1", content: [{ type: "text", text: "Quase." }] } }) + "\n"); await hub.hook(doc, no(0), "Stop", { transcript_path: f }); expect(a.output).toBe("Quase."); expect(b.done).toBe(false);
  });
  it("reunião: cada um fala na própria sessão, sai ata e a equipe é paga", async () => {
    const r = m.reunir([ids[1], ids[0]], "Plano do site"); expect(m.pulso().agentes.filter((a) => a.lugar === "reuniao")).toHaveLength(2); expect(() => m.reunir([ids[0], ids[2]], "outra")).toThrow(/outra reunião/); const vistos = new Set<string>();
    expect(await waitFor(() => { for (const a of hub.asks.values()) if (!a.done && !vistos.has(a.id)) { vistos.add(a.id); a.finish(a.prompt.includes("Escreva a ata") ? "Decidido: começar pela capa." : `Fala de ${a.target === ids[0] ? "Ana" : "Beto"}`); } return r.estado !== "andamento"; }, 8000, 20)).toBe(true);
    expect(r.estado).toBe("concluida"); expect(r.falas.map((x) => x.texto)).toEqual(["Fala de Beto", "Fala de Ana"]); expect(r.ata).toContain("capa"); expect(m.saldo(ids[0])).toBeGreaterThan(0); expect(m.saldo(ids[2])).toBe(0); expect(eventos("reuniao")).toHaveLength(2);
  });
  it("aviso de autorização chama a pessoa e some quando ela responde", async () => {
    await hub.hook(doc, no(0), "Notification", { message: "Claude needs your permission to use Bash" }); expect(m.pulso().agentes[0].estado).toBe("precisa"); await hub.hook(doc, no(0), "UserPromptSubmit", { prompt: "ok" }); expect(m.pulso().agentes[0].estado).toBe("trabalhando");
  });
  it("backup leva o mundo e a restauração devolve o saldo", () => {
    m.concluir("", "x", "voce", [{ agente: ids[0], min: 5, m: metr({ ferramentas: 9, edicoes: 6 }) }]); m.parar(); const s = m.saldo(ids[0]), b = data.mundoDoBackup(data.backupPath(data.backup(store, items as any, "teste").name)); m.concluir("", "y", "voce", [{ agente: ids[0], min: 5, m: metr({ ferramentas: 9, edicoes: 6 }) }]); expect(m.restaurar(b, false)).toBe(false); expect(m.restaurar(b, true)).toBe(true); expect(m.saldo(ids[0])).toBe(s);
  });
  it("conquistas têm id único", () => expect(new Set(CONQUISTAS.map((c) => c.id)).size).toBe(CONQUISTAS.length));
});

describe("dia e noite, sem IA", () => {
  const proibida = async () => { throw new Error("não era para usar IA"); };
  it("o sono segue a personalidade: coruja dorme mais tarde que matinal, e todos dormem às 3h30", () => {
    const base = personaBase("x"), coruja = sono("x", { ...base, gostos: ["jogos antigos", "astronomia"], social: 0.9 }), cedo = sono("x", { ...base, tracos: ["calma", "organizado"], gostos: ["trilhas"], social: 0.1 });
    const n = (h: number) => (h < 12 ? h + 24 : h); expect(n(coruja.dorme)).toBeGreaterThan(n(cedo.dorme)); expect(coruja.acorda).toBeGreaterThan(cedo.acorda);
    for (let i = 0; i < 200; i++) { const q = sono(`a${i}`, personaBase(`a${i}`)); expect(horaDeDormir(q, 3.5)).toBe(true); expect(horaDeDormir(q, 14)).toBe(false); }
    expect([5.9, 6, 18.4, 18.5].map(ehNoite)).toEqual([true, false, false, true]);
  });
  it("de madrugada quem está livre dorme, e quem trabalha continua trabalhando", () => {
    m.hora = () => 3.5; terms.get(ids[2])!.turnBusy = true; terms.sessions.delete(ids[1]); const p = m.pulso(); expect(p.noite).toBe(true);
    expect(p.agentes.map((a) => [a.estado, a.ligado])).toEqual([["dormindo", true], ["dormindo", false], ["trabalhando", true]]); m.hora = () => 14; expect(m.pulso().agentes[0].estado).toBe("livre");
  });
  it("a escolha fica estável, respeita as vagas e combina com o gosto", () => {
    const t = new TempoLivre(), ps = Array.from({ length: 80 }, (_, i) => [`g${i}`, personaBase(`g${i}`)] as const), ms = 1_800_000_000_000, volta = () => ps.map(([i, p]) => t.de(i, p, ms, false).lugar); const a = volta(); expect(volta()).toEqual(a);
    for (const at of ATIVIDADES.filter((x) => x.vagas < 100)) expect(a.filter((l) => l === at.lugar).length).toBeLessThanOrEqual(at.vagas);
    const conta = (gostos: string[]) => { let n = 0; for (let k = 0; k < 400; k++) if (new TempoLivre().de("z", { ...personaBase("z"), tracos: [], gostos }, ms + k * 360_000, false).lugar === "jardim") n++; return n; }; expect(conta(["jardinagem"])).toBeGreaterThan(conta(["carros"]) * 1.5);
  });
  it("viver não chama a IA: compra pelo gosto e senta com colega do mesmo projeto, sem inventar fala", async () => {
    for (const id of ids) m.estado.agentes[id].persona.origem = "ia"; m.pensar = proibida as any; for (let i = 0; i < 8; i++) m.concluir("", "x", "voce", [{ agente: ids[0], min: 30, m: metr({ ferramentas: 60, edicoes: 30, comandos: 20, verificacoes: 4 }) }]); const antes = m.saldo(ids[0]);
    for (let i = 0; i < 24 && !m.estado.agentes[ids[0]].inventario.length; i++) { m.hora = () => 7 + (i % 11); m.estado.agentes[ids[0]].pensou = 0; await m.viver(); }
    expect(m.estado.agentes[ids[0]].inventario).toHaveLength(1); expect(m.saldo(ids[0])).toBe(antes - m.estado.agentes[ids[0]].inventario[0].preco); expect(m.estado.ia.usadas).toBe(0); expect(m.falas).toHaveLength(0);
    m.hora = () => 14; (m as any).livre.de = () => ({ lugar: "cafe", texto: "Pausa no café" }); (m as any).fimTurno.clear(); (m as any).naLoja.clear(); (m as any).papo.clear(); await m.viver(); expect(m.pulso().agentes.filter((a) => a.estado === "papo")).toHaveLength(2); expect(m.falas).toHaveLength(0); expect(m.estado.ia.usadas).toBe(0);
  });
});

describe("conversa entre projetos", () => {
  let cli: Cli, outro: any, rui: string, lia: string; const envio = (id: string) => terms.get(id)!.escrito.join("");
  beforeEach(() => {
    const papel = items.put("role", { name: "Segurança e LGPD", prompt: "Audita contratos e dados pessoais." }), front = items.put("role", { name: "Front-end", prompt: "Telas em React." });
    outro = store.create("Jurídico", "", null, "folder", { id: crypto.randomUUID(), name: "Jurídico", nodes: [["Rui", papel.id], ["Lia", front.id]].map(([title, roleId]) => ({ id: crypto.randomUUID(), type: "terminal", kind: "claude", title, roleId, x: 0, y: 0, w: 400, h: 300 })) } as any).doc;
    [rui, lia] = outro.nodes.map((n: any) => n.id); for (const id of [rui, lia]) terms.sessions.set(id, new Sessao(id)); cli = new Cli(hub, null);
  });
  const run = (i: number, ...a: string[]) => cli.run(store.get(doc.id).doc, no(i), a);
  it("dentro do projeto conversa livre, mesmo sem corda; teclas cruas continuam exigindo ligação", async () => {
    await run(1, "ask", "Caio", "tudo bem?"); expect(envio(ids[2])).toContain("tudo bem?"); await expect(run(1, "ask", "Caio", "--raw", "y")).rejects.toThrow(/não está conectado/); expect((await run(1, "check", "Caio")).output).toContain("só aparece para quem está ligado");
  });
  it("para fora precisa dizer a especialidade que falta, e quem recebe pode responder", async () => {
    await expect(run(1, "ask", "Rui", "olha isso")).rejects.toThrow(/Jurídico.*--porque/); expect(envio(rui)).toBe("");
    await run(1, "ask", "Rui@Jurídico", "olha isso", "--porque", "LGPD em contratos"); expect(envio(rui)).toContain('Mensagem de "Beto@Teste"'); expect(envio(rui)).toContain("LGPD em contratos");
    [...hub.asks.values()].at(-1)!.finish("ok"); await cli.run(outro, outro.nodes[0], ["ask", "Beto@Teste", "pronto"]); expect(envio(ids[1])).toContain("pronto"); await expect(cli.run(outro, outro.nodes[1], ["ask", "Beto", "oi"])).rejects.toThrow(/--porque/);
    await expect(run(1, "ask", "Rui", "--raw", "y")).rejects.toThrow(/não está conectado/); await expect(run(1, "dismiss", "Rui")).rejects.toThrow(/não está conectado/); await expect(run(1, "ask", "Ninguém", "x")).rejects.toThrow(/não está conectado/);
  });
  it("não sai do projeto se alguém de casa sabe mais; o pedido da pessoa passa por cima", async () => {
    const r = items.put("role", { name: "Front-end e React", prompt: "Interfaces." }); store.mutate(doc.id, (d: any) => { d.nodes.find((n: any) => n.id === ids[2]).roleId = r.id; });
    await expect(run(1, "ask", "Rui", "ajuda", "--porque", "front-end em React")).rejects.toThrow(/"Caio".*mais qualificado/); terms.sessions.delete(ids[2]); await run(1, "ask", "Lia", "ajuda", "--porque", "front-end em React"); expect(envio(lia)).toContain("ajuda");
    await run(1, "ask", "Rui", "recado", "--a-pedido"); expect(envio(rui)).toContain("recado");
    const e = (await run(1, "especialista", "LGPD nos contratos")).output!; expect(e).toContain("Rui@Jurídico"); expect(e).not.toContain("Lia"); expect((await run(1, "list")).output).toContain("Outros projetos: 2 agentes");
  });
  it("nome repetido em dois projetos pede o projeto", async () => { store.create("Vendas", "", null, "folder", { id: crypto.randomUUID(), name: "Vendas", nodes: [{ id: crypto.randomUUID(), type: "terminal", kind: "claude", title: "Rui", x: 0, y: 0, w: 400, h: 300 }] } as any); await expect(run(1, "ask", "Rui", "x", "--a-pedido")).rejects.toThrow(/Rui@Jurídico.*Rui@Vendas/); });
});

describe("skills de verdade", () => {
  it("medalha nasce ao instalar e some ao remover, sem tocar na skill original", () => {
    m.agentes(); m.skills.instalar(ids[0], "copywriting"); expect(m.retrato().agentes[0].skills).toMatchObject([{ nome: "copywriting", categoria: "marketing", versao: "1.2.0" }]); expect(m.comando(no(0), "claude --continue")).toMatch(/^claude --add-dir '.+' --continue$/); expect(m.comando(no(1), "claude")).toBe("claude");
    m.skills.remover(ids[0], "copywriting"); expect(m.retrato().agentes[0].skills).toEqual([]); expect(fs.existsSync(path.join(origem, "copywriting", "SKILL.md"))).toBe(true); expect(() => m.skills.instalar(ids[0], "../fora")).toThrow(); expect(() => m.skills.instalar(ids[0], "nao-existe")).toThrow();
  });
  it("organiza numa pasta só, mantém o endereço antigo e a medalha, e desfaz", () => {
    m.agentes(); m.skills.instalar(ids[0], "impeccable"); expect(m.skills.plano().itens).toHaveLength(3); expect(m.skills.organizar()).toEqual({ movidas: 3, falhas: [] });
    expect(fs.existsSync(path.join(central, "3d", "threejs-luz", "SKILL.md"))).toBe(true); expect(fs.readFileSync(path.join(origem, "threejs-luz", "SKILL.md"), "utf-8")).toContain("corpo"); expect(m.retrato().agentes[0].skills.map((s) => s.nome)).toEqual(["impeccable"]); expect(m.skills.plano()).toMatchObject({ itens: [], organizadas: 3 });
    expect(m.skills.desfazer()).toEqual({ devolvidas: 3, falhas: [] }); expect(fs.lstatSync(path.join(origem, "impeccable")).isSymbolicLink()).toBe(false); expect(m.skills.listar()).toHaveLength(3);
  });
  it("conflito no destino não perde a skill", () => { writeFile(path.join(central, "design", "impeccable", "SKILL.md"), "outra"); const r = m.skills.organizar(); expect(r.falhas.map((f) => f.nome)).toEqual(["impeccable"]); expect(fs.readFileSync(path.join(origem, "impeccable", "SKILL.md"), "utf-8")).toContain("corpo"); });
});
