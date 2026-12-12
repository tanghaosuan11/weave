import { EditorView } from "@codemirror/view";

/** Shared Live Preview look — card / panel / document density via CSS vars. */
export const weaveMarkdownTheme = EditorView.theme({
  "&": {
    fontSize: "0.9rem",
    backgroundColor: "transparent",
  },
  "&.cm-focused": {
    outline: "none",
  },
  ".cm-scroller": {
    fontFamily: "var(--font-sans)",
    lineHeight: "1.55",
  },
  ".cm-content": {
    padding: "0.15rem 0.1rem 0.6rem",
    caretColor: "var(--primary)",
    minHeight: "4.5rem",
  },
  ".cm-line": {
    padding: "0 2px",
  },
  ".cm-cursor, .cm-dropCursor": {
    borderLeftColor: "var(--primary)",
  },
  "&.cm-focused .cm-selectionBackground, .cm-selectionBackground": {
    backgroundColor: "color-mix(in oklch, var(--primary) 22%, transparent) !important",
  },
  ".cm-activeLine": {
    backgroundColor: "transparent",
  },
  ".cm-gutters": {
    display: "none",
  },

  /* Live Preview styles */
  ".cm-md-h1": {
    fontFamily: "var(--font-heading)",
    fontSize: "1.45rem",
    fontWeight: "650",
    letterSpacing: "-0.02em",
    lineHeight: "1.3",
  },
  ".cm-md-h2": {
    fontFamily: "var(--font-heading)",
    fontSize: "1.25rem",
    fontWeight: "600",
    letterSpacing: "-0.015em",
    lineHeight: "1.3",
  },
  ".cm-md-h3": {
    fontFamily: "var(--font-heading)",
    fontSize: "1.1rem",
    fontWeight: "600",
    lineHeight: "1.35",
  },
  ".cm-md-h4, .cm-md-h5, .cm-md-h6": {
    fontWeight: "600",
    fontSize: "0.98rem",
  },
  ".cm-md-strong": {
    fontWeight: "700",
  },
  ".cm-md-em": {
    fontStyle: "italic",
  },
  ".cm-md-strike": {
    textDecoration: "line-through",
    opacity: "0.85",
  },
  ".cm-md-code": {
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
    fontSize: "0.86em",
    backgroundColor: "color-mix(in oklch, var(--muted) 80%, transparent)",
    borderRadius: "0.3rem",
    padding: "0.05rem 0.28rem",
  },
  ".cm-md-link": {
    color: "var(--primary)",
    textDecoration: "underline",
    textUnderlineOffset: "2px",
  },
  ".cm-md-quote": {
    color: "var(--muted-foreground)",
    borderLeft: "3px solid color-mix(in oklch, var(--primary) 45%, transparent)",
    paddingLeft: "0.65rem",
  },
  ".cm-md-mono": {
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
    fontSize: "0.84em",
    backgroundColor: "color-mix(in oklch, var(--muted) 55%, transparent)",
  },
  ".cm-md-bullet": {
    color: "var(--primary)",
    paddingRight: "0.35rem",
  },
  ".cm-md-task": {
    color: "var(--muted-foreground)",
    paddingRight: "0.35rem",
  },
  ".cm-md-task-checked": {
    color: "var(--primary)",
  },
  ".cm-md-image img": {
    maxWidth: "100%",
    borderRadius: "var(--radius)",
    display: "block",
    margin: "0.35rem 0",
  },
});

export const cardEditorTheme = EditorView.theme({
  "&": {
    height: "auto",
    color: "var(--card-body)",
  },
  ".cm-scroller": {
    overflow: "hidden",
  },
  ".cm-content": {
    minHeight: "2.5rem",
    fontSize: "0.8125rem",
    lineHeight: "1.625",
  },
  ".cm-placeholder": {
    color: "var(--muted-foreground)",
    opacity: "0.7",
    fontSize: "0.78rem",
  },
});

export const panelEditorTheme = EditorView.theme({
  ".cm-content": {
    minHeight: "12rem",
    padding: "0.55rem 0.65rem 1rem",
  },
});

export const documentEditorTheme = EditorView.theme({
  ".cm-content": {
    minHeight: "20rem",
    maxWidth: "46rem",
    margin: "0 auto",
    padding: "0.75rem 1rem 2rem",
    fontSize: "1.02rem",
    lineHeight: "1.65",
  },
  ".cm-md-h1": { fontSize: "1.7rem" },
  ".cm-md-h2": { fontSize: "1.35rem" },
});
