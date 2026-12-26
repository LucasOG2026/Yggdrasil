/**
 * Personalidade. Começa com uma base estável (sorteio fixo pelo id do agente) e depois é escrita pela IA a partir do
 * papel e das skills reais. A pessoa pode editar; o que ela editar não é mais trocado pela IA.
 */
import crypto from "node:crypto";
import type { Pensar } from "./ia";
import { extrairJson } from "./ia";

export interface Persona {
  tracos: string[]; estilo: string; gostos: string[]; evita: string; moda: string; decoracao: string;
  social: number; cores: [string, string];
  corpo: { pele: string; cabelo: string; corCabelo: string; altura: number };
  voz: { base: string; mistura: string; peso: number; ritmo: number };
  origem: "base" | "ia" | "editada";
}
export interface Ficha { id: string; nome: string; papel: string; depto: string; skills: string[]; resumo: string }

export const PELES = ["#F3D3BD", "#E8B998", "#D49A73", "#B97A52", "#8D5A3B", "#5F3B28"];
export const CABELOS = ["curto", "medio", "longo", "coque", "cacheado", "raspado", "topete"];
export const TINTAS = ["#2A211C", "#4A2F20", "#7A4A28", "#B9824A", "#D9B27C", "#8C3B2A", "#6F6A68", "#3B3F5C"];
const PARES: [string, string][] = [["#C15F3C", "#2F3A4A"], ["#6A8E7F", "#3B3A36"], ["#4F7CAC", "#2B2D3A"], ["#B5838D", "#4A3B45"],
  ["#C99A2E", "#3A3A3C"], ["#7D6B91", "#2E2A38"], ["#8FA3AD", "#34404A"], ["#A8763E", "#3E2F25"], ["#5C7A52", "#2F3B2E"], ["#B5533C", "#3B4A5C"]];
const TRACOS = ["curiosidade", "calma", "franqueza", "bom humor", "perfeccionismo", "ousadia", "paciência", "ironia leve", "entusiasmo", "reserva", "gentileza", "pragmatismo"];
const GOSTOS = ["xadrez", "café forte", "plantas", "música instrumental", "ficção científica", "trilhas", "cozinhar", "astronomia", "tipografia", "jogos antigos", "poesia", "quebra-cabeças", "cerâmica", "chuva"];
export const VOZES = ["pf_dora", "pm_alex", "pm_santa"];
const TIMBRES = ["af_heart", "af_bella", "af_nicole", "bf_emma", "am_michael", "am_fenrir", "bm_george", "am_puck"];

export function sorteio(semente: string): (n: number) => number {
  let h = crypto.createHash("sha256").update(semente).digest();
  let p = 0;
  return (n) => {
    if (p + 4 > h.length) { h = crypto.createHash("sha256").update(h).digest(); p = 0; }
    const v = h.readUInt32LE(p); p += 4;
    return v % n;
  };
}
function varios(r: (n: number) => number, lista: string[], q: number): string[] {
  const l = [...lista];
  return Array.from({ length: q }, () => l.splice(r(l.length), 1)[0]);
}

export function personaBase(id: string): Persona {
  const r = sorteio(id);
  return {
    tracos: varios(r, TRACOS, 3), estilo: "Direto e cordial", gostos: varios(r, GOSTOS, 3), evita: "enrolação",
    moda: "simples", decoracao: "confortável", social: 0.25 + r(60) / 100, cores: PARES[r(PARES.length)],
    corpo: { pele: PELES[r(PELES.length)], cabelo: CABELOS[r(CABELOS.length)], corCabelo: TINTAS[r(TINTAS.length)], altura: 0.93 + r(15) / 100 },
    voz: { base: VOZES[r(3)], mistura: TIMBRES[r(TIMBRES.length)], peso: 0.1 + r(30) / 100, ritmo: 0.94 + r(16) / 100 },
    origem: "base",
  };
}

const txt = (v: unknown, max: number, padrao: string) => (typeof v === "string" && v.trim() ? v.trim().replace(/\s+/g, " ").replace(/\s*—\s*/g, ", ").slice(0, max) : padrao);
const lista = (v: unknown, padrao: string[]) => {
  const l = Array.isArray(v) ? v.filter((x) => typeof x === "string" && x.trim()).map((x) => x.trim().slice(0, 60)).slice(0, 4) : [];
  return l.length ? l : padrao;
};
const cor = (v: unknown, p: string) => (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) ? v : p);

/** Junta campos vindos da IA ou da tela sobre a persona atual, aceitando só valores válidos. */
export function mesclar(p: Persona, d: any, origem: Persona["origem"]): Persona {
  const s = Number(d?.social);
  return { ...p, tracos: lista(d?.tracos, p.tracos), estilo: txt(d?.estilo, 200, p.estilo), gostos: lista(d?.gostos, p.gostos),
    evita: txt(d?.evita, 100, p.evita), moda: txt(d?.moda, 120, p.moda), decoracao: txt(d?.decoracao, 120, p.decoracao),
    social: d?.social != null && Number.isFinite(s) ? Math.max(0, Math.min(1, s)) : p.social,
    cores: Array.isArray(d?.cores) ? [cor(d.cores[0], p.cores[0]), cor(d.cores[1], p.cores[1])] : p.cores, origem };
}

export async function escreverPersonas(pensar: Pensar, fichas: Ficha[]): Promise<Map<string, any>> {
  const sistema = "Você cria personalidades para funcionários digitais de um escritório virtual. Cada um precisa ser claramente diferente dos outros, coerente com o nome, a função e as skills. "
    + "Escreva em português do Brasil, com linguagem neutra de gênero, sem travessões. Responda somente com JSON.";
  const pedido = `Funcionários:\n${JSON.stringify(fichas.map((f, n) => ({ n, nome: f.nome, funcao: f.papel, departamento: f.depto, skills: f.skills.slice(0, 12), resumo: f.resumo.slice(0, 240) })))}\n\n`
    + `Devolva uma lista JSON com um objeto por funcionário: {"n":número,"tracos":[3 palavras ou expressões curtas],"estilo":"como fala, até 20 palavras","gostos":[3 interesses pessoais concretos],`
    + `"evita":"algo de que não gosta","moda":"preferência de roupa, até 10 palavras","decoracao":"preferência para o quarto, até 10 palavras","social":0 a 1,"cores":["#rrggbb principal","#rrggbb escura"]}`;
  const r = extrairJson(await pensar(sistema, pedido));
  const out = new Map<string, any>();
  for (const x of Array.isArray(r) ? r : []) if (fichas[x?.n]) out.set(fichas[x.n].id, x);
  return out;
}

export const resumoPersona = (p: Persona) => `Personalidade: ${p.tracos.join(", ")}. Jeito de falar: ${p.estilo}. Gosta de ${p.gostos.join(", ")}. Evita ${p.evita}.`;
