/** Monta os serviços do Yggdrasil e controla o ciclo de vida. */
import { ActivityLog } from "./core/activity";
import type { EventBus } from "./core/events";
import { PORT } from "./core/paths";
import {
  agentPresets, TerminalManager, WorkspaceStore, type Doc, type Node,
} from "./services/workspaces";
import { Importador } from "./services/importador";
import { attachAgents } from "./services/attach-agents";
import type { AgentHub, RoutineScheduler } from "./services/agents";
import type { ItemStore } from "./services/items";
import type { UsageService } from "./services/usage";
import { attachCode, type FloorManager } from "./services/code";
import type { PortalManager } from "./services/portal";
import { attachExtras } from "./routes/extras";
import { Imagens } from "./services/imagens";
import { attachMundo, type Mundo, type Voz } from "./services/mundo";

export interface AppContextOptions {
  port?: number;
  /** false nos testes: não registra startup nem inicia tarefas de fundo. */
  startBackground?: boolean;
  /** Caminho do claude.exe (padrão: YGG_CLAUDE_EXE). */
  claudeExe?: string;
}

export class AppContext {
  readonly port: number;
  readonly baseUrl: string;
  readonly claudeExe: string;
  readonly activity: ActivityLog;
  readonly workspaces: WorkspaceStore;
  readonly terminals: TerminalManager;
  importador!: Importador;
  events!: EventBus;
  items!: ItemStore;
  agents!: AgentHub;
  routines!: RoutineScheduler;
  usage!: UsageService;
  floors!: FloorManager;
  portals!: PortalManager;
  mundo!: Mundo;
  voz!: Voz;
  readonly imagens: Imagens;
  started = false;

  constructor(opts: AppContextOptions = {}) {
    this.port = opts.port ?? PORT;
    this.baseUrl = `http://127.0.0.1:${this.port}`;
    this.claudeExe = opts.claudeExe ?? (process.env.YGG_CLAUDE_EXE || "");
    this.activity = new ActivityLog();
    this.workspaces = new WorkspaceStore();
    this.imagens = new Imagens(this.workspaces);
    this.terminals = new TerminalManager(this.activity, this.baseUrl);
    // Ordem importa: attachAgents cria events/items/agents/routines/usage; os andares e portais se ligam ao AgentHub.
    attachAgents(this as any);
    attachCode(this as any);
    attachExtras(this as any);
    attachMundo(this as any);
    this.importador = new Importador(this);
    this.agents.floors = this.floors as any;
    this.agents.portals = this.portals as any;
    if (opts.startBackground ?? true) this.start();
  }

  agentPresets() {
    return agentPresets(this.claudeExe);
  }

  /** Pasta de trabalho do nó. */
  nodeCwd(doc: Doc, node: Node): string {
    if (node.cwd) return node.cwd;
    const fid = node.floor || "ground";
    if (fid !== "ground") {
      const f = (doc.floors || []).find((x: Node) => x.id === fid);
      if (f?.path) return f.path;
    }
    return doc.workingDirectory || "";
  }

  /** Inicia o terminal de um nó do canvas (conta, papel e hooks via AgentHub). */
  startNode(doc: Doc, node: Node, command: string | null = null, restart = false): void {
    this.agents.startNode(doc, node, command, restart);
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    this.activity.record("system", "startup", "ok", { message: "Yggdrasil iniciado" });
    this.imagens.limparOrfas();
    this.routines.start();
    this.mundo.iniciar();
  }

  shutdown(): void {
    try { this.mundo.parar(); this.voz.desligar(); } catch (e) { console.error("[yggdrasil] mundo", e); }
    try { this.routines.stop(); } catch (e) { console.error("[yggdrasil] rotinas", e); }
    try { this.portals.shutdown(); } catch (e) { console.error("[yggdrasil] portais", e); }
    try { this.agents.stop(); } catch (e) { console.error("[yggdrasil] agentes", e); }
    this.terminals.shutdown();
    this.activity.record("system", "shutdown", "ok", { message: "Yggdrasil encerrado" });
  }
}
