import type { ReactNode } from "react";
import ReactMarkdown, { defaultUrlTransform } from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkBreaks from "remark-breaks";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import type { AnswerClaimAudit } from "@thinking/core";
import { cn } from "@/lib/utils";
import { normalizeMathDelimiters } from "./math-delimiters";

interface RichMarkdownProps {
  markdown: string;
  className?: string;
  /** Optional transform for card soft line breaks. */
  transformSource?: (source: string) => string;
  /** Claims corresponding to citation links injected as `[n](citation:index)`. */
  citationClaims?: AnswerClaimAudit[];
  /** Render citation links injected as `[n](citation:index)`. */
  renderCitation?: (
    claim: AnswerClaimAudit,
    index: number,
  ) => ReactNode;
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

const components = {
  p: ({ children }: { children?: ReactNode }) => (
    <p className={proseClass.p}>{children}</p>
  ),
  ul: ({ children }: { children?: ReactNode }) => (
    <ul className={proseClass.list}>{children}</ul>
  ),
  ol: ({ children }: { children?: ReactNode }) => (
    <ol className={proseClass.orderedList}>{children}</ol>
  ),
  li: ({ children }: { children?: ReactNode }) => (
    <li className={proseClass.item}>{children}</li>
  ),
  h1: ({ children }: { children?: ReactNode }) => (
    <h1 className={proseClass.h1}>{children}</h1>
  ),
  h2: ({ children }: { children?: ReactNode }) => (
    <h2 className={proseClass.h2}>{children}</h2>
  ),
  h3: ({ children }: { children?: ReactNode }) => (
    <h3 className={proseClass.h3}>{children}</h3>
  ),
  h4: ({ children }: { children?: ReactNode }) => (
    <h4 className={proseClass.heading}>{children}</h4>
  ),
  h5: ({ children }: { children?: ReactNode }) => (
    <h5 className={proseClass.heading}>{children}</h5>
  ),
  h6: ({ children }: { children?: ReactNode }) => (
    <h6 className={proseClass.heading}>{children}</h6>
  ),
  strong: ({ children }: { children?: ReactNode }) => (
    <strong className="font-bold">{children}</strong>
  ),
  em: ({ children }: { children?: ReactNode }) => (
    <em className="italic">{children}</em>
  ),
  del: ({ children }: { children?: ReactNode }) => (
    <del className="line-through opacity-85">{children}</del>
  ),
  blockquote: ({ children }: { children?: ReactNode }) => (
    <blockquote className={proseClass.blockquote}>{children}</blockquote>
  ),
  pre: ({ children }: { children?: ReactNode }) => (
    <pre className="mb-1.5 overflow-x-auto rounded-md bg-muted/55 p-2 font-mono text-[0.84em] leading-relaxed">
      {children}
    </pre>
  ),
  code: ({
    className: codeClassName,
    children,
  }: {
    className?: string;
    children?: ReactNode;
  }) => {
    const block =
      Boolean(codeClassName) || String(children).includes("\n");
    return (
      <code className={block ? "bg-transparent p-0" : proseClass.code}>
        {children}
      </code>
    );
  },
  a: ({
    href,
    children,
  }: {
    href?: string;
    children?: ReactNode;
  }) => (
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
  img: ({ src, alt }: { src?: string; alt?: string }) => (
    <img src={src} alt={alt ?? ""} className={proseClass.img} />
  ),
  input: ({ checked }: { checked?: boolean }) => (
    <input
      type="checkbox"
      checked={Boolean(checked)}
      disabled
      className="mr-1.5 size-3 translate-y-[1px] accent-primary"
    />
  ),
  table: ({ children }: { children?: ReactNode }) => (
    <div className="mb-1.5 overflow-x-auto rounded-lg border border-border/70">
      <table className="w-full min-w-[28rem] border-collapse text-left text-xs">
        {children}
      </table>
    </div>
  ),
  th: ({ children }: { children?: ReactNode }) => (
    <th className="border-b border-border/70 bg-muted/40 px-2 py-1.5 font-medium">
      {children}
    </th>
  ),
  td: ({ children }: { children?: ReactNode }) => (
    <td className="border-b border-border/60 px-2 py-1.5 text-[0.72rem] align-top">
      {children}
    </td>
  ),
  br: () => <br />,
};

export function RichMarkdown({
  markdown,
  className,
  transformSource,
  citationClaims,
  renderCitation,
}: RichMarkdownProps) {
  const source = normalizeMathDelimiters(
    transformSource ? transformSource(markdown) : markdown,
  );

  const citationAwareComponents = renderCitation
    ? {
        ...components,
        a: ({
          href,
          children,
        }: {
          href?: string;
          children?: ReactNode;
        }) => {
          const match = href?.match(/^citation:(\d+)$/);
          if (match) {
            const index = Number(match[1]);
            const claim = citationClaims?.[index];
            if (claim) return <>{renderCitation(claim, index)}</>;
          }
          return (
            <a
              href={href}
              target="_blank"
              rel="noreferrer noopener"
              className={proseClass.a}
            >
              {children}
            </a>
          );
        },
      }
    : components;

  return (
    <div className={cn("break-words", className)}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkBreaks, remarkMath]}
        rehypePlugins={[rehypeKatex]}
        components={citationAwareComponents}
        urlTransform={(url) =>
          url.startsWith("citation:") ? url : defaultUrlTransform(url)
        }
      >
        {source}
      </ReactMarkdown>
    </div>
  );
}
