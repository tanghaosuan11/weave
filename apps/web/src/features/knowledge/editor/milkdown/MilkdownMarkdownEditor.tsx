import { useEffect, useRef } from "react";
import { Crepe, CrepeFeature } from "@milkdown/crepe";
import "@milkdown/crepe/theme/common/style.css";
import "@milkdown/crepe/theme/frame.css";
import type { MarkdownEditorProps } from "../port";

/**
 * Milkdown Crepe adapter. Emits Markdown only — never ProseMirror JSON.
 * Feature code should import {@link MarkdownEditor}, not this module.
 */
export function MilkdownMarkdownEditor({
  editorKey,
  initialMarkdown,
  onMarkdownChange,
  onBlur,
  readonly = false,
  className,
}: MarkdownEditorProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const changeRef = useRef(onMarkdownChange);
  const blurRef = useRef(onBlur);
  changeRef.current = onMarkdownChange;
  blurRef.current = onBlur;

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    let disposed = false;
    const crepe = new Crepe({
      root,
      defaultValue: initialMarkdown,
      features: {
        // Keep the editor local; AI proposals go through Discussion/CommandBus.
        [CrepeFeature.AI]: false,
      },
    });

    crepe.setReadonly(readonly);
    crepe.on((listener) => {
      listener.markdownUpdated((_ctx, markdown, prevMarkdown) => {
        if (disposed) return;
        if (markdown === prevMarkdown) return;
        changeRef.current(markdown);
      });
      listener.blur(() => {
        blurRef.current?.();
      });
    });

    void crepe.create();

    return () => {
      disposed = true;
      void crepe.destroy();
      root.replaceChildren();
    };
    // Remount only when the edited document identity / seed changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editorKey, readonly]);

  return (
    <div
      className={className ? `milkdown-host ${className}` : "milkdown-host"}
      data-editor-key={editorKey}
      ref={rootRef}
    />
  );
}
