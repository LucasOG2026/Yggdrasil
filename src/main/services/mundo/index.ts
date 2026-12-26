/** Liga o mundo ao AppContext. Chamar depois de attachAgents. */
import type { EventBus } from "../../core/events";
import type { AgentHub } from "../agents";
import type { AgentPreset } from "../workspaces";
import { pensarComClaude } from "./ia";
import { Mundo } from "./mundo";
import { Voz } from "./voz";

export { Mundo, Voz };
export interface MundoDeps { agents: AgentHub; events: EventBus; claudeExe?: string; agentPresets?: () => AgentPreset[]; mundo?: Mundo; voz?: Voz }

export function attachMundo(ctx: MundoDeps): void {
  ctx.mundo = new Mundo(ctx.agents, ctx.events, undefined, pensarComClaude(() => ctx.claudeExe || ""));
  ctx.voz = new Voz();
}
