/**
 * Itens do Yggdrasil: papéis, prompts salvos, partituras, rotinas e contas.
 *
 * Um arquivo JSON por tipo em <DATA_DIR>/items. Interface: list/get/put/delete/findByName. Todos os retornos são cópias.
 * Erros: tipo inválido -> BadRequest (ValueError); item inexistente -> NotFound (KeyError).
 */
import fs from "node:fs";
import path from "node:path";
import { BadRequest, NotFound } from "../core/errors";
import { checkId, deepCopy, newId, nowIso } from "../core/ids";
import { YGG_DIR } from "../core/paths";

export const ITEMS_DIR = path.join(YGG_DIR, "items");
export const KINDS = ["role", "prompt", "partitura", "routine", "account"] as const;
export type ItemKind = (typeof KINDS)[number];
export type Item = Record<string, any>;

function writeAtomic(file: string, text: string): void {
  const tmp = file.replace(/\.json$/i, "") + ".tmp";
  fs.writeFileSync(tmp, text, "utf-8");
  fs.renameSync(tmp, file);
}

export class ItemStore {
  items: Record<string, Record<string, Item>> = {};

  constructor(public dir: string = ITEMS_DIR) {
    for (const k of KINDS) this.items[k] = {};
    fs.mkdirSync(this.dir, { recursive: true });
    this.load();
  }

  load(): void {
    for (const kind of KINDS) {
      const file = path.join(this.dir, `${kind}.json`);
      let mirror: Record<string, Item> = {};
      try {
        if (fs.existsSync(file)) {
          const data = JSON.parse(fs.readFileSync(file, "utf-8").replace(/^﻿/, ""));
          if (data && typeof data === "object" && !Array.isArray(data)) mirror = data;
        }
      } catch { mirror = {}; }
      this.items[kind] = mirror;
    }
  }

  private bucket(kind: string): Record<string, Item> {
    const b = this.items[kind];
    if (!b) throw new BadRequest("Tipo de item inválido.");
    return b;
  }

  private mirror(kind: string): void {
    writeAtomic(path.join(this.dir, `${kind}.json`), JSON.stringify(this.items[kind]));
  }

  list(kind: string): Item[] {
    return Object.values(this.bucket(kind)).map((v) => deepCopy(v));
  }

  get(kind: string, iid: string): Item {
    const b = this.bucket(kind);
    if (!Object.prototype.hasOwnProperty.call(b, iid)) throw new NotFound(`Item não encontrado: ${iid}`);
    return deepCopy(b[iid]);
  }

  put(kind: string, data: Item): Item {
    if (!(KINDS as readonly string[]).includes(kind)) throw new BadRequest("Tipo de item inválido.");
    const d = deepCopy(data || {});
    d.id = checkId(String(d.id || newId()));
    d.updatedAt = nowIso();
    if (!("createdAt" in d)) d.createdAt = d.updatedAt;
    this.items[kind][d.id] = d;
    this.mirror(kind);
    return deepCopy(d);
  }

  delete(kind: string, iid: string): void {
    const b = this.bucket(kind);
    if (!Object.prototype.hasOwnProperty.call(b, iid)) throw new NotFound("Item não encontrado.");
    delete b[iid];
    this.mirror(kind);
  }

  /** Busca por nome (sem diferenciar maiúsculas); o escopo do workspace tem prioridade sobre o global. */
  findByName(kind: string, name: string, workspaceId: string | null = null): Item | null {
    const key = name.trim().toLowerCase();
    const hits = Object.values(this.bucket(kind)).filter((v) => String(v.name ?? "").trim().toLowerCase() === key);
    if (workspaceId) {
      const local = hits.filter((h) => h.workspaceId === workspaceId);
      if (local.length) return deepCopy(local[0]);
    }
    const glob = hits.filter((h) => !h.workspaceId);
    if (glob.length) return deepCopy(glob[0]);
    return hits.length ? deepCopy(hits[0]) : null;
  }
}
