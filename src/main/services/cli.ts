/**
 * Interpretador da CLI `ygg` usada pelos agentes dentro dos terminais do Yggdrasil.
 *
 * O cliente (resources/cli/ygg.js) só envia argv; a lógica e as permissões ficam aqui, no servidor.
 * Um agente só controla o que está ligado a ele no canvas (cordas, bandas, cadeias de notas); o gestor alcança o
 * workspace inteiro. Conversar (ask, reuniao) é livre no projeto e, com motivo, entre projetos: AgentHub.resolverColega.
 */
import fs from "node:fs";
import { BadRequest, Conflict, NotFound } from "../core/errors";
import { deepCopy, newId } from "../core/ids";
import type { Doc, Node } from "./workspaces";
import { enderecoPortal } from "./portal";
import { AgentHub, buildRoutine, clip, screenText, splitlines, stripQuotes, type RoutineScheduler } from "./agents";
import { floorBy, floorsOf } from "./code";
import type { Item } from "./items";

export const HELP = String.raw`ygg — CLI do Yggdrasil

  list                                   agentes, notas e bandas conectados
  ask "Nome" "prompt" [--timeout S]      envia um prompt e espera a resposta
  ask "Nome@Projeto" "prompt" --porque "especialidade que falta aqui"   agente de outro projeto (--a-pedido se o usuário mandou)
  especialista "assunto"                 quem entende mais do assunto, no seu projeto e fora dele
  ask --batch '{"A":"...","B":"..."}'    vários agentes em paralelo (JSON com {name, output})
  ask "Nome" --raw "texto\n"             teclas cruas (\n Enter, \t Tab, \e ESC, \xNN byte)
  check "Nome"                           tela atual do agente
  reuniao "Assunto" "A" "B" [...]         reunião de 2 a 6 agentes; a ata volta como mensagem
  notify "mensagem"                      notificação para o usuário
  note create ["conteúdo"] [--name N] [--color C] | read "Nota" [linha] [qtd] | write "Nota" "conteúdo"
       edit "Nota" "antigo" "novo" | delete "Nota"
  recruit "Codinome" [--preset P] [--role R] [--dir D] [--command C] [--color C] [--replace "Nome"]
  dismiss "Nome"  |  connect "A" "B"  |  arrange ["Nome"] [--name N] [--color C]
  role list | show "R" | create "R" "prompt" [--scope current|global] | write "R" "prompt"
       edit "R" "antigo" "novo" [--scope current|global] | assign "Agente" "R" | assign "Agente" --none
  preset list
  band create "Banda" ["Agente" ...] [--without-me] | add "Banda" "Agente" | remove "Banda" "Agente" | dissolve "Banda"
  partitura list | insert "Nome" | create "Nome" ["Agente" ...] | delete "Nome"
  routine list | show "R" | create "R" --command "..." (--every 30m | --daily 09:00 | --weekly mon,fri@09:00 | --once "AAAA-MM-DD HH:MM")
       [--terminal "Nome" | --reminder] [--count N] [--until AAAA-MM-DD] [--pre-run "script"] [--no-skip-if-busy] [--no-notify] [--disabled]
       edit "R" [...] | enable "R" | disable "R" | run "R" | delete "R"      (só o gestor)
  portal list | open "Nome" URL | navigate "Portal" URL | snapshot "Portal" | text "Portal"
         click "Portal" eN | fill "Portal" eN "texto" | type "Portal" "texto" | press "Portal" Enter|Tab|ctrl+a…
         screenshot "Portal" [full] | back|forward|reload "Portal" | wait "Portal" MS
  note stack "Nota" ["Fichário"] | note unstack "Nota"        (note create aceita --stack "Fichário")
  floor list | status ["Texto"] [--state working|blocked|review|done] [--progress 2/5] [--floor F] [--clear]
        create "Nome" [--branch B] [--existing-branch] [--copy] [--no-git] [--from PASTA] [--dir PASTA] [--pull-request N] [--copy-ground] [--partitura P]
        land "Nome" [--into BRANCH] [--delete-branch] [--keep-floor] | delete "Nome" [--keep-branch] [--keep-folder] [--force]
        set-dir "Nome" PASTA                                    (create/land/delete/set-dir: só o gestor, no térreo)
  workspace list | create "Nome" --dir PASTA [--from "Origem"] | rename "Atual" "Novo"     (só o gestor)
  debug
`;

export const VALUE_FLAGS = new Set(["--name", "--color", "--icon", "--stack", "--preset", "--role", "--dir", "--command", "--replace",
  "--scope", "--batch", "--raw", "--timeout", "--porque", "--floor", "--workspace", "--band", "--account",
  "--every", "--daily", "--weekly", "--once", "--terminal", "--count", "--until", "--pre-run", "--id",
  "--into", "--from", "--branch", "--pull-request", "--partitura", "--state", "--progress", "--group", "--folder"]);

/** Erro de uso da CLI (HTTP 400). */
export class CliError extends BadRequest {}

export type Opts = Record<string, string | true>;
export interface CliResult { output?: string; asks?: { id: string | null; name: string; error?: string }[]; batch?: boolean; timeout?: number | null }

export function split(args: string[]): [string[], Opts] {
  const pos: string[] = [];
  const opts: Opts = {};
  let i = 0;
  while (i < args.length) {
    const a = args[i];
    if (a.startsWith("--")) {
      if (VALUE_FLAGS.has(a)) {
        if (i + 1 >= args.length) throw new CliError(`${a} precisa de um valor.`);
        opts[a] = args[i + 1];
        i += 2;
        continue;
      }
      opts[a] = true;
    } else {
      pos.push(a);
    }
    i += 1;
  }
  return [pos, opts];
}

function need(pos: string[], n: number, usage: string): void {
  if (pos.length < n) throw new CliError(`Uso: ygg ${usage}`);
}

/** Valor de opção como texto ("" quando ausente), para os `o.get("--x")`. */
function str(o: Opts, k: string): string {
  const v = o[k];
  return typeof v === "string" ? v : v === true ? "True" : "";
}

function pyInt(s: string): number {
  if (!/^\s*[+-]?\d+\s*$/.test(s)) throw new BadRequest(`invalid literal for int() with base 10: '${s}'`);
  return parseInt(s, 10);
}

function pyFloat(s: string): number {
  const f = Number(s.trim());
  if (!s.trim() || Number.isNaN(f)) throw new BadRequest(`could not convert string to float: '${s}'`);
  return f;
}

/** lista[a:b]. */
function pySlice<T>(arr: T[], a: number, b: number): T[] {
  const n = arr.length;
  const norm = (i: number) => (i < 0 ? Math.max(0, n + i) : Math.min(i, n));
  return arr.slice(norm(a), norm(b));
}

/** str.count (sem sobreposição; vazio conta len+1). */
function countOf(text: string, sub: string): number {
  if (!sub) return Array.from(text).length + 1;
  let n = 0;
  let i = 0;
  while ((i = text.indexOf(sub, i)) >= 0) { n += 1; i += sub.length; }
  return n;
}

/** str.replace(old, new, 1) sem os padrões especiais ($&) do replace do JS. */
function replaceOnce(text: string, old: string, neu: string): string {
  const i = text.indexOf(old);
  return i < 0 ? text : text.slice(0, i) + neu + text.slice(i + old.length);
}

function pyRepr(v: unknown): string {
  if (v == null) return "None";
  if (Array.isArray(v)) return `[${v.map(pyRepr).join(", ")}]`;
  if (typeof v === "string") return `'${v}'`;
  if (v === true) return "True";
  if (v === false) return "False";
  return String(v);
}

type Handler = (doc: Doc, me: Node, rest: string[]) => CliResult | Promise<CliResult>;

export class Cli {
  constructor(public hub: AgentHub, public routines: RoutineScheduler | null) {}

  /** Devolve {"output": str} ou {"asks": [...]} para a CLI acompanhar. */
  async run(doc: Doc, me: Node, argv: string[]): Promise<CliResult> {
    if (!argv.length || ["help", "--help", "-h"].includes(argv[0])) return { output: HELP };
    const [cmd, ...rest] = argv;
    const table: Record<string, Handler> = {
      list: this.cList, ask: this.cAsk, check: this.cCheck, notify: this.cNotify, recruit: this.cRecruit,
      dismiss: this.cDismiss, connect: this.cConnect, arrange: this.cArrange, note: this.cNote, portal: this.cPortal,
      role: this.cRole, preset: this.cPreset, band: this.cBand, partitura: this.cPartitura, routine: this.cRoutine,
      floor: this.cFloor, workspace: this.cWorkspace, reuniao: this.cReuniao, especialista: this.cEspecialista,
    };
    const key = cmd.replace(/-/g, "_");
    const fn = Object.prototype.hasOwnProperty.call(table, key) ? table[key] : undefined;
    if (!fn) throw new CliError(`Comando desconhecido: ${cmd}. Rode \`ygg help\`.`);
    if (rest.includes("--help")) return { output: HELP };
    return fn.call(this, doc, me, rest);
  }

  /** Reunião de verdade: cada participante fala na própria sessão; a ata chega a quem convocou. */
  cReuniao(doc: Doc, me: Node, rest: string[]): CliResult {
    const [pos, o] = split(rest);
    need(pos, 3, 'reuniao "Assunto" "Agente" "Agente" [...]');
    if (!this.hub.mundo) throw new CliError("O mundo do Yggdrasil não está ativo.");
    const ids = pos.slice(1).map((n) => {
      if (String(me.title ?? "").trim().toLowerCase() === n.trim().toLowerCase()) return me.id as string;
      const a = this.hub.resolverColega(doc, me, n, this.motivo(o));
      if (a.fora && this.hub.agentState(a.node.id) === "parado") throw new CliError(`"${a.node.title}" é de outro projeto e está com o terminal desligado. Peça ao usuário para ligar antes.`);
      return a.node.id as string;
    });
    this.hub.mundo.reunir(ids, pos[0], me.id);
    return { output: "Reunião convocada. Encerre seu turno: a ata chega como mensagem quando terminar." };
  }

  private motivo(o: Opts) { return { porque: str(o, "--porque"), aPedido: "--a-pedido" in o }; }

  cEspecialista(doc: Doc, me: Node, rest: string[]): CliResult {
    const [pos] = split(rest);
    need(pos, 1, 'especialista "assunto"');
    if (!this.hub.mundo) throw new CliError("O mundo do Yggdrasil não está ativo.");
    return { output: this.hub.mundo.especialistas(doc, me, pos.join(" ")) };
  }

  // -- agentes -------------------------------------------------------------
  cList(doc: Doc, me: Node): CliResult {
    return { output: this.hub.cmdList(doc, me) };
  }

  cAsk(doc: Doc, me: Node, rest: string[]): CliResult {
    const [pos, o] = split(rest);
    const timeout = "--timeout" in o ? pyFloat(str(o, "--timeout")) : null;
    if ("--batch" in o) {
      let batch: any;
      try {
        batch = JSON.parse(str(o, "--batch"));
        if (!batch || typeof batch !== "object" || Array.isArray(batch) || !Object.keys(batch).length) throw new Error();
      } catch {
        throw new CliError('--batch espera um objeto JSON: {"Agente": "prompt", ...}');
      }
      const asks: CliResult["asks"] = [];
      for (const [name, prompt] of Object.entries(batch)) {
        try {
          const a = this.hub.ask(doc, me, String(name), typeof prompt === "string" ? prompt : JSON.stringify(prompt), false, this.motivo(o));
          asks.push({ id: a.id, name });
        } catch (e) {
          if (e instanceof NotFound || e instanceof Conflict) asks.push({ id: null, name, error: stripQuotes(e.message) });
          else throw e;
        }
      }
      return { asks, batch: true, timeout };
    }
    if ("--raw" in o) {
      need(pos, 1, 'ask "Nome" --raw "texto"');
      const a = this.hub.ask(doc, me, pos[0], str(o, "--raw"), true);
      return { asks: [{ id: a.id, name: pos[0] }], timeout };
    }
    need(pos, 2, 'ask "Nome" "prompt"');
    const a = this.hub.ask(doc, me, pos[0], pos.slice(1).join(" "), false, this.motivo(o));
    return { asks: [{ id: a.id, name: pos[0] }], timeout };
  }

  async cCheck(doc: Doc, me: Node, rest: string[]): Promise<CliResult> {
    const [pos] = split(rest);
    need(pos, 1, 'check "Nome"');
    let t: Node;
    try { t = this.hub.resolve(doc, me, pos[0]); } catch (e) {
      // Sem ligação no canvas dá para saber se está ocupado, mas não ver a tela dele.
      if (!(e instanceof NotFound)) throw e;
      const a = this.hub.resolverColega(doc, me, pos[0], null);
      return { output: `[${a.node.title} · ${this.hub.agentState(a.node.id)}] A tela só aparece para quem está ligado a ele no canvas.` };
    }
    const s = this.hub.terminals.get(t.id);
    if (!s) return { output: `"${t.title}" está parado.` };
    const state = this.hub.agentState(t.id);
    return { output: `[${t.title} · ${state}]\n` + await screenText(s.scrollback(), s.cols, s.rows) };
  }

  cNotify(doc: Doc, me: Node, rest: string[]): CliResult {
    const [pos] = split(rest);
    need(pos, 1, 'notify "mensagem"');
    this.hub.events.emit("toast", { text: `${me.title}: ${pos.join(" ")}`, level: "info", workspace: doc.id, notify: true });
    return { output: "Notificação enviada." };
  }

  cRecruit(doc: Doc, me: Node, rest: string[]): CliResult {
    const [pos, o] = split(rest);
    if ("--replace" in o) {
      const target = this.hub.resolve(doc, me, str(o, "--replace"));
      const preset = str(o, "--preset");
      let p: ReturnType<AgentHub["presets"]>[number] | undefined;
      if (preset) {
        p = this.hub.presets().find((x) => x.name.toLowerCase() === preset.toLowerCase() || x.id === preset.toLowerCase());
        if (!p) throw new CliError(`Preset "${preset}" não existe.`);
      }
      const role = str(o, "--role") ? this.hub.items.findByName("role", str(o, "--role"), doc.id) : null;
      if (str(o, "--role") && !role) throw new CliError(`Papel "${str(o, "--role")}" não existe.`);
      if (!p && !("--command" in o) && !role && !pos.length) {
        throw new CliError("--replace precisa de --preset, --command, --role ou um novo nome.");
      }
      const newDoc = this.hub.store.mutate(doc.id, (d) => {
        const n = d.nodes.find((x: Node) => x.id === target.id);
        if (pos.length) n.title = clip(pos[0], 60);
        if (p) { n.kind = p.id; n.command = p.command || ""; }
        if ("--command" in o) n.command = str(o, "--command");
        if (role) n.roleId = role.id;
        if (str(o, "--dir")) n.cwd = str(o, "--dir");
        delete n.resumeCommand;
      });
      const node = newDoc.nodes.find((x: Node) => x.id === target.id);
      this.hub.startNode(newDoc, node, null, true);
      return { output: `"${node.title}" agora roda ${node.kind}; conexões e posição preservadas.` };
    }
    need(pos, 1, 'recruit "Codinome" [--preset P] [--role R]');
    const floor = str(o, "--floor") ? floorBy(doc, str(o, "--floor")) : null;
    const node = this.hub.recruit(doc, me, pos[0], str(o, "--preset") || null, str(o, "--role") || null, str(o, "--dir") || null,
      "--command" in o ? str(o, "--command") : null, str(o, "--color") || null, floor, str(o, "--account") || null);
    const role = this.hub.roleName(node);
    return { output: `Recrutado "${node.title}" (${node.kind}${role ? ", papel " + role : ""}). `
      + "Já está conectado a você; espere alguns segundos antes do primeiro ask." };
  }

  cDismiss(doc: Doc, me: Node, rest: string[]): CliResult {
    const [pos] = split(rest);
    need(pos, 1, 'dismiss "Nome"');
    return { output: this.hub.dismiss(doc, me, pos[0]) };
  }

  cConnect(doc: Doc, me: Node, rest: string[]): CliResult {
    const [pos] = split(rest);
    need(pos, 2, 'connect "A" "B"');
    return { output: this.hub.connect(doc, me, pos[0], pos[1]) };
  }

  cArrange(doc: Doc, me: Node, rest: string[]): CliResult {
    const [pos, o] = split(rest);
    if (!pos.length && !Object.keys(o).length) {
      return { output: `Você: "${me.title}" cor ${me.color ?? "None"}. Cores: #1F4E79 #9E2B25 #365E32 #7A5C86 #8A5E3C #2F6F86 #A8553A #4A5551` };
    }
    const target = !pos.length ? me : this.hub.resolve(doc, me, pos[0], ["terminal", "note", "band"], true);
    if (target.id !== me.id && target.type === "terminal" && !me.isManager) {
      throw new CliError("Só o gestor pode renomear ou pintar outro agente.");
    }
    this.hub.store.mutate(doc.id, (d) => {
      const n = d.nodes.find((x: Node) => x.id === target.id);
      if (str(o, "--name")) {
        n.title = clip(str(o, "--name"), 60);
        if (n.type === "note") n.named = true;
      }
      if (str(o, "--color")) n.color = str(o, "--color");
    });
    return { output: "Feito." };
  }

  // -- notas -----------------------------------------------------------------
  cNote(doc: Doc, me: Node, rest: string[]): CliResult {
    need(rest, 1, "note create|read|write|edit|delete");
    const sub = rest[0];
    const [pos, o] = split(rest.slice(1));
    if (sub === "create") {
      const title = this.hub.noteCreate(doc, me, pos.length ? pos[0] : "", str(o, "--name") || null, str(o, "--color") || null);
      if (str(o, "--stack")) {
        const fresh = this.hub.store.get(doc.id).doc;
        const note = fresh.nodes.find((n: Node) => n.type === "note" && n.title === title);
        this.stack(fresh, me, note, str(o, "--stack"));
        return { output: `Nota criada: "${title}" (no fichário "${str(o, "--stack")}")` };
      }
      return { output: `Nota criada: "${title}"` };
    }
    need(pos, 1, `note ${sub} "Nota"`);
    const note = this.hub.resolve(doc, me, pos[0], ["note"]);
    if (sub === "stack") {
      const name = pos.length > 1 ? pos[1] : "Fichário";
      this.stack(doc, me, note, name);
      return { output: `"${note.title}" está no fichário "${name}".` };
    }
    if (sub === "unstack") {
      this.hub.store.mutate(doc.id, (d) => {
        for (const s of d.nodes) {
          if (s.type === "stack" && (s.members || []).includes(note.id)) {
            s.members = s.members.filter((m: string) => m !== note.id);
            const n = d.nodes.find((x: Node) => x.id === note.id);
            n.x = s.x + s.w + 40;
            n.y = s.y;
          }
        }
        d.nodes = d.nodes.filter((s: Node) => s.type !== "stack" || (s.members && s.members.length));
      });
      return { output: `"${note.title}" saiu do fichário.` };
    }
    const text: string = note.text || "";
    if (sub === "read") {
      const lines = splitlines(text);
      const start = pos.length > 1 ? Math.max(1, pyInt(pos[1])) : 1;
      const count = pos.length > 2 ? pyInt(pos[2]) : lines.length;
      const sel = pySlice(lines, start - 1, start - 1 + count);
      const width = String(start + sel.length).length;
      const body = sel.map((ln, k) => `${String(start + k).padStart(width)}| ${ln}`).join("\n");
      return { output: `# ${note.title} (${lines.length} linhas${note.locked ? ", locked: true" : ""})\n${body}` };
    }
    if (sub === "write") {
      need(pos, 2, 'note write "Nota" "conteúdo"');
      return { output: this.hub.noteUpdate(doc, note, pos[1]) };
    }
    if (sub === "edit") {
      need(pos, 3, 'note edit "Nota" "antigo" "novo"');
      const n = countOf(text, pos[1]);
      if (n === 0) throw new CliError("O trecho antigo não foi encontrado na nota.");
      if (n > 1) throw new CliError(`O trecho antigo aparece ${n} vezes; inclua mais contexto para ficar único.`);
      return { output: this.hub.noteUpdate(doc, note, replaceOnce(text, pos[1], pos[2])) };
    }
    if (sub === "delete") {
      const nid = note.id;
      this.hub.store.mutate(doc.id, (d) => {
        d.nodes = d.nodes.filter((x: Node) => x.id !== nid);
        d.connections = d.connections.filter((c: Node) => c.a !== nid && c.b !== nid);
      });
      return { output: `Nota "${note.title}" removida.` };
    }
    throw new CliError("Use: note create|read|write|edit|delete");
  }

  /** Arquiva a nota num fichário (cria o fichário ao lado da nota se não existir) e o liga a quem chamou. */
  private stack(doc: Doc, me: Node, note: Node, name: string): void {
    this.hub.store.mutate(doc.id, (d) => {
      for (const s of d.nodes) {
        if (s.type === "stack" && (s.members || []).includes(note.id)) s.members = s.members.filter((m: string) => m !== note.id);
      }
      let st = d.nodes.find((s: Node) => s.type === "stack" && String(s.title ?? "").toLowerCase() === name.toLowerCase()
        && (s.floor || "ground") === (note.floor || "ground"));
      if (!st) {
        const n = d.nodes.find((x: Node) => x.id === note.id);
        st = { id: newId(), type: "stack", title: clip(name, 60), members: [], x: n.x, y: n.y, w: 420, h: 360,
          z: n.z ?? 1, floor: n.floor || "ground", color: n.color || "yellow" };
        d.nodes.push(st);
        d.connections.push({ id: newId(), a: st.id, b: me.id });
      }
      st.members = [...(st.members || []), note.id];
      st.front = note.id;
      d.nodes = d.nodes.filter((s: Node) => s.type !== "stack" || (s.members && s.members.length));
    });
  }

  // -- portais -----------------------------------------------------------------
  async cPortal(doc: Doc, me: Node, rest: string[]): Promise<CliResult> {
    need(rest, 1, "portal list|open|navigate|snapshot|text|click|fill|type|press|screenshot|back|forward|reload|wait");
    const sub = rest[0];
    const [pos] = split(rest.slice(1));
    if (sub === "list") {
      const ps = this.hub.reach(doc, me).portals;
      return { output: ps.map((p) => `  - ${p.title || "Portal"}: ${p.url || "(vazio)"}`).join("\n") || "Nenhum portal conectado a você." };
    }
    const pm = this.hub.portals;
    if (!pm) throw new Conflict("Os portais ainda não estão disponíveis neste Yggdrasil.");
    if (sub === "open") {
      need(pos, 2, 'portal open "Nome" URL');
      enderecoPortal(pos[1]); // recusa antes de criar o nó
      const pid = newId();
      this.hub.store.mutate(doc.id, (d) => {
        const m = d.nodes.find((n: Node) => n.id === me.id);
        d.nodes.push({ id: pid, type: "portal", title: clip(pos[0], 60), url: pos[1], x: m.x + m.w + 80, y: m.y,
          w: 1100, h: 760, z: Math.max(1, ...d.nodes.map((n: Node) => Number(n.z ?? 1) || 0)) + 1, floor: m.floor || "ground" });
        d.connections.push({ id: newId(), a: me.id, b: pid });
      });
      await pm.open(pid, pos[1], 1100, 724);
      return { output: `Portal "${pos[0]}" aberto em ${pos[1]} e conectado a você.` };
    }
    need(pos, 1, `portal ${sub} "Portal"`);
    const p = this.hub.resolve(doc, me, pos[0], ["portal"]);
    const args = pos.slice(1);
    if (["navigate", "type", "press", "wait"].includes(sub)) need(pos, 2, `portal ${sub} "Portal" VALOR`);
    if (sub === "click") need(pos, 2, 'portal click "Portal" eN');
    if (sub === "fill") need(pos, 3, 'portal fill "Portal" eN "texto"');
    if (!p.url && sub !== "navigate") throw new CliError("O portal está vazio: use `ygg portal navigate`.");
    // Ao navegar, o endereço salvo não é reaberto: se ele for recusado, dá para trocar por um válido.
    await pm.open(p.id, sub === "navigate" ? null : p.url || null, Math.trunc(Number(p.w ?? 1100)), Math.trunc(Number(p.h ?? 760)) - 36);
    let out = String(await pm.agent(p.id, sub, ...args));
    if (sub === "navigate") {
      this.hub.store.mutate(doc.id, (d) => { d.nodes.find((n: Node) => n.id === p.id).url = args[0]; });
    }
    if (sub === "screenshot") out = `Captura salva em: ${out}`;
    return { output: out };
  }

  // -- papéis ----------------------------------------------------------------
  cRole(doc: Doc, me: Node, rest: string[]): CliResult {
    need(rest, 1, "role list|show|create|write|edit|assign");
    const sub = rest[0];
    const [pos, o] = split(rest.slice(1));
    const items = this.hub.items;
    if (sub === "list") {
      const roles = this.hub.rolesVisible(doc.id);
      const cur = roles.filter((r) => r.workspaceId);
      const glob = roles.filter((r) => !r.workspaceId);
      const fmt = (r: Item) => `  - ${r.name}: ${r.prompt ? clip(splitlines(String(r.prompt).trim())[0] ?? "", 90) : ""}`;
      const out = ["Workspace atual:", ...(cur.length ? cur.map(fmt) : ["  (nenhum)"]), "Globais:", ...(glob.length ? glob.map(fmt) : ["  (nenhum)"])];
      return { output: out.join("\n") };
    }
    if (sub === "assign") {
      need(pos, 1, 'role assign "Agente" "Papel" | --none');
      const target = this.hub.resolve(doc, me, pos[0], ["terminal"], true);
      let rid: string | null = null;
      if (!o["--none"]) {
        need(pos, 2, 'role assign "Agente" "Papel"');
        const r = items.findByName("role", pos[1], doc.id);
        if (!r) throw new CliError(`Papel "${pos[1]}" não existe.`);
        rid = r.id;
      }
      this.hub.roleAssign(doc, target.id, rid);
      return { output: rid ? "Papel atribuído; o agente reiniciou para carregar o papel." : "Papel removido." };
    }
    need(pos, 1, `role ${sub} "Papel"`);
    const role = items.findByName("role", pos[0], doc.id);
    if (sub === "show") {
      if (!role) throw new CliError(`Papel "${pos[0]}" não existe.`);
      const scope = role.workspaceId ? "workspace atual" : "global";
      return { output: `# ${role.name} (${scope})\n${role.prompt ?? ""}` };
    }
    const scope = str(o, "--scope");
    if (scope && scope !== "current" && scope !== "global") throw new CliError("--scope aceita current ou global.");
    if (sub === "create") {
      need(pos, 2, 'role create "Papel" "prompt"');
      if (role && (role.workspaceId ?? null) === (scope === "global" ? null : doc.id)) {
        throw new CliError("Já existe um papel com esse nome nesse escopo; use role write/edit.");
      }
      items.put("role", { name: clip(pos[0], 80), prompt: pos[1], workspaceId: scope === "global" ? null : doc.id });
      return { output: `Papel "${pos[0]}" criado (${scope || "current"}).` };
    }
    if (!role) throw new CliError(`Papel "${pos[0]}" não existe.`);
    if (sub === "write") {
      need(pos, 2, 'role write "Papel" "prompt"');
      role.prompt = pos[1];
    } else if (sub === "edit") {
      if (pos.length >= 3) {
        if (!String(role.prompt ?? "").includes(pos[1])) throw new CliError("Trecho antigo não encontrado no papel.");
        role.prompt = replaceOnce(role.prompt, pos[1], pos[2]);
      } else if (!scope) {
        throw new CliError('Uso: role edit "Papel" "antigo" "novo" [--scope current|global]');
      }
    } else {
      throw new CliError("Use: role list|show|create|write|edit|assign");
    }
    if (scope) role.workspaceId = scope === "global" ? null : doc.id;
    items.put("role", role);
    return { output: "Papel atualizado. Agentes já em execução recebem a mudança ao reiniciar." };
  }

  cPreset(): CliResult {
    const lines = this.hub.presets().filter((p) => p.available).map((p) => `  - ${p.name}: ${p.command || "(shell)"}`);
    return { output: "Presets disponíveis:\n" + lines.join("\n") };
  }

  // -- bandas ------------------------------------------------------------------
  cBand(doc: Doc, me: Node, rest: string[]): CliResult {
    need(rest, 1, "band create|add|remove|dissolve");
    const sub = rest[0];
    const [pos, o] = split(rest.slice(1));
    if (sub === "create") {
      need(pos, 1, 'band create "Banda" ["Agente" ...]');
      return { output: this.hub.bandCreate(doc, me, pos[0], pos.slice(1), !!o["--without-me"], str(o, "--color") || null) };
    }
    if (sub === "add" || sub === "remove") {
      need(pos, 2, `band ${sub} "Banda" "Agente"`);
      return { output: this.hub.bandChange(doc, me, pos[0], sub, pos[1]) };
    }
    if (sub === "dissolve") {
      need(pos, 1, 'band dissolve "Banda"');
      return { output: this.hub.bandChange(doc, me, pos[0], "dissolve") };
    }
    throw new CliError("Use: band create|add|remove|dissolve");
  }

  // -- partituras ----------------------------------------------------------------
  cPartitura(doc: Doc, me: Node, rest: string[]): CliResult {
    need(rest, 1, "partitura list|insert|create|delete");
    const sub = rest[0];
    const [pos] = split(rest.slice(1));
    const items = this.hub.items;
    if (sub === "list") {
      const ps = items.list("partitura");
      if (!ps.length) return { output: "Nenhuma partitura salva." };
      return { output: ps.map((p) => `  - ${p.name}: ` + (p.nodes || []).filter((n: Node) => n.type === "terminal").map((n: Node) => `${n.title}`).join(", ")).join("\n") };
    }
    need(pos, 1, `partitura ${sub} "Nome"`);
    const part = items.findByName("partitura", pos[0]);
    if (sub === "insert") {
      if (!part) throw new CliError(`Partitura "${pos[0]}" não existe.`);
      const created = this.hub.partituraInsert(doc.id, part.id, null, me.id);
      const names = created.filter((c) => c.type === "terminal").map((c) => c.title);
      return { output: `Partitura "${part.name}" inserida. Agentes: ${names.join(", ")}` };
    }
    if (sub === "create") {
      let ids: Set<string>;
      if (pos.length > 1) {
        ids = new Set([me.id, ...pos.slice(1).map((a) => this.hub.resolve(doc, me, a).id)]);
      } else {
        const r = this.hub.reach(doc, me);
        ids = new Set([me.id, ...r.agents.map((a) => a.id), ...r.notes.map((n) => n.id), ...r.bands.map((b) => b.id)]);
      }
      const p = this.hub.partituraCapture(doc, ids, pos[0]);
      return { output: `Partitura "${p.name}" salva com ${p.nodes.length} nós.` };
    }
    if (sub === "delete") {
      if (!part) throw new CliError(`Partitura "${pos[0]}" não existe.`);
      items.delete("partitura", part.id);
      return { output: "Partitura removida." };
    }
    throw new CliError("Use: partitura list|insert|create|delete");
  }

  // -- rotinas ---------------------------------------------------------------------
  async cRoutine(doc: Doc, me: Node, rest: string[]): Promise<CliResult> {
    if (!me.isManager) {
      throw new CliError("This terminal is not the Maestro: só o gestor do workspace gerencia rotinas. "
        + "Peça ao usuário para marcar este terminal como gestor no canvas.");
    }
    need(rest, 1, "routine list|show|create|edit|enable|disable|run|delete");
    const routines = this.routines;
    if (!routines) throw new Conflict("O agendador de rotinas não está disponível.");
    const sub = rest[0];
    const [pos, o] = split(rest.slice(1));
    const items = this.hub.items;
    const mine = items.list("routine").filter((r) => r.workspaceId === doc.id);
    const names = new Map<string, unknown>((doc.nodes || []).map((n: Node) => [n.id, n.title]));

    const fmt = (r: Item): string => {
      const tgt = r.target || {};
      const where = tgt.kind === "reminder" ? "lembrete" : (names.has(tgt.terminalId) ? names.get(tgt.terminalId) : "?");
      const sch = r.schedule || {};
      const descs: Record<string, () => string> = {
        every: () => `a cada ${Math.floor((Number(sch.seconds) || 0) / 60)} min`,
        daily: () => `diária ${sch.time}`,
        weekly: () => `semanal ${pyRepr(sch.days)}@${sch.time}`,
        once: () => `uma vez ${sch.at}`,
      };
      const desc = (descs[sch.type] || (() => "?"))();
      const enabled = !("enabled" in r) || (r.enabled !== false && r.enabled != null && r.enabled !== 0 && r.enabled !== "");
      return `  [${String(r.id).slice(0, 6)}] ${r.name} · ${desc} · ${where} · ${enabled ? "ativa" : "pausada"} · próxima: ${r.nextFireAt || "—"}`;
    };

    if (sub === "list") return { output: mine.map(fmt).join("\n") || "Nenhuma rotina neste workspace." };

    const pick = (name: string): Item => {
      let hits = mine.filter((r) => String(r.name).toLowerCase() === name.toLowerCase());
      if (str(o, "--id")) hits = mine.filter((r) => String(r.id).startsWith(str(o, "--id")));
      if (!hits.length) throw new CliError(`Rotina "${name}" não encontrada.`);
      if (hits.length > 1) throw new CliError("Mais de uma rotina com esse nome; use --id:\n" + hits.map(fmt).join("\n"));
      return hits[0];
    };

    const fromFlags = (base: Item | null = null): Item => {
      const data: Item = {};
      if (str(o, "--name")) data.name = str(o, "--name");
      if ("--command" in o) data.command = str(o, "--command");
      let sch: Item | null = null;
      if (str(o, "--every")) sch = { type: "every", every: str(o, "--every") };
      else if (str(o, "--daily")) sch = { type: "daily", time: str(o, "--daily") };
      else if (str(o, "--weekly")) {
        const w = str(o, "--weekly");
        const at = w.indexOf("@");
        const days = at >= 0 ? w.slice(0, at) : w;
        const t = at >= 0 ? w.slice(at + 1) : "";
        sch = { type: "weekly", days: days.split(",").filter((d) => d.trim()).map((d) => d.trim().toLowerCase().slice(0, 3)), time: t };
      } else if (str(o, "--once")) sch = { type: "once", at: str(o, "--once") };
      if (sch) data.schedule = sch;
      if (o["--reminder"]) data.target = { kind: "reminder" };
      else if (str(o, "--terminal")) data.target = { kind: "terminal", terminalId: this.hub.resolve(doc, me, str(o, "--terminal"), ["terminal"], true).id };
      else if (base == null) data.target = { kind: "terminal", terminalId: me.id };
      if ("--count" in o) data.count = pyInt(str(o, "--count"));
      if ("--until" in o) data.until = str(o, "--until");
      if ("--pre-run" in o) data.preRun = str(o, "--pre-run");
      if (o["--no-skip-if-busy"]) data.skipIfBusy = false;
      if (o["--no-notify"]) data.notify = false;
      if (o["--disabled"]) data.enabled = false;
      return data;
    };

    if (sub === "create") {
      need(pos, 1, 'routine create "Nome" --command "..." --daily 09:00');
      const data = fromFlags();
      data.name = pos[0];
      data.workspaceId = doc.id;
      const r = items.put("routine", routines.refreshNext(buildRoutine(data)));
      this.hub.events.emit("routines", { workspace: doc.id });
      return { output: "Rotina criada:\n" + fmt(r) };
    }
    need(pos, 1, `routine ${sub} "Nome"`);
    let r = pick(pos[0]);
    if (sub === "show") {
      const shown = deepCopy(r);
      delete shown.history;
      const hist = (Array.isArray(r.history) ? r.history : []).slice(0, 10);
      return { output: JSON.stringify(shown, null, 2) + "\nÚltimos disparos:\n" + hist.map((h: Item) => `  ${h.at} ${h.status} ${h.detail ?? ""}`).join("\n") };
    }
    if (sub === "run") {
      const res = await routines.fire(r.id);
      return { output: `Disparo manual: ${res.status}${res.detail ? " — " + res.detail : ""}` };
    }
    if (sub === "delete") {
      items.delete("routine", r.id);
      this.hub.events.emit("routines", { workspace: doc.id });
      return { output: "Rotina removida." };
    }
    if (sub === "enable" || sub === "disable") r.enabled = sub === "enable";
    else if (sub === "edit") r = buildRoutine(fromFlags(r), r);
    else throw new CliError("Use: routine list|show|create|edit|enable|disable|run|delete");
    r = items.put("routine", routines.refreshNext(r));
    this.hub.events.emit("routines", { workspace: doc.id });
    return { output: "Rotina atualizada:\n" + fmt(r) };
  }

  // -- andares -----------------------------------------------------------------
  async cFloor(doc: Doc, me: Node, rest: string[]): Promise<CliResult> {
    need(rest, 1, "floor list|status|create|land|delete|set-dir");
    const sub = rest[0];
    const [pos, o] = split(rest.slice(1));
    const myFloor = me.floor || "ground";
    const fm = () => {
      if (!this.hub.floors) throw new Conflict("Os andares ainda não estão disponíveis neste Yggdrasil.");
      return this.hub.floors;
    };
    if (sub === "list") {
      const lines: string[] = [];
      for (const f of floorsOf(doc)) {
        const n = (doc.nodes || []).filter((x: Node) => (x.floor || "ground") === f.id && x.type !== "band").length;
        const st = (f.id === "ground" ? doc.groundStatus : f.status) || {};
        const mark = f.id === myFloor ? " <- você" : "";
        const desc = f.id !== "ground" ? f.kind : "térreo";
        const br = f.branch ? ` · branch ${f.branch}` : "";
        const status = st.text ? ` · [${st.state ?? "None"}] ${st.text}` : "";
        lines.push(`  - ${f.name} (${desc}${br}) · ${f.path || "?"} · ${n} nós${status}${mark}`);
      }
      return { output: "Andares:\n" + lines.join("\n") };
    }
    if (sub === "status") {
      let fid = myFloor;
      if (str(o, "--floor")) {
        const tgt = floorBy(doc, str(o, "--floor"));
        if (tgt.id !== myFloor && !me.isManager) throw new CliError("Só o gestor posta o status de outro andar.");
        fid = tgt.id;
      }
      if (!pos.length && !o["--clear"] && !str(o, "--state") && !str(o, "--progress")) {
        const f = floorBy(doc, fid);
        const st = (fid === "ground" ? doc.groundStatus : f.status) || {};
        return { output: `${f.name}: [${"state" in st ? st.state : "-"}] ${"text" in st ? st.text : "(sem status)"}` };
      }
      const st = (fm().setStatus(doc.id, fid, pos.length ? pos[0] : null, str(o, "--state") || "working",
        str(o, "--progress") || null, !!o["--clear"])) || {};
      return { output: o["--clear"] ? "Status limpo." : `Status: [${st.state ?? "None"}] ${st.text ?? "None"}` };
    }
    if (!me.isManager) throw new CliError("This terminal is not the Maestro: só o gestor cria, aterrissa ou exclui andares.");
    if (sub === "create") {
      if (!pos.length && !str(o, "--pull-request")) throw new CliError('Uso: ygg floor create "Nome" [--branch B]');
      const mode = o["--copy"] ? "copy" : o["--no-git"] ? "plain" : "worktree";
      const f = await fm().create(doc.id, pos.length ? pos[0] : "", { mode, branch: str(o, "--branch") || null,
        existing: !!o["--existing-branch"], fromPath: str(o, "--from") || null, directory: str(o, "--dir") || null,
        pullRequest: str(o, "--pull-request") || null, copyGround: !!o["--copy-ground"] });
      let extra = "";
      if (str(o, "--partitura")) {
        const part = this.hub.items.findByName("partitura", str(o, "--partitura"));
        if (part) {
          const created = this.hub.partituraInsert(doc.id, part.id, null, me.id, f);
          extra = " Partitura colocada: " + created.filter((c) => c.type === "terminal").map((c) => c.title).join(", ");
        }
      }
      const note = f.note ? ` ${f.note}` : "";
      const branch = f.branch ? `, branch ${f.branch}` : "";
      return { output: `Andar "${f.name}" criado (${f.kind}${branch}) em ${f.path ?? "None"}.${note}${extra}` };
    }
    if (myFloor !== "ground" && (sub === "land" || sub === "delete")) {
      throw new CliError("Rode este comando de um terminal do térreo: um andar nunca aterrissa nem se exclui por dentro.");
    }
    need(pos, 1, `floor ${sub} "Nome"`);
    const f = floorBy(doc, pos[0]);
    if (sub === "land") {
      const r = await fm().land(doc.id, f.id, str(o, "--into") || null, !!o["--delete-branch"], !!o["--keep-floor"]);
      return { output: "Aterrissado. " + (r.messages || []).join(" ") };
    }
    if (sub === "delete") {
      const r = await fm().delete(doc.id, f.id, !!o["--keep-branch"], !!o["--keep-folder"], !!o["--force"]);
      return { output: "Andar excluído. " + (r.messages || []).join(" ") };
    }
    if (sub === "set-dir") {
      need(pos, 2, 'floor set-dir "Nome" PASTA');
      if (f.kind !== "plain" && f.kind !== "dir") throw new CliError("Só andares sem checkout próprio mudam de pasta; crie um andar novo.");
      let ok = false;
      try { ok = fs.statSync(pos[1]).isDirectory(); } catch { ok = false; }
      if (!ok) throw new CliError("Pasta inexistente.");
      this.hub.store.mutate(doc.id, (d) => {
        const x = (d.floors || []).find((y: Node) => y.id === f.id);
        if (x) { x.path = pos[1]; x.kind = "dir"; }
      });
      return { output: `Andar "${f.name}" agora trabalha em ${pos[1]}.` };
    }
    throw new CliError("Use: floor list|status|create|land|delete|set-dir");
  }

  cWorkspace(doc: Doc, me: Node, rest: string[]): CliResult {
    need(rest, 1, "workspace list|create|rename");
    const sub = rest[0];
    const [pos, o] = split(rest.slice(1));
    const store = this.hub.store;
    if (sub === "list") {
      const lines = store.list().map((w) => {
        const mark = w.id === doc.id ? " <- você" : "";
        const floors = (store.docs.get(w.id)?.floors || []).length;
        return `  - ${w.name} · ${w.workingDirectory || "(sem pasta)"} · ${floors} andar(es)${mark}`;
      });
      return { output: "Workspaces:\n" + lines.join("\n") };
    }
    if (!me.isManager) throw new CliError("This terminal is not the Maestro: só o gestor cria ou renomeia workspaces.");
    if (sub === "create") {
      need(pos, 1, 'workspace create "Nome" --dir PASTA');
      const d = str(o, "--dir");
      let ok = false;
      try { ok = !!d && fs.statSync(d).isDirectory(); } catch { ok = false; }
      if (!ok) throw new CliError("A pasta precisa existir (crie a pasta antes).");
      let r: { doc: Doc; rev: number };
      if (str(o, "--from")) {
        const from = str(o, "--from");
        const w = store.list().find((x) => String(x.name).toLowerCase() === from.toLowerCase());
        const src = w ? store.docs.get(w.id) : undefined;
        if (!src) throw new CliError(`Workspace "${from}" não existe.`);
        const neu = deepCopy(src);
        neu.nodes = (neu.nodes || []).filter((n: Node) => (n.floor || "ground") === "ground");
        const mapping = new Map<string, string>(neu.nodes.map((n: Node) => [n.id, newId()]));
        const oldDir: string = src.workingDirectory || "";
        for (const n of neu.nodes) {
          n.id = mapping.get(n.id);
          if (n.type === "band") n.members = (n.members || []).map((m: string) => mapping.get(m) ?? m);
          for (const k of ["cwd", "root"]) {
            if (n[k] && oldDir && String(n[k]).toLowerCase().startsWith(oldDir.toLowerCase())) n[k] = d + String(n[k]).slice(oldDir.length);
          }
          delete n.resumeCommand;
        }
        neu.connections = (neu.connections || []).filter((c: Node) => mapping.has(c.a) && mapping.has(c.b))
          .map((c: Node) => ({ ...c, id: newId(), a: mapping.get(c.a), b: mapping.get(c.b) }));
        Object.assign(neu, { id: newId(), name: clip(pos[0], 80), workingDirectory: d, floors: [], source: "yggdrasil" });
        r = store.create("", "", null, "folder", neu);
      } else {
        r = store.create(pos[0], d);
      }
      this.hub.events.emit("doc", { workspace: r.doc.id, rev: r.rev });
      return { output: `Workspace "${r.doc.name}" criado em ${d}. Ele aparece na barra lateral.` };
    }
    if (sub === "rename") {
      need(pos, 2, 'workspace rename "Atual" "Novo"');
      const w = store.list().find((x) => String(x.name).toLowerCase() === pos[0].toLowerCase());
      if (!w) throw new CliError("Workspaces: " + store.list().map((x) => `"${x.name}"`).join(", "));
      store.mutate(w.id, (dd) => { dd.name = clip(pos[1], 80); });
      return { output: "Renomeado." };
    }
    throw new CliError("Use: workspace list|create|rename");
  }
}
