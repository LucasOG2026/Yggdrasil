/**
 * Yggdrasil: backups (zip), exportação e importação de workspaces.
 *
 * O zip é gerado e lido aqui mesmo (zlib + CRC-32), sem dependência nova: só entradas "stored" (0) e "deflate" (8),
 * sem ZIP64 — suficiente para os backups do Yggdrasil.
 */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { BadRequest, NotFound } from "../core/errors";
import { checkId, deepCopy, newId, nowIso } from "../core/ids";
import { YGG_DIR } from "../core/paths";
import { lerImagens } from "./imagens";
import { sanitizeDoc, type Doc, type WorkspaceStore } from "./workspaces";

export const BACKUP_DIR = path.join(YGG_DIR, "backups");
export const KEEP_AUTO = 20;
const NAME_RE = /^yggdrasil-[\p{L}\p{N}_-]+\.zip$/u;
export const ITEM_KINDS = ["role", "prompt", "partitura", "routine", "account"] as const;

/**
 * O que o módulo precisa do ItemStore (services/items.ts). Interface mínima para não depender da ordem de integração.
 * list(kind) devolve cópias; put(kind, data) grava (gera id se faltar) e devolve o item gravado.
 */
export interface ItemsLike {
  list(kind: string): Record<string, any>[];
  put(kind: string, data: Record<string, any>): Record<string, any>;
}

/** ItemStore vazio (usado enquanto ctx.items não existir). */
export const NO_ITEMS: ItemsLike = { list: () => [], put: (_k, d) => d };

function itemsMap(items: ItemsLike, kind: string): Map<string, Record<string, any>> | null {
  try { return new Map(items.list(kind).map((v) => [String(v.id), v])); } catch { return null; }
}

// ---------------------------------------------------------------------------
// ZIP mínimo
// ---------------------------------------------------------------------------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(buf: Buffer): number {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

function dosDateTime(d: Date): [number, number] {
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2);
  const date = ((Math.max(1980, d.getFullYear()) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  return [time, date];
}

export function zipWrite(entries: { name: string; data: Buffer | string }[]): Buffer {
  const [time, date] = dosDateTime(new Date());
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const e of entries) {
    const raw = typeof e.data === "string" ? Buffer.from(e.data, "utf-8") : e.data;
    const comp = zlib.deflateRawSync(raw);
    const name = Buffer.from(e.name, "utf-8");
    const crc = crc32(raw);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x0800, 6); lh.writeUInt16LE(8, 8);
    lh.writeUInt16LE(time, 10); lh.writeUInt16LE(date, 12); lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(raw.length, 22); lh.writeUInt16LE(name.length, 26); lh.writeUInt16LE(0, 28);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x0800, 8);
    ch.writeUInt16LE(8, 10); ch.writeUInt16LE(time, 12); ch.writeUInt16LE(date, 14); ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(raw.length, 24); ch.writeUInt16LE(name.length, 28);
    ch.writeUInt32LE(offset, 42);
    locals.push(lh, name, comp);
    centrals.push(ch, name);
    offset += lh.length + name.length + comp.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

export class BadZipFile extends Error {}

/** Lê todas as entradas de um zip (nome -> conteúdo). Lança BadZipFile se o arquivo estiver danificado. */
export function zipRead(buf: Buffer): Map<string, Buffer> {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new BadZipFile("Arquivo não é um zip.");
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const out = new Map<string, Buffer>();
  try {
    for (let i = 0; i < count; i++) {
      if (buf.readUInt32LE(p) !== 0x02014b50) throw new BadZipFile("Diretório central inválido.");
      const flags = buf.readUInt16LE(p + 8);
      const method = buf.readUInt16LE(p + 10);
      const crc = buf.readUInt32LE(p + 16);
      const csize = buf.readUInt32LE(p + 20);
      const nlen = buf.readUInt16LE(p + 28);
      const xlen = buf.readUInt16LE(p + 30);
      const clen = buf.readUInt16LE(p + 32);
      const lho = buf.readUInt32LE(p + 42);
      const name = buf.subarray(p + 46, p + 46 + nlen).toString(flags & 0x800 ? "utf-8" : "latin1");
      p += 46 + nlen + xlen + clen;
      if (csize === 0xFFFFFFFF || lho === 0xFFFFFFFF) throw new BadZipFile("ZIP64 não suportado.");
      if (buf.readUInt32LE(lho) !== 0x04034b50) throw new BadZipFile("Cabeçalho local inválido.");
      const start = lho + 30 + buf.readUInt16LE(lho + 26) + buf.readUInt16LE(lho + 28);
      const comp = buf.subarray(start, start + csize);
      let data: Buffer;
      if (method === 0) data = Buffer.from(comp);
      else if (method === 8) data = zlib.inflateRawSync(comp);
      else throw new BadZipFile(`Compressão não suportada (${method}).`);
      if (crc32(data) !== crc) throw new BadZipFile(`CRC inválido em ${name}.`);
      out.set(name, data);
    }
  } catch (e) {
    if (e instanceof BadZipFile) throw e;
    throw new BadZipFile((e as Error).message);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Backups
// ---------------------------------------------------------------------------
const pad = (n: number) => String(n).padStart(2, "0");
function stampNow(d = new Date()): string {
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}
/** datetime.fromtimestamp(t).isoformat(timespec="seconds") (hora local, sem fuso). */
function localIso(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function zips(re: RegExp): string[] {
  try { return fs.readdirSync(BACKUP_DIR).filter((n) => re.test(n) && fs.statSync(path.join(BACKUP_DIR, n)).isFile()); }
  catch { return []; }
}
const AUTO_RE = /^yggdrasil-.*-auto.*\.zip$/;
const ANY_RE = /^yggdrasil-.*\.zip$/;
const mtime = (n: string) => fs.statSync(path.join(BACKUP_DIR, n)).mtimeMs;

export const MUNDO_ARQUIVOS = ["estado.json", "transacoes.jsonl", "tarefas.jsonl", "falas.jsonl", "reunioes.json"];

export interface BackupResult { name: string; size: number; workspaces: number }

export function backup(store: WorkspaceStore, items: ItemsLike, reason = "manual"): BackupResult {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const slug = reason.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "") || "manual";
  const file = path.join(BACKUP_DIR, `yggdrasil-${stampNow()}-${slug}.zip`);
  const docs = store.order.filter((w) => store.docs.has(w)).map((w) => [store.order.indexOf(w), deepCopy(store.docs.get(w)!)] as const);
  const entries: { name: string; data: string | Buffer }[] = [{
    name: "manifest.json",
    data: JSON.stringify({ app: "Yggdrasil", format: 1, createdAt: nowIso(), reason, workspaces: docs.length }, null, 2),
  }];
  for (const [pos, doc] of docs) entries.push({ name: `workspaces/${doc.id}.json`, data: JSON.stringify({ position: pos, doc }) });
  for (const kind of ITEM_KINDS) {
    const m = itemsMap(items, kind);
    if (m) entries.push({ name: `items/${kind}.json`, data: JSON.stringify(Object.fromEntries(m)) });
  }
  // Mundo 3D: moedas, compras, roupas, quartos, conquistas e conversas.
  for (const n of MUNDO_ARQUIVOS) try { entries.push({ name: `mundo/${n}`, data: fs.readFileSync(path.join(YGG_DIR, "mundo", n), "utf-8") }); } catch { /* ainda não existe */ }
  for (const [n, dados] of lerImagens()) entries.push({ name: `imagens/${n}`, data: dados });
  fs.writeFileSync(file, zipWrite(entries));
  if (reason.startsWith("auto")) {
    const autos = zips(AUTO_RE).sort();
    for (const old of autos.slice(0, Math.max(0, autos.length - KEEP_AUTO))) {
      try { fs.unlinkSync(path.join(BACKUP_DIR, old)); } catch { /* ignora */ }
    }
  }
  return { name: path.basename(file), size: fs.statSync(file).size, workspaces: docs.length };
}

/** Backup diário automático (chamado pelo agendador do Yggdrasil). */
export function autoBackup(store: WorkspaceStore, items: ItemsLike): BackupResult | null {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const autos = zips(AUTO_RE).sort((a, b) => mtime(a) - mtime(b));
  if (autos.length && Date.now() - mtime(autos[autos.length - 1]) < 24 * 3600 * 1000) return null;
  if (!store.docs.size) return null;
  return backup(store, items, "auto");
}

export interface BackupInfo { name: string; size: number; at: string; workspaces?: unknown; reason?: unknown; broken?: boolean }

export function listBackups(): BackupInfo[] {
  const out: BackupInfo[] = [];
  for (const n of zips(ANY_RE).sort((a, b) => mtime(b) - mtime(a))) {
    const p = path.join(BACKUP_DIR, n);
    const st = fs.statSync(p);
    const info: BackupInfo = { name: n, size: st.size, at: localIso(st.mtime) };
    try {
      const m = JSON.parse(zipRead(fs.readFileSync(p)).get("manifest.json")?.toString("utf-8") ?? "");
      info.workspaces = m?.workspaces ?? null;
      info.reason = m?.reason ?? null;
    } catch {
      info.broken = true;
    }
    out.push(info);
  }
  return out;
}

export function backupPath(name: string): string {
  if (!NAME_RE.test(name || "")) throw new BadRequest("Nome de backup inválido.");
  const p = path.join(BACKUP_DIR, name);
  let ok = false;
  try { ok = fs.statSync(p).isFile(); } catch { /* não existe */ }
  if (!ok) throw new NotFound(name);
  return p;
}

export function usage(): { dataDir: string; bytes: number } {
  const size = (dir: string): number => {
    let total = 0;
    let ents: fs.Dirent[] = [];
    try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return 0; }
    for (const e of ents) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) total += size(full);
      else { try { total += fs.statSync(full).size; } catch { /* ignora */ } }
    }
    return total;
  };
  return { dataDir: YGG_DIR, bytes: size(YGG_DIR) };
}

/** Arquivos do mundo 3D guardados num backup (nome -> conteúdo). */
export function mundoDoBackup(file: string): Map<string, string> {
  const z = zipRead(fs.readFileSync(file));
  return new Map(MUNDO_ARQUIVOS.filter((n) => z.has(`mundo/${n}`)).map((n) => [n, z.get(`mundo/${n}`)!.toString("utf-8")]));
}

/** Imagens próprias guardadas num backup (nome do arquivo -> conteúdo). */
export function imagensDoBackup(file: string): Map<string, Buffer> {
  return new Map([...zipRead(fs.readFileSync(file))].filter(([n]) => n.startsWith("imagens/")).map(([n, b]) => [n.slice(8), b]));
}

export interface RestoreResult { added: number; replaced: number; skipped: number }

export function restore(store: WorkspaceStore, items: ItemsLike, file: string, replace = false): RestoreResult {
  let added = 0, replaced = 0, skipped = 0;
  let z: Map<string, Buffer>;
  try { z = zipRead(fs.readFileSync(file)); } catch (e) {
    if (e instanceof BadZipFile) throw new BadRequest(`Backup danificado: ${e.message}`);
    throw e;
  }
  const names = [...z.keys()];
  for (const n of names.filter((x) => x.startsWith("workspaces/") && x.endsWith(".json")).sort()) {
    const data = JSON.parse(z.get(n)!.toString("utf-8"));
    const doc = data.doc;
    const wid = checkId(doc?.id);
    if (store.docs.has(wid)) {
      if (replace) { store.save(wid, doc); replaced += 1; } else skipped += 1;
    } else {
      store.create("", "", null, "folder", doc);
      added += 1;
    }
  }
  for (const n of names.filter((x) => x.startsWith("items/") && x.endsWith(".json"))) {
    const kind = n.slice(6, -5);
    if (!(ITEM_KINDS as readonly string[]).includes(kind)) continue;
    const existing = itemsMap(items, kind);
    if (!existing) continue;
    const saved = JSON.parse(z.get(n)!.toString("utf-8")) as Record<string, Record<string, any>>;
    for (const [iid, data] of Object.entries(saved || {})) {
      if (!existing.has(iid) || replace) items.put(kind, data);
    }
  }
  return { added, replaced, skipped };
}

// ---------------------------------------------------------------------------
// Exportar / importar workspace
// ---------------------------------------------------------------------------
export function exportWorkspace(store: WorkspaceStore, items: ItemsLike, wid: string): Record<string, any> {
  const doc = deepCopy(store.get(wid).doc);
  const roleIds = new Set<string>((doc.nodes || []).map((n: any) => n?.roleId).filter(Boolean));
  const roleMap = itemsMap(items, "role") || new Map();
  const roles = [...roleIds].filter((r) => roleMap.has(r)).map((r) => roleMap.get(r));
  const routines = (itemsMap(items, "routine") ? items.list("routine") : []).filter((r) => r.workspaceId === wid);
  return { format: "yggdrasil-workspace", version: 1, exportedAt: nowIso(), workspace: doc, roles, routines };
}

export function importWorkspace(store: WorkspaceStore, items: ItemsLike, data: any): { id: string; name: string; note: string | null } {
  if (!data || typeof data !== "object" || data.format !== "yggdrasil-workspace"
      || !data.workspace || typeof data.workspace !== "object" || Array.isArray(data.workspace)) {
    throw new BadRequest("Arquivo não é uma exportação de workspace do Yggdrasil.");
  }
  let doc: Doc = deepCopy(data.workspace);
  const nodes: any[] = Array.isArray(doc.nodes) ? doc.nodes.filter((n: any) => n && typeof n === "object") : [];
  const mapping = new Map<string, string>(nodes.map((n) => [n.id, newId()]));
  for (const n of nodes) {
    n.id = mapping.get(n.id);
    if (Array.isArray(n.members) && n.members.length) n.members = n.members.map((m: string) => mapping.get(m) ?? m);
    delete n.resumeCommand;
  }
  doc.connections = (Array.isArray(doc.connections) ? doc.connections : [])
    .filter((c: any) => c && mapping.has(c.a) && mapping.has(c.b))
    .map((c: any) => ({ ...c, id: newId(), a: mapping.get(c.a), b: mapping.get(c.b) }));
  doc.floors = [];      // checkouts de andar não viajam no arquivo
  doc.nodes = nodes.filter((n) => (n.floor || "ground") === "ground");
  doc.id = newId();
  let note: string | null = null;
  if (doc.workingDirectory) {
    let isDir = false;
    try { isDir = fs.statSync(String(doc.workingDirectory)).isDirectory(); } catch { /* não existe */ }
    if (!isDir) {
      note = `A pasta original (${doc.workingDirectory}) não existe nesta máquina.`;
      doc.note = note;
      doc.workingDirectory = "";
    }
  }
  const taken = new Set([...store.docs.values()].map((d) => d.name));
  if (taken.has(doc.name)) doc.name = `${doc.name} (importado)`.slice(0, 80);
  doc = sanitizeDoc(doc, doc.id);
  const roles = itemsMap(items, "role") || new Map();
  for (const r of Array.isArray(data.roles) ? data.roles : []) {
    if (r?.id && !roles.has(r.id)) items.put("role", { ...r, workspaceId: null });
  }
  for (const src of Array.isArray(data.routines) ? data.routines : []) {
    if (!src || typeof src !== "object") continue;
    const rt: Record<string, any> = { ...src, id: newId(), workspaceId: doc.id, enabled: false, history: [] };
    if (rt.target && typeof rt.target === "object" && rt.target.terminalId) {
      rt.target = { ...rt.target, terminalId: mapping.get(rt.target.terminalId) ?? null };
    }
    items.put("routine", rt);
  }
  const r = store.create("", "", null, "folder", doc);
  return { id: r.doc.id, name: r.doc.name, note };
}
