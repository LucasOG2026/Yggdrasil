/**
 * Mede o que um agente fez de verdade num turno, lendo o transcript do Claude Code a partir do ponto em que o turno
 * começou. Serve para duas coisas: mostrar a atividade ao vivo e calcular a recompensa ao terminar.
 */
import fs from "node:fs";
import path from "node:path";

export interface Metricas {
  ferramentas: number; edicoes: number; comandos: number; leituras: number; web: number; delegacoes: number;
  verificacoes: number; erros: number; tokens: number; arquivos: string[]; skills: Record<string, number>;
}

export const metricasVazias = (): Metricas => ({ ferramentas: 0, edicoes: 0, comandos: 0, leituras: 0, web: 0, delegacoes: 0,
  verificacoes: 0, erros: 0, tokens: 0, arquivos: [], skills: {} });

const VERIFICA = /\b(test|tests|pytest|vitest|jest|typecheck|tsc|lint|eslint|phpunit|build|php -l)\b/i;

export class Turno {
  m = metricasVazias();
  acao = "";
  /** Último texto do agente já gravado no transcript. */
  final = "";
  inicio = Date.now();
  private resto = "";
  private pos: number;
  private vistas = new Map<string, number>();

  constructor(public transcript: string, public pedido: string, public origem: "voce" | "agente" | "mundo" | "rotina") {
    try { this.pos = fs.statSync(transcript).size; } catch { this.pos = 0; }
  }

  /** Lê só o que foi acrescentado desde a última leitura. */
  ler(): void {
    let fd: number;
    try { fd = fs.openSync(this.transcript, "r"); } catch { return; }
    try {
      const fim = fs.fstatSync(fd).size;
      if (fim <= this.pos) return;
      const buf = Buffer.alloc(Math.min(fim - this.pos, 16 * 1024 * 1024));
      const n = fs.readSync(fd, buf, 0, buf.length, this.pos);
      // Só avança até a última quebra de linha: evita cortar um caractere acentuado ao meio.
      const corte = buf.lastIndexOf(10, n - 1);
      if (corte < 0) return;
      this.pos += corte + 1;
      for (const l of buf.subarray(0, corte).toString("utf-8").split("\n")) this.linha(l);
    } catch { /* arquivo em uso: tenta na próxima */ } finally { fs.closeSync(fd); }
  }

  /** O Claude avisa que terminou antes de gravar tudo: espera o texto final aparecer no arquivo (até 3 s). */
  async lerAte(final: string): Promise<void> {
    const alvo = final.trim().slice(-60);
    for (let i = 0; i < 15; i++) { this.ler(); if (this.final.trim().endsWith(alvo)) return; await new Promise((r) => setTimeout(r, 200)); }
  }

  linha(l: string): void {
    if (!l.trim()) return;
    let j: any;
    try { j = JSON.parse(l); } catch { return; }
    const c = j?.message?.content;
    if (j.type === "user" && Array.isArray(c)) {
      for (const b of c) if (b?.type === "tool_result" && b.is_error) this.m.erros += 1;
      return;
    }
    if (j.type !== "assistant") return;
    // A mesma mensagem aparece uma vez por bloco, com o uso acumulado: conta o maior valor de cada id.
    const id = String(j.message?.id ?? j.uuid ?? "");
    const tk = Number(j.message?.usage?.output_tokens) || 0;
    const antes = this.vistas.get(id) ?? 0;
    if (tk > antes) { this.m.tokens += tk - antes; this.vistas.set(id, tk); }
    if (!Array.isArray(c)) return;
    for (const b of c) {
      if (b?.type === "tool_use") this.ferramenta(String(b.name ?? ""), b.input ?? {});
      else if (b?.type === "text" && b.text) this.final = String(b.text);
    }
  }

  private ferramenta(nome: string, e: Record<string, any>): void {
    const m = this.m;
    m.ferramentas += 1;
    const arq = path.win32.basename(String(e.file_path ?? e.path ?? e.notebook_path ?? ""));
    if (/^(Edit|Write|MultiEdit|NotebookEdit)$/.test(nome)) {
      m.edicoes += 1;
      if (arq && !m.arquivos.includes(arq) && m.arquivos.length < 40) m.arquivos.push(arq);
      this.acao = arq ? `Escrevendo ${arq}` : "Escrevendo";
    } else if (/^(Bash|PowerShell)$/.test(nome)) {
      m.comandos += 1;
      const ver = VERIFICA.test(String(e.command ?? ""));
      if (ver) m.verificacoes += 1;
      this.acao = ver ? "Rodando testes" : "Rodando um comando";
    } else if (/^(Read|Grep|Glob|LS)$/.test(nome)) {
      m.leituras += 1;
      this.acao = arq ? `Lendo ${arq}` : "Procurando nos arquivos";
    } else if (/^Web/.test(nome) || /browser|chrome|portal/i.test(nome)) {
      m.web += 1;
      this.acao = "Pesquisando na web";
    } else if (/^(Task|Agent|Workflow)$/.test(nome)) {
      m.delegacoes += 1;
      this.acao = "Delegando para um ajudante";
    } else if (nome === "Skill") {
      const s = String(e.skill ?? e.command ?? "").replace(/^\//, "").slice(0, 80);
      if (s) m.skills[s] = (m.skills[s] ?? 0) + 1;
      this.acao = s ? `Usando a skill ${s}` : "Usando uma skill";
    } else this.acao = "Trabalhando";
  }
}

export interface Nota { unidades: number; importancia: 1 | 2 | 3; complexidade: number; moedas: number; vale: boolean }

export function unidades(m: Metricas, minutos: number): number {
  return m.edicoes * 2 + m.comandos + m.leituras * 0.4 + m.web * 0.8 + m.delegacoes * 3 + Math.min(minutos, 30) * 0.3 + m.tokens / 1500;
}

/**
 * Importância: 1 consulta, 2 produziu ou delegou, 3 produziu e conferiu (testes, build). Complexidade: 1 a 5 pelo volume real.
 * Conversa rápida, sem ferramenta e com pouco texto, não é tarefa e não vale moeda.
 */
export function avaliar(m: Metricas, minutos: number, origem = "voce"): Nota {
  const u = unidades(m, minutos);
  const importancia = m.edicoes && m.verificacoes ? 3 : m.edicoes || m.delegacoes ? 2 : 1;
  const complexidade = Math.max(1, Math.min(5, 1 + Math.floor(Math.log2(1 + u / 3))));
  const vale = m.ferramentas > 0 || (origem !== "mundo" && m.tokens >= 600);
  return { unidades: u, importancia, complexidade, moedas: vale ? Math.round(4 + importancia * 4 * (0.6 + 0.4 * complexidade)) : 0, vale };
}

/** Divide `total` em inteiros proporcionais aos pesos, sem perder nem criar moeda. */
export function dividir(total: number, pesos: number[]): number[] {
  const soma = pesos.reduce((a, b) => a + b, 0) || 1;
  const exato = pesos.map((p) => (total * p) / soma);
  const out = exato.map(Math.floor);
  let falta = total - out.reduce((a, b) => a + b, 0);
  for (const i of exato.map((v, k) => [v - out[k], k] as const).sort((a, b) => b[0] - a[0]).map((x) => x[1])) {
    if (falta-- <= 0) break;
    out[i] += 1;
  }
  return out;
}
