import ReactMarkdown from "react-markdown";
import remarkBreaks from "remark-breaks";
import { cn } from "@/lib/utils";
import { softNewlinesToHardBreaks } from "./markdown-soft-breaks";

interface MarkdownPreviewProps {
  markdown: string;
  className?: string;
  emptyLabel?: string;
}

const proseClass = {
  p: "mb-1.5 last:mb-0",
  list: "mb-1.5 list-disc pl-4 last:mb-0",
  heading: "mb-1 text-[0.88rem] font-semibold leading-snug text-foreground",
  code: "rounded-sm bg-muted px-1 py-px text-[0.75rem]",
  a: "text-primary underline underline-offset-2",
} as const;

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
      <p
        className={cn(
          "text-[0.78rem] text-muted-foreground opacity-70",
          className,
        )}
      >
        {emptyLabel}
      </p>
    ) : null;
  }

  const source = softNewlinesToHardBreaks(trimmed);

  return (
    <div
      className={cn(
        "text-[0.8125rem] leading-relaxed break-words text-[color:var(--card-body)]",
        className,
      )}
    >
      <ReactMarkdown
        remarkPlugins={[remarkBreaks]}
        components={{
          p: ({ children }) => <p className={proseClass.p}>{children}</p>,
          ul: ({ children }) => (
            <ul className={proseClass.list}>{children}</ul>
          ),
          ol: ({ children }) => (
            <ol className={cn(proseClass.list, "list-decimal")}>{children}</ol>
          ),
          li: ({ children }) => <li className="leading-relaxed">{children}</li>,
          h1: ({ children }) => (
            <h1 className={proseClass.heading}>{children}</h1>
          ),
          h2: ({ children }) => (
            <h2 className={proseClass.heading}>{children}</h2>
          ),
          h3: ({ children }) => (
            <h3 className={proseClass.heading}>{children}</h3>
          ),
          blockquote: ({ children }) => (
            <blockquote className="mb-1.5 border-l-2 border-border pl-2 text-muted-foreground">
              {children}
            </blockquote>
          ),
          code: ({ children }) => (
            <code className={proseClass.code}>{children}</code>
          ),
          a: ({ href, children }) => (
            <a
              href={href}
              target="_blank"
              rel="noreferrer noopener"
              className={proseClass.a}
            >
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
