/** Loja: todo item do catálogo tem forma 3D, cabe no quarto e pode ser usado. */
import "./helpers";
import { describe, expect, it } from "vitest";
import { LOJA } from "../src/main/services/mundo/catalogo";
import { noLugar } from "../src/main/services/mundo/voce";
// @ts-ignore módulo da tela, em JavaScript
import { Malha } from "../src/renderer/js/mundo/malha.js";
// @ts-ignore
import { MOVEIS } from "../src/renderer/js/mundo/moveis.js";
// @ts-ignore
import { Personagem } from "../src/renderer/js/mundo/personagem.js";
// @ts-ignore
import { lendaDe } from "../src/renderer/js/mundo/lendas.js";

const quarto = LOJA.filter((i) => i.tipo === "quarto"), roupa = LOJA.filter((i) => i.tipo === "roupa"), itens = new Map(LOJA.map((i) => [i.id, i]));
const pessoa = (nome: string, r: Record<string, string> = {}) => new (Personagem as any)({ id: "a1", nome, numero: 1, skills: [], roupa: r, persona: { cores: ["#112233", "#445566"], corpo: { pele: "#778899", cabelo: "curto", corCabelo: "#221100", altura: 1 } } }, itens, []);
const forma = (p: any) => { const n: number[] = []; p.raiz.traverse((o: any) => { if (o.geometry) { let s = 0; const a = o.geometry.attributes.position.array, c = o.geometry.attributes.color?.array ?? []; for (let i = 0; i < a.length; i++) s += a[i] * ((i % 97) + 1) + (c[i] ?? 0) * ((i % 89) + 1); n.push(a.length, Math.round(s * 100)); } }); return n.join(); };

describe("loja", () => {
  it("tem ids e nomes únicos, preço inteiro e cores válidas", () => {
    expect(new Set(LOJA.map((i) => i.id)).size).toBe(LOJA.length); expect(new Set(LOJA.map((i) => i.nome)).size).toBe(LOJA.length);
    for (const i of LOJA) { expect(Number.isInteger(i.preco) && i.preco > 0, i.id).toBe(true); for (const c of [i.cor, i.cor2 ?? i.cor]) expect(c, i.id).toMatch(/^#[0-9A-F]{6}$/i); }
  });
  it("todo móvel tem forma, não afunda no piso e cabe no lugar", () => {
    for (const i of quarto) {
      const fn = (MOVEIS as any)[i.modelo === "mesa" ? "mesa-quarto" : i.modelo]; expect(fn, i.modelo).toBeTypeOf("function");
      const [a, b, c] = [new Malha(), new Malha(), new Malha()] as any[]; fn(a, { ...i, n: 1, x: 1 }, b, c); const p = [...a.pos, ...b.pos, ...c.pos] as number[]; expect(p.length, i.id).toBeGreaterThan(0); expect(p.every(Number.isFinite), i.id).toBe(true);
      const eixo = (k: number) => p.filter((_, j) => j % 3 === k), x = eixo(0), y = eixo(1), z = eixo(2);
      expect(Math.min(...y), i.id).toBeGreaterThan(-0.12); expect(Math.max(...y), i.id).toBeLessThan(2.4); expect(Math.max(...x) - Math.min(...x), i.id).toBeLessThan(3.4); expect(Math.max(...z) - Math.min(...z), i.id).toBeLessThan(2.4); expect(noLugar(i).item).toBe(i.id);
    }
  });
  it("toda roupa muda a aparência de quem veste", () => { const nu = forma(pessoa("Ana")); for (const i of roupa) expect(forma(pessoa("Ana", { [i.espaco]: i.id })), i.id).not.toBe(nu); });
  const poses = (p: any, n: string) => { for (const l of [{ x: 0, z: 0, r: 0 }, { x: 0, z: 0, r: 0, sentado: true }, { x: 0, z: 0, r: 0, deitado: true }]) { p.colocar(l); for (let k = 0; k < 60; k++) p.passo(0.05); expect(Number.isFinite(p.corpo.position.y) && p.topo() > 1, n).toBe(true); } };
  it("o povo de blocos tem seis figuras próprias e passa por todas as poses", () => {
    const vistos = new Set<string>();
    for (const n of ["Telha", "Farol", "Musgo", "Malote", "Escafandro", "Cometa"]) { expect(lendaDe({ id: "a1", nome: n })?.blocos, n).toBe(true); const p = pessoa(n, { acessorio: "cachecol-xadrez" }); vistos.add(forma(p)); poses(p, n); }
    expect(vistos.size).toBe(6);
  });
  it("cada figura nórdica é única, tem medidas válidas e passa por todas as poses", () => {
    const nomes = ["Odin", "Heimdall", "Thor", "Frigg", "Mimir", "Freyr", "Tyr", "Freya", "Loki", "Baldur", "Skadi", "Njord", "Bragi", "Iduna", "Sif", "Hel", "Saga", "Vidar", "Urd", "Hugin", "Munin"], vistos = new Set<string>();
    for (const n of nomes) {
      expect(lendaDe({ id: "a1", nome: n }), n).toBeTruthy(); const p = pessoa(n); vistos.add(forma(p)); poses(p, n);
      p.raiz.traverse((o: any) => { if (o.geometry) expect(o.geometry.attributes.position.array.every(Number.isFinite), n).toBe(true); });
    }
    expect(vistos.size).toBe(nomes.length);
  });
  it("aceita outras grafias e não traz personagens de marca", () => {
    for (const [a, b] of [["Idunn", "Iduna"], ["Idun", "Iduna"], ["Freyja", "Freya"], ["Njörd", "Njord"]]) expect(lendaDe({ id: "a1", nome: a }), a).toBe(lendaDe({ id: "a1", nome: b }));
    for (const n of ["Ana", "Carlos", "Revisor", "Vigia", "Atlas", "Orador", "Sentinela"]) expect(lendaDe({ id: "a1", nome: n }), n).toBeNull();
  });
});
