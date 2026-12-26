// Oficina: papéis, prompts salvos, equipes salvas (partituras), rotinas, paleta de comandos e envio de mensagens.
import { api } from "../api.js";
import { h, clear, toast, toastError, openModal, confirmDialog, fmtDate } from "../ui.js";
import { painelAparencia } from "../aparencia.js";
import { ic } from "./icons.js";

const DAYS = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];

export async function loadItems(kind, workspace) {
  const q = workspace ? `?workspace=${encodeURIComponent(workspace)}` : "";
  return (await api.get(`/api/ygg/items/${kind}${q}`)).items;
}

// ---------------------------------------------------------------------------
// Biblioteca: papéis, prompts e equipes salvas
// ---------------------------------------------------------------------------
export function libraryDialog(app, tab = "role") {
  const body = h("div.yg-lib");
  const tabs = h("div.yg-tabs", { role: "tablist" });
  const pane = h("div.yg-lib-pane");
  const TABS = [["role", "Papéis"], ["prompt", "Prompts"], ["partitura", "Equipes"]];
  const show = async (k) => {
    tab = k;
    tabs.querySelectorAll("button").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.k === k)));
    clear(pane, h("p.yg-dim", "Carregando…"));
    try {
      if (k === "role") await rolesPane(app, pane);
      else if (k === "prompt") await promptsPane(app, pane);
      else await partiturasPane(app, pane);
    } catch (err) { clear(pane, h("p.yg-err", err.message)); }
  };
  for (const [k, label] of TABS) tabs.append(h("button.yg-tab", { type: "button", role: "tab", dataset: { k }, onclick: () => show(k) }, label));
  body.append(tabs, pane);
  openModal({ title: "Biblioteca", body, wide: true, actions: [{ label: "Fechar", kind: "ghost" }] });
  show(tab);
}

function listEditor({ pane, items, empty, describe, onNew, onEdit, onDelete, extra, rowActions }) {
  const filter = h("input.yg-input", { type: "search", placeholder: "Filtrar…" });
  const list = h("div.yg-lib-list");
  const paint = () => {
    const q = filter.value.trim().toLowerCase();
    const rows = items.filter((i) => !q || JSON.stringify(i).toLowerCase().includes(q));
    clear(list, rows.length ? rows.map((it) => h("div.yg-lib-row",
      h("div.yg-lib-main", h("strong", it.name), h("div.yg-dim.yg-lib-desc", describe(it))),
      rowActions ? rowActions(it) : null,
      onEdit ? h("button.yg-hbtn", { type: "button", title: "Editar", onclick: () => onEdit(it) }, ic("pencil")) : null,
      h("button.yg-hbtn", { type: "button", title: "Excluir", onclick: () => onDelete(it) }, ic("trash")))) : h("p.yg-dim", empty));
  };
  filter.addEventListener("input", paint);
  clear(pane, h("div.yg-lib-tools", filter, extra || null, onNew ? h("button.yg-btn.primary", { type: "button", onclick: onNew }, ic("plus"), "Novo") : null), list);
  paint();
}

async function rolesPane(app, pane) {
  const wid = app.doc?.id;
  const items = await loadItems("role", wid);
  const wsName = (id) => app.state.workspaces.find((w) => w.id === id)?.name || "outro projeto";
  listEditor({
    pane, items, empty: "Nenhum papel ainda. Crie o primeiro.",
    describe: (r) => `${r.workspaceId ? `Só em ${wsName(r.workspaceId)}` : "Todos os projetos"}. ${(r.prompt || "").slice(0, 140)}`,
    onNew: () => roleForm(app, null, () => libraryDialog(app, "role")),
    onEdit: (r) => roleForm(app, r, () => libraryDialog(app, "role")),
    onDelete: async (r) => {
      if (!await confirmDialog({ title: `Excluir o papel "${r.name}"?`, message: "Terminais com este papel continuam rodando; ao reiniciar, sobem sem papel." })) { libraryDialog(app, "role"); return; }
      await api.post(`/api/ygg/items/role/${r.id}/delete`); libraryDialog(app, "role");
    },
  });
}

export function roleForm(app, role, done) {
  const name = h("input.yg-input", { value: role?.name || "", maxlength: "80" });
  const prompt = h("textarea.yg-input.yg-textarea", { rows: "14", spellcheck: "false" }, role?.prompt || "");
  const scope = h("select.yg-input",
    h("option", { value: "" }, "Todos os projetos"),
    app.doc ? h("option", { value: app.doc.id }, `Só ${app.doc.name}`) : null);
  scope.value = role?.workspaceId || (role ? "" : app.doc?.id || "");
  openModal({
    title: role ? `Papel: ${role.name}` : "Novo papel", wide: true,
    body: h("div.yg-form", h("label", "Nome", name), h("label", "Vale para", scope),
      h("label", "Prompt do papel (o agente recebe como contexto no início da sessão)", prompt),
      h("p.yg-dim", "Dica: diga ao agente para rodar `ygg list` antes de pedir algo a alguém, e nomeie colegas e notas com que ele deve trabalhar.")),
    actions: [{ label: "Cancelar", kind: "ghost" }, { label: "Salvar", kind: "primary", onClick: async () => {
      try {
        await api.put("/api/ygg/items/role", { ...(role ? { id: role.id } : {}), name: name.value.trim(), prompt: prompt.value, workspaceId: scope.value || null });
      } catch (err) { toastError(err); return false; }
    } }],
    onClose: () => done?.(),
  });
}

async function promptsPane(app, pane) {
  const items = await loadItems("prompt");
  listEditor({
    pane, items, empty: "Nenhum prompt salvo. Salve mensagens que você manda sempre para os agentes.",
    describe: (p) => (p.description ? `${p.description}. ` : "") + p.text.slice(0, 160),
    onNew: () => promptForm(null, () => libraryDialog(app, "prompt")),
    onEdit: (p) => promptForm(p, () => libraryDialog(app, "prompt")),
    onDelete: async (p) => {
      if (!await confirmDialog({ title: `Excluir o prompt "${p.name}"?`, message: "O texto salvo será apagado." })) { libraryDialog(app, "prompt"); return; }
      await api.post(`/api/ygg/items/prompt/${p.id}/delete`); libraryDialog(app, "prompt");
    },
  });
}

export function promptForm(p, done, initialText = "") {
  const name = h("input.yg-input", { value: p?.name || "", maxlength: "80" });
  const desc = h("input.yg-input", { value: p?.description || "", maxlength: "160", placeholder: "Opcional" });
  const text = h("textarea.yg-input.yg-textarea", { rows: "10" }, p?.text || initialText);
  openModal({
    title: p ? `Prompt: ${p.name}` : "Novo prompt salvo", wide: true,
    body: h("div.yg-form", h("label", "Nome", name), h("label", "Descrição", desc), h("label", "Texto", text)),
    actions: [{ label: "Cancelar", kind: "ghost" }, { label: "Salvar", kind: "primary", onClick: async () => {
      try { await api.put("/api/ygg/items/prompt", { ...(p ? { id: p.id } : {}), name: name.value.trim(), description: desc.value.trim(), text: text.value }); }
      catch (err) { toastError(err); return false; }
    } }],
    onClose: () => done?.(),
  });
}

async function partiturasPane(app, pane) {
  const items = await loadItems("partitura");
  listEditor({
    pane, items, empty: "Nenhuma equipe salva. Selecione agentes e notas no canvas e use \"Salvar como equipe\".",
    describe: (p) => {
      const t = p.nodes.filter((n) => n.type === "terminal");
      return `${t.length} agentes (${t.map((n) => n.title).join(", ")}), ${p.nodes.filter((n) => n.type === "note").length} notas, ${p.connections.length} fios`;
    },
    onDelete: async (p) => {
      if (!await confirmDialog({ title: `Excluir a equipe "${p.name}"?`, message: "Os agentes que já estão no canvas não são afetados." })) { libraryDialog(app, "partitura"); return; }
      await api.post(`/api/ygg/items/partitura/${p.id}/delete`); libraryDialog(app, "partitura");
    },
    extra: h("button.yg-btn", { type: "button", onclick: () => importPartitura(() => partiturasPane(app, pane)) }, ic("import"), "Importar arquivo"),
    rowActions: (p) => [
      app.doc ? h("button.yg-hbtn", { type: "button", title: "Colocar no canvas", onclick: () => app.insertPartitura(p) }, ic("plus")) : null,
      h("button.yg-hbtn", { type: "button", title: "Exportar (.json)", onclick: () => exportPartitura(p) }, ic("download")),
    ],
  });
}

function exportPartitura(p) {
  const blob = new Blob([JSON.stringify({ format: "yggdrasil-partitura", version: 1, ...p }, null, 2)], { type: "application/json" });
  const a = h("a", { href: URL.createObjectURL(blob), download: `${p.name.replace(/[\\/:*?"<>|]+/g, "_")}.partitura.json` });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

function importPartitura(done) {
  const input = h("input", { type: "file", accept: ".json,application/json" });
  input.addEventListener("change", async () => {
    const f = input.files?.[0];
    if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      if (!Array.isArray(data.nodes)) throw new Error("Este arquivo não é uma equipe salva do Yggdrasil.");
      await api.put("/api/ygg/items/partitura", { name: data.name || f.name, nodes: data.nodes, connections: data.connections || [] });
      toast("Equipe importada."); done?.();
    } catch (err) { toastError(err); }
  });
  input.click();
}

// ---------------------------------------------------------------------------
// Rotinas
// ---------------------------------------------------------------------------
function scheduleText(r) {
  const s = r.schedule || {};
  if (s.type === "every") { const m = Math.round((s.seconds || 0) / 60); return m >= 60 && m % 60 === 0 ? `a cada ${m / 60} h` : `a cada ${m} min`; }
  if (s.type === "daily") return `todo dia às ${s.time}`;
  if (s.type === "weekly") return `${(s.days || []).map((d) => DAYS[d]).join(", ")} às ${s.time}`;
  if (s.type === "once") return `uma vez em ${s.at}`;
  return "—";
}

export async function routinesDialog(app) {
  if (!app.doc) return;
  const list = h("div.yg-lib-list");
  const reload = async () => {
    let items;
    try { items = await loadItems("routine", app.doc.id); } catch (err) { clear(list, h("p.yg-err", err.message)); return; }
    const tname = (r) => (r.target?.kind === "reminder" ? "Lembrete" : app.doc.nodes.find((n) => n.id === r.target?.terminalId)?.title || "terminal removido");
    clear(list, items.length ? items.map((r) => {
      const last = r.history?.[0];
      const toggle = h("input", { type: "checkbox", checked: r.enabled !== false, title: "Ativa" });
      toggle.addEventListener("change", async () => { try { await api.put("/api/ygg/items/routine", { ...r, enabled: toggle.checked }); reload(); } catch (err) { toastError(err); } });
      return h("div.yg-lib-row",
        h("label.yg-switch", toggle, h("span")),
        h("div.yg-lib-main", h("strong", r.name),
          h("div.yg-dim.yg-lib-desc", `${scheduleText(r)}, ${tname(r)}. Próxima: ${r.nextFireAt ? r.nextFireAt.replace("T", " ") : "—"}`),
          h("div.yg-lib-desc.yg-mono", r.command.slice(0, 160)),
          last ? h("div.yg-dim.yg-lib-desc", `Última: ${fmtDate(last.at)}, ${last.status}${last.detail ? `. ${last.detail}` : ""}`) : null),
        h("button.yg-hbtn", { type: "button", title: "Disparar agora", onclick: async () => {
          try { const x = await api.post(`/api/ygg/routines/${r.id}/run`); toast(`Rotina "${r.name}": ${x.status}${x.detail ? `. ${x.detail}` : ""}`, x.status === "error" ? "err" : ""); reload(); } catch (err) { toastError(err); }
        } }, ic("play")),
        h("button.yg-hbtn", { type: "button", title: "Editar", onclick: () => routineForm(app, r, () => routinesDialog(app)) }, ic("pencil")),
        h("button.yg-hbtn", { type: "button", title: "Excluir", onclick: async () => {
          const ok = await confirmDialog({ title: `Excluir a rotina "${r.name}"?`, message: "Ela deixa de disparar e o histórico é apagado." });
          if (ok) await api.post(`/api/ygg/items/routine/${r.id}/delete`);
          routinesDialog(app);
        } }, ic("trash")));
    }) : h("p.yg-dim", "Nenhuma rotina neste projeto. Uma rotina envia um comando ou prompt na hora marcada, ou mostra um lembrete."));
  };
  app.onRoutinesChanged = reload;
  openModal({
    title: `Rotinas de ${app.doc.name}`, wide: true,
    body: [h("div.yg-lib-tools", h("span.yg-flex"), h("button.yg-btn.primary", { type: "button", onclick: () => routineForm(app, null, () => routinesDialog(app)) }, ic("plus"), "Nova rotina")), list],
    actions: [{ label: "Fechar", kind: "ghost" }],
    onClose: () => { app.onRoutinesChanged = null; },
  });
  reload();
}

export function routineForm(app, r, done) {
  const terms = app.doc.nodes.filter((n) => n.type === "terminal");
  const name = h("input.yg-input", { value: r?.name || "", maxlength: "80" });
  const command = h("textarea.yg-input.yg-textarea", { rows: "4", placeholder: "Comando de shell ou prompt para o agente. Use {{output}} para inserir a saída da pré-execução." }, r?.command || "");
  const target = h("select.yg-input", h("option", { value: "reminder" }, "Lembrete (notificação, sem terminal)"),
    terms.map((t) => h("option", { value: t.id }, `Terminal: ${t.title}`)));
  target.value = r?.target?.kind === "terminal" ? r.target.terminalId : (r ? "reminder" : (app.selectedNodes().find((n) => n.type === "terminal")?.id || "reminder"));
  const type = h("select.yg-input", h("option", { value: "every" }, "Intervalo"), h("option", { value: "daily" }, "Diária"),
    h("option", { value: "weekly" }, "Semanal"), h("option", { value: "once" }, "Uma vez"));
  const s = r?.schedule || { type: "daily", time: "09:00" };
  type.value = s.type;
  const every = h("input.yg-input", { value: s.type === "every" ? `${Math.round(s.seconds / 60)}m` : "30m", placeholder: "30m, 2h, 1h30m" });
  const time = h("input.yg-input", { type: "time", value: s.time || "09:00" });
  const at = h("input.yg-input", { type: "datetime-local", value: s.at ? s.at.replace(" ", "T") : "" });
  const days = h("div.yg-days", DAYS.map((d, i) => h("label.yg-day", h("input", { type: "checkbox", value: String(i), checked: (s.days || [0, 1, 2, 3, 4]).includes(i) }), d)));
  const schedFields = h("div.yg-form-row");
  const paintSched = () => clear(schedFields,
    type.value === "every" ? h("label", "A cada", every) : null,
    ["daily", "weekly"].includes(type.value) ? h("label", "Horário", time) : null,
    type.value === "weekly" ? h("label", "Dias", days) : null,
    type.value === "once" ? h("label", "Quando", at) : null);
  type.addEventListener("change", paintSched); paintSched();
  const skip = h("input", { type: "checkbox", checked: r?.skipIfBusy !== false });
  const notify = h("input", { type: "checkbox", checked: r?.notify !== false });
  const count = h("input.yg-input", { type: "number", min: "1", value: r?.count || "", placeholder: "sem limite" });
  const until = h("input.yg-input", { type: "date", value: r?.until || "" });
  const pre = h("textarea.yg-input.yg-textarea", { rows: "2", placeholder: "Opcional (PowerShell). Ex.: git log --since=midnight --oneline" }, r?.preRun || "");
  openModal({
    title: r ? `Rotina: ${r.name}` : "Nova rotina", wide: true,
    body: h("div.yg-form", h("label", "Nome", name), h("label", "Comando ou prompt", command), h("label", "Destino", target),
      h("div.yg-form-row", h("label", "Agenda", type)), schedFields,
      h("div.yg-form-row", h("label.yg-check", skip, "Pular se o terminal estiver ocupado"), h("label.yg-check", notify, "Avisar quando disparar")),
      h("div.yg-form-row", h("label", "Parar após N disparos", count), h("label", "Parar em", until)),
      h("label", "Pré-execução (a saída entra no lugar de {{output}})", pre)),
    actions: [{ label: "Cancelar", kind: "ghost" }, { label: "Salvar", kind: "primary", onClick: async () => {
      const sch = { type: type.value };
      if (type.value === "every") sch.every = every.value;
      if (["daily", "weekly"].includes(type.value)) sch.time = time.value;
      if (type.value === "weekly") sch.days = [...days.querySelectorAll("input:checked")].map((x) => Number(x.value));
      if (type.value === "once") sch.at = (at.value || "").replace("T", " ");
      const body = { ...(r ? { id: r.id } : {}), workspaceId: app.doc.id, name: name.value.trim(), command: command.value, schedule: sch,
        target: target.value === "reminder" ? { kind: "reminder" } : { kind: "terminal", terminalId: target.value },
        skipIfBusy: skip.checked, notify: notify.checked, count: count.value ? Number(count.value) : null, until: until.value || null, preRun: pre.value.trim() || null };
      try { await api.put("/api/ygg/items/routine", body); } catch (err) { toastError(err); return false; }
    } }],
    onClose: () => done?.(),
  });
  setTimeout(() => name.focus(), 30);
}

// ---------------------------------------------------------------------------
// Enviar mensagem a um ou vários terminais
// ---------------------------------------------------------------------------
export async function composeDialog(app, targets) {
  if (!targets.length) return;
  let prompts = [];
  try { prompts = await loadItems("prompt"); } catch { /* sem biblioteca */ }
  const text = h("textarea.yg-input.yg-textarea", { rows: "8", placeholder: "Mensagem para o agente (Ctrl+Enter envia)" });
  const pick = h("select.yg-input", h("option", { value: "" }, "Inserir prompt salvo…"), prompts.map((p) => h("option", { value: p.id }, p.name)));
  pick.addEventListener("change", () => { const p = prompts.find((x) => x.id === pick.value); if (p) { text.value = text.value ? `${text.value}\n${p.text}` : p.text; text.focus(); } pick.value = ""; });
  const send = async () => {
    if (!text.value.trim()) return false;
    let ok = 0;
    for (const t of targets) {
      try { await api.post(`/api/ygg/terminals/${t.id}/deliver`, { text: text.value }); ok++; } catch (err) { toastError(new Error(`${t.title}: ${err.message}`)); }
    }
    if (ok) toast(`Mensagem enviada a ${ok} terminal(is).`);
  };
  const m = openModal({
    title: `Enviar para ${targets.length === 1 ? targets[0].title : `${targets.length} terminais`}`, wide: true,
    body: h("div.yg-form", prompts.length ? pick : null, text,
      h("div.yg-form-row", h("button.yg-btn", { type: "button", onclick: () => promptForm(null, null, text.value) }, ic("plus"), "Salvar como prompt"))),
    actions: [{ label: "Cancelar", kind: "ghost" }, { label: "Enviar", kind: "primary", onClick: send }],
  });
  text.addEventListener("keydown", async (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); if (await send() !== false) m.close(); } });
  setTimeout(() => text.focus(), 30);
}

// ---------------------------------------------------------------------------
// Paleta de comandos (Ctrl+K)
// ---------------------------------------------------------------------------
function score(q, text) {
  if (!q) return 1;
  const t = text.toLowerCase();
  const i = t.indexOf(q);
  if (i >= 0) return 100 - i;
  let j = 0;
  for (const ch of t) if (ch === q[j]) j++;
  return j === q.length ? 10 : 0;
}

export async function commandPalette(app) {
  document.querySelector(".yg-palette-wrap")?.remove();
  let prompts = [], parts = [];
  try { [prompts, parts] = await Promise.all([loadItems("prompt"), loadItems("partitura")]); } catch { /* opcional */ }
  const selTerms = app.selectedNodes().filter((n) => n.type === "terminal");
  const items = [];
  const add = (group, label, run, hint = "") => items.push({ group, label, run, hint });
  for (const w of app.state.workspaces) {
    add("Projetos", w.name, () => app.abrirProjeto(w.id), w.id === app.doc?.id ? "aberto" : "");
    for (const f of w.floors || []) add("Projetos", `${w.name} / ${f.name}`, async () => { await app.abrirProjeto(w.id); app.setFloor(f.id); }, "frente");
  }
  if (app.doc) {
    for (const n of app.doc.nodes.filter((x) => x.type !== "band")) add("Neste canvas", n.title || (n.type === "text" ? (n.text || "Texto").slice(0, 40) : "Sem nome"),
      () => { app.select([n.id]); app.fitSelection(); }, n.type === "terminal" ? app.preset(n.kind).name : "");
    for (const p of app.state.presets.filter((x) => x.available)) add("Novo", `Novo ${p.name}`, () => app.addTerminal(p));
    add("Novo", "Nova nota", () => app.addNote());
    add("Novo", "Novo texto", () => app.addText());
    add("Novo", "Novo navegador", () => app.addPortal());
    add("Novo", "Novo painel de arquivos", () => app.addFiles());
    add("Ações", "Desenhar", () => app.setTool("draw"));
    for (const p of prompts) add("Prompts", `Enviar "${p.name}"${selTerms.length ? ` para ${selTerms.map((t) => t.title).join(", ")}` : ""}`,
      async () => {
        if (!selTerms.length) { toast("Selecione um terminal antes de enviar um prompt.", "err"); return; }
        for (const t of selTerms) await api.post(`/api/ygg/terminals/${t.id}/deliver`, { text: p.text }).catch(toastError);
      });
    for (const p of parts) add("Equipes", `Colocar a equipe "${p.name}"`, () => app.insertPartitura(p));
    add("Ações", "Ver tudo", () => app.fitAll(), "Shift+1");
    add("Ações", "Mostrar ou esconder o mapa", () => app.toggleMinimap());
    add("Ações", "Rotinas deste projeto", () => routinesDialog(app));
    if (selTerms.length) add("Ações", `Enviar mensagem para ${selTerms.map((t) => t.title).join(", ")}`, () => composeDialog(app, selTerms));
  }
  add("Ações", "Biblioteca: papéis", () => libraryDialog(app, "role"));
  add("Ações", "Biblioteca: prompts salvos", () => libraryDialog(app, "prompt"));
  add("Ações", "Biblioteca: equipes salvas", () => libraryDialog(app, "partitura"));
  add("Ações", "Novo projeto", () => app.newWorkspaceDialog());
  add("Ações", "Uso e contas de IA", () => import("./data.js").then((m) => m.usageDialog(app)));
  add("Ações", "Dados e backups", () => import("./data.js").then((m) => m.dataDialog(app)));
  add("Ações", "Importar projetos", () => app.importDialog());
  add("Ações", "Aparência", () => painelAparencia());
  add("Ações", "Teclas", () => app.teclasDialog());

  const input = h("input.yg-palette-input", { placeholder: "Projetos, agentes, notas, prompts e ações", "aria-label": "Paleta de comandos" });
  const list = h("div.yg-palette-list", { role: "listbox" });
  const box = h("div.yg-palette", { role: "dialog", "aria-label": "Buscar" }, input, list);
  const wrap = h("div.yg-palette-wrap", box);
  const ORDEM = ["Projetos", "Neste canvas", "Novo", "Ações", "Prompts", "Equipes"];
  let shown = [], active = 0;
  const close = () => wrap.remove();
  const paint = () => {
    const q = input.value.trim().toLowerCase();
    shown = items.map((it) => ({ it, s: score(q, `${it.label} ${it.group}`) })).filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s).slice(0, 60).map((x) => x.it);
    if (!q) shown.sort((a, b) => ORDEM.indexOf(a.group) - ORDEM.indexOf(b.group));
    active = Math.min(active, Math.max(0, shown.length - 1));
    let group = null;
    clear(list, shown.length ? shown.flatMap((it, i) => {
      const out = [];
      if (it.group !== group) { group = it.group; out.push(h("div.yg-menu-head", group)); }
      const row = h(`div.yg-palette-item${i === active ? ".active" : ""}`, { role: "option", "aria-selected": String(i === active) }, h("span", it.label), it.hint ? h("span.yg-menu-hint", it.hint) : null);
      row.addEventListener("mousemove", () => { if (active !== i) { active = i; paint(); } });
      row.addEventListener("click", () => { close(); it.run(); });
      out.push(row);
      return out;
    }) : h("p.yg-vazio", "Nada encontrado."));
    list.querySelector(".active")?.scrollIntoView({ block: "nearest" });
  };
  input.addEventListener("input", () => { active = 0; paint(); });
  input.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Escape") close();
    else if (e.key === "ArrowDown") { e.preventDefault(); active = Math.min(shown.length - 1, active + 1); paint(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); active = Math.max(0, active - 1); paint(); }
    else if (e.key === "Enter") { e.preventDefault(); const it = shown[active]; if (it) { close(); it.run(); } }
  });
  wrap.addEventListener("pointerdown", (e) => { if (e.target === wrap) close(); });
  document.body.append(wrap);
  paint();
  input.focus();
}
