/**
 * Histórico de atividades.
 * Mantém os últimos 500 eventos em memória e grava em <DATA_DIR>/activity.jsonl.
 */
import fs from "node:fs";
import path from "node:path";
import { DATA_DIR } from "./paths";
import { redact } from "./security";

const CATEGORIES = new Set(["yggdrasil", "system", "error", "command", "process", "maintenance"]);
const STATUSES = new Set(["ok", "error", "running", "cancelled", "info", "warn"]);

export interface ActivityEvent {
  id: string; ts: string; category: string; action: string; status: string;
  project_id: null; tool: string | null; message: string | null; details: Record<string, unknown>;
}

export interface RecordOptions { message?: string | null; tool?: string | null; details?: Record<string, unknown> | null }

export class ActivityLog {
  recent: ActivityEvent[] = [];
  private seq = 0;
  private file = path.join(DATA_DIR, "activity.jsonl");

  record(category: string, action: string, status = "ok", opts: RecordOptions = {}): ActivityEvent {
    if (!CATEGORIES.has(category)) category = "system";
    if (!STATUSES.has(status)) status = "info";
    let details: Record<string, unknown> = {};
    try { details = JSON.parse(redact(JSON.stringify(opts.details || {})) || "{}"); } catch { /* ignora */ }
    this.seq += 1;
    const ev: ActivityEvent = {
      id: `m${this.seq}`, ts: new Date().toISOString(), category, action, status, project_id: null,
      tool: opts.tool ?? null, message: opts.message ? (redact(opts.message) || "").slice(0, 2000) : null, details,
    };
    this.recent.unshift(ev);
    if (this.recent.length > 500) this.recent.length = 500;
    try { fs.appendFileSync(this.file, JSON.stringify(ev) + "\n", "utf-8"); } catch { /* disco cheio etc. */ }
    return ev;
  }

  query(f: { category?: string; status?: string; q?: string; since?: string; until?: string; limit?: number } = {}) {
    const limit = Math.max(1, Math.min(f.limit ?? 200, 1000));
    const q = f.q?.toLowerCase();
    const items = this.recent.filter((ev) => {
      if (f.category && ev.category !== f.category) return false;
      if (f.status && ev.status !== f.status) return false;
      if (f.since && ev.ts < f.since) return false;
      if (f.until && ev.ts > f.until) return false;
      if (q && !(`${ev.action} ${ev.message || ""}`).toLowerCase().includes(q)) return false;
      return true;
    });
    return { source: "memory", items: items.slice(0, limit) };
  }
}
