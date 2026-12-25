import {
  useEffect,
  useId,
  useMemo,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";
import Markdown, {
  defaultUrlTransform,
  type Components,
} from "react-markdown";
import rehypeKatex from "rehype-katex";
import rehypeHighlight from "rehype-highlight";
import remarkBreaks from "remark-breaks";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  Info,
  Lightbulb,
  OctagonAlert,
  TriangleAlert,
} from "lucide-react";
import { toast } from "sonner";
import type { AnswerClaimAudit } from "@thinking/core";
import { cn } from "../../lib/utils";
import {
  translate,
  useI18n,
  type Locale,
  type TFunction,
} from "../../i18n";
import { httpAttachmentPort } from "./attachments/port";
import { normalizeMathDelimiters } from "./math-delimiters";
import { copyToClipboard, downloadTextFile } from "./markdown-utils";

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

interface HastNode {
  type?: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
  value?: string;
}

function hastText(node: unknown): string {
  if (!node || typeof node !== "object") return "";
  const value = node as HastNode;
  if (value.type === "text") return value.value ?? "";
  if (Array.isArray(value.children)) {
    return value.children.map(hastText).join("");
  }
  return "";
}

function hastProperty(node: unknown, key: string): string | undefined {
  if (!node || typeof node !== "object") return undefined;
  const value = (node as HastNode).properties?.[key];
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map(String).join(" ");
  return undefined;
}

function classNameList(node: unknown): string[] {
  const raw = (node as HastNode | undefined)?.properties?.className;
  if (Array.isArray(raw)) return raw.map(String);
  if (typeof raw === "string") return raw.split(/\s+/);
  return [];
}

function remarkCallouts() {
  return (tree: unknown) => {
    const visit = (node: any) => {
      if (node?.type === "blockquote" && Array.isArray(node.children)) {
        const first = node.children[0];
        if (
          first?.type === "paragraph" &&
          Array.isArray(first.children) &&
          first.children[0]?.type === "text" &&
          typeof first.children[0].value === "string"
        ) {
          const match = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*/i.exec(
            first.children[0].value,
          );
          if (match) {
            first.children[0].value = first.children[0].value.slice(
              match[0].length,
            );
            if (!first.children[0].value) first.children.shift();
            const type = match[1]!.toLowerCase();
            node.data = {
              ...(node.data ?? {}),
              hName: "div",
              hProperties: {
                ...(node.data?.hProperties ?? {}),
                className: ["weave-callout", `weave-callout-${type}`],
              },
            };
          }
        }
      }
      node?.children?.forEach(visit);
    };
    visit(tree);
  };
}

/**
 * Wrap math source before KaTeX so React can render copy controls with the
 * original LaTeX source attached.
 */
function rehypeMathSource() {
  return (tree: unknown) => {
    const walk = (parent: any) => {
      if (!Array.isArray(parent?.children)) return;
      for (let index = 0; index < parent.children.length; index += 1) {
        const child = parent.children[index];
        if (child?.type !== "element") continue;
        if (child.tagName === "pre" && Array.isArray(child.children)) {
          const code = child.children.find(
            (candidate: any) =>
              candidate?.type === "element" && candidate.tagName === "code",
          );
          const classes = classNameList(code);
          if (
            code &&
            (classes.includes("math-display") ||
              (classes.includes("language-math") &&
                !classes.includes("math-inline")))
          ) {
            const latex = hastText(code).trim();
            parent.children[index] = {
              type: "element",
              tagName: "div",
              properties: {
                className: ["weave-math-block"],
                dataWeaveMath: "block",
                dataLatex: latex,
              },
              children: [child],
            };
            continue;
          }
        }
        if (child.tagName === "code") {
          const classes = classNameList(child);
          if (classes.includes("math-inline")) {
            const latex = hastText(child).trim();
            parent.children[index] = {
              type: "element",
              tagName: "span",
              properties: {
                className: ["weave-math-inline"],
                dataWeaveMath: "inline",
                dataLatex: latex,
              },
              children: [child],
            };
            continue;
          }
        }
        walk(child);
      }
    };
    walk(tree);
  };
}

function copyWithToast(text: string, t: TFunction) {
  void copyToClipboard(text).then((ok) => {
    if (ok) toast.success(t("markdown.copied"));
    else toast.error(t("markdown.copyFailed"));
  });
}

function CopyButton({
  text,
  label,
  title,
  t,
  className,
}: {
  text: string;
  label?: string;
  title: string;
  t: TFunction;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      onMouseDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        void copyToClipboard(text).then((ok) => {
          if (ok) {
            setCopied(true);
            toast.success(t("markdown.copied"));
            window.setTimeout(() => setCopied(false), 1400);
          } else {
            toast.error(t("markdown.copyFailed"));
          }
        });
      }}
      className={cn(
        "pointer-events-auto inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[0.6rem] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground",
        className,
      )}
    >
      {copied ? <Check className="size-3" /> : <Copy className="size-3" />}
      {label ? <span>{label}</span> : null}
    </button>
  );
}

function MarkdownCodeBlock({
  language,
  rawCode,
  codeClassName,
  children,
  t,
}: {
  language: string;
  rawCode: string;
  codeClassName?: string;
  children?: ReactNode;
  t: TFunction;
}) {
  return (
    <div
      className="weave-code-block my-1.5 min-w-0 max-w-full overflow-hidden rounded-lg border border-border/70 bg-muted/35"
      onMouseDown={(event) => event.stopPropagation()}
    >
      <div className="flex items-center justify-between gap-2 border-b border-border/60 bg-muted/45 px-2 py-1 text-[0.62rem] text-muted-foreground">
        <span className="min-w-0 truncate font-mono font-medium tracking-wide uppercase">
          {language || "text"}
        </span>
        <CopyButton
          text={rawCode}
          label={t("markdown.copyCode")}
          title={t("markdown.copyCode")}
          t={t}
        />
      </div>
      <pre className="max-w-full overflow-x-auto p-2 font-mono text-[0.8em] leading-relaxed">
        <code className={codeClassName}>{children}</code>
      </pre>
    </div>
  );
}

function MermaidBlock({ code, t }: { code: string; t: TFunction }) {
  const rawId = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const [svg, setSvg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setSvg(null);
    setError(null);
    void (async () => {
      try {
        const mermaid = (await import("mermaid")).default;
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: "strict",
          theme: "default",
        });
        const result = await mermaid.render(
          `weave-mermaid-${rawId}-${Date.now()}`,
          code,
        );
        if (!cancelled) setSvg(result.svg);
      } catch (cause) {
        if (!cancelled) {
          setError(cause instanceof Error ? cause.message : String(cause));
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [code, rawId]);

  return (
    <div className="weave-code-block my-1.5 min-w-0 max-w-full overflow-hidden rounded-lg border border-border/70 bg-muted/35">
      <div className="flex items-center justify-between gap-2 border-b border-border/60 bg-muted/45 px-2 py-1 text-[0.62rem] text-muted-foreground">
        <span className="font-mono font-medium tracking-wide uppercase">
          {t("markdown.mermaid")}
        </span>
        <CopyButton
          text={code}
          label={t("markdown.copyCode")}
          title={t("markdown.copyCode")}
          t={t}
        />
      </div>
      {error ? (
        <div className="grid gap-1 p-2">
          <p className="text-[0.65rem] text-destructive">
            {t("markdown.mermaidError")}: {error}
          </p>
          <pre className="max-w-full overflow-x-auto font-mono text-[0.72rem] whitespace-pre-wrap">
            {code}
          </pre>
        </div>
      ) : svg ? (
        <div
          className="weave-mermaid max-w-full overflow-x-auto p-3 [&_svg]:mx-auto [&_svg]:h-auto [&_svg]:max-w-full"
          dangerouslySetInnerHTML={{ __html: svg }}
        />
      ) : (
        <div className="p-3 text-[0.68rem] text-muted-foreground">
          {t("markdown.mermaidRendering")}
        </div>
      )}
    </div>
  );
}

function MathBlock({
  latex,
  children,
  t,
}: {
  latex: string;
  children?: ReactNode;
  t: TFunction;
}) {
  return (
    <div
      className="weave-math-block group/math relative my-2 min-w-0 max-w-full rounded-lg border border-border/50 bg-muted/20"
      onMouseDown={(event) => event.stopPropagation()}
    >
      <div className="max-w-full overflow-x-auto px-3 py-2 pr-36">
        <div className="min-w-max">{children}</div>
      </div>
      <div className="absolute top-1.5 right-1.5 z-10 flex items-center gap-0.5">
        <CopyButton
          text={latex}
          label={t("markdown.copyLatex")}
          title={t("markdown.copyLatex")}
          t={t}
          className="border border-border/60 bg-card/90 shadow-sm backdrop-blur-sm"
        />
        <button
          type="button"
          title={t("markdown.exportLatex")}
          aria-label={t("markdown.exportLatex")}
          onMouseDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            downloadTextFile("formula.tex", latex, "application/x-tex");
          }}
          className="pointer-events-auto inline-flex shrink-0 items-center gap-1 rounded border border-border/60 bg-card/90 px-1.5 py-0.5 text-[0.6rem] text-muted-foreground shadow-sm backdrop-blur-sm transition-colors hover:bg-muted hover:text-foreground"
        >
          <Download className="size-3" />
          <span>{t("markdown.exportLatex")}</span>
        </button>
      </div>
    </div>
  );
}

function MathInline({
  latex,
  children,
  t,
}: {
  latex: string;
  children?: ReactNode;
  t: TFunction;
}) {
  return (
    <span
      className="weave-math-inline group/math relative inline-flex max-w-full cursor-copy items-center rounded px-0.5 align-middle transition-colors hover:bg-primary/10"
      title={`${t("markdown.copyLatex")}: ${latex}`}
      onMouseDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        copyWithToast(latex, t);
      }}
    >
      {children}
    </span>
  );
}

const CALLOUT_META = {
  note: { icon: Info, className: "border-sky-500/30 bg-sky-500/5", iconClass: "text-sky-600 dark:text-sky-400", labelKey: "markdown.callout.note" },
  tip: { icon: Lightbulb, className: "border-emerald-500/30 bg-emerald-500/5", iconClass: "text-emerald-600 dark:text-emerald-400", labelKey: "markdown.callout.tip" },
  important: { icon: AlertTriangle, className: "border-violet-500/30 bg-violet-500/5", iconClass: "text-violet-600 dark:text-violet-400", labelKey: "markdown.callout.important" },
  warning: { icon: TriangleAlert, className: "border-amber-500/35 bg-amber-500/5", iconClass: "text-amber-600 dark:text-amber-400", labelKey: "markdown.callout.warning" },
  caution: { icon: OctagonAlert, className: "border-destructive/30 bg-destructive/5", iconClass: "text-destructive", labelKey: "markdown.callout.caution" },
} as const;

function Callout({
  type,
  children,
  t,
}: {
  type: keyof typeof CALLOUT_META;
  children?: ReactNode;
  t: TFunction;
}) {
  const meta = CALLOUT_META[type] ?? CALLOUT_META.note;
  const Icon = meta.icon;
  return (
    <div className={cn("weave-callout my-2 grid min-w-0 gap-1 rounded-lg border px-3 py-2", `weave-callout-${type}`, meta.className)}>
      <div className="flex items-center gap-1.5 text-[0.66rem] font-semibold tracking-[0.05em] uppercase">
        <Icon className={cn("size-3.5 shrink-0", meta.iconClass)} />
        <span>{t(meta.labelKey as never)}</span>
      </div>
      <div className="min-w-0 [&>p:last-child]:mb-0">{children}</div>
    </div>
  );
}

function tableRowsFromNode(node: unknown): string[][] {
  const rows: string[][] = [];
  const visit = (current: unknown) => {
    if (!current || typeof current !== "object") return;
    const item = current as HastNode;
    if (item.tagName === "tr" && Array.isArray(item.children)) {
      const cells = item.children.filter(
        (child) =>
          child.type === "element" &&
          (child.tagName === "th" || child.tagName === "td"),
      );
      if (cells.length > 0) rows.push(cells.map((cell) => hastText(cell).trim()));
      return;
    }
    item.children?.forEach(visit);
  };
  visit(node);
  return rows;
}

function rowsToMarkdown(rows: string[][]): string {
  if (rows.length === 0) return "";
  const escape = (cell: string) =>
    cell.replace(/\|/g, "\\|").replace(/\n/g, " ").trim();
  const header = rows[0]!;
  const lines = [
    `| ${header.map(escape).join(" | ")} |`,
    `| ${header.map(() => "---").join(" | ")} |`,
    ...rows
      .slice(1)
      .map((row) => `| ${row.map(escape).join(" | ")} |`),
  ];
  return lines.join("\n");
}

function rowsToCsv(rows: string[][]): string {
  return rows
    .map((row) =>
      row
        .map((cell) => {
          const value = cell.replace(/\n/g, " ");
          return /[",]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
        })
        .join(","),
    )
    .join("\n");
}

function MarkdownTable({
  node,
  children,
  t,
}: {
  node?: unknown;
  children?: ReactNode;
  t: TFunction;
}) {
  const rows = useMemo(() => tableRowsFromNode(node), [node]);
  return (
    <div className="weave-table-wrap my-1.5 min-w-0 max-w-full overflow-hidden rounded-lg border border-border/70">
      <div className="flex items-center justify-end gap-0.5 border-b border-border/50 bg-muted/30 px-1.5 py-0.5">
        <CopyButton
          text={rowsToMarkdown(rows)}
          label={t("markdown.copyTableMarkdown")}
          title={t("markdown.copyTableMarkdown")}
          t={t}
        />
        <CopyButton
          text={rowsToCsv(rows)}
          label={t("markdown.copyTableCsv")}
          title={t("markdown.copyTableCsv")}
          t={t}
        />
      </div>
      <div className="max-w-full overflow-x-auto">
        <table className="w-full min-w-[28rem] border-collapse text-left text-xs">
          {children}
        </table>
      </div>
    </div>
  );
}

function resolveResourceUrl(url?: string): string {
  if (!url) return "";
  if (url.startsWith("attachment://")) {
    return httpAttachmentPort.resolveContentUrl(url) ?? url;
  }
  return url;
}

function parseImageAlt(alt: string): {
  caption: string;
  width?: number;
  height?: number;
} {
  const match = /^(.*?)\|(\d+)(?:x(\d+))?$/.exec(alt);
  if (!match) return { caption: alt };
  return {
    caption: match[1] ?? "",
    width: Number(match[2]),
    ...(match[3] ? { height: Number(match[3]) } : {}),
  };
}

function createComponents({
  t,
  citationClaims,
  renderCitation,
}: {
  t: TFunction;
  citationClaims?: AnswerClaimAudit[];
  renderCitation?: (
    claim: AnswerClaimAudit,
    index: number,
  ) => ReactNode;
}): Components {
  const components: Components = {
    p: ({ node: _node, children, ...props }) => (
      <p className="mb-1.5 last:mb-0" {...props}>
        {children}
      </p>
    ),
    ul: ({ node: _node, children, ...props }) => (
      <ul className="mb-1.5 list-disc pl-4 last:mb-0" {...props}>
        {children}
      </ul>
    ),
    ol: ({ node: _node, children, ...props }) => (
      <ol className="mb-1.5 list-decimal pl-4 last:mb-0" {...props}>
        {children}
      </ol>
    ),
    li: ({ node: _node, children, ...props }) => (
      <li className="leading-relaxed [&>p]:mb-0" {...props}>
        {children}
      </li>
    ),
    h1: ({ node: _node, children, ...props }) => (
      <h1 className="mb-1 font-[var(--font-heading)] text-[1.45rem] font-[650] leading-[1.3] tracking-[-0.02em] text-foreground" {...props}>
        {children}
      </h1>
    ),
    h2: ({ node: _node, children, ...props }) => (
      <h2 className="mb-1 font-[var(--font-heading)] text-[1.25rem] font-semibold leading-[1.3] tracking-[-0.015em] text-foreground" {...props}>
        {children}
      </h2>
    ),
    h3: ({ node: _node, children, ...props }) => (
      <h3 className="mb-1 font-[var(--font-heading)] text-[1.1rem] font-semibold leading-[1.35] text-foreground" {...props}>
        {children}
      </h3>
    ),
    h4: ({ node: _node, children, ...props }) => (
      <h4 className="mb-1 text-[0.98rem] font-semibold leading-snug text-foreground" {...props}>
        {children}
      </h4>
    ),
    h5: ({ node: _node, children, ...props }) => (
      <h5 className="mb-1 text-[0.98rem] font-semibold leading-snug text-foreground" {...props}>
        {children}
      </h5>
    ),
    h6: ({ node: _node, children, ...props }) => (
      <h6 className="mb-1 text-[0.98rem] font-semibold leading-snug text-foreground" {...props}>
        {children}
      </h6>
    ),
    strong: ({ node: _node, children, ...props }) => (
      <strong className="font-bold" {...props}>{children}</strong>
    ),
    em: ({ node: _node, children, ...props }) => (
      <em className="italic" {...props}>{children}</em>
    ),
    del: ({ node: _node, children, ...props }) => (
      <del className="line-through opacity-85" {...props}>{children}</del>
    ),
    blockquote: ({ node: _node, children, ...props }) => (
      <blockquote className="mb-1.5 border-l-[3px] border-primary/45 pl-[0.65rem] text-muted-foreground" {...props}>
        {children}
      </blockquote>
    ),
    hr: () => <hr className="my-2 border-border" />,
    br: () => <br />,
    input: ({ checked }) => (
      <input
        type="checkbox"
        checked={Boolean(checked)}
        disabled
        className="mr-1.5 size-3 translate-y-[1px] accent-primary"
      />
    ),
    pre: ({ children }) => <>{children}</>,
    code: ({ node, className, children, ...props }) => {
      const codeClassName = Array.isArray(className)
        ? className.join(" ")
        : (className ?? "");
      const language = /(?:^|\s)language-([^\s]+)/.exec(codeClassName)?.[1];
      const rawCode = hastText(node);
      const isBlock =
        Boolean(language) ||
        codeClassName.includes("hljs") ||
        rawCode.includes("\n");
      if (!isBlock) {
        return (
          <code
            className="rounded-[0.3rem] bg-muted/80 px-[0.28rem] py-[0.05rem] font-mono text-[0.86em]"
            {...props}
          >
            {children}
          </code>
        );
      }
      if (language?.toLowerCase() === "mermaid") {
        return <MermaidBlock code={rawCode} t={t} />;
      }
      return (
        <MarkdownCodeBlock
          language={language ?? ""}
          rawCode={rawCode}
          codeClassName={codeClassName}
          t={t}
        >
          {children}
        </MarkdownCodeBlock>
      );
    },
    div: ({ node, children, className, ...props }) => {
      const mathMode = hastProperty(node, "dataWeaveMath");
      if (mathMode === "block") {
        return (
          <MathBlock latex={hastProperty(node, "dataLatex") ?? ""} t={t}>
            {children}
          </MathBlock>
        );
      }
      const callout = /weave-callout-(note|tip|important|warning|caution)/.exec(
        className ?? "",
      );
      if (callout) {
        return (
          <Callout type={callout[1] as keyof typeof CALLOUT_META} t={t}>
            {children}
          </Callout>
        );
      }
      return (
        <div className={className} {...props}>
          {children}
        </div>
      );
    },
    span: ({ node, children, className, ...props }) => {
      if (hastProperty(node, "dataWeaveMath") === "inline") {
        return (
          <MathInline latex={hastProperty(node, "dataLatex") ?? ""} t={t}>
            {children}
          </MathInline>
        );
      }
      return (
        <span className={className} {...props}>
          {children}
        </span>
      );
    },
    a: ({ node: _node, href, children, ...props }) => {
      const match = href?.match(/^citation:(\d+)$/);
      if (match && renderCitation) {
        const index = Number(match[1]);
        const claim = citationClaims?.[index];
        if (claim) return <>{renderCitation(claim, index)}</>;
      }
      const resolved = resolveResourceUrl(href);
      return (
        <a
          href={resolved}
          target="_blank"
          rel="noreferrer noopener"
          className="text-primary underline underline-offset-2"
          {...props}
        >
          {children}
        </a>
      );
    },
    img: ({ src, alt }) => {
      const parsed = parseImageAlt(alt ?? "");
      const resolved = resolveResourceUrl(src);
      return (
        <span className="my-1.5 block max-w-full">
          <img
            src={resolved}
            alt={parsed.caption}
            loading="lazy"
            className="block max-w-full rounded-[var(--radius)] object-contain"
            style={{
              ...(parsed.width ? { width: parsed.width } : {}),
              ...(parsed.height ? { height: parsed.height } : {}),
              maxHeight: "28rem",
            }}
          />
          {parsed.caption && (
            <span className="mt-0.5 block text-center text-[0.68rem] text-muted-foreground">
              {parsed.caption}
            </span>
          )}
        </span>
      );
    },
    table: ({ node, children }) => (
      <MarkdownTable node={node} t={t}>
        {children}
      </MarkdownTable>
    ),
    th: ({ node: _node, children, ...props }) => (
      <th
        className="border-b border-border/70 bg-muted/40 px-2 py-1.5 font-medium"
        {...props}
      >
        {children}
      </th>
    ),
    td: ({ node: _node, children, ...props }) => (
      <td
        className="border-b border-border/60 px-2 py-1.5 text-[0.72rem] align-top break-words"
        {...props}
      >
        {children}
      </td>
    ),
  };
  return components;
}

const MAX_MARKDOWN_CACHE_ENTRIES = 160;
const MAX_CACHED_MARKDOWN_SOURCE = 24_000;

const markdownComponentsByLocale = new Map<Locale, Components>();
const markdownElementCache = new Map<string, ReactElement>();

function componentsForLocale(locale: Locale): Components {
  let components = markdownComponentsByLocale.get(locale);
  if (!components) {
    const t: TFunction = (key, params) => translate(locale, key, params);
    components = createComponents({ t });
    markdownComponentsByLocale.set(locale, components);
  }
  return components;
}

function richMarkdownUrlTransform(url: string): string {
  return url.startsWith("citation:") || url.startsWith("attachment://")
    ? url
    : defaultUrlTransform(url);
}

function renderMarkdownElement(
  source: string,
  locale: Locale,
  t: TFunction,
  citationClaims?: AnswerClaimAudit[],
  renderCitation?: (
    claim: AnswerClaimAudit,
    index: number,
  ) => ReactNode,
): ReactElement {
  const cacheable =
    !citationClaims && !renderCitation && source.length <= MAX_CACHED_MARKDOWN_SOURCE;
  const cacheKey = `${locale}\u0000${source}`;
  if (cacheable) {
    const cached = markdownElementCache.get(cacheKey);
    if (cached) {
      // Keep recently rendered cards at the MRU end of the bounded cache.
      markdownElementCache.delete(cacheKey);
      markdownElementCache.set(cacheKey, cached);
      return cached;
    }
  }

  const element = Markdown({
    children: source,
    components: cacheable
      ? componentsForLocale(locale)
      : createComponents({ t, citationClaims, renderCitation }),
    remarkPlugins: [remarkGfm, remarkMath, remarkCallouts, remarkBreaks],
    rehypePlugins: [
      rehypeMathSource,
      [
        rehypeKatex,
        {
          throwOnError: false,
          strict: "ignore",
          errorColor: "var(--destructive)",
          output: "htmlAndMathml",
        },
      ],
      [
        rehypeHighlight,
        {
          detect: false,
          plainText: ["mermaid", "math", "latex", "text", "txt"],
        },
      ],
    ],
    urlTransform: richMarkdownUrlTransform,
  });

  if (cacheable) {
    if (markdownElementCache.size >= MAX_MARKDOWN_CACHE_ENTRIES) {
      const oldest = markdownElementCache.keys().next().value;
      if (oldest !== undefined) markdownElementCache.delete(oldest);
    }
    markdownElementCache.set(cacheKey, element);
  }
  return element;
}

export function RichMarkdown({
  markdown,
  className,
  transformSource,
  citationClaims,
  renderCitation,
}: RichMarkdownProps) {
  const { t, locale } = useI18n();
  const source = normalizeMathDelimiters(
    transformSource ? transformSource(markdown) : markdown,
  );
  const content = renderMarkdownElement(
    source,
    locale,
    t,
    citationClaims,
    renderCitation,
  );
  return (
    <div
      className={cn(
        "min-w-0 max-w-full break-words [overflow-wrap:anywhere]",
        className,
      )}
    >
      {content}
    </div>
  );
}
