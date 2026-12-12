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
  variant = "panel",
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
    const documentMode = variant === "document";
    const crepe = new Crepe({
      root,
      defaultValue: initialMarkdown,
      features: {
        [CrepeFeature.AI]: false,
        // Full markdown editor chrome for document mode.
        [CrepeFeature.TopBar]: documentMode,
        [CrepeFeature.Toolbar]: true,
        [CrepeFeature.BlockEdit]: true,
        [CrepeFeature.Placeholder]: true,
      },
      featureConfigs: {
        [CrepeFeature.Placeholder]: {
          text: documentMode
            ? "Write in Markdown — headings, lists, code, quotes…"
            : "Write…",
        },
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
    // Remount only when identity / mode / readonly seed changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editorKey, readonly, variant]);

  return (
    <div
      className={[
        "milkdown-host",
        documentModeClass(variant),
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      data-editor-key={editorKey}
      data-variant={variant}
      ref={rootRef}
    />
  );
}

function documentModeClass(variant: "document" | "panel"): string {
  return variant === "document" ? "milkdown-host--document" : "milkdown-host--panel";
}
