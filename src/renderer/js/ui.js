// Componentes de interface. Todo texto vindo de dados entra via textContent (nunca innerHTML).

/** Cria elementos: h("div.panel#id", {attrs}, ...filhos). */
export function h(tag, attrs, ...children) {
  const m = tag.match(/^([a-z0-9-]+)?((?:[.#][\w-]+)*)$/i);
  const el = document.createElement(m?.[1] || "div");
  for (const part of (m?.[2] || "").match(/[.#][\w-]+/g) || []) {
    if (part[0] === ".") el.classList.add(part.slice(1));
    else el.id = part.slice(1);
  }
  if (attrs && (typeof attrs !== "object" || attrs instanceof Node || Array.isArray(attrs))) {
    children.unshift(attrs);
    attrs = null;
  }
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === "class") el.className += " " + v;
    else if (k === "style" && typeof v === "object") Object.assign(el.style, v);
    else if (k === "dataset") Object.assign(el.dataset, v);
    else if (v === true) el.setAttribute(k, "");
    else el.setAttribute(k, v);
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

export function clear(el, ...children) {
  el.replaceChildren();
  append(el, children);
  return el;
}

// ---------- formatação ----------
const nf = new Intl.NumberFormat("pt-BR");
export const fmtInt = (n) => (n === null || n === undefined ? "—" : nf.format(n));

export function fmtBytes(b, digits = 1) {
  if (b === null || b === undefined || isNaN(b)) return "—";
  const u = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  let v = Number(b);
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return `${v.toLocaleString("pt-BR", { maximumFractionDigits: i === 0 ? 0 : digits })} ${u[i]}`;
}

export const fmtRate = (bps) => (bps === null || bps === undefined ? "—" : `${fmtBytes(bps)}/s`);
export const fmtPct = (v, d = 0) => (v === null || v === undefined ? "—" : `${Number(v).toLocaleString("pt-BR", { maximumFractionDigits: d })}%`);

export function toDate(v) {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number") return new Date(v < 1e12 ? v * 1000 : v);
  const d = new Date(v);
  return isNaN(d) ? null : d;
}

export function fmtDate(v, withTime = true) {
  const d = toDate(v);
  if (!d) return "—";
  return d.toLocaleString("pt-BR", withTime ? { dateStyle: "short", timeStyle: "short" } : { dateStyle: "short" });
}

export function fmtAgo(v) {
  const d = toDate(v);
  if (!d) return "—";
  const s = Math.round((Date.now() - d.getTime()) / 1000);
  if (s < 0) return "agora";
  if (s < 60) return `há ${s}s`;
  if (s < 3600) return `há ${Math.floor(s / 60)} min`;
  if (s < 86400) return `há ${Math.floor(s / 3600)} h`;
  if (s < 86400 * 30) return `há ${Math.floor(s / 86400)} d`;
  return fmtDate(d, false);
}

export function fmtDuration(sec) {
  if (sec === null || sec === undefined) return "—";
  sec = Math.round(sec);
  if (sec < 60) return `${sec}s`;
  if (sec < 3600) return `${Math.floor(sec / 60)}min ${sec % 60}s`;
  const hh = Math.floor(sec / 3600);
  if (hh < 48) return `${hh}h ${Math.floor((sec % 3600) / 60)}min`;
  return `${Math.floor(hh / 24)}d ${hh % 24}h`;
}

// ---------- ícones (traço 1.6, 24x24) ----------
const ICONS = {
  dashboard: "M3 21V10l4-3 4 3V5l4-3 4 3v16M3 21h18M9 21v-5h6v5",
  yggdrasil: "M3 18a9 9 0 0 1 18 0M6 18a6 6 0 0 1 12 0M9 18a3 3 0 0 1 6 0",
  projects: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",
  tech: "M12 3 3 8l9 5 9-5-9-5zM3 13l9 5 9-5M3 17.5l9 5 9-5",
  skills: "M5 4h10a4 4 0 0 1 4 4v12H9a4 4 0 0 1-4-4zM9 4v12M12 8h4M12 11h4",
  claude: "M12 3v18M3 12h18M5.6 5.6l12.8 12.8M18.4 5.6 5.6 18.4",
  ai: "M8 8h8v8H8zM4 10h2M4 14h2M18 10h2M18 14h2M10 4v2M14 4v2M10 18v2M14 18v2",
  monitor: "M3 12h4l2-6 4 12 2-6h6",
  processes: "M4 6h16M4 12h16M4 18h10",
  activity: "M12 7v5l3 2M21 12a9 9 0 1 1-9-9",
  settings: "M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0M14 4v4M8 10v4M16 16v4",
  refresh: "M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7",
  folder: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",
  terminal: "M4 5h16v14H4zM7 9l3 3-3 3M12 15h5",
  code: "M8 8l-4 4 4 4M16 8l4 4-4 4M14 5l-4 14",
  play: "M7 5l12 7-12 7z",
  stop: "M6 6h12v12H6z",
  plus: "M12 5v14M5 12h14",
  send: "M4 12l16-8-6 16-3-7z",
  trash: "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3",
  up: "M12 19V5M6 11l6-6 6 6",
  down: "M12 5v14M6 13l6 6 6-6",
  eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
  external: "M14 4h6v6M20 4l-9 9M18 14v6H4V6h6",
  db: "M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3zM4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3",
  shield: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z",
  back: "M15 5l-7 7 7 7",
  x: "M6 6l12 12M18 6 6 18",
  whatsapp: "M4 20l1.4-4.2A8 8 0 1 1 8.4 18.7zM9 9.5c0 3 2.5 5.5 5.5 5.5l1.2-1.4-2-1-1 .9a4 4 0 0 1-2.2-2.2l.9-1-1-2z",
};

export function icon(name) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke-width", "1.6");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  const p = document.createElementNS(ns, "path");
  p.setAttribute("d", ICONS[name] || ICONS.dashboard);
  svg.append(p);
  return svg;
}

export function btn(label, opts = {}) {
  const b = h(`button.btn${opts.kind ? "." + opts.kind : ""}${opts.sm ? ".sm" : ""}`,
    { type: "button", title: opts.title, "aria-label": opts.aria, disabled: opts.disabled },
    opts.icon ? icon(opts.icon) : null, label);
  if (opts.onClick) {
    b.addEventListener("click", async (e) => {
      if (b.classList.contains("busy")) return;
      b.classList.add("busy");
      try { await opts.onClick(e); } catch (err) { toastError(err); } finally { b.classList.remove("busy"); }
    });
  }
  return b;
}

export const rune = (state, label) => h(`span.rune.${state}`, { title: label, role: label ? "img" : null, "aria-label": label });
export const tag = (text, kind = "") => h(`span.tag${kind ? "." + kind : ""}`, text);

export function meter(pct, kind) {
  const p = Math.max(0, Math.min(100, pct || 0));
  // kind "ratio" = proporção (sem cores de alerta); sem kind = uso, com alerta a partir de 75%/90%.
  const cls = kind === "ratio" ? "" : kind || (p >= 90 ? "crit" : p >= 75 ? "hot" : "");
  return h(`div.meter${cls ? "." + cls : ""}`, { role: "meter", "aria-valuenow": Math.round(p), "aria-valuemin": 0, "aria-valuemax": 100 },
    h("span", { style: { width: `${p}%` } }));
}

// ---------- toasts ----------
export function toast(msg, kind = "") {
  const box = document.getElementById("toasts");
  const t = h(`div.toast${kind ? "." + kind : ""}`, msg);
  box.append(t);
  setTimeout(() => t.remove(), kind === "err" ? 7000 : 4000);
}
export const toastError = (err) => toast(err?.message || String(err), "err");

// ---------- modal ----------
const modal = () => document.getElementById("modal");

export function openModal({ title, body, actions = [], wide = false, onClose }) {
  const dlg = modal();
  dlg.classList.toggle("wide", wide);
  const close = () => dlg.close();
  clear(dlg,
    h("div.modal-head", h("h2", title), h("span", { style: { marginLeft: "auto" } }, btn("", { icon: "x", kind: "ghost", sm: true, aria: "Fechar", onClick: close }))),
    h("div.modal-body", body),
    actions.length ? h("div.modal-foot", actions.map((a) => (a instanceof Node ? a : btn(a.label, { ...a, onClick: async () => { const r = await a.onClick?.(); if (r !== false) close(); } })))) : null);
  dlg.onclose = () => onClose?.();
  dlg.showModal();
  // Foco no primeiro campo (e não no botão de fechar), e Enter num campo de uma linha confirma a ação principal.
  const field = dlg.querySelector(".modal-body input:not([type=checkbox]):not([type=file]), .modal-body textarea, .modal-body select");
  field?.focus();
  dlg.querySelectorAll(".modal-body input:not([type=checkbox]):not([type=file])").forEach((inp) => inp.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.isComposing && !inp.list) { e.preventDefault(); dlg.querySelector(".modal-foot .btn.primary")?.click(); }
  }));
  return { close, el: dlg };
}

/** Confirmação explícita. Retorna true só se o usuário confirmar. */
export function confirmDialog({ title, message, detail, confirmLabel = "Confirmar", risk = "medium" }) {
  return new Promise((resolve) => {
    let ok = false;
    openModal({
      title,
      body: [
        h(`div.risk${risk === "high" ? ".high" : ""}`, h("div", message)),
        detail ? (detail instanceof Node ? detail : h("pre", detail)) : null,
      ],
      actions: [
        { label: "Cancelar", kind: "ghost", onClick: () => {} },
        { label: confirmLabel, kind: risk === "high" ? "danger" : "primary", onClick: () => { ok = true; } },
      ],
      onClose: () => resolve(ok),
    });
  });
}

// ---------- estados ----------
export const loading = (text = "Carregando…") => h("div.loading", text);
export const empty = (title, text, action) => h("div.empty", h("strong", title), text ? h("div", text) : null, action ? h("div", { style: { marginTop: "12px" } }, action) : null);
export const errorBox = (err, retry) => h("div.error-box", h("strong", "Não foi possível carregar"), h("div", err?.message || String(err)),
  retry ? h("div", { style: { marginTop: "10px" } }, btn("Tentar de novo", { icon: "refresh", sm: true, onClick: retry })) : null);

export function panel(title, body, tools) {
  return h("section.panel",
    h("div.panel-head", h("h2", title), tools ? h("div.tools", tools) : null),
    body instanceof Node && body.classList?.contains("panel-body") ? body : h("div.panel-body", body));
}

export function pageHead({ crumb, title, desc, actions }) {
  return h("div.page-head",
    h("div", crumb ? h("div.crumb", crumb) : null, h("h1", title), desc ? h("p", desc) : null),
    actions?.length ? h("div.actions", actions) : null);
}

// ---------- tabela ordenável ----------
/**
 * cols: [{key, label, num?, sort?: (row)=>valor, render?: (row)=>Node|string, width?}]
 */
export function dataTable(cols, rows, { onRow, sortKey, sortDir = "asc", emptyText = "Nada para mostrar.", rowKey } = {}) {
  let key = sortKey;
  let dir = sortDir;
  const tbody = h("tbody");
  const ths = cols.map((c) => {
    const th = h(`th${c.num ? ".num" : ""}${c.sort !== false ? ".sortable" : ""}`, { scope: "col", style: c.width ? { width: c.width } : null }, c.label);
    if (c.sort !== false) {
      th.tabIndex = 0;
      const act = () => { if (key === c.key) dir = dir === "asc" ? "desc" : "asc"; else { key = c.key; dir = c.num ? "desc" : "asc"; } render(); };
      th.addEventListener("click", act);
      th.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); act(); } });
    }
    return th;
  });
  function val(row, c) {
    if (typeof c.sort === "function") return c.sort(row);
    return row[c.key];
  }
  function render() {
    ths.forEach((th, i) => th.setAttribute("aria-sort", cols[i].key === key ? (dir === "asc" ? "ascending" : "descending") : "none"));
    const c = cols.find((x) => x.key === key);
    const sorted = c ? [...rows].sort((a, b) => {
      const va = val(a, c); const vb = val(b, c);
      if (va === vb) return 0;
      if (va === null || va === undefined) return 1;
      if (vb === null || vb === undefined) return -1;
      const r = typeof va === "number" && typeof vb === "number" ? va - vb : String(va).localeCompare(String(vb), "pt-BR", { numeric: true, sensitivity: "base" });
      return dir === "asc" ? r : -r;
    }) : rows;
    clear(tbody, sorted.length ? sorted.map((r) => {
      const tr = h(`tr${onRow ? ".clickable" : ""}`, { dataset: rowKey ? { key: rowKey(r) } : null },
        cols.map((cc) => h(`td${cc.num ? ".num" : ""}`, cc.render ? cc.render(r) : (r[cc.key] ?? "—"))));
      if (onRow) {
        tr.tabIndex = 0;
        tr.addEventListener("click", (e) => { if (!e.target.closest("button,a,input,select")) onRow(r); });
        tr.addEventListener("keydown", (e) => { if (e.key === "Enter") onRow(r); });
      }
      return tr;
    }) : h("tr", h("td", { colspan: cols.length }, h("div.empty", emptyText))));
  }
  render();
  const table = h("table.data", h("thead", h("tr", ths)), tbody);
  table.update = (newRows) => { rows = newRows; render(); };
  return h("div.table-wrap", table);
}

// ---------- gráficos em canvas (sem bibliotecas) ----------
const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();

/** Gráfico de linhas. series: [{values:[n|null], color, label}] ; max fixo opcional. */
export function drawLines(canvas, series, { max = null, grid = true, fill = true } = {}) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth || 300;
  const hgt = canvas.clientHeight || 150;
  if (canvas.width !== w * dpr || canvas.height !== hgt * dpr) { canvas.width = w * dpr; canvas.height = hgt * dpr; }
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, hgt);
  const all = series.flatMap((s) => s.values.filter((v) => v !== null && v !== undefined));
  const top = max ?? Math.max(1, ...all) * 1.15;
  if (grid) {
    ctx.strokeStyle = css("--line");
    ctx.lineWidth = 1;
    for (let i = 1; i < 4; i++) {
      const y = Math.round((hgt * i) / 4) + 0.5;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    }
  }
  for (const s of series) {
    const n = s.values.length;
    if (n < 2) continue;
    const x = (i) => (i / (n - 1)) * w;
    const y = (v) => hgt - (Math.min(v, top) / top) * (hgt - 4) - 2;
    ctx.beginPath();
    let started = false;
    s.values.forEach((v, i) => {
      if (v === null || v === undefined) { started = false; return; }
      if (!started) { ctx.moveTo(x(i), y(v)); started = true; } else ctx.lineTo(x(i), y(v));
    });
    ctx.strokeStyle = s.color;
    ctx.lineWidth = s.width || 1.6;
    ctx.stroke();
    if (fill && s.fill !== false && s === series[0]) {
      const last = s.values.length - 1;
      ctx.lineTo(x(last), hgt);
      ctx.lineTo(x(s.values.findIndex((v) => v !== null && v !== undefined)), hgt);
      ctx.closePath();
      ctx.globalAlpha = 0.09;
      ctx.fillStyle = s.color;
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  }
}

export function chart(series, opts = {}) {
  const canvas = h("canvas", { role: "img", "aria-label": opts.label || "gráfico" });
  if (opts.height) canvas.style.height = `${opts.height}px`;
  const wrap = h("div.chart", canvas,
    opts.legend !== false ? h("div.chart-legend", series.map((s) => h("span", h("i", { style: { background: s.color } }), s.label))) : null);
  wrap.draw = (newSeries) => drawLines(canvas, newSeries || series, opts);
  requestAnimationFrame(() => wrap.draw());
  return wrap;
}

export const COLORS = { frost: "#86b5c8", gold: "#c9a45c", ok: "#7fae7a", warn: "#d9a441", err: "#d66a4e", violet: "#a99bd6", dim: "#6d7784" };

// ---------- Markdown seguro (subconjunto) ----------
export function markdown(text) {
  const root = h("div.md");
  const lines = String(text || "").replace(/\r\n/g, "\n").split("\n");
  let i = 0;
  let para = [];
  const flush = () => { if (para.length) { root.append(inline(h("p"), para.join(" "))); para = []; } };
  while (i < lines.length) {
    const line = lines[i];
    const fence = line.match(/^```(\S*)/);
    if (fence) {
      flush();
      const buf = [];
      i++;
      while (i < lines.length && !lines[i].startsWith("```")) buf.push(lines[i++]);
      i++;
      root.append(h("pre", h("code", buf.join("\n"))));
      continue;
    }
    const hd = line.match(/^(#{1,4})\s+(.*)/);
    if (hd) { flush(); root.append(inline(h(`h${Math.min(4, hd[1].length + 1)}`), hd[2])); i++; continue; }
    if (/^\s*[-*]\s+/.test(line) || /^\s*\d+[.)]\s+/.test(line)) {
      flush();
      const ordered = /^\s*\d+[.)]\s+/.test(line);
      const list = h(ordered ? "ol" : "ul");
      while (i < lines.length && (ordered ? /^\s*\d+[.)]\s+/ : /^\s*[-*]\s+/).test(lines[i])) {
        list.append(inline(h("li"), lines[i].replace(ordered ? /^\s*\d+[.)]\s+/ : /^\s*[-*]\s+/, "")));
        i++;
      }
      root.append(list);
      continue;
    }
    if (!line.trim()) { flush(); i++; continue; }
    para.push(line);
    i++;
  }
  flush();
  return root;
}

function inline(el, text) {
  const re = /(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\([^)\s]+\))/g;
  let last = 0;
  for (const m of text.matchAll(re)) {
    if (m.index > last) el.append(text.slice(last, m.index));
    const tok = m[0];
    if (tok.startsWith("`")) el.append(h("code", tok.slice(1, -1)));
    else if (tok.startsWith("**")) el.append(h("strong", tok.slice(2, -2)));
    else {
      const mm = tok.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      const href = mm[2];
      if (/^https?:\/\//.test(href)) el.append(h("a", { href, target: "_blank", rel: "noopener noreferrer" }, mm[1]));
      else el.append(mm[1]);
    }
    last = m.index + tok.length;
  }
  if (last < text.length) el.append(text.slice(last));
  return el;
}

export function debounce(fn, ms = 200) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

/** Acompanha uma tarefa do backend até terminar e mostra toast ao final. */
export async function watchTask(api, task, { onDone, quiet } = {}) {
  let t = task;
  while (t && (t.status === "queued" || t.status === "running")) {
    await new Promise((r) => setTimeout(r, 1200));
    try { t = await api.get(`/api/tasks/${task.id}`); } catch { break; }
  }
  if (!quiet && t) {
    if (t.status === "ok") toast(`${t.title}: concluído. ${t.message || ""}`, "ok");
    else if (t.status === "cancelled") toast(`${t.title}: cancelado.`, "warn");
    else toast(`${t.title}: falhou. ${t.error || ""}`, "err");
  }
  onDone?.(t);
  return t;
}
