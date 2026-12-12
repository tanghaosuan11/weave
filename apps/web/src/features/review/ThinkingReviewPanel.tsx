import { useEffect, useMemo, useRef, useState } from "react";
import type {
  BoardSnapshot,
  ReviewFindingKind,
  ReviewTarget,
  ThinkingReview,
} from "@thinking/core";
import {
  AlertTriangle,
  EyeOff,
  GitCompare,
  HelpCircle,
  History,
  Link2,
  LoaderCircle,
  Play,
  RotateCcw,
  ScanSearch,
  SearchX,
  X,
} from "lucide-react";
import { useI18n, type TFunction } from "../../i18n";
import {
  objectTypeLabelKey,
  relationTypeLabelKey,
} from "../knowledge/object-type-meta";
import { requestThinkingReview } from "./review-gateway";
import {
  buildReviewContext,
  type ReviewScopeKind,
} from "./review-context";
import {
  clearReviewHistory,
  listReviewHistory,
  saveReviewHistory,
  type ReviewHistoryEntry,
} from "./review-history";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

const DISMISSED_STORAGE_KEY = "weave.thinkingReview.dismissed.v1";
const MAX_DISMISSED = 200;

const FINDING_ICON: Record<ReviewFindingKind, typeof AlertTriangle> = {
  unsupported_claim: AlertTriangle,
  missing_evidence: SearchX,
  contradiction: GitCompare,
  hidden_assumption: EyeOff,
  open_question: HelpCircle,
  weak_relation: Link2,
};

interface ThinkingReviewPanelProps {
  boardId: string;
  snapshot: BoardSnapshot | null | undefined;
  selectedObjectIds: string[];
  onClose: () => void;
  onLocateObjects: (objectIds: string[]) => void;
}

export function ThinkingReviewPanel({
  boardId,
  snapshot,
  selectedObjectIds,
  onClose,
  onLocateObjects,
}: ThinkingReviewPanelProps) {
  const { t, locale } = useI18n();
  const [scopeKind, setScopeKind] = useState<ReviewScopeKind>(
    selectedObjectIds.length === 1 ? "inquiry" : "selection",
  );
  const [history, setHistory] = useState<ReviewHistoryEntry[]>([]);
  const [entry, setEntry] = useState<ReviewHistoryEntry | null>(null);
  const [reviewedSelection, setReviewedSelection] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState<Record<string, number>>(() =>
    readDismissed(),
  );
  const abortRef = useRef<AbortController | null>(null);

  const review = entry?.review ?? null;

  useEffect(() => {
    return () => abortRef.current?.abort();
  }, []);

  useEffect(() => {
    const items = listReviewHistory(boardId);
    setHistory(items);
    const recent = items[0] ?? null;
    setEntry(recent);
    setReviewedSelection(recent ? scopeIds(recent.review) : []);
    setScopeKind(
      recent
        ? recent.review.scope.kind
        : selectedObjectIds.length === 1
          ? "inquiry"
          : "selection",
    );
    setError(null);
    // Load once per board; changing the selection should not replace history.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boardId]);

  const stale = useMemo(() => {
    if (!review || !snapshot) return false;
    const objectRevisions = new Map(
      snapshot.placements.map((item) => [
        item.object.id,
        item.object.revision,
      ]),
    );
    const relationRevisions = new Map(
      snapshot.relations.map((relation) => [
        relation.id,
        relation.revision,
      ]),
    );
    return (
      review.reviewed.objects.some(
        (item) => objectRevisions.get(item.objectId) !== item.revision,
      ) ||
      review.reviewed.relations.some(
        (item) => relationRevisions.get(item.relationId) !== item.revision,
      )
    );
  }, [review, snapshot]);

  const visibleFindings = useMemo(
    () => review?.findings.filter((finding) => !dismissed[finding.key]) ?? [],
    [review, dismissed],
  );

  const dismissedCount = review
    ? review.findings.length - visibleFindings.length
    : 0;

  const scopeChanged = entry
    ? entry.review.scope.kind !== scopeKind ||
      compareScopeIds(selectedObjectIds, reviewedSelection, scopeKind)
    : false;

  async function runReview() {
    if (!snapshot || selectedObjectIds.length === 0 || loading) return;
    const context = buildReviewContext(snapshot, selectedObjectIds, scopeKind);
    if (!context) {
      setError(t("review.noSelection"));
      return;
    }
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setError(null);
    try {
      const result = await requestThinkingReview(
        {
          requestId: crypto.randomUUID(),
          boardId,
          context,
        },
        controller.signal,
      );
      if (!controller.signal.aborted) {
        const saved = saveReviewHistory(boardId, result);
        setEntry(saved);
        setReviewedSelection(selectedObjectIds);
        setHistory(listReviewHistory(boardId));
      }
    } catch (cause) {
      if (!controller.signal.aborted) {
        setError(
          cause instanceof Error ? cause.message : t("review.error"),
        );
      }
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }

  function dismiss(key: string) {
    const next = trimDismissed({ ...dismissed, [key]: Date.now() });
    setDismissed(next);
    persistDismissed(next);
  }

  function restoreDismissed() {
    if (!review) return;
    const next = { ...dismissed };
    let changed = false;
    for (const finding of review.findings) {
      if (finding.key in next) {
        delete next[finding.key];
        changed = true;
      }
    }
    if (!changed) return;
    setDismissed(next);
    persistDismissed(next);
  }

  function loadEntry(next: ReviewHistoryEntry) {
    setEntry(next);
    setReviewedSelection(scopeIds(next.review));
    setScopeKind(next.review.scope.kind);
    setError(null);
  }

  function clearHistory() {
    clearReviewHistory(boardId);
    setHistory([]);
    setEntry(null);
    setReviewedSelection([]);
    setError(null);
  }

  function locate(objectIds: string[]) {
    setReviewedSelection(objectIds);
    onLocateObjects(objectIds);
  }

  const canRun = Boolean(snapshot) && selectedObjectIds.length > 0;

  return (
    <section className="grid gap-3 rounded-2xl border border-primary/15 bg-primary/[0.035] p-3.5">
      <header className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <ScanSearch className="size-3.5 text-primary" />
            <h4 className="text-sm font-semibold tracking-tight">
              {t("review.title")}
            </h4>
          </div>
          <p className="mt-1 text-[0.7rem] leading-relaxed text-muted-foreground">
            {t("review.hint")}
          </p>
        </div>
        <div className="flex items-center gap-0.5">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={t("review.history")}
              >
                <History />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-60 rounded-lg">
              <DropdownMenuLabel>{t("review.history")}</DropdownMenuLabel>
              {history.length === 0 ? (
                <DropdownMenuItem disabled className="gap-2 rounded-md">
                  {t("review.historyEmpty")}
                </DropdownMenuItem>
              ) : (
                history.slice(0, 10).map((item) => (
                  <DropdownMenuItem
                    key={item.id}
                    className="gap-2 rounded-md"
                    onSelect={() => loadEntry(item)}
                  >
                    <span className="flex-1 text-xs">
                      {formatReviewDate(item.createdAt, locale)}
                    </span>
                    <span className="text-[0.65rem] text-muted-foreground">
                      {t(scopeLabelKey(item.review.scope.kind))}
                    </span>
                  </DropdownMenuItem>
                ))
              )}
              {history.length > 0 && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    className="gap-2 rounded-md text-muted-foreground"
                    onSelect={clearHistory}
                  >
                    {t("review.clearHistory")}
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={t("review.close")}
            onClick={onClose}
          >
            <X />
          </Button>
        </div>
      </header>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex rounded-md bg-muted p-0.5">
          <Button
            type="button"
            size="xs"
            variant={scopeKind === "selection" ? "default" : "ghost"}
            className="rounded-sm"
            onClick={() => setScopeKind("selection")}
          >
            {t("review.scope.selection")}
          </Button>
          <Button
            type="button"
            size="xs"
            variant={scopeKind === "inquiry" ? "default" : "ghost"}
            className="rounded-sm"
            onClick={() => setScopeKind("inquiry")}
          >
            {t("review.scope.inquiry")}
          </Button>
        </div>
        <span className="text-[0.68rem] text-muted-foreground">
          {t("review.selectedCount", { count: selectedObjectIds.length })}
        </span>
      </div>

      {scopeKind === "inquiry" && selectedObjectIds.length > 3 && (
        <p className="text-[0.65rem] text-muted-foreground">
          {t("review.inquiryRootLimit", { count: 3 })}
        </p>
      )}

      <Button
        type="button"
        size="sm"
        className="justify-self-start rounded-lg"
        disabled={!canRun || loading}
        onClick={() => void runReview()}
      >
        {loading ? (
          <>
            <LoaderCircle data-icon="inline-start" className="animate-spin" />
            {t("review.running")}
          </>
        ) : (
          <>
            <Play data-icon="inline-start" />
            {review ? t("review.rerun") : t("review.run")}
          </>
        )}
      </Button>

      {!canRun && (
        <p className="rounded-lg border border-dashed border-border px-2.5 py-2 text-xs text-muted-foreground">
          {t("review.noSelection")}
        </p>
      )}

      {error && (
        <p className="rounded-lg border border-destructive/25 bg-destructive/5 px-2.5 py-2 text-xs text-destructive">
          {error}
        </p>
      )}

      {(stale || scopeChanged) && (
        <div className="rounded-lg border border-amber-500/25 bg-amber-500/5 px-2.5 py-2 text-xs leading-relaxed text-amber-800 dark:text-amber-300">
          {stale ? t("review.stale") : t("review.scopeChanged")}
        </div>
      )}

      {review && (
        <div className="grid gap-2.5">
          <p className="text-xs leading-relaxed text-muted-foreground">
            {review.summary || t("review.noSummary")}
          </p>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[0.68rem] font-semibold tracking-wide text-muted-foreground uppercase">
              {t("review.findingsCount", { count: visibleFindings.length })}
            </span>
            {dismissedCount > 0 && (
              <Button
                type="button"
                variant="ghost"
                size="xs"
                className="h-auto rounded-md px-1.5 py-0.5 text-[0.68rem]"
                onClick={restoreDismissed}
              >
                <RotateCcw data-icon="inline-start" />
                {t("review.restoreDismissed", { count: dismissedCount })}
              </Button>
            )}
          </div>
          {visibleFindings.length === 0 ? (
            <p className="rounded-lg border border-dashed border-border px-2.5 py-3 text-center text-xs text-muted-foreground">
              {review.findings.length === 0
                ? t("review.noFindings")
                : t("review.allDismissed")}
            </p>
          ) : (
            <ul className="grid gap-2">
              {visibleFindings.map((finding) => (
                <FindingCard
                  key={finding.key}
                  finding={finding}
                  onLocate={locate}
                  onDismiss={() => dismiss(finding.key)}
                />
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

function FindingCard({
  finding,
  onLocate,
  onDismiss,
}: {
  finding: ThinkingReview["findings"][number];
  onLocate: (objectIds: string[]) => void;
  onDismiss: () => void;
}) {
  const { t } = useI18n();
  const Icon = FINDING_ICON[finding.kind];
  const targetObjectIds = finding.targets.flatMap((target) =>
    target.kind === "object"
      ? [target.objectId]
      : [target.sourceObjectId, target.targetObjectId],
  );

  return (
    <li className="grid gap-2 rounded-xl border border-border/80 bg-card p-2.5">
      <div className="flex items-start gap-2">
        <Icon className="mt-0.5 size-3.5 shrink-0 text-primary/75" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge
              variant="secondary"
              className="h-auto rounded px-1.5 py-0 text-[0.6rem] font-medium uppercase"
            >
              {t(reviewKindKey(finding.kind))}
            </Badge>
            {finding.targets.map((target, index) => (
              <button
                key={`${target.kind}-${index}`}
                type="button"
                className="nodrag nopan min-w-0 max-w-full cursor-pointer truncate text-left text-xs font-medium underline-offset-2 hover:underline"
                onClick={() => onLocate(targetObjectIds)}
              >
                {targetLabel(target, t)}
              </button>
            ))}
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
            {finding.explanation}
          </p>
          {finding.suggestedAction && (
            <p className="mt-1 text-xs leading-relaxed text-foreground/80">
              <span className="font-medium">
                {t("review.suggestedAction")}:
              </span>{" "}
              {finding.suggestedAction}
            </p>
          )}
        </div>
      </div>
      <div className="flex items-center justify-end gap-1.5">
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="rounded-md"
          onClick={() => onLocate(targetObjectIds)}
        >
          {t("review.locate")}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="xs"
          className="rounded-md"
          onClick={onDismiss}
        >
          {t("review.dismiss")}
        </Button>
      </div>
    </li>
  );
}

function targetLabel(target: ReviewTarget, t: TFunction): string {
  if (target.kind === "object") {
    return `${t(objectTypeLabelKey(target.type))} · ${target.title}`;
  }
  return `${target.sourceTitle} → ${target.targetTitle} (${t(
    relationTypeLabelKey(target.type),
  )})`;
}

function reviewKindKey(kind: ReviewFindingKind):
  | "review.kind.unsupported_claim"
  | "review.kind.missing_evidence"
  | "review.kind.contradiction"
  | "review.kind.hidden_assumption"
  | "review.kind.open_question"
  | "review.kind.weak_relation" {
  return `review.kind.${kind}`;
}

function persistDismissed(dismissed: Record<string, number>): void {
  try {
    window.localStorage.setItem(
      DISMISSED_STORAGE_KEY,
      JSON.stringify(dismissed),
    );
  } catch {
    // Dismissals still apply for this session if storage is unavailable.
  }
}

function scopeIds(review: ThinkingReview): string[] {
  return review.scope.kind === "inquiry"
    ? review.scope.rootObjectIds
    : review.scope.objectIds;
}

function compareScopeIds(
  current: string[],
  reviewed: string[],
  kind: ReviewScopeKind,
): boolean {
  const limit = kind === "inquiry" ? 3 : 12;
  const normalize = (ids: string[]) =>
    [...new Set(ids)].slice(0, limit).sort().join("|");
  return normalize(current) !== normalize(reviewed);
}

function formatReviewDate(timestamp: number, locale: string): string {
  const date = new Date(timestamp);
  try {
    return new Intl.DateTimeFormat(locale === "zh" ? "zh-CN" : "en", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(date);
  } catch {
    return date.toLocaleString();
  }
}

function scopeLabelKey(
  kind: ThinkingReview["scope"]["kind"],
): "review.scope.selection" | "review.scope.inquiry" {
  return kind === "inquiry"
    ? "review.scope.inquiry"
    : "review.scope.selection";
}

function readDismissed(): Record<string, number> {
  try {
    const raw = window.localStorage.getItem(DISMISSED_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    const out: Record<string, number> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === "number") out[key] = value;
    }
    return out;
  } catch {
    return {};
  }
}

function trimDismissed(
  dismissed: Record<string, number>,
): Record<string, number> {
  return Object.fromEntries(
    Object.entries(dismissed)
      .sort((a, b) => b[1] - a[1])
      .slice(0, MAX_DISMISSED),
  );
}
