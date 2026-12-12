import ReactMarkdown from "react-markdown";
import remarkBreaks from "remark-breaks";
import { cn } from "@/lib/utils";
import { softNewlinesToHardBreaks } from "./markdown-soft-breaks";

interface MarkdownPreviewProps {
  markdown: string;
  className?: string;
  emptyLabel?: string;
}

/**
 * Static Markdown render for idle cards — not an editor surface.
 * Soft newlines become visible line breaks to match the editor.
 */
export function MarkdownPreview({
  markdown,
  className,
  emptyLabel,
}: MarkdownPreviewProps) {
  const trimmed = markdown.replace(/^\s+|\s+$/g, "");
  if (!trimmed) {
    return emptyLabel ? (
      <p className={cn("md-preview md-preview--empty", className)}>{emptyLabel}</p>
    ) : null;
  }

  const source = softNewlinesToHardBreaks(trimmed);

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
          br: () => <br />,
        }}
      >
        {source}
      </ReactMarkdown>
    </div>
  );
}
