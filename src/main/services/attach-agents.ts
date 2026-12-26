/** Liga os serviços de agentes ao AppContext: eventos, itens, AgentHub, rotinas e uso. Não inicia o agendador. */
import type { ActivityLog } from "../core/activity";
import { EventBus } from "../core/events";
import { AgentHub, RoutineScheduler, type AgentTerminals, type FloorsLike, type PortalsLike } from "./agents";
import type { AgentPreset, WorkspaceStore } from "./workspaces";
import { autoBackup } from "./data";
import { ItemStore } from "./items";
import { UsageService } from "./usage";

export interface AgentHost {
  workspaces: WorkspaceStore;
  terminals: AgentTerminals;
  activity: ActivityLog;
  events?: EventBus;
  agentPresets?: () => AgentPreset[];
  floors?: FloorsLike | null;
  portals?: PortalsLike | null;
}

export interface AgentDeps {
  workspaces: WorkspaceStore;
  terminals: AgentTerminals & { statuses(): Record<string, any> };
  activity: ActivityLog;
  events: EventBus;
  items: ItemStore;
  agents: AgentHub;
  routines: RoutineScheduler;
  usage: UsageService;
}

/**
 * Cria ItemStore, AgentHub, RoutineScheduler e UsageService e os pendura em `ctx` (também cria ctx.events se
 * ainda não existir e liga yggdrasil.onChange -> evento "doc"). Não inicia o agendador: chame
 * ctx.routines.start() no start() do contexto e ctx.routines.stop()/ctx.agents.stop() no shutdown().
 */
export function attachAgents<T extends AgentHost>(ctx: T, opts: { itemsDir?: string; watch?: boolean } = {}): T & AgentDeps {
  const c = ctx as T & AgentDeps;
  if (!c.events) c.events = new EventBus();
  const events = c.events;
  c.workspaces.onChange = (wid, rev) => events.emit("doc", { workspace: wid, rev });
  c.items = opts.itemsDir ? new ItemStore(opts.itemsDir) : new ItemStore();
  c.agents = new AgentHub(c.workspaces, c.terminals, c.items, events, c.activity, opts.watch ?? true);
  if (typeof ctx.agentPresets === "function") c.agents.presets = () => ctx.agentPresets!();
  c.routines = new RoutineScheduler(c.items, c.agents, events, c.activity);
  // Backup automático (um por dia), como o tick do agendador do Yggdrasil.
  c.routines.onTick = () => autoBackup(c.workspaces, c.items);
  c.usage = new UsageService(c.items);
  c.agents.usage = c.usage;
  if (ctx.floors) c.agents.floors = ctx.floors;
  if (ctx.portals) c.agents.portals = ctx.portals;
  return c;
}

