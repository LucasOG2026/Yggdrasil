/** Barramento de eventos do Yggdrasil. Lido por GET /api/ygg/poll. */
export interface BusEvent { seq: number; kind: string; at: number; [k: string]: unknown }

export class EventBus {
  static MAX = 500;
  seq = 0;
  events: BusEvent[] = [];

  emit(kind: string, data: Record<string, unknown> = {}): void {
    this.seq += 1;
    this.events.push({ seq: this.seq, kind, at: Date.now() / 1000, ...data });
    if (this.events.length > EventBus.MAX) this.events = this.events.slice(-EventBus.MAX);
  }

  /** [seq atual, eventos com seq > after]. Se after > seq, o servidor reiniciou: recomeça do zero. */
  since(after: number): [number, BusEvent[]] {
    if (after > this.seq) after = 0;
    return [this.seq, this.events.filter((e) => e.seq > after)];
  }
}
