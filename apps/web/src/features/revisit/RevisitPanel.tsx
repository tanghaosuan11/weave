import { useMemo, useState } from "react";
import type {
  HypothesisVerificationPlan,
  KnowledgeObject,
  RevisitReview,
} from "@thinking/core";
import type { MessageKey } from "../../i18n";
import {
  CalendarClock,
  CheckCircle2,
  History,
  MapPin,
  Pencil,
} from "lucide-react";
import { useCanvasUI } from "../../state/canvas-ui";
import { useI18n, type TFunction } from "../../i18n";
import { useBoardSnapshot } from "../canvas/hooks/use-board-snapshot";
import {
  objectTypeLabelKey,
  relationTypeLabelKey,
} from "../knowledge/object-type-meta";
import {
  findRevisitCandidates,
  isRevisitCandidateVisible,
  type RevisitCandidate,
  type RevisitTrigger,
} from "./revisit-candidates";
import { RecordRevisitDialog } from "./RecordRevisitDialog";
import { RevisitConditionDialog } from "./RevisitConditionDialog";
import { RevisitStatusDialog } from "./RevisitStatusDialog";
import {
  RevisitHistoryDialog,
  type RevisitHistoryEntry,
} from "./RevisitHistoryDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";

export function RevisitPanel() {
  const { t } = useI18n();
  const open = useCanvasUI((s) => s.revisitOpen);
  const setOpen = useCanvasUI((s) => s.setRevisitOpen);
  const boardId = useCanvasUI((s) => s.activeBoardId);
  const setSelection = useCanvasUI((s) => s.setSelection);
  const requestFocusPlacements = useCanvasUI(
    (s) => s.requestFocusPlacements,
  );
  const { snapshot } = useBoardSnapshot(boardId);
  const [editing, setEditing] = useState<RevisitCandidate | null>(null);
  const [reviewing, setReviewing] = useState<RevisitCandidate | null>(null);
  const [statusCandidate, setStatusCandidate] =
    useState<RevisitCandidate | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);

  const candidates = useMemo(
    () => (snapshot ? findRevisitCandidates(snapshot) : []),
    [snapshot],
  );
  const objectById = useMemo(
    () =>
      new Map(
        (snapshot?.placements ?? []).map(({ object }) => [object.id, object]),
      ),
    [snapshot],
  );
  const latestReviewByObject = useMemo(() => {
    const map = new Map<string, RevisitReview>();
    for (const { object } of snapshot?.placements ?? []) {
      const reviews = object.revisitReviews ?? [];
      const latest = reviews[reviews.length - 1];
      if (latest) map.set(object.id, latest);
    }
    return map;
  }, [snapshot]);
  const reviewEntries = useMemo<RevisitHistoryEntry[]>(() => {
    const entries: RevisitHistoryEntry[] = [];
    for (const { object } of snapshot?.placements ?? []) {
      for (const review of object.revisitReviews ?? []) {
        entries.push({
          objectTitle: object.title,
          objectType: object.type,
          review,
        });
      }
    }
    return entries.sort((a, b) => b.review.reviewedAt - a.review.reviewedAt);
  }, [snapshot]);

  const visible = candidates.filter((candidate) => {
    const object = objectById.get(candidate.targetObjectId);
    if (!object) return false;
    return isRevisitCandidateVisible({
      candidate,
      object,
      latestReview: latestReviewByObject.get(object.id),
    });
  });
  const graphCandidates = visible.filter(
    (candidate) => candidate.source === "graph",
  );
  const manualCandidates = visible.filter(
    (candidate) => candidate.source === "manual",
  );

  function handleReviewSaved(
    outcome: "still_valid" | "condition_changed" | "invalidated",
    revision: string | null,
  ) {
    const candidate = reviewing;
    setReviewing(null);
    if (!candidate) return;
    const updated = revision
      ? { ...candidate, targetRevision: revision }
      : candidate;
    if (outcome === "condition_changed") {
      setEditing(updated);
    } else if (outcome === "invalidated") {
      setStatusCandidate(updated);
    }
  }

  function locate(candidate: RevisitCandidate) {
    if (!snapshot) return;
    const objectIds = new Set<string>([candidate.targetObjectId]);
    for (const trigger of candidate.triggers) {
      if (trigger.kind === "object") {
        objectIds.add(trigger.objectId);
      } else {
        objectIds.add(trigger.sourceObjectId);
        objectIds.add(trigger.targetObjectId);
      }
    }
    const placementIds = [...objectIds]
      .map(
        (objectId) =>
          snapshot.placements.find((item) => item.object.id === objectId)
            ?.placement.id,
      )
      .filter((id): id is string => Boolean(id));
    if (placementIds.length === 0) return;
    setSelection(placementIds);
    requestFocusPlacements(placementIds);
    setOpen(false);
  }

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetContent
        side="right"
        className="flex w-full flex-col gap-0 p-0 sm:max-w-md"
        showCloseButton
      >
        <SheetHeader className="border-b border-border/80">
          <div className="flex items-center gap-2">
            <CalendarClock className="size-4 text-primary" />
            <SheetTitle>{t("revisit.title")}</SheetTitle>
          </div>
          <p className="text-sm leading-relaxed text-muted-foreground">
            {t("revisit.description")}
          </p>
          <p className="text-[0.7rem] leading-relaxed text-muted-foreground/80">
            {t("revisit.autoNote")}
          </p>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              <Badge variant="outline" className="rounded-full">
                {t("revisit.countGraph", {
                  count: graphCandidates.length,
                })}
              </Badge>
              <Badge
                variant="outline"
                className="rounded-full border-dashed"
              >
                {t("revisit.countManual", {
                  count: manualCandidates.length,
                })}
              </Badge>
            </div>
            {reviewEntries.length > 0 && (
              <Button
                type="button"
                variant="ghost"
                size="xs"
                className="h-auto rounded-md px-1.5 py-0.5 text-[0.68rem]"
                onClick={() => setHistoryOpen(true)}
              >
                <History data-icon="inline-start" />
                {t("revisit.historyCount", {
                  count: reviewEntries.length,
                })}
              </Button>
            )}
          </div>
        </SheetHeader>

        <ScrollArea className="min-h-0 flex-1">
          <div className="grid gap-2.5 p-4">
            {visible.length === 0 ? (
              <div className="rounded-lg border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
                {candidates.length === 0
                  ? t("revisit.empty")
                  : t("revisit.allReviewed")}
              </div>
            ) : (
              <>
                {graphCandidates.length > 0 && (
                  <section className="grid gap-2">
                    <div className="grid gap-0.5">
                      <h3 className="text-xs font-semibold">
                        {t("revisit.graphSection")}
                      </h3>
                      <p className="text-[0.68rem] leading-relaxed text-muted-foreground">
                        {t("revisit.graphHint")}
                      </p>
                    </div>
                    {graphCandidates.map((candidate) => (
                      <CandidateCard
                        key={candidate.key}
                        candidate={candidate}
                        verificationPlan={verificationPlanFor(
                          objectById,
                          candidate,
                        )}
                        onLocate={() => locate(candidate)}
                        onEdit={() => setEditing(candidate)}
                        onReview={() => setReviewing(candidate)}
                      />
                    ))}
                  </section>
                )}
                {manualCandidates.length > 0 && (
                  <section className="grid gap-2">
                    <div className="grid gap-0.5">
                      <h3 className="text-xs font-semibold">
                        {t("revisit.manualSection")}
                      </h3>
                      <p className="text-[0.68rem] leading-relaxed text-muted-foreground">
                        {t("revisit.manualHint")}
                      </p>
                    </div>
                    {manualCandidates.map((candidate) => (
                      <CandidateCard
                        key={candidate.key}
                        candidate={candidate}
                        verificationPlan={verificationPlanFor(
                          objectById,
                          candidate,
                        )}
                        onLocate={() => locate(candidate)}
                        onEdit={() => setEditing(candidate)}
                        onReview={() => setReviewing(candidate)}
                      />
                    ))}
                  </section>
                )}
              </>
            )}
          </div>
        </ScrollArea>

        <RevisitConditionDialog
          open={Boolean(editing)}
          onOpenChange={(nextOpen) => {
            if (!nextOpen) setEditing(null);
          }}
          objectId={editing?.targetObjectId ?? ""}
          objectTitle={editing?.targetTitle ?? ""}
          expectedRevision={editing?.targetRevision ?? ""}
          condition={
            editing
              ? {
                  assumptions: editing.assumptions ?? [],
                  when: editing.revisitWhen,
                  rationale: editing.revisitRationale,
                }
              : undefined
          }
        />
        <RecordRevisitDialog
          open={Boolean(reviewing)}
          onOpenChange={(nextOpen) => {
            if (!nextOpen) setReviewing(null);
          }}
          boardId={boardId}
          candidate={reviewing}
          onSaved={handleReviewSaved}
        />
        <RevisitStatusDialog
          open={Boolean(statusCandidate)}
          onOpenChange={(nextOpen) => {
            if (!nextOpen) setStatusCandidate(null);
          }}
          candidate={statusCandidate}
          object={
            statusCandidate
              ? objectById.get(statusCandidate.targetObjectId)
              : undefined
          }
        />
        <RevisitHistoryDialog
          open={historyOpen}
          onOpenChange={setHistoryOpen}
          entries={reviewEntries}
        />
      </SheetContent>
    </Sheet>
  );
}

function CandidateCard({
  candidate,
  verificationPlan,
  onLocate,
  onEdit,
  onReview,
}: {
  candidate: RevisitCandidate;
  verificationPlan?: HypothesisVerificationPlan;
  onLocate: () => void;
  onEdit: () => void;
  onReview: () => void;
}) {
  const { t } = useI18n();
  const statusKey = revisitStatusKey(candidate);
  const reason =
    candidate.kind === "new_evidence"
      ? t("revisit.reason.newEvidence", { count: candidate.evidenceCount })
      : candidate.kind === "changed_premise"
        ? t("revisit.reason.changedPremise", { count: candidate.premiseCount })
        : candidate.kind === "new_challenge"
          ? t("revisit.reason.newChallenge")
          : t("revisit.reason.revisitCondition");

  return (
    <article className="grid gap-2 rounded-xl border border-border bg-card p-3">
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge
          variant="secondary"
          className="h-auto rounded px-1.5 py-0 text-[0.62rem] font-medium uppercase"
        >
          {t(objectTypeLabelKey(candidate.targetType))}
        </Badge>
        {statusKey && (
          <Badge
            variant="outline"
            className="h-auto rounded px-1.5 py-0 text-[0.62rem] font-medium"
          >
            {t(statusKey)}
          </Badge>
        )}
        {candidate.source === "graph" && candidate.hasManualReminder && (
          <Badge
            variant="outline"
            className="h-auto rounded border-dashed px-1.5 py-0 text-[0.62rem] font-medium text-muted-foreground"
          >
            {t("revisit.containsManual")}
          </Badge>
        )}
        {candidate.source === "manual" && (
          <Badge
            variant="outline"
            className="h-auto rounded border-dashed px-1.5 py-0 text-[0.62rem] font-medium text-muted-foreground"
          >
            {t("revisit.manualReminder")}
          </Badge>
        )}
      </div>
      <h3 className="text-sm font-semibold leading-snug">
        {candidate.targetTitle}
      </h3>
      <p className="text-xs leading-relaxed text-muted-foreground">{reason}</p>

      {(candidate.revisitWhen ||
        (candidate.assumptions?.length ?? 0) > 0) && (
        <div className="grid gap-1 rounded-lg bg-muted/40 px-2.5 py-2 text-xs leading-relaxed">
          {candidate.revisitWhen && (
            <p>
              <span className="font-medium">{t("revisit.revisitWhen")}：</span>
              {candidate.revisitWhen}
            </p>
          )}
          {candidate.assumptions && candidate.assumptions.length > 0 && (
            <p>
              <span className="font-medium">{t("revisit.assumptions")}：</span>
              {candidate.assumptions.join("；")}
            </p>
          )}
        </div>
      )}

      {verificationPlan && (
        <details className="rounded-lg border border-border/60 bg-muted/20 px-2.5 py-2 text-xs leading-relaxed">
          <summary className="cursor-pointer font-medium text-muted-foreground">
            {t("card.verificationPlan")}
          </summary>
          <div className="mt-1 grid gap-1">
            {verificationPlan.question && (
              <p>
                <span className="font-medium">
                  {t("card.verificationQuestion")}：
                </span>
                {verificationPlan.question}
              </p>
            )}
            {verificationPlan.method && (
              <p>
                <span className="font-medium">
                  {t("card.verificationMethod")}：
                </span>
                {verificationPlan.method}
              </p>
            )}
            {(verificationPlan.measures?.length ?? 0) > 0 && (
              <p>
                <span className="font-medium">
                  {t("card.verificationMeasures")}：
                </span>
                {verificationPlan.measures?.join("；")}
              </p>
            )}
            {verificationPlan.supportCriteria && (
              <p>
                <span className="font-medium">
                  {t("card.verificationSupport")}：
                </span>
                {verificationPlan.supportCriteria}
              </p>
            )}
            {verificationPlan.refuteCriteria && (
              <p>
                <span className="font-medium">
                  {t("card.verificationRefute")}：
                </span>
                {verificationPlan.refuteCriteria}
              </p>
            )}
          </div>
        </details>
      )}

      {candidate.triggers.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[0.62rem] font-semibold tracking-wide text-muted-foreground uppercase">
            {t("revisit.triggeredBy")}
          </span>
          {candidate.triggers.slice(0, 4).map((trigger) => (
            <button
              key={
                trigger.kind === "object"
                  ? `${trigger.objectId}@${trigger.revision}`
                  : `${trigger.relationId}@${trigger.revision}`
              }
              type="button"
              className="max-w-full truncate rounded-md bg-muted px-1.5 py-0.5 text-left text-[0.65rem] text-muted-foreground hover:text-foreground"
              onClick={onLocate}
            >
              {triggerLabel(trigger, t)}
            </button>
          ))}
        </div>
      )}

      <div className="flex flex-wrap justify-end gap-1.5">
        <Button
          type="button"
          variant="outline"
          size="xs"
          className="rounded-md"
          onClick={onLocate}
        >
          <MapPin data-icon="inline-start" />
          {t("revisit.locate")}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="xs"
          className="rounded-md"
          onClick={onEdit}
        >
          <Pencil data-icon="inline-start" />
          {t("revisit.editCondition")}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="rounded-md"
          onClick={onReview}
        >
          <CheckCircle2 data-icon="inline-start" />
          {t("revisit.recordReview")}
        </Button>
      </div>
    </article>
  );
}

function verificationPlanFor(
  objectById: Map<string, KnowledgeObject>,
  candidate: RevisitCandidate,
): HypothesisVerificationPlan | undefined {
  const details = objectById.get(candidate.targetObjectId)?.details;
  return details?.kind === "hypothesis"
    ? details.verificationPlan
    : undefined;
}

function triggerLabel(trigger: RevisitTrigger, t: TFunction): string {
  if (trigger.kind === "object") {
    return `${t(objectTypeLabelKey(trigger.objectType))} · ${trigger.title}`;
  }
  return `${trigger.sourceTitle} → ${trigger.targetTitle} (${t(
    relationTypeLabelKey(trigger.relationType),
  )})`;
}

function revisitStatusKey(candidate: RevisitCandidate): MessageKey | null {
  if (!candidate.targetStatus) return null;
  if (candidate.targetType === "conclusion") {
    return `conclusionStatus.${candidate.targetStatus}` as MessageKey;
  }
  if (candidate.targetType === "hypothesis") {
    return `hypothesisStatus.${candidate.targetStatus}` as MessageKey;
  }
  return null;
}
