import { useEffect, useMemo, useRef, useState } from "react";
import type {
  ComparisonResult,
  KnowledgeObjectType,
} from "@thinking/core";
import {
  Columns3,
  Copy,
  LoaderCircle,
  RotateCcw,
} from "lucide-react";
import { toast } from "sonner";
import { useI18n } from "../../i18n";
import {
  objectTypeLabelKey,
} from "../knowledge/object-type-meta";
import { requestComparison } from "./comparison-gateway";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

export interface CompareObject {
  objectId: string;
  revision: string;
  type: KnowledgeObjectType;
  title: string;
  bodyExcerpt: string;
}

export interface CompareDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  boardId: string;
  objects: CompareObject[];
}

function cellTextFor(
  result: ComparisonResult,
  rowIndex: number,
  dimensionKey: string,
) {
  return result.rows[rowIndex]?.cells.find(
    (cell) => cell.dimensionKey === dimensionKey,
  );
}

function toMarkdown(result: ComparisonResult, unknownLabel: string): string {
  const escape = (value: string) =>
    value.replace(/\|/g, "\\|").replace(/\s*\n\s*/g, " ");
  const header = [
    "",
    ...result.dimensions.map((dimension) => escape(dimension.label)),
  ];
  const lines = [
    `| ${header.join(" | ")} |`,
    `| ${header.map(() => "---").join(" | ")} |`,
  ];
  for (const row of result.rows) {
    const cells = result.dimensions.map((dimension) => {
      const cell = row.cells.find(
        (item) => item.dimensionKey === dimension.key,
      );
      return escape(cell?.text ?? unknownLabel);
    });
    lines.push(
      `| ${[escape(row.title), ...cells].join(" | ")} |`,
    );
  }
  return lines.join("\n");
}

export function CompareDialog({
  open,
  onOpenChange,
  boardId,
  objects,
}: CompareDialogProps) {
  const { t } = useI18n();
  const [question, setQuestion] = useState("");
  const [result, setResult] = useState<ComparisonResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const selectionKey = useMemo(
    () => objects.map((object) => object.objectId).join("|"),
    [objects],
  );

  useEffect(() => {
    if (!open) {
      abortRef.current?.abort();
      setLoading(false);
      return;
    }
    setResult(null);
    setError(null);
  }, [open, selectionKey]);

  useEffect(() => {
    return () => abortRef.current?.abort();
  }, []);

  async function generate() {
    if (loading || objects.length < 2) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setError(null);
    try {
      const next = await requestComparison(
        {
          requestId: crypto.randomUUID(),
          boardId,
          ...(question.trim() ? { question: question.trim() } : {}),
          objects: objects.map((object, index) => ({
            alias: `O${index + 1}`,
            objectId: object.objectId,
            revision: object.revision,
            type: object.type,
            title: object.title,
            bodyExcerpt: object.bodyExcerpt.slice(0, 2000),
          })),
        },
        controller.signal,
      );
      if (!controller.signal.aborted) {
        setResult(next);
      }
    } catch (cause) {
      console.error(cause);
      if (!controller.signal.aborted) {
        setError(t("comparison.failed"));
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      if (!controller.signal.aborted) setLoading(false);
    }
  }

  async function copyMarkdown() {
    if (!result) return;
    await navigator.clipboard.writeText(
      toMarkdown(result, t("comparison.unknown")),
    );
    toast.success(t("comparison.copied"));
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] gap-4 overflow-y-auto sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Columns3 className="size-4 text-primary" />
            {t("comparison.title")}
          </DialogTitle>
          <DialogDescription>
            {t("comparison.hint")}
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-3">
          <div className="flex flex-wrap gap-1.5">
            {objects.map((object) => (
              <Badge
                key={object.objectId}
                variant="outline"
                className="rounded-full font-normal"
              >
                {object.title}
                <span className="text-muted-foreground">
                  {" · "}
                  {t(objectTypeLabelKey(object.type))}
                </span>
              </Badge>
            ))}
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="compare-question">
              {t("comparison.question")}
            </Label>
            <Textarea
              id="compare-question"
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              placeholder={t("comparison.questionPlaceholder")}
              rows={2}
              className="min-h-16 resize-none text-sm"
              disabled={loading}
            />
          </div>

          {error && (
            <p className="rounded-md border border-destructive/25 bg-destructive/5 px-2.5 py-2 text-xs text-destructive">
              {error}
            </p>
          )}

          {result && (
            <div className="grid gap-2">
              <p className="text-sm leading-relaxed text-muted-foreground">
                {result.summary}
              </p>
              <div className="overflow-x-auto rounded-lg border border-border/70">
                <table className="w-full min-w-[42rem] border-collapse text-left text-xs">
                  <thead>
                    <tr className="bg-muted/40">
                      <th className="w-40 border-b border-border/70 px-2.5 py-2 font-medium">
                        {t("comparison.objectColumn")}
                      </th>
                      {result.dimensions.map((dimension) => (
                        <th
                          key={dimension.key}
                          className="min-w-36 border-b border-l border-border/70 px-2.5 py-2 font-medium"
                        >
                          {dimension.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {result.rows.map((row, rowIndex) => (
                      <tr key={row.objectId} className="align-top">
                        <th className="border-b border-border/60 px-2.5 py-2 font-medium">
                          {row.title}
                        </th>
                        {result.dimensions.map((dimension) => {
                          const cell = cellTextFor(
                            result,
                            rowIndex,
                            dimension.key,
                          );
                          return (
                            <td
                              key={dimension.key}
                              className={cn(
                                "border-b border-l border-border/60 px-2.5 py-2 text-[0.72rem] leading-relaxed",
                                cell?.kind === "unknown" &&
                                  "text-muted-foreground/70 italic",
                              )}
                            >
                              <div>
                                {cell?.text ?? t("comparison.unknown")}
                              </div>
                              {cell && cell.kind !== "unknown" && (
                                <div className="mt-1 flex flex-wrap items-center gap-1">
                                  <Badge
                                    variant="outline"
                                    className="h-auto rounded px-1 py-0 text-[0.55rem] font-normal"
                                  >
                                    {t(
                                      cell.kind === "object"
                                        ? "comparison.kind.object"
                                        : "comparison.kind.inference",
                                    )}
                                  </Badge>
                                  {cell.sources.map((source) => (
                                    <span
                                      key={source.objectId}
                                      className="rounded bg-primary/8 px-1 py-0 text-[0.55rem] text-primary/80"
                                      title={source.title}
                                    >
                                      {source.title}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        <DialogFooter className="flex-wrap">
          <Button
            type="button"
            variant="outline"
            disabled={loading}
            onClick={() => onOpenChange(false)}
          >
            {t("comparison.close")}
          </Button>
          {result && (
            <Button
              type="button"
              variant="outline"
              onClick={() => void copyMarkdown()}
            >
              <Copy className="size-4" />
              {t("comparison.copy")}
            </Button>
          )}
          <Button
            type="button"
            disabled={loading || objects.length < 2}
            onClick={() => void generate()}
          >
            {loading ? (
              <LoaderCircle className="size-4 animate-spin" />
            ) : result ? (
              <RotateCcw className="size-4" />
            ) : (
              <Columns3 className="size-4" />
            )}
            {loading
              ? t("comparison.generating")
              : result
                ? t("comparison.regenerate")
                : t("comparison.generate")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
