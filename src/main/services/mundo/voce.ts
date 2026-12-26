/**
 * A pessoa que usa o Yggdrasil dentro do mundo: aparência, roupas e o próprio quarto.
 * Aqui só ficam as regras (o que é válido e o que vem de fábrica); saldo e gravação são do Mundo.
 * O quarto usa coordenadas próprias, em metros: x para os lados, z positivo para a parede do fundo e negativo para a porta.
 */
import { BadRequest } from "../../core/errors";
import { itemPorId, type ItemLoja } from "./catalogo";
import { CABELOS } from "./persona";

export interface Aparencia { pele: string; cabelo: string; corCabelo: string; altura: number; cores: [string, string] }
export interface Movel { item: string; x: number; z: number; r: number }
export interface Voce {
  aparencia: Aparencia; roupa: Record<string, string>; moveis: Movel[]; parede: string; piso: string;
  inventario: { item: string; em: string; preco: number }[];
}

/** Parte de cada prêmio que a pessoa também recebe. Não sai do bolso dos agentes. */
export const PARTE = 0.2;
export const suaParte = (premio: number) => (premio > 0 ? Math.max(1, Math.round(premio * PARTE)) : 0);

const b = (id: string, nome: string, espaco: string, modelo: string, cor: string, cor2?: string): ItemLoja =>
  ({ id: `basico-${id}`, nome, tipo: "quarto", espaco, modelo, cor, preco: 0, estilo: "de fábrica", ...(cor2 ? { cor2 } : {}) });
export const BASICOS: ItemLoja[] = [
  b("cama", "Cama simples", "cama", "cama", "#DDA58F", "#C9A57A"), b("mesa", "Mesa simples", "mesa", "mesa", "#D9B68C"),
  b("cadeira", "Cadeira de madeira", "cadeira", "cadeira", "#B07B4C"), b("luz", "Luminária simples", "luz", "luminaria", "#F2C879"),
];
const basico = new Map(BASICOS.map((i) => [i.id, i]));
const item = (id: string) => itemPorId.get(id) ?? basico.get(id);

const LADO = 2.15, FUNDO = 2.2; // até onde o centro de um móvel pode ir
const LUGAR: Record<string, [number, number, number]> = {
  cama: [-1.45, 1.05, Math.PI], mesa: [1.35, 1.75, Math.PI], cadeira: [1.35, 0.95, Math.PI], luz: [-0.35, 1.9, 0], quadro: [0.1, FUNDO, Math.PI],
  tapete: [0.35, -0.2, 0], planta: [-1.9, -1.8, 0], estante: [-1.98, -0.75, Math.PI / 2], pessoal: [1.8, 0, -Math.PI / 2],
};
export function noLugar(it: ItemLoja): Movel {
  const [x, z, r] = LUGAR[it.espaco] ?? [0, 0, 0];
  return { item: it.id, x, z, r: it.modelo === "poltrona" ? 0 : r }; // a poltrona olha para o lado contrário das cadeiras
}

export const vocePadrao = (): Voce => ({
  aparencia: { pele: "#E8B998", cabelo: "longo", corCabelo: "#4A2F20", altura: 1, cores: ["#D97757", "#2F3A4A"] },
  roupa: {}, moveis: BASICOS.map(noLugar), parede: "#E6A68F", piso: "#F1DACB", inventario: [],
});

const cor = (v: unknown): string => { if (typeof v !== "string" || !/^#[0-9a-f]{6}$/i.test(v)) throw new BadRequest("Cor inválida."); return v; };
const tem = (v: Voce, id: string) => basico.has(id) || v.inventario.some((c) => c.item === id);

/** Aplica o que veio da tela. Só vale o que a pessoa já tem; qualquer campo inválido recusa a mudança inteira. */
export function editarVoce(v: Voce, d: any): Voce {
  const n: Voce = { ...v };
  if (d?.aparencia) {
    const a = d.aparencia, at = v.aparencia, altura = a.altura === undefined ? at.altura : Number(a.altura);
    if (a.cabelo !== undefined && !CABELOS.includes(a.cabelo)) throw new BadRequest("Cabelo inválido.");
    if (!Number.isFinite(altura)) throw new BadRequest("Altura inválida.");
    if (a.cores !== undefined && (!Array.isArray(a.cores) || a.cores.length !== 2)) throw new BadRequest("Cor inválida.");
    n.aparencia = { pele: a.pele === undefined ? at.pele : cor(a.pele), cabelo: a.cabelo ?? at.cabelo, corCabelo: a.corCabelo === undefined ? at.corCabelo : cor(a.corCabelo),
      altura: Math.max(0.85, Math.min(1.15, altura)), cores: a.cores ? [cor(a.cores[0]), cor(a.cores[1])] : at.cores };
  }
  if (d?.roupa !== undefined) {
    if (!d.roupa || typeof d.roupa !== "object" || Array.isArray(d.roupa)) throw new BadRequest("Roupa inválida.");
    n.roupa = {};
    for (const [e, id] of Object.entries(d.roupa)) {
      const it = item(String(id));
      if (!it || it.tipo !== "roupa" || it.espaco !== e || !tem(v, it.id)) throw new BadRequest("Você ainda não tem essa roupa.");
      n.roupa[e] = it.id;
    }
  }
  if (d?.moveis !== undefined) {
    if (!Array.isArray(d.moveis)) throw new BadRequest("Móveis inválidos.");
    const vistos = new Set<string>();
    n.moveis = d.moveis.map((m: any) => {
      const it = item(String(m?.item)), [x, z, r] = [m?.x, m?.z, m?.r];
      if (!it || it.tipo !== "quarto" || !tem(v, it.id)) throw new BadRequest("Você ainda não tem esse móvel.");
      if (vistos.has(it.id)) throw new BadRequest("Esse móvel já está no quarto.");
      if (![x, z, r].every((q) => typeof q === "number" && Number.isFinite(q))) throw new BadRequest("Posição inválida.");
      vistos.add(it.id);
      return { item: it.id, x: Math.max(-LADO, Math.min(LADO, x)), z: Math.max(-FUNDO, Math.min(FUNDO, z)), r: r % (Math.PI * 2) };
    });
  }
  if (d?.parede !== undefined) n.parede = cor(d.parede);
  if (d?.piso !== undefined) n.piso = cor(d.piso);
  return n;
}

/** O que acabou de comprar já entra em uso: veste a roupa, ou põe o móvel no lugar do que fazia o mesmo papel. */
export function usar(v: Voce, it: ItemLoja): void {
  if (it.tipo === "roupa") { v.roupa = { ...v.roupa, [it.espaco]: it.id }; return; }
  v.moveis = [...v.moveis.filter((m) => item(m.item)?.espaco !== it.espaco), noLugar(it)];
}
