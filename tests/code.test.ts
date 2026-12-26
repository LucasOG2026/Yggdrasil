/** Yggdrasil: arquivos, git e andares (worktrees) num repositório git temporário de verdade. */
import { tmpDir, waitFor } from "./helpers"; // precisa vir primeiro (YGG_DATA_DIR)
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ActivityLog } from "../src/main/core/activity";
import { BadRequest, Conflict, Forbidden } from "../src/main/core/errors";
import { EventBus } from "../src/main/core/events";
import { AppServer } from "../src/main/core/http";
import { CONFIRMATIONS, SESSION_TOKEN } from "../src/main/core/security";
import { registerCodeRoutes } from "../src/main/routes/code";
import * as bf from "../src/main/services/workspaces";
import * as code from "../src/main/services/code";

const sh = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf-8", windowsHide: true });
const write = (p: string, s: string) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, s, "utf-8"); };
const read = (p: string) => fs.readFileSync(p, "utf-8");

class NoTerms { removed: string[] = []; remove(tid: string) { this.removed.push(tid); } }

interface Env { store: bf.WorkspaceStore; fm: code.FloorManager; events: EventBus; doc: bf.Doc; repo: string; root: string }

function makeRepo(root: string): string {
  const r = path.join(root, "projeto");
  fs.mkdirSync(r);
  sh(r, "init", "-q", "-b", "main");
  sh(r, "config", "user.email", "t@t");
  sh(r, "config", "user.name", "Teste");
  sh(r, "config", "core.autocrlf", "false");
  write(path.join(r, "app.txt"), "linha 1\nlinha 2\n");
  write(path.join(r, ".gitignore"), "node_modules/\n.env\ndist/\n");
  sh(r, "add", ".");
  sh(r, "commit", "-qm", "inicial");
  write(path.join(r, ".env"), "SEGREDO=1\n");                         // ignorado, mas vai para o andar
  write(path.join(r, "node_modules", "lib", "index.js"), "x");
  write(path.join(r, "dist", "bundle.js"), "build");                   // build não vai
  return r;
}

let env: Env;

beforeEach(() => {
  // realpath: no Windows o tmpdir vem com nome curto (WINDOW~1), e o git devolve o nome longo.
  const root = fs.realpathSync.native(tmpDir("code"));
  code.setFloorsRoot(path.join(root, "floors"));
  const repo = makeRepo(root);
  const store = new bf.WorkspaceStore(path.join(root, "ws"));
  const events = new EventBus();
  const fm = new code.FloorManager(store, new NoTerms(), events);
  const doc = store.create("Projeto", repo).doc;
  env = { store, fm, events, doc, repo, root };
});

async function waitSeed(wid: string, fid: string): Promise<bf.Node> {
  const find = () => env.store.get(wid).doc.floors.find((x: bf.Node) => x.id === fid);
  const ok = await waitFor(() => ["done", "error"].includes(find()?.seed?.state), 20000);
  if (!ok) throw new Error("preparação do andar não terminou");
  return find();
}

const sep = process.platform === "win32";

describe.runIf(sep)("andares e git", () => {
  it("worktree: preparação, aterrissagem e exclusão", async () => {
    const { store, fm, doc, repo } = env;
    let f = await fm.create(doc.id, "Refatorar login");
    expect(f.kind).toBe("worktree");
    expect(f.branch).toBe("refatorar-login");
    expect(fs.statSync(f.path).isDirectory()).toBe(true);
    f = await waitSeed(doc.id, f.id);
    expect(f.seed.state).toBe("done");
    const fp = f.path;
    expect(read(path.join(fp, ".env"))).toBe("SEGREDO=1\n");
    expect(fs.existsSync(path.join(fp, "node_modules", "lib", "index.js"))).toBe(true);
    expect(fs.existsSync(path.join(fp, "dist"))).toBe(false);
    // trabalho no andar
    write(path.join(fp, "app.txt"), "linha 1\nlinha 2 do andar\n");
    let pv = await fm.landingPreview(doc.id, f.id, "main");
    expect(pv.floorDirty.length).toBeGreaterThan(0);
    expect(pv.canLand).toBe(false);
    sh(fp, "commit", "-qam", "muda linha 2");
    pv = await fm.landingPreview(doc.id, f.id, "main");
    expect(pv.canLand).toBe(true);
    expect(pv.commits.length).toBe(1);
    expect(pv.conflicts).toEqual([]);
    const r = await fm.land(doc.id, f.id, "main", true);
    expect(r.messages.join(" ")).toContain("mesclada em main");
    expect(read(path.join(repo, "app.txt"))).toContain("linha 2 do andar");
    expect(fs.existsSync(fp)).toBe(false);
    expect(sh(repo, "branch")).not.toContain("refatorar-login");
    expect(store.get(doc.id).doc.floors).toEqual([]);
  });

  it("detecta conflito na aterrissagem sem tocar no repositório", async () => {
    const { fm, doc, repo } = env;
    const f = await waitSeed(doc.id, (await fm.create(doc.id, "Conflito")).id);
    const fp = f.path;
    write(path.join(fp, "app.txt"), "linha 1\nversão do andar\n");
    sh(fp, "commit", "-qam", "andar");
    write(path.join(repo, "app.txt"), "linha 1\nversão do térreo\n");
    sh(repo, "commit", "-qam", "terreo");
    const before = sh(repo, "rev-parse", "HEAD");
    const pv = await fm.landingPreview(doc.id, f.id, "main");
    expect(pv.conflicts).toEqual(["app.txt"]);
    expect(pv.canLand).toBe(false);
    await expect(fm.land(doc.id, f.id, "main")).rejects.toBeInstanceOf(Conflict);
    expect(sh(repo, "rev-parse", "HEAD")).toBe(before);                 // nada mudou
    await fm.delete(doc.id, f.id);
    expect(fs.existsSync(fp)).toBe(false);
  });

  it("aterrissa numa branch fora do checkout usando merge-tree", async () => {
    const { fm, doc, repo } = env;
    sh(repo, "branch", "release");
    const f = await waitSeed(doc.id, (await fm.create(doc.id, "Feature")).id);
    write(path.join(f.path, "novo.txt"), "novo\n");
    sh(f.path, "add", ".");
    sh(f.path, "commit", "-qm", "novo arquivo");
    await fm.land(doc.id, f.id, "release", false, true);
    expect(sh(repo, "ls-tree", "--name-only", "release")).toContain("novo.txt");
    expect(fs.existsSync(path.join(repo, "novo.txt"))).toBe(false);     // o térreo (main) não foi tocado
    expect(fs.existsSync(f.path)).toBe(true);                           // keepFloor
    await fm.delete(doc.id, f.id);
  });

  it("andar por cópia (clone) aterrissa com fetch do clone", async () => {
    const { fm, doc, repo } = env;
    const f = await waitSeed(doc.id, (await fm.create(doc.id, "Copia", { mode: "copy" })).id);
    expect(f.kind).toBe("copy");
    write(path.join(f.path, "c.txt"), "c\n");
    sh(f.path, "add", ".");
    sh(f.path, "-c", "user.email=t@t", "-c", "user.name=T", "commit", "-qm", "c");
    const r = await fm.land(doc.id, f.id, "main", true);
    expect(r.messages.join(" ")).toContain("mesclada em main");
    expect(fs.existsSync(path.join(repo, "c.txt"))).toBe(true);
    expect(fs.existsSync(f.path)).toBe(false);
  });

  it("andar comum, status e nome repetido", async () => {
    const { fm, doc, repo, events } = env;
    const f = await fm.create(doc.id, "Rascunho", { mode: "plain" });
    expect(f.kind).toBe("plain");
    expect(f.path).toBe(repo);
    const st = fm.setStatus(doc.id, f.id, "Pronto para revisar", "review");
    expect(st.state).toBe("review");
    expect(events.since(0)[1].some((e) => e.kind === "toast" && String(e.text).includes("pronto para revisão"))).toBe(true);
    await expect(fm.create(doc.id, "Rascunho")).rejects.toBeInstanceOf(BadRequest);
    expect(fm.setStatus(doc.id, "ground", "térreo ok", "working").text).toBe("térreo ok");
    expect(() => fm.setStatus(doc.id, f.id, "x", "nada")).toThrow(BadRequest);
    // cópia dos nós do térreo para o andar, com cwd mapeado
    const tid = crypto.randomUUID();
    env.store.mutate(doc.id, (d) => { d.nodes.push({ id: tid, type: "terminal", kind: "powershell", cwd: path.join(repo, "sub"), x: 0, y: 0 }); });
    const g = await waitSeed(doc.id, (await fm.create(doc.id, "Com nós", { copyGround: true })).id);
    const copy = env.store.get(doc.id).doc.nodes.find((n: bf.Node) => n.floor === g.id);
    expect(copy.cwd).toBe(path.join(g.path, "sub"));
    await fm.delete(doc.id, g.id);
    expect(env.store.get(doc.id).doc.nodes.filter((n: bf.Node) => n.floor === g.id)).toEqual([]);
  });

  it("arquivos: guarda, leitura, escrita, operações, git e busca", async () => {
    const { doc, repo, root } = env;
    expect(() => code.guard(doc, path.join(root, "fora.txt"))).toThrow(Forbidden);
    expect(() => code.guard(doc, "relativo.txt")).toThrow(BadRequest);
    const listing = await code.listDir(doc, repo);
    const names = Object.fromEntries(listing.items.map((i) => [i.name, i]));
    expect(names.node_modules.dir).toBe(true);
    expect(names[".git"]).toBeUndefined();
    expect(names[".env"].git).toBe(null);                               // ignorado não aparece no status
    const r = code.readFile(doc, path.join(repo, "app.txt")) as any;
    expect(r.text).toBe("linha 1\nlinha 2\n");
    expect(r.encoding).toBe("utf-8");
    code.writeFile(doc, path.join(repo, "app.txt"), "linha 1\nmudou\n", r.mtime);
    expect(() => code.writeFile(doc, path.join(repo, "app.txt"), "x", r.mtime - 100)).toThrow(Conflict);
    const st = await code.gitState(doc, repo);
    expect(st.branch).toBe("main");
    expect(st.unstaged.map((u: any) => u.path)).toEqual(["app.txt"]);
    expect((await code.listDir(doc, repo)).items.find((i) => i.name === "app.txt")!.git).toBe("modified");
    expect((await code.gitDiff(doc, repo, "app.txt")).diff).toContain("+mudou");
    await code.gitAction(doc, repo, "stage", { files: ["app.txt"] });
    expect((await code.gitState(doc, repo)).staged.map((s: any) => s.path)).toEqual(["app.txt"]);
    await code.gitAction(doc, repo, "commit", { message: "muda app" });
    const log = await code.gitLog(doc, repo);
    expect(log.items[0].subject).toBe("muda app");
    expect((await code.gitShow(doc, repo, log.items[0].short)).diff).toContain("+mudou");
    await expect(code.gitShow(doc, repo, "zz; rm")).rejects.toBeInstanceOf(BadRequest);
    const found = (await code.search(doc, repo, "mudou", "content")).items as any[];
    expect(found.length).toBeGreaterThan(0);
    expect(found[0].line).toBe(2);
    expect(found[0].path).toBe(path.join(repo, "app.txt"));
    expect((await code.search(doc, repo, "app", "name")).items.length).toBeGreaterThan(0);
    expect((await code.search(doc, repo, "*.txt", "name")).items.map((i: any) => path.basename(i.path))).toContain("app.txt");
    // não versionado: diff via --no-index
    write(path.join(repo, "novo.md"), "olá\n");
    expect((await code.gitDiff(doc, repo, "novo.md", false, true)).diff).toContain("+olá");
    // branches
    await code.gitAction(doc, repo, "branch-create", { branch: "outra" });
    expect((await code.gitBranches(doc, repo)).items.find((b: any) => b.name === "outra")!.current).toBe(true);
    await expect(code.gitAction(doc, repo, "branch-create", { branch: "x y" })).rejects.toBeInstanceOf(BadRequest);
    await expect(code.gitAction(doc, repo, "nada")).rejects.toBeInstanceOf(BadRequest);
    // operações de arquivo
    expect((await code.fileOp(doc, "mkdir", path.join(repo, "pasta"))).path).toBe(path.join(repo, "pasta"));
    await code.fileOp(doc, "touch", path.join(repo, "pasta", "a.txt"));
    await expect(code.fileOp(doc, "touch", path.join(repo, "pasta", "a.txt"))).rejects.toBeInstanceOf(Conflict);
    expect((await code.fileOp(doc, "duplicate", path.join(repo, "pasta", "a.txt"))).path).toBe(path.join(repo, "pasta", "a (cópia).txt"));
    expect((await code.fileOp(doc, "duplicate", path.join(repo, "pasta", "a.txt"))).path).toBe(path.join(repo, "pasta", "a (cópia 2).txt"));
    await code.fileOp(doc, "rename", path.join(repo, "pasta", "a.txt"), path.join(repo, "pasta", "b.txt"));
    expect(fs.existsSync(path.join(repo, "pasta", "b.txt"))).toBe(true);
    await expect(code.fileOp(doc, "trash", repo)).rejects.toBeInstanceOf(Forbidden);
  });

  it("codificações: BOM, cp1252 e CRLF preservados", () => {
    const { doc, repo } = env;
    const p = path.join(repo, "win.txt");
    fs.writeFileSync(p, Buffer.from([0x63, 0x61, 0x66, 0xE9, 0x20, 0x80, 0x0D, 0x0A, 0x78])); // "café €\r\nx" em cp1252
    const r = code.readFile(doc, p) as any;
    expect(r).toMatchObject({ text: "café €\nx", encoding: "cp1252", eol: "\r\n" });
    code.writeFile(doc, p, r.text + "ç", r.mtime, r.encoding, r.eol);
    expect([...fs.readFileSync(p)]).toEqual([0x63, 0x61, 0x66, 0xE9, 0x20, 0x80, 0x0D, 0x0A, 0x78, 0xE7]);
    const q = path.join(repo, "bom.txt");
    code.writeFile(doc, q, "olá", null, "utf-8-sig");
    expect([...fs.readFileSync(q).subarray(0, 3)]).toEqual([0xEF, 0xBB, 0xBF]);
    expect(code.readFile(doc, q)).toMatchObject({ text: "olá", encoding: "utf-8-sig" });
    fs.writeFileSync(path.join(repo, "bin.dat"), Buffer.from([1, 0, 2]));
    expect(code.readFile(doc, path.join(repo, "bin.dat"))).toMatchObject({ binary: true });
  });

  it("pasta sem git: andar comum com aviso e busca por conteúdo sem git", async () => {
    const { store, fm, root } = env;
    const plain = path.join(root, "solto");
    write(path.join(plain, "sub", "x.txt"), "abc\nprocura aqui\n");
    const d = store.create("Solto", plain).doc;
    const f = await fm.create(d.id, "Andar");
    expect(f.kind).toBe("plain");
    expect(f.note).toContain("não é um repositório git");
    const found = (await code.search(d, plain, "PROCURA", "content")).items as any[];
    expect(found).toEqual([{ path: path.join(plain, "sub", "x.txt"), line: 2, text: "procura aqui" }]);
    expect((await code.gitState(d, plain)).repo).toBe(false);
  });

  it("mapPath leva caminhos do térreo para o andar", () => {
    const { fm, doc, repo } = env;
    const floor = { id: "f1", path: "D:\\andar", basePath: repo };
    expect(fm.mapPath(doc, floor, path.join(repo, "a", "b"))).toBe("D:\\andar\\a\\b");
    expect(fm.mapPath(doc, floor, repo)).toBe("D:\\andar");
    expect(fm.mapPath(doc, floor, "Z:\\fora")).toBe("D:\\andar");
    expect(fm.mapPath(doc, { id: "ground", path: repo }, "")).toBe(repo);
  });

  it("attachCode pendura o FloorManager no contexto", () => {
    const ctx: any = { workspaces: env.store, terminals: new NoTerms(), activity: new ActivityLog(), events: new EventBus(), agents: {} };
    const fm = code.attachCode(ctx);
    expect(ctx.floors).toBe(fm);
    expect(ctx.agents.floors).toBe(fm);
  });
});

describe.runIf(sep)("API HTTP", () => {
  const port = 20000 + Math.floor(Math.random() * 20000);
  let server: AppServer;
  let deps: { workspaces: bf.WorkspaceStore; floors: code.FloorManager; activity: ActivityLog };
  const base = `http://127.0.0.1:${port}`;
  const api = async (method: string, p: string, body?: unknown) => {
    const r = await fetch(base + p, { method, headers: { "X-Ygg-Token": SESSION_TOKEN, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await r.text();
    let data: any = text;
    try { data = JSON.parse(text); } catch { /* raw */ }
    return { status: r.status, data, type: r.headers.get("content-type") };
  };

  beforeAll(async () => {
    server = new AppServer(port, tmpDir("renderer"));
    deps = { workspaces: env.store, floors: env.fm, activity: new ActivityLog() };
    registerCodeRoutes(server, deps);
    await server.listen("127.0.0.1");
  });
  afterAll(async () => { await server.close(); });
  beforeEach(() => { deps.workspaces = env.store; deps.floors = env.fm; });

  it("arquivos, git, confirmação e andares", async () => {
    const { doc, repo } = env;
    const q = (p: string) => `ws=${doc.id}&path=${encodeURIComponent(p)}`;
    const ls = await api("GET", `/api/ygg/fs/list?${q(repo)}`);
    expect(ls.status).toBe(200);
    expect(ls.data.items.map((i: any) => i.name)).toContain("app.txt");
    expect((await api("GET", `/api/ygg/fs/list?${q(env.root)}`)).status).toBe(403);
    expect((await api("GET", `/api/ygg/fs/list?ws=${doc.id}`)).status).toBe(422);
    expect((await api("GET", `/api/ygg/fs/list?ws=x&path=C:\\`)).status).toBe(400);
    const rd = await api("GET", `/api/ygg/fs/read?${q(path.join(repo, "app.txt"))}`);
    expect(rd.data.text).toBe("linha 1\nlinha 2\n");
    expect((await api("GET", `/api/ygg/fs/read?${q(path.join(repo, "nao.txt"))}`)).status).toBe(404);
    const raw = await api("GET", `/api/ygg/fs/raw?${q(path.join(repo, "app.txt"))}`);
    expect(raw.status).toBe(200);
    expect(raw.type).toContain("text/plain");
    expect(raw.data).toBe("linha 1\nlinha 2\n");
    const wr = await api("POST", "/api/ygg/fs/write", { ws: doc.id, path: path.join(repo, "app.txt"), text: "novo\n", mtime: rd.data.mtime });
    expect(wr.status).toBe(200);
    expect((await api("POST", "/api/ygg/fs/write", { ws: doc.id, path: path.join(repo, "app.txt"), text: "x", mtime: rd.data.mtime })).status).toBe(409);
    expect((await api("GET", `/api/ygg/fs/search?ws=${doc.id}&root=${encodeURIComponent(repo)}&q=novo&mode=content`)).data.items.length).toBe(1);
    const st = await api("GET", `/api/ygg/git/state?${q(repo)}`);
    expect(st.data).toMatchObject({ repo: true, branch: "main", merging: false });
    expect((await api("GET", `/api/ygg/git/diff?${q(repo)}&file=app.txt&staged=false`)).data.diff).toContain("+novo");
    // descartar exige nonce
    const discard = { ws: doc.id, path: repo, op: "discard", files: ["app.txt"] };
    expect((await api("POST", "/api/ygg/git/action", discard)).status).toBe(428);
    const nonce = CONFIRMATIONS.issue("yggdrasil_git", `${doc.id}:discard`);
    expect((await api("POST", "/api/ygg/git/action", { ...discard, nonce })).data).toEqual({ ok: true, output: "" });
    expect(read(path.join(repo, "app.txt"))).toBe("linha 1\nlinha 2\n");
    expect((await api("GET", `/api/ygg/git/log?${q(repo)}&n=5`)).data.items.length).toBe(1);
    expect((await api("GET", `/api/ygg/git/branches?${q(repo)}`)).data.items[0]).toMatchObject({ name: "main", current: true });
    expect((await api("GET", "/api/ygg/ides")).data.items.map((i: any) => i.id)).toContain("explorer");
    // andares
    const f = (await api("POST", `/api/ygg/workspaces/${doc.id}/floors`, { name: "Via API" })).data;
    expect(f).toMatchObject({ kind: "worktree", branch: "via-api" });
    await waitSeed(doc.id, f.id);
    expect((await api("POST", `/api/ygg/workspaces/${doc.id}/floors`, { name: "via api" })).status).toBe(400);
    expect((await api("PUT", `/api/ygg/workspaces/${doc.id}/floors/${f.id}/status`, { text: "ok", state: "done" })).data)
      .toMatchObject({ text: "ok", state: "done", progress: null });
    const pv = await api("GET", `/api/ygg/workspaces/${doc.id}/floors/${f.id}/landing?into=main`);
    expect(pv.data.srcRef).toBeUndefined();
    expect(pv.data).toMatchObject({ branch: "via-api", target: "main", canLand: true, commits: [] });
    expect((await api("POST", `/api/ygg/workspaces/${doc.id}/floors/${f.id}/land`, {})).status).toBe(428);
    expect((await api("POST", `/api/ygg/workspaces/${doc.id}/floors/${f.id}/delete`, { nonce: "errado" })).status).toBe(428);
    const dn = CONFIRMATIONS.issue("yggdrasil_floor", `${doc.id}:${f.id}:delete`);
    const del = await api("POST", `/api/ygg/workspaces/${doc.id}/floors/${f.id}/delete`, { nonce: dn });
    expect(del.data.ok).toBe(true);
    expect(del.data.messages).toContain("Branch via-api removida.");
    expect((await api("POST", `/api/ygg/workspaces/${doc.id}/floors/${f.id}/pr`, { op: "merge" })).status).toBe(428);
  });
});
