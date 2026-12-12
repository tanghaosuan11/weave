import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
} from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { bracketMatching, defaultHighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { EditorState, type Extension } from "@codemirror/state";
import {
  drawSelection,
  dropCursor,
  EditorView,
  highlightActiveLine,
  keymap,
  placeholder,
} from "@codemirror/view";
import { GFM } from "@lezer/markdown";
import { markdownLivePreview } from "./live-preview";
import {
  cardEditorTheme,
  documentEditorTheme,
  panelEditorTheme,
  weaveMarkdownTheme,
} from "./theme";
import type { MarkdownEditorProps } from "../port";

export function buildMarkdownExtensions(options: {
  variant: NonNullable<MarkdownEditorProps["variant"]>;
  readonly: boolean;
  placeholderText: string;
  onChange: (markdown: string) => void;
  onBlur?: () => void;
  onFocus?: () => void;
}): Extension[] {
  const variantTheme =
    options.variant === "card"
      ? cardEditorTheme
      : options.variant === "document"
        ? documentEditorTheme
        : panelEditorTheme;

  return [
    history(),
    drawSelection(),
    dropCursor(),
    bracketMatching(),
    highlightActiveLine(),
    syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
    markdown({
      base: markdownLanguage,
      extensions: GFM,
    }),
    markdownLivePreview,
    weaveMarkdownTheme,
    variantTheme,
    placeholder(options.placeholderText),
    keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
    EditorState.readOnly.of(options.readonly),
    EditorView.editable.of(!options.readonly),
    EditorView.lineWrapping,
    EditorView.updateListener.of((update) => {
      if (update.docChanged) {
        options.onChange(update.state.doc.toString());
      }
    }),
    EditorView.domEventHandlers({
      blur: () => {
        options.onBlur?.();
        return false;
      },
      focus: () => {
        options.onFocus?.();
        return false;
      },
    }),
  ];
}
