// Nó de arquivos do Yggdrasil: árvore, editor (CodeMirror), alterações git, histórico e busca.
import { EditorView, EditorState, Compartment, basicSetup, keymap, indentWithTab, languages, oneDark } from "/static/vendor/cm/codemirror.js";
import { api, authFetch } from "../api.js";
import { h, clear, toast, toastError, confirmDialog, openModal } from "../ui.js";
import { ic } from "./icons.js";

const GIT_CLASS = { modified: "m", added: "a", deleted: "d", untracked: "u", renamed: "r", conflicted: "c" };
const IMG = /\.(png|jpe?g|gif|webp|svg|bmp|ico)$/i;
const MEDIA = /\.(mp4|webm|mp3|wav|ogg|m4a)$/i;
const base = (p) => p.split(/[\\/]/).filter(Boolean).pop() || p;
const rel = (root, p) => (p.toLowerCase().startsWith(root.toLowerCase()) ? p.slice(root.length).replace(/^[\\/]/, "") : p);
const join = (a, b) => `${a.replace(/[\\/]+$/, "")}\\${b}`;

const cmTheme = EditorView.theme({
  "&": { height: "100%", fontSize: "calc(13px * var(--letra))", background: "var(--terminal)" },
  ".cm-scroller": { fontFamily: "var(--font-mono)", lineHeight: "1.5" },
  ".cm-gutters": { background: "var(--terminal)", border: "0", color: "#93A09A" },
  ".cm-activeLineGutter, .cm-activeLine": { background: "#FFFFFF0A" },
}, { dark: true });

function langFor(name) {
  const lower = name.toLowerCase();
  const ext = lower.includes(".") ? lower.split(".").pop() : "";
  return languages.find((d) => (d.filename && d.filename.test(name)) || (ext && d.extensions.includes(ext))) || null;
}

export function renderDiff(text) {
  const pre = h("pre.yg-diff");
  if (!text?.trim()) { pre.append(h("span.yg-dim", "Sem diferenças.")); return pre; }
  for (const line of text.split("\n")) {
    const cls = line.startsWith("+++") || line.startsWith("---") || line.startsWith("diff ") || line.startsWith("index ") ? "meta"
      : line.startsWith("@@") ? "hunk" : line.startsWith("+") ? "add" : line.startsWith("-") ? "del" : "";
    pre.append(h(`span.yg-dl${cls ? "." + cls : ""}`, line || " "), "\n");
  }
  return pre;
}

export class FilesView {
  constructor(host, node, app) {
    this.host = host;
    this.node = node;
    this.app = app;
    this.tab = "files";
    this.open = [];            // abas do editor: {path, text, saved, mtime, encoding, eol, view?, kind}
    this.active = null;
    this.expanded = new Set([node.root]);
    this.cache = new Map();
    this.build();
    this.refreshTree();
    // Agentes mexem nos arquivos o tempo todo: git a cada 4 s e árvore a cada 8 s (só com o painel à vista).
    this.ticks = 0;
    this.timer = setInterval(() => {
      if (document.hidden || !this.naTela()) return;
      this.ticks++;
      if (this.tab === "files" && this.ticks % 2 === 0) this.softRefreshTree();
      if (this.tab !== "log" && this.tab !== "search") this.refreshGit(true);
    }, 4000);
  }

  /** O painel aparece, ao menos em parte, na área visível do canvas? */
  naTela() {
    if (!this.host.isConnected) return false;
    const a = this.host.getBoundingClientRect(), b = this.app.viewport.getBoundingClientRect();
    return a.right > b.left && a.left < b.right && a.bottom > b.top && a.top < b.bottom;
  }

  async softRefreshTree() {
    const before = JSON.stringify([...this.cache.entries()].map(([k, v]) => [k, v.map((i) => i.name + i.git)]));
    await Promise.all([...this.expanded].map((d) => this.load(d).catch(() => this.expanded.delete(d))));
    const after = JSON.stringify([...this.cache.entries()].map(([k, v]) => [k, v.map((i) => i.name + i.git)]));
    if (before !== after && this.tab === "files") this.renderTree();
  }

  get ws() { return this.app.doc.id; }
  q(path) { return `ws=${encodeURIComponent(this.ws)}&path=${encodeURIComponent(path)}`; }

  build() {
    this.tabs = h("div.yg-ft-tabs");
    const tab = (id, label) => {
      const b = h("button.yg-ft-tab", { type: "button", dataset: { t: id } }, h("span", label));
      b.addEventListener("click", () => this.setTab(id));
      return b;
    };
    this.badge = h("span.yg-ft-badge");
    const changes = tab("git", "Alterações");
    changes.append(this.badge);
    this.tabs.append(tab("files", "Arquivos"), changes, tab("log", "Histórico"), tab("search", "Busca"),
      h("span.yg-flex"),
      this.iconBtn("restart", "Atualizar", () => this.refreshAll()),
      this.iconBtn("code", "Abrir no VS Code", () => this.openIn(this.node.root, "code")),
      this.iconBtn("folder", "Abrir no Explorador", () => this.openIn(this.node.root, "explorer")));
    this.side = h("div.yg-ft-side");
    this.main = h("div.yg-ft-main");
    this.body = h("div.yg-ft-body", this.side, this.main);
    this.host.append(h("div.yg-ft", this.tabs, this.body));
    this.host.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "s") { e.preventDefault(); e.stopPropagation(); this.save(); }
    });
    this.setTab("files");
  }

  iconBtn(iconName, title, fn) {
    const b = h("button.yg-hbtn", { type: "button", title, "aria-label": title }, ic(iconName));
    b.addEventListener("pointerdown", (e) => e.stopPropagation());
    b.addEventListener("click", (e) => { e.stopPropagation(); fn(e); });
    return b;
  }

  setTab(t) {
    this.tab = t;
    this.tabs.querySelectorAll(".yg-ft-tab").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.t === t)));
    if (t === "files") { this.renderTree(); this.renderEditor(); }
    else if (t === "git") this.refreshGit();
    else if (t === "log") this.refreshLog();
    else this.renderSearch();
  }

  refreshAll() { this.cache.clear(); this.refreshTree(); this.refreshGit(true); }

  async openIn(path, ide) { try { await api.post("/api/ygg/open", { ws: this.ws, path, ide }); } catch (err) { toastError(err); } }

  // -- árvore ------------------------------------------------------------
  async load(dir) {
    const r = await api.get(`/api/ygg/fs/list?${this.q(dir)}`);
    this.cache.set(dir, r.items);
    return r.items;
  }

  async refreshTree() {
    try {
      await Promise.all([...this.expanded].map((d) => this.load(d).catch(() => this.expanded.delete(d))));
    } catch (err) { this.treeError = err.message; }
    if (this.tab === "files") this.renderTree();
    this.refreshGit(true);
  }

  renderTree() {
    const root = this.node.root;
    const tree = h("div.yg-tree", { role: "tree" });
    const walk = (dir, depth) => {
      for (const it of this.cache.get(dir) || []) {
        const open = this.expanded.has(it.path);
        const row = h(`div.yg-tree-row${it.git ? ".g-" + GIT_CLASS[it.git] : ""}${this.active?.path === it.path ? ".active" : ""}`,
          { role: "treeitem", style: { paddingLeft: `${8 + depth * 14}px` }, title: it.path },
          it.dir ? h("span.yg-tree-caret", open ? "▾" : "▸") : h("span.yg-tree-caret"),
          ic(it.dir ? "folder" : "note"), h("span.yg-tree-name", it.name),
          it.git ? h("span.yg-tree-git", { title: it.git }, it.git[0].toUpperCase()) : null);
        row.addEventListener("click", async () => {
          if (it.dir) {
            if (open) this.expanded.delete(it.path);
            else { this.expanded.add(it.path); if (!this.cache.has(it.path)) await this.load(it.path).catch(toastError); }
            this.renderTree();
          } else this.openFile(it.path);
        });
        row.addEventListener("contextmenu", (e) => { e.preventDefault(); e.stopPropagation(); this.itemMenu(it, e.clientX, e.clientY); });
        tree.append(row);
        if (it.dir && open) walk(it.path, depth + 1);
      }
    };
    walk(root, 0);
    const head = h("div.yg-tree-head", h("span.yg-tree-root", { title: root }, base(root)),
      this.iconBtn("plus", "Novo arquivo", () => this.newItem(root, "touch")),
      this.iconBtn("folder", "Nova pasta", () => this.newItem(root, "mkdir")));
    head.addEventListener("contextmenu", (e) => { e.preventDefault(); e.stopPropagation(); this.itemMenu({ path: root, dir: true, name: base(root), root: true }, e.clientX, e.clientY); });
    clear(this.side, head, this.treeError ? h("p.yg-err", this.treeError) : null, tree);
  }

  itemMenu(it, x, y) {
    const dir = it.dir ? it.path : it.path.replace(/[\\/][^\\/]+$/, "");
    this.app.menu([
      ...(it.dir ? [] : [{ label: "Abrir", onClick: () => this.openFile(it.path) }]),
      { label: "Novo arquivo aqui", onClick: () => this.newItem(dir, "touch") },
      { label: "Nova pasta aqui", onClick: () => this.newItem(dir, "mkdir") },
      "-",
      ...(it.root ? [] : [{ label: "Renomear", onClick: () => this.rename(it) },
        { label: "Duplicar", onClick: () => this.op("duplicate", it.path) }]),
      { label: "Copiar caminho", onClick: () => navigator.clipboard?.writeText(it.path).then(() => toast("Caminho copiado.")) },
      { label: "Copiar caminho relativo", onClick: () => navigator.clipboard?.writeText(rel(this.node.root, it.path)) },
      { label: "Mostrar no Explorador", onClick: () => this.openIn(it.path, "explorer") },
      { label: "Abrir no VS Code", onClick: () => this.openIn(it.path, "code") },
      ...(it.dir ? [{ label: "Usar como raiz deste painel", onClick: () => this.app.mutate(() => { this.node.root = it.path; this.node.title = base(it.path); }) }] : []),
      ...(it.root ? [] : ["-", { label: "Enviar para a Lixeira", danger: true, onClick: () => this.trash(it) }]),
    ], x, y);
  }

  async op(op, path, to) {
    try {
      const r = await api.post("/api/ygg/fs/op", { ws: this.ws, op, path, to });
      this.cache.clear(); await this.refreshTree();
      return r;
    } catch (err) { toastError(err); return null; }
  }

  newItem(dir, op) {
    const name = h("input.yg-input", { placeholder: op === "mkdir" ? "nome-da-pasta" : "arquivo.ext" });
    openModal({
      title: op === "mkdir" ? "Nova pasta" : "Novo arquivo",
      body: h("div.yg-form", h("p.yg-dim", dir), h("label", "Nome", name)),
      actions: [{ label: "Cancelar", kind: "ghost" }, { label: "Criar", kind: "primary", onClick: async () => {
        const v = name.value.trim();
        if (!v || /[\\/:*?"<>|]/.test(v)) { toast("Nome inválido.", "err"); return false; }
        this.expanded.add(dir);
        const r = await this.op(op, join(dir, v));
        if (r && op === "touch") this.openFile(r.path);
      } }],
    });
  }

  rename(it) {
    const name = h("input.yg-input", { value: it.name });
    openModal({
      title: `Renomear ${it.name}`,
      body: h("div.yg-form", h("label", "Novo nome", name)),
      actions: [{ label: "Cancelar", kind: "ghost" }, { label: "Renomear", kind: "primary", onClick: async () => {
        const v = name.value.trim();
        if (!v || v === it.name) return;
        const to = join(it.path.replace(/[\\/][^\\/]+$/, ""), v);
        const r = await this.op("rename", it.path, to);
        const tab = this.open.find((t) => t.path === it.path);
        if (r && tab) { tab.path = r.path; this.renderEditor(); }
      } }],
    });
  }

  async trash(it) {
    if (!await confirmDialog({ title: `Enviar "${it.name}" para a Lixeira?`, message: "Dá para restaurar pela Lixeira do Windows.", confirmLabel: "Enviar para a Lixeira" })) return;
    await this.op("trash", it.path);
    this.closeTab(this.open.find((t) => t.path === it.path), true);
  }

  // -- editor ------------------------------------------------------------
  async openFile(path, line) {
    this.setTabSilently("files");
    let tab = this.open.find((t) => t.path === path);
    if (!tab) {
      tab = { path };
      if (IMG.test(path) || MEDIA.test(path)) {
        tab.kind = IMG.test(path) ? "image" : "media";
        try {
          const res = await authFetch(`/api/ygg/fs/raw?${this.q(path)}`);
          if (!res.ok) throw new Error((await res.json()).detail);
          tab.url = URL.createObjectURL(await res.blob());
        } catch (err) { toastError(err); return; }
      } else {
        try {
          const r = await api.get(`/api/ygg/fs/read?${this.q(path)}`);
          if (r.binary) { tab.kind = "binary"; tab.size = r.size; tab.tooLarge = r.tooLarge; }
          else Object.assign(tab, { kind: "text", text: r.text, saved: r.text, mtime: r.mtime, encoding: r.encoding, eol: r.eol });
        } catch (err) { toastError(err); return; }
      }
      this.open.push(tab);
    }
    this.active = tab;
    this.renderEditor();
    if (line && tab.view) {
      const l = tab.view.state.doc.line(Math.min(line, tab.view.state.doc.lines));
      tab.view.dispatch({ selection: { anchor: l.from }, scrollIntoView: true });
      tab.view.focus();
    }
    if (this.tab === "files") this.renderTree();
  }

  setTabSilently(t) {
    if (this.tab === t) return;
    this.tab = t;
    this.tabs.querySelectorAll(".yg-ft-tab").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.t === t)));
    this.renderTree();
  }

  async closeTab(tab, force = false) {
    if (!tab) return;
    if (!force && tab.kind === "text" && tab.text !== tab.saved
      && !await confirmDialog({ title: "Alterações não salvas", message: `Descartar as alterações não salvas em ${base(tab.path)}?`, confirmLabel: "Descartar" })) return;
    tab.view?.destroy();
    if (tab.url) URL.revokeObjectURL(tab.url);
    this.open = this.open.filter((t) => t !== tab);
    if (this.active === tab) this.active = this.open[this.open.length - 1] || null;
    this.renderEditor();
  }

  renderEditor() {
    if (this.tab !== "files") return;
    const strip = h("div.yg-ed-tabs", this.open.map((t) => {
      const dirty = t.kind === "text" && t.text !== t.saved;
      const el = h(`div.yg-ed-tab${t === this.active ? ".active" : ""}`, { title: t.path }, h("span", base(t.path)), dirty ? h("span.yg-ed-dot", "●") : null,
        this.iconBtn("x", "Fechar", () => this.closeTab(t)));
      el.addEventListener("click", () => { this.active = t; this.renderEditor(); this.renderTree(); });
      el.addEventListener("auxclick", (e) => { if (e.button === 1) this.closeTab(t); });
      return el;
    }));
    const pane = h("div.yg-ed-pane");
    const t = this.active;
    if (!t) pane.append(h("div.yg-ed-empty", h("p", "Abra um arquivo na árvore."), h("p.yg-dim", "Ctrl+S salva. O botão direito mostra mais ações.")));
    else if (t.kind === "image") pane.append(h("div.yg-ed-media", h("img", { src: t.url, alt: base(t.path) })));
    else if (t.kind === "media") pane.append(h("div.yg-ed-media", h(/\.(mp3|wav|ogg|m4a)$/i.test(t.path) ? "audio" : "video", { src: t.url, controls: true })));
    else if (t.kind === "binary") pane.append(h("div.yg-ed-empty", h("p", t.tooLarge ? "Arquivo grande demais para o editor." : "Arquivo binário."),
      h("button.yg-btn", { type: "button", onclick: () => this.openIn(t.path, "explorer") }, ic("folder"), "Mostrar no Explorador")));
    else {
      if (!t.view) this.makeView(t);
      pane.append(t.view.dom);
      const bar = h("div.yg-ed-status", h("span.yg-mono", rel(this.node.root, t.path)), h("span.yg-flex"),
        h("span.yg-dim", `${t.encoding || "utf-8"}, ${t.eol === "\r\n" ? "CRLF" : "LF"}`),
        h("button.yg-btn.sm", { type: "button", disabled: t.text === t.saved, onclick: () => this.save() }, "Salvar"));
      pane.append(bar);
    }
    clear(this.main, strip, pane);
  }

  makeView(t) {
    const lang = new Compartment();
    t.view = new EditorView({
      state: EditorState.create({
        doc: t.text,
        extensions: [basicSetup, oneDark, cmTheme, keymap.of([indentWithTab, { key: "Mod-s", run: () => { this.save(); return true; } }]),
          lang.of([]), EditorView.updateListener.of((u) => {
            if (!u.docChanged) return;
            const was = t.text === t.saved;
            t.text = u.state.doc.toString();
            if (was !== (t.text === t.saved)) this.renderTabsOnly();
          })],
      }),
    });
    const desc = langFor(base(t.path));
    if (desc) desc.load().then((support) => t.view?.dispatch({ effects: lang.reconfigure(support) })).catch(() => {});
  }

  renderTabsOnly() {
    this.main.querySelectorAll(".yg-ed-tab").forEach((el, i) => {
      const t = this.open[i];
      if (!t) return;
      const dirty = t.kind === "text" && t.text !== t.saved;
      el.querySelector(".yg-ed-dot")?.remove();
      if (dirty) el.insertBefore(h("span.yg-ed-dot", "●"), el.lastChild);
    });
    const btn = this.main.querySelector(".yg-ed-status .yg-btn");
    if (btn && this.active) btn.disabled = this.active.text === this.active.saved;
  }

  async save(force = false) {
    const t = this.active;
    if (!t || t.kind !== "text" || t.text === t.saved) return;
    try {
      const r = await api.post("/api/ygg/fs/write", { ws: this.ws, path: t.path, text: t.text, mtime: force ? null : t.mtime, encoding: t.encoding, eol: t.eol });
      t.saved = t.text; t.mtime = r.mtime;
      this.renderTabsOnly();
      this.refreshGit(true);
    } catch (err) {
      if (err.status === 409 && await confirmDialog({ title: "O arquivo mudou no disco", message: `${base(t.path)} foi alterado por outro programa ou agente depois que você abriu. Sobrescrever com a sua versão?`, confirmLabel: "Sobrescrever", risk: "high" })) this.save(true);
      else if (err.status !== 409) toastError(err);
    }
  }

  // -- git ---------------------------------------------------------------
  async refreshGit(quiet = false) {
    try { this.git = await api.get(`/api/ygg/git/state?${this.q(this.node.root)}`); } catch (err) { if (!quiet) toastError(err); return; }
    const n = this.git.repo ? this.git.staged.length + this.git.unstaged.length + this.git.untracked.length + this.git.conflicts.length : 0;
    const sig = JSON.stringify(this.git);
    this.badge.textContent = n ? String(n) : "";
    if (this.tab === "git" && (!quiet || sig !== this.lastSig) && !this.side.contains(document.activeElement)) this.renderGit();
    this.lastSig = sig;
  }

  async gitDo(op, extra = {}, { confirmMsg, nonce } = {}) {
    try {
      if (confirmMsg && !await confirmDialog({ title: "Confirmar", message: confirmMsg, risk: "high", confirmLabel: "Confirmar" })) return null;
      const body = { ws: this.ws, path: this.node.root, op, ...extra };
      if (nonce) body.nonce = (await api.post("/api/confirm", { action: "yggdrasil_git", target: `${this.ws}:${op}` })).nonce;
      const r = await api.post("/api/ygg/git/action", body);
      if (r.output && ["pull", "push", "fetch", "commit"].includes(op)) toast(r.output.split("\n").slice(-2).join(" ") || "Feito.");
      if (this.tab === "git") clear(this.main, h("div.yg-ed-empty", h("p.yg-dim", "Clique num arquivo para ver o diff.")));
      this.cache.clear();
      await this.refreshTree();
      return r;
    } catch (err) { toastError(err); return null; }
  }

  renderGit() {
    const g = this.git;
    if (!g) { clear(this.side, h("p.yg-dim", "Carregando…")); return; }
    if (!g.repo) { clear(this.side, h("p.yg-dim", "Esta pasta não é um repositório git.")); clear(this.main); return; }
    const fileRow = (f, group) => {
      const row = h(`div.yg-tree-row.g-${f.code === "?" ? "u" : f.code === "D" ? "d" : f.code === "A" ? "a" : f.code === "U" ? "c" : "m"}`,
        { title: f.path }, h("span.yg-tree-git", f.code), h("span.yg-tree-name", base(f.path)), h("span.yg-dim.yg-tree-dir", f.path.includes("/") ? f.path.replace(/\/[^/]+$/, "") : ""),
        group === "staged" ? this.iconBtn("minus", "Tirar do stage", () => this.gitDo("unstage", { files: [f.path] }))
          : this.iconBtn("plus", "Adicionar ao stage", () => this.gitDo("stage", { files: [f.path] })),
        group !== "staged" && group !== "conflicts" ? this.iconBtn("trash", "Descartar alterações", () => this.gitDo("discard", { files: [f.path], untracked: group === "untracked" },
          { confirmMsg: group === "untracked" ? `Enviar ${f.path} para a Lixeira?` : `Descartar as alterações em ${f.path}? Isso não pode ser desfeito pelo git.`, nonce: true })) : null);
      row.addEventListener("click", () => this.showDiff(f.path, group));
      return row;
    };
    const section = (title, list, group, actions) => list.length ? [h("div.yg-git-sec", h("span", `${title} (${list.length})`), h("span.yg-flex"), actions), ...list.map((f) => fileRow(f, group))] : [];
    const msg = h("textarea.yg-input.yg-git-msg", { rows: "3", placeholder: `Mensagem do commit (Ctrl+Enter) em ${g.branch || "HEAD"}` });
    const commit = async () => {
      if (!msg.value.trim()) { msg.focus(); return; }
      const all = !g.staged.length;
      if (all && !g.unstaged.length) { toast("Nada para commitar.", "err"); return; }
      const r = await this.gitDo("commit", { message: msg.value, all });
      if (r) msg.value = "";
    };
    msg.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); commit(); } });
    const branchBtn = h("button.yg-btn.sm", { type: "button", title: "Trocar de branch" }, ic("chevronDown"), g.branch || "(detached)");
    branchBtn.addEventListener("click", (e) => this.branchMenu(e.currentTarget));
    clear(this.side,
      h("div.yg-git-head", branchBtn,
        g.upstream ? h("span.yg-dim", `↑${g.ahead} ↓${g.behind}`) : h("span.yg-dim", "sem upstream"),
        h("span.yg-flex"),
        this.iconBtn("download", "Pull (--ff-only)", () => this.gitDo("pull")),
        this.iconBtn("up", "Push", () => this.gitDo("push", {}, { confirmMsg: `Enviar ${g.branch} para o remoto (git push)?` })),
        this.iconBtn("restart", "Fetch", () => this.gitDo("fetch"))),
      g.merging ? h("div.yg-git-warn", "Mesclagem em andamento.", h("button.yg-btn.sm", { type: "button", onclick: () => this.gitDo("merge-abort", {}, { confirmMsg: "Abortar a mesclagem em andamento?" }) }, "Abortar")) : null,
      msg,
      h("div.yg-git-actions", h("button.yg-btn.primary.sm", { type: "button", onclick: commit }, g.staged.length ? `Commit (${g.staged.length})` : "Commit de tudo"),
        h("button.yg-btn.sm", { type: "button", onclick: () => this.gitDo("stash", { message: msg.value || undefined }) }, "Stash")),
      ...section("Conflitos", g.conflicts, "conflicts"),
      ...section("No stage", g.staged, "staged", this.iconBtn("minus", "Tirar tudo do stage", () => this.gitDo("unstage"))),
      ...section("Alterados", g.unstaged, "unstaged", this.iconBtn("plus", "Adicionar tudo", () => this.gitDo("stage", { files: g.unstaged.map((f) => f.path) }))),
      ...section("Novos", g.untracked, "untracked", this.iconBtn("plus", "Adicionar todos", () => this.gitDo("stage", { files: g.untracked.map((f) => f.path) }))),
      !(g.staged.length + g.unstaged.length + g.untracked.length + g.conflicts.length) ? h("p.yg-dim.yg-pad", "Nenhuma alteração.") : null,
      g.stashes?.length ? h("div.yg-git-sec", h("span", `Stashes (${g.stashes.length})`)) : null,
      ...(g.stashes || []).map((s) => {
        const [ref, subject, when] = s.split("|");
        return h("div.yg-tree-row", h("span.yg-tree-name", subject), h("span.yg-dim", when),
          this.iconBtn("play", "Aplicar e remover (pop)", () => this.gitDo("stash-pop", { ref })),
          this.iconBtn("trash", "Descartar stash", () => this.gitDo("stash-drop", { ref }, { confirmMsg: `Descartar ${ref}?` })));
      }));
    if (!this.main.querySelector(".yg-diff")) clear(this.main, h("div.yg-ed-empty", h("p.yg-dim", "Clique num arquivo para ver o diff.")));
  }

  async showDiff(file, group) {
    try {
      const r = await api.get(`/api/ygg/git/diff?${this.q(this.node.root)}&file=${encodeURIComponent(file)}&staged=${group === "staged"}&untracked=${group === "untracked"}`);
      clear(this.main, h("div.yg-diff-head", h("span.yg-mono", file), h("span.yg-flex"),
        h("button.yg-btn.sm", { type: "button", onclick: () => this.openFile(join(this.git.root.replace(/\//g, "\\"), file.replace(/\//g, "\\"))) }, "Abrir arquivo")), renderDiff(r.diff));
    } catch (err) { toastError(err); }
  }

  async branchMenu(anchor) {
    let items = [];
    try { items = (await api.get(`/api/ygg/git/branches?${this.q(this.node.root)}`)).items; } catch (err) { toastError(err); return; }
    const r = anchor.getBoundingClientRect();
    this.app.menu([{ header: "Branches locais" },
      ...items.filter((b) => !b.remote).map((b) => ({ label: b.name, atual: b.current, hint: b.when, disabled: b.current, onClick: () => this.gitDo("checkout", { branch: b.name }) })),
      "-", { label: "Nova branch a partir daqui…", onClick: () => {
        const name = h("input.yg-input", { placeholder: "feature/minha-tarefa" });
        openModal({ title: "Nova branch", body: h("div.yg-form", h("label", "Nome", name)),
          actions: [{ label: "Cancelar", kind: "ghost" }, { label: "Criar e trocar", kind: "primary", onClick: () => this.gitDo("branch-create", { branch: name.value.trim() }) }] });
      } },
      ...(items.some((b) => b.remote) ? [{ header: "Remotas" }, ...items.filter((b) => b.remote).slice(0, 15).map((b) => ({ label: b.name, hint: b.when,
        onClick: () => this.gitDo("checkout", { branch: b.name.replace(/^origin\//, "") }) }))] : []),
    ], r.left, r.bottom + 4);
  }

  async refreshLog() {
    clear(this.side, h("p.yg-dim.yg-pad", "Carregando…"));
    let r;
    try { r = await api.get(`/api/ygg/git/log?${this.q(this.node.root)}&n=150`); } catch (err) { clear(this.side, h("p.yg-err", err.message)); return; }
    clear(this.side, r.items.length ? r.items.map((c) => {
      const row = h("div.yg-log-row", h("div.yg-log-subj", c.subject), h("div.yg-dim.yg-log-meta", `${c.short}, ${c.author}, ${c.when}${c.refs ? `, ${c.refs}` : ""}`));
      row.addEventListener("click", async () => {
        this.side.querySelectorAll(".yg-log-row").forEach((x) => x.classList.toggle("active", x === row));
        try { const d = await api.get(`/api/ygg/git/show?${this.q(this.node.root)}&commit=${c.hash}`); clear(this.main, renderDiff(d.diff)); } catch (err) { toastError(err); }
      });
      return row;
    }) : h("p.yg-dim.yg-pad", "Sem histórico (não é um repositório git?)."));
    clear(this.main, h("div.yg-ed-empty", h("p.yg-dim", "Clique num commit para ver as mudanças.")));
  }

  renderSearch() {
    const input = h("input.yg-input", { placeholder: "Buscar…", value: this.lastQuery || "" });
    const mode = h("select.yg-input.yg-sm", h("option", { value: "name" }, "Nome do arquivo"), h("option", { value: "content" }, "Conteúdo"));
    mode.value = this.lastMode || "name";
    const list = h("div.yg-search-list");
    const run = async () => {
      this.lastQuery = input.value; this.lastMode = mode.value;
      if (!input.value.trim()) { clear(list); return; }
      clear(list, h("p.yg-dim.yg-pad", "Buscando…"));
      try {
        const r = await api.get(`/api/ygg/fs/search?ws=${encodeURIComponent(this.ws)}&root=${encodeURIComponent(this.node.root)}&q=${encodeURIComponent(input.value)}&mode=${mode.value}`);
        clear(list, r.items.length ? r.items.map((it) => {
          const row = h("div.yg-tree-row", { title: it.path }, ic(it.dir ? "folder" : "note"),
            h("span.yg-tree-name", rel(this.node.root, it.path)), it.line ? h("span.yg-dim", `:${it.line}`) : null);
          if (it.text) row.append(h("div.yg-search-snip", it.text));
          row.addEventListener("click", () => (it.dir ? null : this.openFile(it.path, it.line)));
          return row;
        }) : h("p.yg-dim.yg-pad", "Nada encontrado."), r.truncated ? h("p.yg-dim.yg-pad", "Mostrando os primeiros resultados.") : null);
      } catch (err) { clear(list, h("p.yg-err", err.message)); }
    };
    input.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") run(); });
    mode.addEventListener("change", run);
    clear(this.side, h("div.yg-search-bar", input, mode), list);
    setTimeout(() => input.focus(), 0);
    if (input.value) run();
    this.renderEditorInSearch();
  }

  renderEditorInSearch() {
    // na busca, o painel da direita continua mostrando o editor
    const tab = this.tab;
    this.tab = "files";
    this.renderEditor();
    this.tab = tab;
  }

  isEditing() { return !!this.host.querySelector(".cm-editor.cm-focused"); }
  hasUnsaved() { return this.open.some((t) => t.kind === "text" && t.text !== t.saved); }
  focus() { this.active?.view?.focus(); }
  dispose() { clearInterval(this.timer); for (const t of this.open) { t.view?.destroy(); if (t.url) URL.revokeObjectURL(t.url); } }
}
