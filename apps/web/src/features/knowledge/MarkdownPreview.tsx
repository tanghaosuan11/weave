import { memo } from "react";
import { cn } from "@/lib/utils";
import { RichMarkdown } from "./RichMarkdown";
import { softNewlinesToHardBreaks } from "./markdown-soft-breaks";

interface MarkdownPreviewProps {
  markdown: string;
  className?: string;
  emptyLabel?: string;
  /** Focused preview mode: allow selecting text, copying code/formulas/tables. */
  interactive?: boolean;
}

/**
 * Static Markdown render for idle cards — not an editor surface.
 * Soft newlines become visible line breaks to match the editor.
 */
function MarkdownPreviewComponent({
  markdown,
  className,
  emptyLabel,
  interactive = false,
}: MarkdownPreviewProps) {
  const trimmed = markdown.replace(/^\s+|\s+$/g, "");
  if (!trimmed) {
    return emptyLabel ? (
      <p
        className={cn(
          "min-h-10 text-[0.78rem] text-muted-foreground opacity-70",
          className,
        )}
      >
        {emptyLabel}
      </p>
    ) : null;
  }

  return (
    <RichMarkdown
      markdown={trimmed}
      transformSource={softNewlinesToHardBreaks}
      className={cn(
        "min-h-10 text-[0.8125rem] leading-[1.625] text-[color:var(--card-body)]",
        interactive
          ? "pointer-events-auto select-text"
          : "pointer-events-none select-none",
        className,
      )}
    />
  );
}

export const MarkdownPreview = memo(MarkdownPreviewComponent);
