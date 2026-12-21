import { useEffect, useRef } from "react";
import { Compartment, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import type { MarkdownEditorProps } from "../port";
import { buildMarkdownExtensions } from "./extensions";
import { useI18n } from "../../../../i18n";
import { cn } from "@/lib/utils";

function editableExtensions(editable: boolean) {
  return [EditorState.readOnly.of(!editable), EditorView.editable.of(editable)];
}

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
  capturePointer = true,
  focusClientPoint = null,
  onFocusClientPointApplied,
  autoFocus = false,
  className,
  placeholder: placeholderProp,
  variant = "panel",
}: MarkdownEditorProps) {
  const { t } = useI18n();
  const placeholderText = placeholderProp ?? t("editor.placeholder");
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const editableCompartment = useRef(new Compartment());
  const onChangeRef = useRef(onMarkdownChange);
  const onBlurRef = useRef(onBlur);
  const onFocusRef = useRef(onFocus);
  const onFocusPointAppliedRef = useRef(onFocusClientPointApplied);
  onChangeRef.current = onMarkdownChange;
  onBlurRef.current = onBlur;
  onFocusRef.current = onFocus;
  onFocusPointAppliedRef.current = onFocusClientPointApplied;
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
        extensions: [
          ...buildMarkdownExtensions({
            variant,
            placeholderText,
            onChange: (markdown) => {
              if (applyingExternal.current) return;
              lastEmitted.current = markdown;
              onChangeRef.current(markdown);
            },
            onBlur: () => onBlurRef.current?.(),
            onFocus: () => onFocusRef.current?.(),
          }),
          editableCompartment.current.of(editableExtensions(!readonly)),
        ],
      }),
    });
    viewRef.current = view;
    lastEmitted.current = initialMarkdown;

    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // Remount only when the edited identity / surface changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editorKey, variant, placeholderText]);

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

  // Idle card = not editable (drag-friendly); focused card = editable.
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: editableCompartment.current.reconfigure(
        editableExtensions(!readonly),
      ),
    });
  }, [readonly]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view || !autoFocus || focusClientPoint) return;
    view.focus();
  }, [autoFocus, focusClientPoint, editorKey]);

  // One-shot caret after click-to-edit (not after drag).
  useEffect(() => {
    if (!focusClientPoint) return;
    const view = viewRef.current;
    if (!view) return;
    const pos =
      view.posAtCoords({
        x: focusClientPoint.clientX,
        y: focusClientPoint.clientY,
      }) ?? view.state.doc.length;
    view.focus();
    view.dispatch({
      selection: { anchor: pos },
      scrollIntoView: true,
    });
    onFocusPointAppliedRef.current?.();
  }, [focusClientPoint]);

  return (
    <div
      ref={hostRef}
      className={cn(
        "cm-host h-auto min-h-0",
        variant === "panel" && "min-h-48 rounded-[var(--radius)] bg-transparent",
        variant === "document" && "min-h-96",
        capturePointer && "nodrag nopan nowheel",
        className,
      )}
      data-editor-key={editorKey}
      data-variant={variant}
      data-capture-pointer={capturePointer ? "true" : "false"}
    />
  );
}
