import type { Range } from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
  WidgetType,
} from "@codemirror/view";
import katex from "katex";
import { findInlineMathRanges } from "../../math-delimiters";

class MathWidget extends WidgetType {
  constructor(
    readonly latex: string,
    readonly display: boolean,
  ) {
    super();
  }

  override eq(other: MathWidget) {
    return other.latex === this.latex && other.display === this.display;
  }

  override toDOM() {
    const host = document.createElement(this.display ? "span" : "span");
    host.className = this.display
      ? "cm-md-math cm-md-math-block"
      : "cm-md-math";
    if (this.display) {
      host.style.display = "inline-block";
      host.style.maxWidth = "100%";
      host.style.overflowX = "auto";
      host.style.verticalAlign = "middle";
    }
    try {
      host.innerHTML = katex.renderToString(this.latex, {
        displayMode: this.display,
        throwOnError: false,
        strict: "ignore",
      });
    } catch {
      host.textContent = this.latex;
    }
    return host;
  }

  override ignoreEvent() {
    return false;
  }
}

function touchesSelection(
  state: EditorView["state"],
  from: number,
  to: number,
): boolean {
  return state.selection.ranges.some(
    (range) => range.from <= to && range.to >= from,
  );
}

function build(view: EditorView): DecorationSet {
  const decorations: Range<Decoration>[] = [];
  const doc = view.state.doc;
  let fence: string | null = null;
  let displayClose: "$$" | "\\]" | null = null;

  for (let lineNumber = 1; lineNumber <= doc.lines; lineNumber += 1) {
    const line = doc.line(lineNumber);
    const trimmed = line.text.trimStart();
    if (trimmed.startsWith("```") || trimmed.startsWith("~~~")) {
      const marker = trimmed.slice(0, 3);
      if (fence === null) fence = marker;
      else if (fence === marker) fence = null;
      continue;
    }
    if (fence !== null) continue;
    if (displayClose) {
      if (
        (displayClose === "$$" && line.text.includes("$$")) ||
        (displayClose === "\\]" && line.text.includes("\\]"))
      ) {
        displayClose = null;
      }
      continue;
    }
    if (trimmed.startsWith("$$")) {
      const rest = trimmed.slice(2);
      if (!rest.includes("$$")) {
        if (line.text.trim() === "$$") {
          displayClose = "$$";
          continue;
        }
      }
    }
    if (trimmed.startsWith("\\[") && !line.text.includes("\\]")) {
      displayClose = "\\]";
      continue;
    }
    for (const range of findInlineMathRanges(line.text)) {
      const from = line.from + range.from;
      const to = line.from + range.to;
      if (touchesSelection(view.state, from, to)) continue;
      decorations.push(
        Decoration.replace({
          widget: new MathWidget(range.latex, range.display),
        }).range(from, to),
      );
    }
  }
  return Decoration.set(decorations, true);
}

export const markdownMathPreview = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = build(view);
    }
    update(update: ViewUpdate) {
      if (
        update.docChanged ||
        update.selectionSet ||
        update.viewportChanged
      ) {
        this.decorations = build(update.view);
      }
    }
  },
  { decorations: (view) => view.decorations },
);
