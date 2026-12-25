import { lazy, memo, Suspense } from "react";
import { cn } from "@/lib/utils";
import { plainTextPreview } from "./card-summary";
import { softNewlinesToHardBreaks } from "./markdown-soft-breaks";
import { stripDuplicateLeadingH1 } from "./card-markdown";

const RichMarkdown = lazy(async () => {
  const module = await import("./RichMarkdown");
  return { default: module.RichMarkdown };
});

interface MarkdownPreviewProps {
  markdown: string;
  className?: string;
  emptyLabel?: string;
  /** Card title for preview-only duplicate H1 suppression. */
  title?: string;
  /** Focused preview mode: allow selecting text, copying code/formulas/tables. */
  interactive?: boolean;
}

/**
 * Static Markdown render for idle cards — not an editor surface.
 * Soft newlines become visible line breaks to match the editor.
 * A leading H1 identical to the card title is hidden in preview only.
 */
function MarkdownPreviewComponent({
  markdown,
  className,
  emptyLabel,
  title,
  interactive = false,
}: MarkdownPreviewProps) {
  const trimmed = markdown.replace(/^\s+|\s+$/g, "");
  if (!trimmed) {
    return emptyLabel ? (
      <p
        className={cn(
          "min-h-10 text-[0.8125rem] leading-[1.75] text-[color:var(--card-meta)] opacity-80",
          className,
        )}
      >
        {emptyLabel}
      </p>
    ) : null;
  }

  const previewSource = title
    ? stripDuplicateLeadingH1(trimmed, title)
    : trimmed;

  return (
    <Suspense
      fallback={
        <div
          className={cn(
            "card-markdown min-h-10 text-[0.8125rem] leading-[1.75] whitespace-pre-wrap text-[color:var(--card-body)]",
            className,
          )}
        >
          {plainTextPreview(previewSource, 600)}
        </div>
      }
    >
      <RichMarkdown
        markdown={previewSource}
        transformSource={softNewlinesToHardBreaks}
        className={cn(
          "card-markdown min-h-10 text-[0.8125rem] leading-[1.75] text-[color:var(--card-body)]",
          interactive
            ? "pointer-events-auto select-text"
            : "pointer-events-none select-none",
          className,
        )}
      />
    </Suspense>
  );
}

export const MarkdownPreview = memo(MarkdownPreviewComponent);
