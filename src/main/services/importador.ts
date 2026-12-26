/**
 * Importa projetos, papéis, rotinas e o mundo de outra pasta de dados no mesmo formato (outra instalação ou outro aplicativo compatível).
 * A origem é só lida. Ids são mantidos, para o histórico de cada agente no mundo continuar ligado a ele.
 *
 * Não vêm junto: contas (guardam login), backups e o comando de retomar conversa, porque a mesma sessão aberta nos
 * dois aplicativos ao mesmo tempo corromperia o histórico dela. Rotinas chegam pausadas para não disparar em dobro.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { ItemStore } from "./items";
import type { Doc, WorkspaceStore } from "./workspaces";
import { MUNDO_ARQUIVOS } from "./data";

export interface Origem { instalado: boolean; pasta: string; itens: { id: string; nome: string; cor: string | null; pasta: string; terminais: number; notas: number; importado: boolean }[]; papeis: number; rotinas: number }
interface Alvo { workspaces: WorkspaceStore; items: ItemStore; mundo: { restaurar(a: Map<string, string>, substituir: boolean): boolean } }

const VERBOS = "ask|list|check|note|recruit|dismiss|connect|floor|portal|role|preset|band|partitura|routine|arrange|notify|debug|especialista|reuniao|workspace";
/** Nome do comando que os textos da origem ensinam (`nome ask "Fulano"`), ou null. */
export const comandoDe = (t: string): string | null => { const v = new Map<string, number>(); for (const m of t.matchAll(/\b([a-z][a-z0-9-]{1,20}) ask \\*"/g)) v.set(m[1], (v.get(m[1]) || 0) + 1); return [...v].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null; };
/** Textos que ensinam o comando da origem passam a citar `ygg`. */
export const traduzirCli = (t: string, comando = comandoDe(t)): string => (comando ? t.replace(new RegExp(`\\b${comando}(?=\\s+(?:${VERBOS})\\b)`, "g"), "ygg") : t);

const ler = (p: string): any => { try { return JSON.parse(fs.readFileSync(p, "utf-8").replace(/^\uFEFF/, "")); } catch { return null; } };

const doFormato = (d: any): boolean => typeof d?.doc?.id === "string" && Array.isArray(d.doc.nodes);
/** Primeira pasta de dados compatível deste usuário, sem contar a do próprio Yggdrasil. */
function procurar(): string {
  const base = process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local"); let nomes: string[] = []; try { nomes = fs.readdirSync(base); } catch { /* sem a pasta padrão */ }
  for (const n of nomes) { const raiz = path.join(base, n), dir = path.join(raiz, "workspaces"); if (n.toLowerCase().startsWith("yggdrasil")) continue; try { if (fs.readdirSync(dir).some((f) => f.endsWith(".json") && doFormato(ler(path.join(dir, f))))) return raiz; } catch { /* não tem projetos */ } }
  return "";
}

export class Importador {
  private achada = "";
  constructor(private alvo: Alvo, private fixa = process.env.YGG_IMPORTAR_DE || "") {}
  /** Pasta de origem: a informada ou a primeira compatível que houver. */
  get raiz(): string { return this.fixa || (this.achada ||= procurar()); }

  private docs(): { doc: Doc; position: number }[] {
    if (!this.raiz) return []; const dir = path.join(this.raiz, "workspaces");
    let nomes: string[]; try { nomes = fs.readdirSync(dir).filter((n) => n.endsWith(".json")); } catch { return []; }
    return nomes.map((n) => ler(path.join(dir, n))).filter((d) => typeof d?.doc?.id === "string").sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
  }
  private itens(tipo: string): any[] { const d = ler(path.join(this.raiz, "items", `${tipo}.json`)); return d && typeof d === "object" ? Object.values(d) : []; }

  disponivel(): Origem {
    const docs = this.docs();
    return {
      instalado: docs.length > 0, pasta: this.raiz, papeis: this.itens("role").length, rotinas: this.itens("routine").length,
      itens: docs.map(({ doc }) => ({
        id: doc.id, nome: String(doc.name || "Sem nome"), cor: doc.color ?? null, pasta: String(doc.workingDirectory || ""),
        terminais: (doc.nodes || []).filter((n: Doc) => n?.type === "terminal").length, notas: (doc.nodes || []).filter((n: Doc) => n?.type === "note").length,
        importado: this.alvo.workspaces.docs.has(doc.id),
      })),
    };
  }

  importar(ids: string[]): { criados: string[]; papeis: number; rotinas: number; mundo: boolean } {
    const quer = new Set(ids), criados: string[] = [], { workspaces, items, mundo } = this.alvo;
    for (const { doc } of this.docs()) {
      if (!quer.has(doc.id) || workspaces.docs.has(doc.id)) continue;
      const d = structuredClone(doc); d.source = "importado";
      for (const n of d.nodes || []) { delete n.resumeCommand; delete n.account; }
      criados.push(workspaces.create("", "", null, "folder", d).doc.id);
    }
    const temos = (t: string) => new Set(items.list(t).map((i) => i.id)), serve = (i: any) => !i.workspaceId || workspaces.docs.has(i.workspaceId);
    let papeis = 0, rotinas = 0; const comando = comandoDe(JSON.stringify([this.itens("role"), this.itens("prompt"), this.itens("routine")])) ?? undefined;
    if (criados.length) {
      for (const tipo of ["role", "prompt", "partitura"] as const) {
        const ja = temos(tipo);
        for (const i of this.itens(tipo)) if (i?.id && !ja.has(i.id) && serve(i)) { items.put(tipo, JSON.parse(traduzirCli(JSON.stringify(i), comando))); if (tipo === "role") papeis++; }
      }
      const ja = temos("routine");
      for (const i of this.itens("routine")) if (i?.id && !ja.has(i.id) && serve(i)) { items.put("routine", { ...JSON.parse(traduzirCli(JSON.stringify(i), comando)), enabled: false, nextFireAt: null }); rotinas++; }
    }
    const arquivos = new Map<string, string>();
    if (criados.length) for (const n of MUNDO_ARQUIVOS) try { arquivos.set(n, fs.readFileSync(path.join(this.raiz, "mundo", n), "utf-8")); } catch { /* origem sem mundo */ }
    return { criados, papeis, rotinas, mundo: mundo.restaurar(arquivos, false) };
  }
}
