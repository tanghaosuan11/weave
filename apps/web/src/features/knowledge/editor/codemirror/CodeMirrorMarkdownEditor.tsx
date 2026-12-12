import { useEffect, useRef } from "react";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import type { MarkdownEditorProps } from "../port";
import { buildMarkdownExtensions } from "./extensions";
import { useI18n } from "../../../../i18n";
import { cn } from "@/lib/utils";

/**
 * CodeMirror 6 Live Preview adapter.
 * Document model is always Markdown text; remount only when `editorKey` changes.
 * External markdown sync uses transactions — never remounts for autosave.
 */
export function CodeMirrorMarkdownEditor({
  editorKey,
  initialMarkdown,
  onMarkdownChange,
  onBlur,
  onFocus,
  readonly = false,
  className,
  variant = "panel",
}: MarkdownEditorProps) {
  const { t } = useI18n();
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onMarkdownChange);
  const onBlurRef = useRef(onBlur);
  const onFocusRef = useRef(onFocus);
  onChangeRef.current = onMarkdownChange;
  onBlurRef.current = onBlur;
  onFocusRef.current = onFocus;
  /** Skip echoing our own change events back into CM. */
  const applyingExternal = useRef(false);
  const lastEmitted = useRef(initialMarkdown);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const view = new EditorView({
      parent: host,
      state: EditorState.create({
        doc: initialMarkdown,
        extensions: buildMarkdownExtensions({
          variant,
          readonly,
          placeholderText: t("editor.placeholder"),
          onChange: (markdown) => {
            if (applyingExternal.current) return;
            lastEmitted.current = markdown;
            onChangeRef.current(markdown);
          },
          onBlur: () => onBlurRef.current?.(),
          onFocus: () => onFocusRef.current?.(),
        }),
      }),
    });
    viewRef.current = view;
    lastEmitted.current = initialMarkdown;

    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // Remount only when the edited identity / surface / readonly changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editorKey, variant, readonly, t]);

  // External document sync (conflict reload, remote take) without remount.
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (initialMarkdown === current) return;
    if (initialMarkdown === lastEmitted.current) return;
    applyingExternal.current = true;
    view.dispatch({
      changes: { from: 0, to: current.length, insert: initialMarkdown },
    });
    lastEmitted.current = initialMarkdown;
    applyingExternal.current = false;
  }, [initialMarkdown]);

  return (
    <div
      ref={hostRef}
      className={cn(
        "cm-host",
        `cm-host--${variant}`,
        "nodrag nopan nowheel",
        className,
      )}
      data-editor-key={editorKey}
      data-variant={variant}
    />
  );
}
