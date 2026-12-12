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
  Link2,
  LoaderCircle,
  Play,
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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
  const { t } = useI18n();
  const [scopeKind, setScopeKind] = useState<ReviewScopeKind>(
    selectedObjectIds.length === 1 ? "inquiry" : "selection",
  );
  const [review, setReview] = useState<ThinkingReview | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState<Record<string, number>>(() =>
    readDismissed(),
  );
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => abortRef.current?.abort();
  }, []);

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
      if (!controller.signal.aborted) setReview(result);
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
    try {
      window.localStorage.setItem(DISMISSED_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Dismissals still apply for this session if storage is unavailable.
    }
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
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={t("review.close")}
          onClick={onClose}
        >
          <X />
        </Button>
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

      {stale && (
        <div className="rounded-lg border border-amber-500/25 bg-amber-500/5 px-2.5 py-2 text-xs leading-relaxed text-amber-800 dark:text-amber-300">
          {t("review.stale")}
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
            {review.findings.length > 0 && (
              <span className="text-[0.68rem] text-muted-foreground/70">
                {t("review.dismissedCount", {
                  count: review.findings.length - visibleFindings.length,
                })}
              </span>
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
                  onLocate={onLocateObjects}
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
