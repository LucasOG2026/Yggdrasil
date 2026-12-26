// Frentes (floors) do Yggdrasil: criar, situação, trazer de volta (merge), pull requests e excluir.
import { api } from "../api.js";
import { h, clear, toast, toastError, openModal, confirmDialog } from "../ui.js";
import { ic } from "./icons.js";
import { renderDiff } from "./files.js";

export const STATE_LABEL = { working: "Trabalhando", blocked: "Precisa de você", review: "Em revisão", done: "Concluída" };

export function floorsOf(doc) {
  return [{ id: "ground", name: "Principal", kind: "ground", path: doc.workingDirectory, status: doc.groundStatus }, ...(doc.floors || [])];
}

export function seedText(f) {
  const s = f.seed;
  if (!s || s.state === "done") return "";
  if (s.state === "error") return `preparação falhou: ${s.error}`;
  return s.total ? `preparando ${s.done}/${s.total}` : "preparando…";
}

export function newFloorDialog(app) {
  const name = h("input.yg-input", { placeholder: "Ex.: Refatorar login", maxlength: "60" });
  const mode = h("select.yg-input",
    h("option", { value: "worktree" }, "Separada, com branch própria (recomendado)"),
    h("option", { value: "copy" }, "Cópia completa do repositório (pode usar a mesma branch da principal)"),
    h("option", { value: "plain" }, "Na mesma pasta da principal, sem git"),
    h("option", { value: "dir" }, "Uma pasta que já existe"),
    h("option", { value: "pr" }, "Revisar um pull request do GitHub"));
  const branch = h("input.yg-input", { placeholder: "Vazio: usa o nome da frente", spellcheck: "false" });
  const existing = h("input", { type: "checkbox" });
  const from = h("input.yg-input", { placeholder: "Opcional: subpasta ou repositório dentro do projeto", spellcheck: "false" });
  const dir = h("input.yg-input", { placeholder: "C:\\caminho\\da\\pasta", spellcheck: "false" });
  const pr = h("input.yg-input", { placeholder: "42 ou https://github.com/…/pull/42", spellcheck: "false" });
  const copyGround = h("input", { type: "checkbox" });
  const copyDeps = h("input", { type: "checkbox", checked: true });
  const fields = h("div.yg-form");
  const paint = () => {
    const m = mode.value;
    clear(fields,
      m !== "pr" ? h("label", "Nome da frente", name) : h("label", "Nome (opcional; padrão: número e título do PR)", name),
      h("label", "Tipo", mode),
      ["worktree", "copy"].includes(m) ? [h("label", "Branch", branch), h("label.yg-check", existing, "Usar uma branch que já existe"),
        h("label", "Basear em outra pasta do projeto", from), h("label.yg-check", copyDeps, "Copiar dependências (node_modules etc.) da principal")] : null,
      m === "dir" ? h("label", "Pasta", dir) : null,
      m === "pr" ? [h("label", "Pull request", pr), h("label.yg-check", copyDeps, "Copiar dependências da principal")] : null,
      h("label.yg-check", copyGround, "Começar com uma cópia do canvas da principal (terminais, notas e fios)"),
      h("p.yg-dim", m === "plain" ? "As duas usam a mesma pasta. Serve para separar assuntos no canvas."
        : m === "dir" ? "A pasta continua sendo sua: o Yggdrasil nunca a apaga ao excluir a frente."
          : `Os arquivos ficam em %LOCALAPPDATA%\\Yggdrasil\\floors. Arquivos não versionados como .env vão junto; saídas de build não.`));
  };
  mode.addEventListener("change", paint);
  paint();
  openModal({
    title: "Nova frente", wide: true, body: fields,
    actions: [{ label: "Cancelar", kind: "ghost" }, { label: "Criar frente", kind: "primary", onClick: async () => {
      const m = mode.value;
      const body = { name: name.value.trim(), mode: m === "dir" || m === "pr" ? "worktree" : m, copyGround: copyGround.checked, copyDeps: copyDeps.checked };
      if (["worktree", "copy"].includes(m)) Object.assign(body, { branch: branch.value.trim() || null, existingBranch: existing.checked, from: from.value.trim() || null });
      if (m === "dir") body.dir = dir.value.trim();
      if (m === "pr") body.pullRequest = pr.value.trim();
      if (m !== "pr" && !body.name) { toast("Dê um nome à frente.", "err"); return false; }
      try {
        await app.flushSave();
        const f = await api.post(`/api/ygg/workspaces/${app.doc.id}/floors`, body);
        await app.reloadDoc();
        app.setFloor(f.id);
        toast(`Frente "${f.name}" criada${f.branch ? ` na branch ${f.branch}` : ""}.${f.note ? " " + f.note : ""}`);
      } catch (err) { toastError(err); return false; }
    } }],
  });
}

export function statusDialog(app, floor) {
  const cur = floor.status || {};
  const text = h("input.yg-input", { value: cur.text || "", maxlength: "120", placeholder: "Ex.: testes verdes, ligando a tela de login" });
  const state = h("select.yg-input", Object.entries(STATE_LABEL).map(([k, v]) => h("option", { value: k }, v)));
  state.value = cur.state || "working";
  const progress = h("input.yg-input", { value: cur.progress || "", placeholder: "2/5, 40% (opcional)" });
  openModal({
    title: `Situação de ${floor.name}`,
    body: h("div.yg-form", h("label", "Situação", text), h("div.yg-form-row", h("label", "Estado", state), h("label", "Progresso", progress))),
    actions: [{ label: "Limpar", kind: "ghost", onClick: () => api.put(`/api/ygg/workspaces/${app.doc.id}/floors/${floor.id}/status`, { clear: true }).then(() => app.reloadDoc()).catch(toastError) },
      { label: "Salvar", kind: "primary", onClick: () => api.put(`/api/ygg/workspaces/${app.doc.id}/floors/${floor.id}/status`,
        { text: text.value, state: state.value, progress: progress.value || null }).then(() => app.reloadDoc()).catch(toastError) }],
  });
}

export async function deleteFloorDialog(app, floor) {
  const keepBranch = h("input", { type: "checkbox" });
  const keepFolder = h("input", { type: "checkbox", checked: floor.kind === "dir" || floor.kind === "plain", disabled: floor.kind === "dir" || floor.kind === "plain" });
  let ok = false;
  await new Promise((resolve) => openModal({
    title: `Excluir a frente "${floor.name}"?`,
    body: h("div.yg-form",
      h("div.risk.high", ic("trash"), h("div", "Os terminais, notas e fios desta frente saem do canvas e os processos são encerrados.")),
      floor.branch ? h("label.yg-check", keepBranch, `Manter a branch ${floor.branch} no projeto`) : null,
      ["worktree", "copy", "pr"].includes(floor.kind) ? h("label.yg-check", keepFolder, `Manter a pasta ${floor.checkout || floor.path}`) : null,
      floor.kind === "dir" ? h("p.yg-dim", "A pasta é sua e não é apagada.") : null),
    actions: [{ label: "Cancelar", kind: "ghost" }, { label: "Excluir frente", kind: "danger", onClick: () => { ok = true; } }],
    onClose: resolve,
  }));
  if (!ok) return;
  try {
    const { nonce } = await api.post("/api/confirm", { action: "yggdrasil_floor", target: `${app.doc.id}:${floor.id}:delete` });
    const r = await api.post(`/api/ygg/workspaces/${app.doc.id}/floors/${floor.id}/delete`, { nonce, keepBranch: keepBranch.checked, keepFolder: keepFolder.checked });
    app.setFloor("ground");
    await app.reloadDoc();
    toast(`Frente excluída. ${r.messages.join(" ")}`);
  } catch (err) {
    if (/forçar/.test(err.message) && await confirmDialog({ title: "Forçar exclusão?", message: err.message, risk: "high", confirmLabel: "Forçar" })) {
      const { nonce } = await api.post("/api/confirm", { action: "yggdrasil_floor", target: `${app.doc.id}:${floor.id}:delete` });
      await api.post(`/api/ygg/workspaces/${app.doc.id}/floors/${floor.id}/delete`, { nonce, keepBranch: keepBranch.checked, force: true }).catch(toastError);
      app.setFloor("ground"); await app.reloadDoc();
    } else toastError(err);
  }
}

export async function landingDialog(app, floor) {
  const body = h("div.yg-landing", h("p.yg-dim", "Analisando a frente…"));
  const modal = openModal({ title: `Trazer ${floor.name} de volta`, wide: true, body, actions: [{ label: "Fechar", kind: "ghost" }] });
  let into = null;
  const load = async () => {
    let pv;
    try { pv = await api.get(`/api/ygg/workspaces/${app.doc.id}/floors/${floor.id}/landing${into !== null ? `?into=${encodeURIComponent(into)}` : ""}`); }
    catch (err) { clear(body, h("p.yg-err", err.message)); return; }
    if (into === null) into = pv.target || "";
    const target = h("select.yg-input", h("option", { value: "" }, `Só trazer a branch ${pv.branch} (sem mesclar)`),
      pv.branches.filter((b) => b !== pv.branch).map((b) => h("option", { value: b }, `Mesclar em ${b}${b === pv.groundBranch ? " (principal)" : ""}`)));
    target.value = into;
    target.addEventListener("change", () => { into = target.value; clear(body, h("p.yg-dim", "Analisando…")); load(); });
    const delBranch = h("input", { type: "checkbox" });
    const keep = h("input", { type: "checkbox" });
    const blockers = [];
    if (pv.floorDirty.length) blockers.push(h("div.yg-git-warn", h("strong", "A frente tem trabalho sem commit."), h("pre.yg-mini", pv.floorDirty.join("\n")),
      h("span.yg-dim", "Peça ao agente da frente para fazer o commit, ou use a aba Alterações de um painel de arquivos nela.")));
    if (into && into === pv.groundBranch && pv.groundDirty.length) blockers.push(h("div.yg-git-warn", h("strong", "A principal tem alterações sem commit."), h("pre.yg-mini", pv.groundDirty.join("\n"))));
    if (pv.conflicts.length) blockers.push(h("div.yg-git-warn.err", h("strong", `A mesclagem em ${into} teria conflitos:`), h("pre.yg-mini", pv.conflicts.join("\n")),
      h("span.yg-dim", "Resolva na frente (mescle a branch de destino lá e corrija) e tente de novo.")));
    if (pv.mergeError) blockers.push(h("div.yg-git-warn.err", pv.mergeError));
    const landBtn = h("button.yg-btn.primary", { type: "button", disabled: !pv.canLand }, ic("download"), into ? `Trazer de volta e mesclar em ${into}` : "Trazer de volta");
    landBtn.addEventListener("click", async () => {
      try {
        const { nonce } = await api.post("/api/confirm", { action: "yggdrasil_floor", target: `${app.doc.id}:${floor.id}:land` });
        const r = await api.post(`/api/ygg/workspaces/${app.doc.id}/floors/${floor.id}/land`, { nonce, into: into || null, deleteBranch: delBranch.checked, keepFloor: keep.checked });
        modal.close();
        if (!keep.checked) app.setFloor("ground");
        await app.reloadDoc();
        toast(r.messages.join(" "));
      } catch (err) { toastError(err); }
    });
    clear(body,
      h("div.yg-landing-head", h("span.yg-chip", pv.kind === "pr" ? "pull request" : pv.kind), h("span.yg-mono", pv.branch), h("span.yg-dim", `principal em ${pv.groundBranch || "?"}`)),
      h("label", "Destino", target),
      ...blockers,
      h("div.yg-landing-cols",
        h("div", h("div.yg-git-sec", h("span", `Commits novos (${pv.commits.length})`)), pv.commits.length ? h("pre.yg-mini", pv.commits.join("\n")) : h("p.yg-dim", into ? `Nada novo em relação a ${into}.` : "—")),
        h("div", h("div.yg-git-sec", h("span", "Arquivos")), pv.files ? h("pre.yg-mini", pv.files) : h("p.yg-dim", "—"))),
      h("div.yg-form-row", into ? h("label.yg-check", delBranch, `Apagar a branch ${pv.branch} depois de mesclar`) : null,
        h("label.yg-check", keep, "Manter a frente depois de trazer de volta")),
      h("div.yg-landing-actions", h("span.yg-flex"), landBtn),
      floor.kind === "pr" || floor.branch ? prSection(app, floor) : null);
  };
  load();
}

function prSection(app, floor) {
  const box = h("div.yg-pr", h("div.yg-git-sec", h("span", "Pull request (GitHub)")), h("p.yg-dim", "Consultando o GitHub…"));
  (async () => {
    let r;
    try { r = await api.get(`/api/ygg/workspaces/${app.doc.id}/floors/${floor.id}/pr`); } catch (err) { box.lastChild.replaceWith(h("p.yg-err", err.message)); return; }
    const pr = r.pr;
    if (!pr) {
      const title = h("input.yg-input", { placeholder: "Título (vazio = preencher pelos commits)" });
      box.lastChild.replaceWith(h("div.yg-form", h("p.yg-dim", r.error && !/no pull requests found/i.test(r.error) ? r.error : "Esta branch ainda não tem pull request."),
        h("div.yg-form-row", title, h("button.yg-btn", { type: "button", onclick: async () => {
          if (!await confirmDialog({ title: "Abrir pull request?", message: `Cria um PR no GitHub a partir de ${floor.branch} (gh pr create). A branch precisa estar enviada (push).` })) return;
          try { const x = await api.post(`/api/ygg/workspaces/${app.doc.id}/floors/${floor.id}/pr`, { op: "create", title: title.value.trim() }); toast(x.output.split("\n").pop()); } catch (err) { toastError(err); }
        } }, ic("plus"), "Abrir PR"))));
      return;
    }
    const method = h("select.yg-input.yg-sm", h("option", { value: "merge" }, "merge commit"), h("option", { value: "squash" }, "squash"), h("option", { value: "rebase" }, "rebase"));
    box.lastChild.replaceWith(h("div.yg-form",
      h("div.yg-landing-head", h("strong", `#${pr.number} ${pr.title}`), h("span.yg-chip", pr.state.toLowerCase()), pr.isDraft ? h("span.yg-chip", "rascunho") : null,
        pr.reviewDecision ? h("span.yg-chip", pr.reviewDecision.toLowerCase().replace("_", " ")) : null, h("span.yg-dim", `→ ${pr.baseRefName}`)),
      pr.checks.length ? h("div.yg-checks", pr.checks.map((c) => h(`span.yg-check-pill.${(c.state || "").toLowerCase()}`, `${c.name}: ${(c.state || "").toLowerCase()}`))) : h("p.yg-dim", "Sem checks."),
      h("div.yg-form-row",
        h("button.yg-btn", { type: "button", onclick: () => window.open(pr.url, "_blank", "noopener,noreferrer") }, ic("globe"), "Abrir no GitHub"),
        pr.state === "OPEN" ? [method, h("button.yg-btn.primary", { type: "button", onclick: async () => {
          if (!await confirmDialog({ title: `Mesclar o PR #${pr.number}?`, message: `Mescla no GitHub (${method.value}) em ${pr.baseRefName}. Isso altera o repositório remoto.`, risk: "high", confirmLabel: "Mesclar PR" })) return;
          try {
            const { nonce } = await api.post("/api/confirm", { action: "yggdrasil_floor", target: `${app.doc.id}:${floor.id}:pr-merge` });
            const x = await api.post(`/api/ygg/workspaces/${app.doc.id}/floors/${floor.id}/pr`, { op: "merge", method: method.value, nonce });
            toast(x.output || "PR mesclado.");
          } catch (err) { toastError(err); }
        } }, "Mesclar PR")] : null)));
  })();
  return box;
}

export { renderDiff };
