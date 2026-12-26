/**
 * Biblioteca de skills e vínculo com cada agente.
 *
 * - Fonte: ~/.claude/skills (o que o Claude Code carrega para todos) e a pasta central, quando já organizada.
 * - Vínculo: <DATA_DIR>/agentes/<id>/.claude/skills/<nome> é um atalho (junction) para a skill. O terminal do agente abre
 *   com --add-dir nessa pasta, então o Claude Code carrega mesmo. A medalha é lida do disco: sem atalho válido, sem medalha.
 * - Organização central: plano primeiro; só move com confirmação. O caminho antigo vira atalho, para nada quebrar.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { BadRequest, Conflict, NotFound } from "../../core/errors";
import { checkId } from "../../core/ids";
import { DATA_DIR } from "../../core/paths";
import { gravarJson, lerJson } from "./arquivo";

export const CATEGORIAS: { id: string; nome: string; cor: string; simbolo: string; regra: RegExp }[] = [
  { id: "3d", nome: "3D e jogos", cor: "#7D6B91", simbolo: "cubo", regra: /three|babylon|playcanvas|pixi|aframe|webxr|3d|spline|blender|substance|shader|webgl/i },
  { id: "video", nome: "Vídeo e mídia", cor: "#B5533C", simbolo: "play", regra: /video|hyperframes|media-use|vox-|image|huashu|desenh|drawing|绘图/i },
  { id: "animacao", nome: "Animação", cor: "#C99A2E", simbolo: "onda", regra: /anima|gsap|motion|lottie|rive|scroll|spring|barba|transition/i },
  { id: "marketing", nome: "Marketing e texto", cor: "#B5838D", simbolo: "fala", regra: /marketing|copy|seo|social|content|humaniz|ad-creative|customer|analytics|writing/i },
  { id: "yggdrasil", nome: "Agentes e ambiente", cor: "#4F7CAC", simbolo: "rede", regra: /ygg|skill|agent|curador/i },
  { id: "mobile", nome: "Celular", cor: "#5C7A52", simbolo: "celular", regra: /mobile|native|swift|expo|android|ios/i },
  { id: "codigo", nome: "Código e entrega", cor: "#3E5573", simbolo: "chaves", regra: /react|vercel|composition|deploy|api|test|review|security|sonner|code/i },
  { id: "design", nome: "Design", cor: "#D97757", simbolo: "lapis", regra: /design|ui|ux|brand|taste|impeccable|style|slides|banner|frontend|web/i },
  { id: "geral", nome: "Geral", cor: "#8A8478", simbolo: "estrela", regra: /./ },
];
export const categoriaDe = (nome: string) => CATEGORIAS.find((c) => c.regra.test(nome))!.id;

export interface Skill { nome: string; descricao: string; categoria: string; versao: string; caminho: string; real: string; origem: "global" | "central" | "projeto"; mudou: number }

const NOME = /^[\p{L}\p{N}][\p{L}\p{N}._-]{0,79}$/u;

function real(p: string): string | null { try { return fs.realpathSync.native(p); } catch { return null; } }
function eAtalho(p: string): boolean { try { return fs.lstatSync(p).isSymbolicLink(); } catch { return false; } }
/** Remove só o atalho, nunca o conteúdo apontado. */
function tirarAtalho(p: string): void {
  if (!eAtalho(p)) throw new Conflict("Isso não é um atalho do Yggdrasil; nada foi removido.");
  try { fs.unlinkSync(p); } catch { fs.rmdirSync(p); }
}

function lerSkill(dir: string, origem: Skill["origem"]): Skill | null {
  let texto: string, st: fs.Stats;
  const arq = path.join(dir, "SKILL.md");
  try { texto = fs.readFileSync(arq, "utf-8"); st = fs.statSync(arq); } catch { return null; }
  const fm = /^\uFEFF?---\s*\r?\n([\s\S]*?)\r?\n---/.exec(texto)?.[1] ?? "";
  const campo = (k: string) => {
    const m = new RegExp(`^\\s*${k}:[ \\t]*(.*(?:\\r?\\n[ \\t]+.*)*)`, "m").exec(fm);
    return m ? m[1].replace(/^[|>][-+]?/, "").replace(/\s+/g, " ").trim().replace(/^["']|["']$/g, "") : "";
  };
  const nome = path.basename(dir);
  return { nome, descricao: campo("description").slice(0, 400), categoria: categoriaDe(nome), origem, caminho: dir, real: real(dir) ?? dir,
    versao: ((/^\s*version:[ \t]*["']?([\w.+-]+)/m.exec(fm)?.[1]) || crypto.createHash("sha1").update(texto).digest("hex").slice(0, 7)).slice(0, 20), mudou: st.mtimeMs };
}

function pastas(dir: string): string[] {
  try { return fs.readdirSync(dir).filter((n) => !n.startsWith(".") && !n.startsWith("_")).map((n) => path.join(dir, n)); } catch { return []; }
}

export class BibliotecaSkills {
  private cache: { em: number; itens: Skill[] } | null = null;
  private porAgente = new Map<string, { em: number; itens: Skill[] }>();
  constructor(public origem = path.join(os.homedir(), ".claude", "skills"),
              public central = path.join(os.homedir(), ".claude", "biblioteca-skills"),
              public agentesDir = path.join(DATA_DIR, "agentes")) {}

  limpar(): void { this.cache = null; this.porAgente.clear(); }

  listar(): Skill[] {
    if (this.cache && Date.now() - this.cache.em < 20_000) return this.cache.itens;
    const m = new Map<string, Skill>();
    for (const d of pastas(this.origem)) { const s = lerSkill(d, "global"); if (s) m.set(s.nome, s); }
    for (const c of pastas(this.central)) for (const d of pastas(c)) {
      const s = lerSkill(d, "central");
      if (s && !m.has(s.nome)) m.set(s.nome, { ...s, categoria: path.basename(c) });
    }
    const itens = [...m.values()].sort((a, b) => a.nome.localeCompare(b.nome));
    this.cache = { em: Date.now(), itens };
    return itens;
  }

  pastaAgente(id: string): string { return path.join(this.agentesDir, checkId(id)); }
  private pastaSkills(id: string): string { return path.join(this.pastaAgente(id), ".claude", "skills"); }

  /** Skills realmente instaladas no agente: vínculos dele + as do projeto em que ele trabalha. */
  doAgente(id: string, cwd = ""): Skill[] {
    const chave = `${id}|${cwd}`;
    const c = this.porAgente.get(chave);
    if (c && Date.now() - c.em < 5_000) return c.itens;
    const m = new Map<string, Skill>();
    for (const d of pastas(this.pastaSkills(id))) { const s = lerSkill(d, "global"); if (s) m.set(s.nome, s); }
    if (cwd) {
      const p = path.join(cwd, ".claude", "skills");
      if (real(p) !== real(this.origem)) for (const d of pastas(p)) { const s = lerSkill(d, "projeto"); if (s && !m.has(s.nome)) m.set(s.nome, s); }
    }
    const itens = [...m.values()];
    this.porAgente.set(chave, { em: Date.now(), itens });
    return itens;
  }

  temVinculo(id: string): boolean { return pastas(this.pastaSkills(id)).length > 0; }

  instalar(id: string, nome: string): void {
    if (!NOME.test(nome)) throw new BadRequest("Nome de skill inválido.");
    const s = this.listar().find((x) => x.nome === nome);
    if (!s) throw new NotFound(`A skill "${nome}" não está na biblioteca.`);
    const alvo = path.join(this.pastaSkills(id), nome);
    if (fs.existsSync(alvo)) return;
    fs.mkdirSync(path.dirname(alvo), { recursive: true });
    if (eAtalho(alvo)) tirarAtalho(alvo); // atalho quebrado
    // Aponta para o endereço público (~/.claude/skills/x): se a pasta real mudar de lugar, o vínculo continua valendo.
    fs.symlinkSync(s.caminho, alvo, "junction");
    this.porAgente.clear();
  }

  remover(id: string, nome: string): void {
    if (!NOME.test(nome)) throw new BadRequest("Nome de skill inválido.");
    const alvo = path.join(this.pastaSkills(id), nome);
    if (!eAtalho(alvo)) throw new NotFound(`"${nome}" não está instalada neste agente (skills do projeto são tiradas no próprio projeto).`);
    tirarAtalho(alvo);
    this.porAgente.clear();
  }

  /** Skills citadas pelo nome no papel. Nomes de uma palavra só (ex.: "image") exigem crase, para não confundir com texto comum. */
  citadas(texto: string): string[] {
    const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return this.listar().map((s) => s.nome).filter((n) => texto.includes(`\`${n}\``)
      || ((n.includes("-") || n === "impeccable") && new RegExp(`(^|[^\\w-])${esc(n)}(?![\\w-])`, "i").test(texto)));
  }

  // -- organização central -------------------------------------------------
  private get registro(): string { return path.join(this.central, "_catalogo.json"); }

  plano(): { central: string; itens: { nome: string; de: string; para: string; categoria: string; versao: string }[]; organizadas: number; total: number } {
    this.limpar();
    const base = (real(this.central) ?? this.central).toLowerCase() + path.sep;
    const todas = this.listar();
    const itens = todas.filter((s) => s.origem === "global" && !s.real.toLowerCase().startsWith(base))
      .map((s) => ({ nome: s.nome, de: s.real, para: path.join(this.central, s.categoria, s.nome), categoria: s.categoria, versao: s.versao }));
    return { central: this.central, itens, organizadas: todas.length - itens.length, total: todas.length };
  }

  /** Move cada skill para a pasta central e deixa um atalho no endereço antigo. Se um item falhar, ele volta ao lugar. */
  organizar(): { movidas: number; falhas: { nome: string; erro: string }[] } {
    const plano = this.plano();
    const reg = lerJson<Record<string, any>>(this.registro, {});
    const falhas: { nome: string; erro: string }[] = [];
    let movidas = 0;
    for (const it of plano.itens) {
      let moveu = false;
      try {
        if (fs.existsSync(it.para)) throw new Error("já existe uma skill com esse nome no destino");
        fs.mkdirSync(path.dirname(it.para), { recursive: true });
        fs.renameSync(it.de, it.para);
        moveu = true;
        fs.symlinkSync(it.para, it.de, "junction");
        if (!fs.existsSync(path.join(this.origem, it.nome, "SKILL.md"))) throw new Error("o atalho não abriu");
        reg[it.nome] = { categoria: it.categoria, versao: it.versao, de: it.de, para: it.para, em: new Date().toISOString() };
        gravarJson(this.registro, reg);
        movidas += 1;
      } catch (e) {
        if (moveu) { if (eAtalho(it.de)) tirarAtalho(it.de); fs.renameSync(it.para, it.de); }
        falhas.push({ nome: it.nome, erro: (e as Error).message.slice(0, 200) });
      }
    }
    this.limpar();
    return { movidas, falhas };
  }

  /** Devolve tudo ao endereço original. */
  desfazer(): { devolvidas: number; falhas: { nome: string; erro: string }[] } {
    const reg = lerJson<Record<string, any>>(this.registro, {});
    const falhas: { nome: string; erro: string }[] = [];
    let devolvidas = 0;
    for (const [nome, r] of Object.entries(reg)) {
      try {
        if (!fs.existsSync(r.para)) throw new Error("a pasta não está mais na biblioteca");
        if (eAtalho(r.de)) tirarAtalho(r.de);
        else if (fs.existsSync(r.de)) throw new Error("o endereço original já tem outra pasta");
        fs.renameSync(r.para, r.de);
        delete reg[nome];
        gravarJson(this.registro, reg);
        devolvidas += 1;
      } catch (e) { falhas.push({ nome, erro: (e as Error).message.slice(0, 200) }); }
    }
    this.limpar();
    return { devolvidas, falhas };
  }
}
