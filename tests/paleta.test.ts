import { describe, expect, it } from "vitest";
// @ts-expect-error módulo da tela, sem tipos
import { contraste, FUNDOS, paleta } from "../src/renderer/js/paleta.js";

describe("cor do aplicativo escolhida pela pessoa", () => {
  const fundos: string[] = FUNDOS.map((f: string[]) => f[0]);
  for (let r = 0; r < 256; r += 51) for (let g = 0; g < 256; g += 51) for (let b = 0; b < 256; b += 51) fundos.push(`#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`.toUpperCase());
  it("mantém texto e botões legíveis em qualquer fundo", () => {
    const ruins: string[] = [];
    for (const f of fundos) {
      const c = paleta(f).cores;
      for (const onde of ["bg", "bg-raised", "bg-sunk", "bg-hover", "barra"]) for (const [t, min] of [["text", 4.5], ["text-dim", 4.5], ["acao", 3], ["err", 3]] as const) if (contraste(c[t], c[onde]) < min) ruins.push(`${f} ${t} em ${onde}: ${contraste(c[t], c[onde]).toFixed(2)}`);
      if (contraste(c["acao-tinta"], c.acao) < 4.5) ruins.push(`${f} botão`);
    }
    expect(ruins).toEqual([]);
  });
});
