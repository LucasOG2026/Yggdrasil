/** Planta de Midgard: a ilha envolve tudo, os reinos ficam no mar e todo lugar usado pelos agentes é alcançável a pé. */
import { describe, expect, it } from "vitest";
import { COMUNS, DEPARTAMENTOS } from "../src/main/services/mundo/departamentos";
import { ATIVIDADES } from "../src/main/services/mundo/rotina";
// @ts-expect-error módulo da tela, em JS puro
import { bloqueio, caminho, planejar, raioCosta } from "../src/renderer/js/mundo/mapa.js";

const mundo = (n: number, projetos: number) => ({ departamentos: DEPARTAMENTOS, comuns: COMUNS, salas: 4,
  agentes: Array.from({ length: n }, (_, i) => ({ id: `a${i}`, nome: `A${i}`, numero: i + 1, depto: DEPARTAMENTOS[i % DEPARTAMENTOS.length].id, espaco: { id: `p${i % projetos}`, nome: `Projeto ${i % projetos}` } })) });

describe.each([[1, 1], [56, 10], [130, 16]])("%i agentes em %i projetos", (n, projetos) => {
  const p = planejar(mundo(n, projetos)), partida = { x: 0, z: 9.5 };
  it("ninguém fica preso: mesas, quartos, salas e lazer têm caminho desde a praça", () => {
    const L = p.lugares, todos: [string, { x: number; z: number }][] = [];
    for (const [d, l] of Object.entries<any[]>(L.mesas)) l.forEach((x, i) => todos.push([`mesa ${d} ${i}`, x]));
    for (const [id, q] of Object.entries<any>(L.quartos)) todos.push([`quarto ${id}`, q.pe]);
    L.reuniao.forEach((s: any[], i: number) => todos.push([`reunião ${i}`, s[0]]));
    for (const a of ATIVIDADES) if (!["mesa", "quarto"].includes(a.lugar)) { expect(L[a.lugar]?.length, a.lugar).toBeGreaterThan(0); L[a.lugar].forEach((x: any, i: number) => todos.push([`${a.lugar} ${i}`, x])); }
    expect(todos.filter(([, x]) => !caminho(p.grade, partida, x)).map(([k]) => k)).toEqual([]);
  });
  it("salões não se sobrepõem e ficam em terra firme", () => {
    for (const [i, a] of p.predios.entries()) {
      for (const b of p.predios.slice(i + 1)) expect(a.x0 < b.x1 && b.x0 < a.x1 && a.z0 < b.z1 && b.z0 < a.z1, `${a.id} x ${b.id}`).toBe(false);
      for (const [x, z] of [[a.x0, a.z0], [a.x1, a.z0], [a.x0, a.z1], [a.x1, a.z1]]) expect(Math.hypot(x, z)).toBeLessThan(raioCosta(p.costa, x, z) - 7);
    }
  });
  it("cada projeto é um reino no mar, e não se anda sobre a água", () => {
    expect(p.reinos).toHaveLength(Math.min(n, projetos)); expect(p.reinos.reduce((s: number, r: any) => s + r.agentes.length, 0)).toBe(n);
    for (const r of p.reinos) expect(Math.hypot(r.x, r.z)).toBeGreaterThan(raioCosta(p.costa, r.x, r.z) + 10);
    const c = raioCosta(p.costa, 1, 0); expect(bloqueio(p.grade, c - 1, 0)).toBeGreaterThan(0); expect(bloqueio(p.grade, 0, 0)).toBeGreaterThan(0);
  });
});
