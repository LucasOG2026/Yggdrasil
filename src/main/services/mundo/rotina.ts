/**
 * Dia e noite, sono e tempo livre. Tudo sai do relógio do computador, da personalidade e de um sorteio fixo: não usa IA
 * nem escreve nos terminais. Aqui só se decide onde o personagem passa o tempo quando não há trabalho de verdade.
 */
import { sorteio, type Persona } from "./persona";

export const AMANHECE = 6, ANOITECE = 18.5;
/** Hora do mundo com fração (14,5 = 14h30). YGG_HORA fixa a hora em teste visual. */
export function horaAgora(d = new Date()): number {
  const fixa = process.env.YGG_HORA ? Number(process.env.YGG_HORA) : NaN;
  return Number.isFinite(fixa) ? ((fixa % 24) + 24) % 24 : d.getHours() + d.getMinutes() / 60;
}
export const ehNoite = (h: number) => h < AMANHECE || h >= ANOITECE;

const CORUJA = /notur|noite|madrug|coruja|jogos|games?\b|astronom|caf[eé] forte|ousad|ironia|rock|festa/i;
const MATINAL = /disciplin|organiz|met[oó]dic|calm|trilha|natureza|planta|jardin|corrida|paci[eê]n|manh[aã]|yoga|ioga|pontual/i;
export interface Sono { dorme: number; acorda: number; jeito: "coruja" | "matinal" | "comum" }
/** Horário de sono de cada um: matinais dormem perto das 21h, corujas passam da meia-noite. */
export function sono(id: string, p: Persona): Sono {
  const r = sorteio(`${id}:sono`), txt = [...p.tracos, ...p.gostos, p.estilo].join(" ");
  const conta = (re: RegExp) => (txt.match(new RegExp(re.source, "gi")) ?? []).length;
  const tende = Math.max(-1, Math.min(1, (conta(CORUJA) - conta(MATINAL)) * 0.5 + (p.social - 0.5) * 0.6 + (r(100) / 100 - 0.5) * 0.8));
  const arred = (h: number) => (Math.round(h * 4) / 4) % 24;
  const dorme = arred(22.75 + tende * 2), acorda = arred(7 + tende * 1.25);
  return { dorme, acorda, jeito: tende > 0.35 ? "coruja" : tende < -0.35 ? "matinal" : "comum" };
}
export function horaDeDormir(s: Sono, h: number): boolean { return s.dorme > s.acorda ? h >= s.dorme || h < s.acorda : h >= s.dorme && h < s.acorda; }
export const relogio = (h: number) => { const m = Math.round(h * 60) % 1440; return `${Math.floor(m / 60)}h${m % 60 ? String(m % 60).padStart(2, "0") : ""}`; };

interface Atividade { lugar: string; texto: string; vagas: number; quando: "dia" | "noite" | "sempre"; peso: (p: Persona) => number; gosto?: RegExp }
/** Atividade nova = uma linha aqui e os lugares dela em `mapa.js` (planta.lugares.<lugar>). */
export const ATIVIDADES: Atividade[] = [
  { lugar: "mesa", texto: "Na mesa, sem tarefa", vagas: 999, quando: "dia", peso: () => 1.5 },
  { lugar: "cafe", texto: "Pausa na taverna", vagas: 12, quando: "sempre", peso: (p) => 1 + p.social * 4, gosto: /caf[eé]|conversa|cozinh|receita|culin/i },
  { lugar: "praca", texto: "À sombra da árvore", vagas: 14, quando: "sempre", peso: (p) => 1 + p.social * 2, gosto: /praia|chuva|pessoas|fotograf/i },
  { lugar: "passeio", texto: "Caminhando por Midgard", vagas: 10, quando: "dia", peso: () => 2, gosto: /trilha|caminhad|corrida|viage|aventur|fotograf|bicicl/i },
  { lugar: "jardim", texto: "Cuidando do jardim", vagas: 6, quando: "dia", peso: () => 1, gosto: /planta|jardin|natureza|horta|flor|cer[aâ]mica|bot[aâ]n/i },
  { lugar: "jogos", texto: "Nas mesas de jogos", vagas: 6, quando: "sempre", peso: (p) => 0.6 + p.social, gosto: /xadrez|jogo|tabuleiro|quebra|estrat[eé]g|puzzle|l[oó]gic/i },
  { lugar: "alongar", texto: "Alongando no gramado", vagas: 6, quando: "dia", peso: () => 0.8, gosto: /yoga|ioga|esport|dan[cç]a|corrida|calm|medita|muscula/i },
  { lugar: "leitura", texto: "Lendo ao ar livre", vagas: 6, quando: "dia", peso: (p) => 1 + (1 - p.social) * 2, gosto: /livr|leitura|ler\b|poesia|fic[cç][aã]o|tipograf|hist[oó]ria|romance|filosof|document/i },
  { lugar: "galeria", texto: "Vendo o placar", vagas: 5, quando: "sempre", peso: () => 0.7 },
  { lugar: "quarto", texto: "Descansando no quarto", vagas: 999, quando: "dia", peso: (p) => 0.5 + (1 - p.social) * 1.5 },
  { lugar: "quarto", texto: "No quarto, encerrando o dia", vagas: 999, quando: "noite", peso: (p) => 2 + (1 - p.social) * 4 },
];

interface Escolha { vez: number; noite: boolean; atividade: Atividade }
export class TempoLivre {
  private atual = new Map<string, Escolha>();
  /**
   * O que o agente faz agora. A escolha vale uns 6 minutos e fica guardada: ninguém muda de lugar porque outro saiu.
   * Cada um troca num minuto diferente, para a vila não andar toda ao mesmo tempo.
   */
  de(id: string, p: Persona, ms: number, noite: boolean): { lugar: string; texto: string; passo?: number } {
    const desvio = sorteio(id)(1000) / 1000, vez = Math.floor(ms / 360_000 + desvio);
    let e = this.atual.get(id);
    if (!e || e.vez !== vez || e.noite !== noite) {
      const r = sorteio(`${id}:${vez}:${noite ? "n" : "d"}`), gostos = [...p.gostos, ...p.tracos].join(" ");
      const cheio = (a: Atividade) => { let n = 0; for (const [k, x] of this.atual) if (k !== id && x.vez >= vez - 1 && x.atividade.lugar === a.lugar) n++; return n >= a.vagas; };
      const op = ATIVIDADES.filter((a) => (a.quando === "sempre" || a.quando === (noite ? "noite" : "dia")) && !cheio(a)).map((a) => ({ a, n: a.peso(p) * (a.gosto?.test(gostos) ? 3.5 : 1) }));
      let x = (r(10_000) / 10_000) * op.reduce((s, o) => s + o.n, 0), a = op[op.length - 1].a;
      for (const o of op) { x -= o.n; if (x <= 0) { a = o.a; break; } }
      e = { vez, noite, atividade: a }; this.atual.set(id, e);
    }
    const { lugar, texto } = e.atividade;
    return { lugar, texto, ...(lugar === "passeio" ? { passo: Math.floor(ms / 45_000 + desvio) } : {}) };
  }
  /** Foi trabalhar ou dormir: libera a vaga. */
  largar(id: string): void { this.atual.delete(id); }
}
