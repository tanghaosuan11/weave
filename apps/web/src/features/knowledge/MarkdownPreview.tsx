import ReactMarkdown from "react-markdown";
import remarkBreaks from "remark-breaks";
import { cn } from "@/lib/utils";

interface MarkdownPreviewProps {
  markdown: string;
  className?: string;
  emptyLabel?: string;
}

/**
 * Static Markdown render for idle cards — not an editor surface.
 * Soft newlines become <br> so card previews match typed line breaks.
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
        remarkPlugins={[remarkBreaks]}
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
