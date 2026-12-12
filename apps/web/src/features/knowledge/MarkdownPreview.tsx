import ReactMarkdown from "react-markdown";
import { cn } from "@/lib/utils";

interface MarkdownPreviewProps {
  markdown: string;
  className?: string;
  emptyLabel?: string;
}

/**
 * Static Markdown render for idle cards — not an editor surface.
 * Keeps DOM light so cards read as knowledge objects, not textareas.
 */
export function MarkdownPreview({
  markdown,
  className,
  emptyLabel,
}: MarkdownPreviewProps) {
  const trimmed = markdown.trim();
  if (!trimmed) {
    return emptyLabel ? (
      <p className={cn("md-preview md-preview--empty", className)}>{emptyLabel}</p>
    ) : null;
  }

  return (
    <div className={cn("md-preview", className)}>
      <ReactMarkdown
        components={{
          a: ({ href, children }) => (
            <a href={href} target="_blank" rel="noreferrer noopener">
              {children}
            </a>
          ),
        }}
      >
        {trimmed}
      </ReactMarkdown>
    </div>
  );
}
