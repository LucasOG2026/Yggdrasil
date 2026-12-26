// Notas do Yggdrasil: markdown com editor CodeMirror 6 e modo de leitura renderizado.
import { EditorView, EditorState, basicSetup, markdown, markdownLanguage, languages, keymap, indentWithTab,
  syntaxHighlighting, HighlightStyle, tags, placeholder } from "/static/vendor/cm/codemirror.js";
import { markdown as renderMd } from "../ui.js";

export const NOTE_COLORS = {
  yellow: "#D9A32B", orange: "#A8553A", pink: "#9E2B25", purple: "#7A5C86", blue: "#1F4E79", green: "#365E32", gray: "#4A5551",
};
export const NOTE_NAMES = { yellow: "Ocre", orange: "Ferrugem", pink: "Garança", purple: "Urze", blue: "Ísatis", green: "Musgo", gray: "Cinza" };

const hl = HighlightStyle.define([
  { tag: tags.heading1, fontSize: "1.45em", fontWeight: "700" },
  { tag: tags.heading2, fontSize: "1.25em", fontWeight: "700" },
  { tag: tags.heading3, fontSize: "1.1em", fontWeight: "650" },
  { tag: tags.heading, fontWeight: "650" },
  { tag: tags.strong, fontWeight: "700" },
  { tag: tags.emphasis, fontStyle: "italic" },
  { tag: tags.strikethrough, textDecoration: "line-through" },
  { tag: tags.link, color: "var(--acao)", textDecoration: "underline" },
  { tag: tags.url, color: "var(--acao)" },
  { tag: tags.monospace, fontFamily: "var(--font-mono)" },
  { tag: tags.quote, color: "var(--text-dim)", fontStyle: "italic" },
  { tag: tags.processingInstruction, color: "var(--text-dim)" },
  { tag: tags.keyword, color: "var(--acao)" }, { tag: tags.string, color: "var(--ok)" }, { tag: tags.number, color: "var(--err)" },
  { tag: tags.comment, color: "var(--text-dim)" }, { tag: tags.typeName, color: "var(--acao)" },
]);

const theme = EditorView.theme({
  "&": { height: "100%", fontSize: "var(--note-fs)", background: "transparent", color: "var(--text)" },
  ".cm-scroller": { fontFamily: "var(--font-body)", lineHeight: "1.55" },
  ".cm-content": { padding: "12px 18px", caretColor: "var(--text)" },
  ".cm-gutters": { display: "none" },
  ".cm-activeLine": { background: "transparent" },
  ".cm-selectionBackground, &.cm-focused .cm-selectionBackground, ::selection": { background: "color-mix(in srgb, var(--acao) 32%, transparent) !important" },
  "&.cm-focused": { outline: "none" },
  ".cm-cursor": { borderLeftColor: "var(--text)", borderLeftWidth: "2px" },
  ".cm-placeholder": { color: "var(--text-faint)" },
});

export class NoteView {
  /** host: corpo do nó; hooks: { onChange(text), onFocus } */
  constructor(host, node, hooks = {}) {
    this.host = host;
    this.node = node;
    this.hooks = hooks;
    this.preview = node.preview !== false && !!node.text;
    this.render();
  }

  render() {
    this.editor?.destroy();
    this.editor = null;
    this.host.replaceChildren();
    this.host.style.setProperty("--note-fs", `calc(${this.node.fontSize || 15}px * var(--letra))`);
    if (this.preview) {
      const md = renderMd(this.node.text || "");
      md.classList.add("yg-note-md");
      if (!this.node.text) md.append(Object.assign(document.createElement("p"), { className: "yg-dim", textContent: "Nota vazia. Clique duas vezes para escrever." }));
      this.host.append(md);
      return;
    }
    this.editor = new EditorView({
      parent: this.host,
      state: EditorState.create({
        doc: this.node.text || "",
        extensions: [
          basicSetup, keymap.of([indentWithTab]), theme, syntaxHighlighting(hl), EditorView.lineWrapping,
          markdown({ base: markdownLanguage, codeLanguages: languages }), placeholder("Escreva em markdown…"),
          EditorView.updateListener.of((u) => {
            if (u.docChanged) { this.node.text = u.state.doc.toString(); this.hooks.onChange?.(this.node.text); }
            if (u.focusChanged && u.view.hasFocus) this.hooks.onFocus?.();
          }),
        ],
      }),
    });
  }

  setPreview(on) {
    if (this.preview === on) return;
    this.preview = on;
    this.node.preview = on;
    this.render();
    if (!on) setTimeout(() => this.focus(), 0);
  }

  setFontSize(px) { this.node.fontSize = px; this.host.style.setProperty("--note-fs", `calc(${px}px * var(--letra))`); }
  focus() { this.editor?.focus(); }
  isEditing() { return !!this.editor?.hasFocus; }
  dispose() { this.editor?.destroy(); }
}

/** Texto solto no canvas (ferramenta Aa): editável no lugar, sem moldura. */
export class TextView {
  constructor(host, node, hooks = {}) {
    this.host = host;
    this.node = node;
    this.hooks = hooks;
    this.el = document.createElement("div");
    this.el.className = "yg-text-body";
    this.el.textContent = node.text || "";
    this.el.dataset.placeholder = "Texto";
    this.el.style.fontSize = `calc(${node.fontSize || 28}px * var(--letra) / 1.15)`;
    this.el.addEventListener("input", () => { this.node.text = this.el.innerText; this.hooks.onChange?.(this.node.text); });
    this.el.addEventListener("blur", () => { this.el.contentEditable = "false"; this.hooks.onBlur?.(); });
    this.el.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); this.el.blur(); } });
    host.append(this.el);
  }
  edit() {
    this.el.contentEditable = "plaintext-only";
    this.el.focus();
    const r = document.createRange(); r.selectNodeContents(this.el);
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
  }
  isEditing() { return this.el.isContentEditable && document.activeElement === this.el; }
  setFontSize(px) { this.node.fontSize = px; this.el.style.fontSize = `calc(${px}px * var(--letra) / 1.15)`; }
  focus() { this.edit(); }
  dispose() {}
}
