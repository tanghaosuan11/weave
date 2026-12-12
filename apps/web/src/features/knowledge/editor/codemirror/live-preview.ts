import { syntaxTree } from "@codemirror/language";
import { type Range } from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
  WidgetType,
} from "@codemirror/view";

/**
 * Obsidian-style Live Preview: Markdown source stays in the document;
 * decorations hide syntax marks and style content when the cursor is elsewhere.
 */

class BulletWidget extends WidgetType {
  override eq() {
    return true;
  }
  override toDOM() {
    const el = document.createElement("span");
    el.className = "cm-md-bullet";
    el.textContent = "•";
    return el;
  }
}

class CheckboxWidget extends WidgetType {
  constructor(readonly checked: boolean) {
    super();
  }
  override eq(other: CheckboxWidget) {
    return other.checked === this.checked;
  }
  override toDOM() {
    const el = document.createElement("span");
    el.className = this.checked ? "cm-md-task cm-md-task-checked" : "cm-md-task";
    el.textContent = this.checked ? "☑" : "☐";
    return el;
  }
}

class ImageWidget extends WidgetType {
  constructor(
    readonly alt: string,
    readonly url: string,
  ) {
    super();
  }
  override eq(other: ImageWidget) {
    return other.alt === this.alt && other.url === this.url;
  }
  override toDOM() {
    const wrap = document.createElement("span");
    wrap.className = "cm-md-image";
    const img = document.createElement("img");
    img.alt = this.alt;
    img.src = this.url;
    img.loading = "lazy";
    wrap.appendChild(img);
    return wrap;
  }
}

const hide = Decoration.replace({});
const bullet = Decoration.replace({ widget: new BulletWidget() });
const strongMk = Decoration.mark({ class: "cm-md-strong" });
const emMk = Decoration.mark({ class: "cm-md-em" });
const strikeMk = Decoration.mark({ class: "cm-md-strike" });
const codeMk = Decoration.mark({ class: "cm-md-code" });
const linkMk = Decoration.mark({ class: "cm-md-link" });
const monoLine = Decoration.line({ class: "cm-md-mono" });
const quoteLine = Decoration.line({ class: "cm-md-quote" });
const headingLines = [1, 2, 3, 4, 5, 6].map((n) =>
  Decoration.line({ class: `cm-md-h${n}` }),
);

function touchesSelection(
  state: EditorView["state"],
  from: number,
  to: number,
): boolean {
  return state.selection.ranges.some((r) => r.from <= to && r.to >= from);
}

function build(view: EditorView): DecorationSet {
  const { state } = view;
  const doc = state.doc;
  const deco: Range<Decoration>[] = [];

  const eatSpace = (to: number) =>
    doc.sliceString(to, to + 1) === " " ? to + 1 : to;

  const conceal = (
    markFrom: number,
    markTo: number,
    parentFrom: number,
    parentTo: number,
  ) => {
    if (!touchesSelection(state, parentFrom, parentTo)) {
      deco.push(hide.range(markFrom, markTo));
    }
  };

  for (const { from, to } of view.visibleRanges) {
    syntaxTree(state).iterate({
      from,
      to,
      enter: (node) => {
        const name = node.name;
        const heading = /^ATXHeading([1-6])$/.exec(name);
        if (heading) {
          const level = Number(heading[1]);
          deco.push(headingLines[level - 1]!.range(doc.lineAt(node.from).from));
          return;
        }

        switch (name) {
          case "HeaderMark": {
            const parent = node.node.parent;
            if (!parent) break;
            conceal(node.from, eatSpace(node.to), parent.from, parent.to);
            break;
          }
          case "QuoteMark": {
            const parent = node.node.parent;
            if (!parent) break;
            conceal(node.from, eatSpace(node.to), parent.from, parent.to);
            break;
          }
          case "EmphasisMark":
          case "CodeMark":
          case "LinkMark":
          case "URL":
          case "StrikethroughMark": {
            const parent = node.node.parent;
            if (!parent) break;
            conceal(node.from, node.to, parent.from, parent.to);
            break;
          }
          case "StrongEmphasis":
            deco.push(strongMk.range(node.from, node.to));
            break;
          case "Emphasis":
            deco.push(emMk.range(node.from, node.to));
            break;
          case "Strikethrough":
            deco.push(strikeMk.range(node.from, node.to));
            break;
          case "InlineCode":
            deco.push(codeMk.range(node.from, node.to));
            break;
          case "Link":
            deco.push(linkMk.range(node.from, node.to));
            break;
          case "Image": {
            if (touchesSelection(state, node.from, node.to)) break;
            const raw = doc.sliceString(node.from, node.to);
            const match = /^!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/.exec(raw);
            if (!match) break;
            deco.push(
              Decoration.replace({
                widget: new ImageWidget(match[1] ?? "", match[2] ?? ""),
              }).range(node.from, node.to),
            );
            break;
          }
          case "ListMark": {
            const mark = doc.sliceString(node.from, node.to);
            if (!/^[-*+]$/.test(mark)) break;
            const parent = node.node.parent;
            if (parent && touchesSelection(state, parent.from, parent.to)) break;
            deco.push(bullet.range(node.from, node.to));
            break;
          }
          case "TaskMarker": {
            const mark = doc.sliceString(node.from, node.to);
            const checked = /\[[xX]\]/.test(mark);
            const parent = node.node.parent;
            if (parent && touchesSelection(state, parent.from, parent.to)) break;
            deco.push(
              Decoration.replace({
                widget: new CheckboxWidget(checked),
              }).range(node.from, node.to),
            );
            break;
          }
          case "Blockquote": {
            const start = doc.lineAt(node.from).number;
            const end = doc.lineAt(node.to).number;
            for (let n = start; n <= end; n++) {
              deco.push(quoteLine.range(doc.line(n).from));
            }
            break;
          }
          case "FencedCode": {
            const start = doc.lineAt(node.from).number;
            const end = doc.lineAt(node.to).number;
            for (let n = start; n <= end; n++) {
              deco.push(monoLine.range(doc.line(n).from));
            }
            break;
          }
          default:
            break;
        }
      },
    });
  }

  return Decoration.set(deco, true);
}

export const markdownLivePreview = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = build(view);
    }
    update(u: ViewUpdate) {
      if (u.docChanged || u.selectionSet || u.viewportChanged) {
        this.decorations = build(u.view);
      }
    }
  },
  { decorations: (v) => v.decorations },
);
