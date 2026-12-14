import { memo } from "react";
import ReactMarkdown from "react-markdown";
import remarkBreaks from "remark-breaks";
import remarkGfm from "remark-gfm";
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
  orderedList: "mb-1.5 list-decimal pl-4 last:mb-0",
  item: "leading-relaxed [&>p]:mb-0",
  h1: "mb-1 font-[var(--font-heading)] text-[1.45rem] font-[650] leading-[1.3] tracking-[-0.02em] text-foreground",
  h2: "mb-1 font-[var(--font-heading)] text-[1.25rem] font-semibold leading-[1.3] tracking-[-0.015em] text-foreground",
  h3: "mb-1 font-[var(--font-heading)] text-[1.1rem] font-semibold leading-[1.35] text-foreground",
  heading: "mb-1 text-[0.98rem] font-semibold leading-snug text-foreground",
  code: "rounded-[0.3rem] bg-muted/80 px-[0.28rem] py-[0.05rem] font-mono text-[0.86em]",
  a: "text-primary underline underline-offset-2",
  blockquote:
    "mb-1.5 border-l-[3px] border-primary/45 pl-[0.65rem] text-muted-foreground",
  hr: "my-2 border-border",
  img: "my-1 block max-w-full rounded-[var(--radius)]",
} as const;

/**
 * Static Markdown render for idle cards — not an editor surface.
 * Soft newlines become visible line breaks to match the editor.
 */
function MarkdownPreviewComponent({
  markdown,
  className,
  emptyLabel,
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

  const source = softNewlinesToHardBreaks(trimmed);

  return (
    <div
      className={cn(
        "pointer-events-none min-h-10 text-[0.8125rem] leading-[1.625] break-words text-[color:var(--card-body)] select-none",
        className,
      )}
    >
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkBreaks]}
        components={{
          p: ({ children }) => <p className={proseClass.p}>{children}</p>,
          ul: ({ children }) => (
            <ul className={proseClass.list}>{children}</ul>
          ),
          ol: ({ children }) => (
            <ol className={proseClass.orderedList}>{children}</ol>
          ),
          li: ({ children }) => <li className={proseClass.item}>{children}</li>,
          h1: ({ children }) => (
            <h1 className={proseClass.h1}>{children}</h1>
          ),
          h2: ({ children }) => (
            <h2 className={proseClass.h2}>{children}</h2>
          ),
          h3: ({ children }) => (
            <h3 className={proseClass.h3}>{children}</h3>
          ),
          h4: ({ children }) => (
            <h4 className={proseClass.heading}>{children}</h4>
          ),
          h5: ({ children }) => (
            <h5 className={proseClass.heading}>{children}</h5>
          ),
          h6: ({ children }) => (
            <h6 className={proseClass.heading}>{children}</h6>
          ),
          strong: ({ children }) => (
            <strong className="font-bold">{children}</strong>
          ),
          em: ({ children }) => <em className="italic">{children}</em>,
          del: ({ children }) => (
            <del className="line-through opacity-85">{children}</del>
          ),
          blockquote: ({ children }) => (
            <blockquote className={proseClass.blockquote}>
              {children}
            </blockquote>
          ),
          pre: ({ children }) => (
            <pre className="mb-1.5 overflow-x-auto rounded-md bg-muted/55 p-2 font-mono text-[0.84em] leading-relaxed">
              {children}
            </pre>
          ),
          code: ({ className: codeClassName, children }) => {
            const block =
              Boolean(codeClassName) || String(children).includes("\n");
            return (
              <code
                className={block ? "bg-transparent p-0" : proseClass.code}
              >
                {children}
              </code>
            );
          },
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
          hr: () => <hr className={proseClass.hr} />,
          img: ({ src, alt }) => (
            <img src={src} alt={alt ?? ""} className={proseClass.img} />
          ),
          input: ({ checked }) => (
            <input
              type="checkbox"
              checked={Boolean(checked)}
              readOnly
              className="mr-1.5 size-3 translate-y-[1px] accent-primary"
            />
          ),
          table: ({ children }) => (
            <table className="mb-1.5 w-full border-collapse text-[0.75rem]">
              {children}
            </table>
          ),
          th: ({ children }) => (
            <th className="border-b border-border/70 px-1 py-0.5 text-left font-medium">
              {children}
            </th>
          ),
          td: ({ children }) => (
            <td className="border-b border-border/50 px-1 py-0.5">{children}</td>
          ),
          br: () => <br />,
        }}
      >
        {source}
      </ReactMarkdown>
    </div>
  );
}

export const MarkdownPreview = memo(MarkdownPreviewComponent);
