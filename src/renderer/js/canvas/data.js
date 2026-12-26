// Oficina: dados (backups, exportar/importar) e uso das contas de IA.
import { api, authFetch } from "../api.js";
import { h, clear, toast, toastError, openModal, confirmDialog, fmtBytes, fmtDate } from "../ui.js";
import { carregarImagens } from "../imagens.js";
import { ic } from "./icons.js";

const fmtTok = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)} mil` : String(n || 0));

async function download(url, fallbackName) {
  const res = await authFetch(url);
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).detail || `Erro ${res.status}`);
  const cd = res.headers.get("content-disposition") || "";
  const name = (cd.match(/filename="?([^";]+)"?/) || [])[1] || fallbackName;
  const a = h("a", { href: URL.createObjectURL(await res.blob()), download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
}

export async function exportWorkspace(w) {
  try { await download(`/api/ygg/workspaces/${w.id}/export`, `${w.name}.yggdrasil.json`); }
  catch (err) { toastError(err); }
}

export function importWorkspaceFile(app) {
  const input = h("input", { type: "file", accept: ".json,application/json" });
  input.addEventListener("change", async () => {
    const f = input.files?.[0];
    if (!f) return;
    try {
      const r = await api.post("/api/ygg/workspaces/import", JSON.parse(await f.text()));
      await app.refreshState();
      await app.openWorkspace(r.id);
      toast(`Projeto "${r.name}" importado.${r.note ? " " + r.note : ""} As rotinas importadas ficam pausadas.`);
    } catch (err) { toastError(err); }
  });
  input.click();
}

export async function dataDialog(app) {
  const list = h("div.yg-lib-list");
  const info = h("p.yg-dim");
  const reload = async () => {
    let r;
    try { r = await api.get("/api/ygg/backups"); } catch (err) { clear(list, h("p.yg-err", err.message)); return; }
    clear(info, `Dados do Yggdrasil: ${fmtBytes(r.usage.bytes)} em ${r.usage.dataDir}. Backups em ${r.dir} (um automático por dia; os 20 últimos ficam).`);
    clear(list, r.items.length ? r.items.map((b) => h("div.yg-lib-row",
      h("div.yg-lib-main", h("strong", fmtDate(b.at)), h("div.yg-dim.yg-lib-desc", `${b.reason || "manual"}, ${b.workspaces ?? "?"} projetos, ${fmtBytes(b.size)}${b.broken ? ", arquivo danificado" : ""}`)),
      h("button.yg-btn", { type: "button", title: "Baixar em .zip", onclick: () => download(`/api/ygg/backups/${b.name}`, b.name).catch(toastError) }, "Baixar"),
      h("button.yg-btn", { type: "button", disabled: !!b.broken, onclick: () => restoreDialog(app, b) }, "Restaurar"),
      h("button.yg-btn", { type: "button", title: "Excluir backup", onclick: async () => {
        const ok = await confirmDialog({ title: "Excluir este backup?", message: `${b.name} será apagado.` });
        if (ok) await api.post(`/api/ygg/backups/${b.name}/delete`).catch(toastError);
        dataDialog(app);
      } }, "Excluir"))) : h("p.yg-dim", "Nenhum backup ainda."));
  };
  openModal({
    title: "Dados e backups", wide: true,
    body: [info,
      h("div.yg-lib-tools",
        h("button.yg-btn.primary", { type: "button", onclick: async () => {
          try { const r = await api.post("/api/ygg/backups"); toast(`Backup criado: ${r.name}`); reload(); } catch (err) { toastError(err); }
        } }, ic("download"), "Fazer backup agora"),
        h("button.yg-btn", { type: "button", onclick: () => importWorkspaceFile(app) }, ic("import"), "Importar projeto de um arquivo"),
        app.doc ? h("button.yg-btn", { type: "button", onclick: () => exportWorkspace(app.doc) }, ic("download"), `Exportar "${app.doc.name}"`) : null),
      list],
    actions: [{ label: "Fechar", kind: "ghost" }],
  });
  reload();
}

async function restoreDialog(app, b) {
  const replace = h("input", { type: "checkbox" });
  let ok = false;
  await new Promise((resolve) => openModal({
    title: "Restaurar backup",
    body: h("div.yg-form", h("p", `Backup de ${fmtDate(b.at)} (${b.workspaces} projetos).`),
      h("label.yg-check", replace, "Substituir os projetos que já existem pela versão do backup"),
      h("p.yg-dim", "Sem marcar, só os projetos que não existem mais voltam. Antes de restaurar, um backup do estado atual é feito automaticamente.")),
    actions: [{ label: "Cancelar", kind: "ghost" }, { label: "Restaurar", kind: "primary", onClick: () => { ok = true; } }],
    onClose: resolve,
  }));
  if (!ok) { dataDialog(app); return; }
  try {
    const { nonce } = await api.post("/api/confirm", { action: "yggdrasil_restore", target: b.name });
    const r = await api.post(`/api/ygg/backups/${b.name}/restore`, { nonce, replace: replace.checked });
    toast(`Restaurado: ${r.added} projeto(s) de volta, ${r.replaced} substituído(s), ${r.skipped} mantido(s).`);
    carregarImagens().catch(() => {});
    await app.refreshState(); await app.refreshRoles();
    if (app.doc) { const id = app.doc.id; app.doc = null; await app.openWorkspace(id); }
  } catch (err) { toastError(err); }
}

function bar(pct) {
  const p = Math.max(0, Math.min(100, Number(pct) || 0));
  return h(`div.yg-usage-bar${p >= 90 ? ".crit" : p >= 70 ? ".hot" : ""}`, h("span", { style: { width: `${p}%` } }));
}

export async function usageDialog(app, refresh = false) {
  const body = h("div.yg-usage", h("p.yg-dim", "Lendo os registros de uso…"));
  openModal({ title: "Uso e contas de IA", wide: true, body, actions: [
    { label: "Atualizar", kind: "ghost", onClick: () => { usageDialog(app, true); return false; } }, { label: "Fechar", kind: "ghost" }] });
  let u, acc;
  try { [u, acc] = await Promise.all([api.get(`/api/ygg/usage${refresh ? "?refresh=true" : ""}`), api.get("/api/ygg/accounts")]); }
  catch (err) { clear(body, h("p.yg-err", err.message)); return; }
  const claude = u.claude.map((c) => h("div.yg-usage-card",
    h("div.yg-usage-head", ic("claude"), h("strong", `Claude Code, ${c.account}`), c.loggedIn === false ? h("span.yg-chip", "sem login") : null,
      h("span.yg-flex"), h("span.yg-dim", c.lastAt ? `último uso ${c.lastAt.replace("T", " ")}` : "sem uso recente")),
    h("div.yg-usage-grid",
      ...[["Últimas 5 h", c.window5h], ["Hoje", c.today], ["7 dias", c.week]].map(([label, a]) => h("div.yg-usage-cell",
        h("div.yg-dim", label), h("div.yg-usage-num", fmtTok(a.total)), h("div.yg-dim", `${a.messages} respostas, ${fmtTok(a.output)} de saída, cache ${fmtTok(a.cacheRead)}`)))),
    Object.keys(c.week.models).length ? h("div.yg-usage-models", Object.entries(c.week.models).sort((a, b) => b[1].tokens - a[1].tokens)
      .map(([m, v]) => h("span.yg-chip", `${m}: ${fmtTok(v.tokens)}`))) : null));
  const codex = u.codex.map((c) => h("div.yg-usage-card",
    h("div.yg-usage-head", ic("codex"), h("strong", `Codex, ${c.account}`), c.loggedIn === false ? h("span.yg-chip", "sem login") : null,
      h("span.yg-flex"), h("span.yg-dim", c.limits ? `registro de ${c.limits.at.replace("T", " ")}` : "sem sessões")),
    c.limits ? h("div.yg-usage-grid", c.limits.windows.map((w) => h("div.yg-usage-cell",
      h("div.yg-dim", `Janela ${w.name} (${w.windowMinutes >= 1440 ? `${Math.round(w.windowMinutes / 1440)} dias` : `${Math.round(w.windowMinutes / 60)} h`})`),
      h("div.yg-usage-num", `${w.usedPercent ?? "?"}%`), bar(w.usedPercent), h("div.yg-dim", w.resetsAt ? `renova em ${w.resetsAt.replace("T", " ")}` : "")))) : h("p.yg-dim", "Use o Codex uma vez para aparecerem os limites.")));
  const accRows = acc.items.map((a) => h("div.yg-lib-row",
    ic(a.cli === "claude" ? "claude" : "codex"),
    h("div.yg-lib-main", h("strong", `${a.cli === "claude" ? "Claude Code" : "Codex"}, ${a.name}`), h("div.yg-dim.yg-lib-desc.yg-mono", a.dir)),
    a.default ? h("span.yg-chip", "padrão") : a.loggedIn ? h("span.yg-chip", "com login") : h("span.yg-chip", "faça login num terminal com esta conta"),
    a.default ? null : h("button.yg-hbtn", { type: "button", title: "Remover a conta do Yggdrasil (a pasta com o login fica)", onclick: async () => {
      if (await confirmDialog({ title: `Remover a conta "${a.name}"?`, message: "Terminais que usam esta conta voltam para a conta padrão ao reiniciar. A pasta de configuração não é apagada." }))
        await api.post(`/api/ygg/accounts/${a.id}/delete`).catch(toastError);
      usageDialog(app);
    } }, ic("trash"))));
  const cli = h("select.yg-input.yg-sm", h("option", { value: "claude" }, "Claude Code"), h("option", { value: "codex" }, "Codex"));
  const name = h("input.yg-input", { placeholder: "Nome da conta (ex.: Trabalho)", maxlength: "40" });
  clear(body,
    h("p.yg-dim", "Consumo lido dos registros locais. O Claude Code não grava o percentual do limite do plano, então mostramos os tokens usados; o Codex grava o percentual e quando o limite renova."),
    ...claude, ...codex,
    h("div.yg-git-sec", h("span", "Contas")),
    h("p.yg-dim", "Cada conta extra tem a própria pasta de login. Escolha a conta de um terminal no menu do botão direito, em Conta; na primeira vez, faça login dentro do terminal."),
    ...accRows,
    h("div.yg-form-row", cli, name, h("button.yg-btn", { type: "button", onclick: async () => {
      try { await api.post("/api/ygg/accounts", { cli: cli.value, name: name.value }); usageDialog(app); } catch (err) { toastError(err); }
    } }, ic("plus"), "Adicionar conta")));
}

export async function accountMenu(app, node, x, y) {
  let acc;
  try { acc = (await api.get("/api/ygg/accounts")).items.filter((a) => a.cli === node.kind); } catch (err) { toastError(err); return; }
  const cur = node.account || `default-${node.kind}`;
  app.menu([{ header: `Conta de ${node.title}` }, ...acc.map((a) => ({
    label: a.name, atual: a.id === cur, hint: a.default ? "padrão" : a.loggedIn ? "" : "sem login",
    onClick: async () => {
      app.mutate(() => { node.account = a.default ? null : a.id; });
      const running = app.state.terminals?.[node.id]?.status === "running";
      if (running && await confirmDialog({ title: "Reiniciar com a nova conta?", message: `"${node.title}" precisa reiniciar para usar a conta ${a.name}.` })) {
        await app.flushSave();
        app.restartTerminal(app.recs.get(node.id));
      }
    } })), "-", { label: "Gerenciar contas…", onClick: () => usageDialog(app) }], x, y);
}
