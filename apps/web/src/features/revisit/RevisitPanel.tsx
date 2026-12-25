import { useMemo, useState } from "react";
import type {
  HypothesisVerificationPlan,
  KnowledgeObject,
  RevisitReview,
} from "@thinking/core";
import type { MessageKey } from "../../i18n";
import {
  CheckCircle2,
  History,
  MapPin,
  Pencil,
} from "lucide-react";
import { useCanvasUI } from "../../state/canvas-ui";
import { useI18n, type TFunction } from "../../i18n";
import { useBoardSnapshot } from "../canvas/hooks/use-board-snapshot";
import {
  objectTypeAccent,
  objectTypeIcon,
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
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { UtilityDrawer } from "@/components/workspace/UtilityDrawer";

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
    <UtilityDrawer
      open={open}
      onOpenChange={setOpen}
      title={t("revisit.title")}
      description={t("revisit.subtitle")}
    >
      <ScrollArea className="min-h-0 flex-1">
        <div className="px-4 pt-3 pb-6">
          <div className="grid grid-cols-2 border-b border-[color:var(--panel-border)]/70 pb-3">
            <div className="min-w-0">
              <span className="block text-[20px] leading-none font-[620] tracking-[-0.02em] text-foreground">
                {graphCandidates.length}
              </span>
              <span className="mt-1 block text-[10.5px] text-muted-foreground">
                {t("revisit.statGraph")}
              </span>
            </div>
            <div className="min-w-0 border-l border-[color:var(--panel-border)]/70 pl-4">
              <span className="block text-[20px] leading-none font-[620] tracking-[-0.02em] text-foreground">
                {manualCandidates.length}
              </span>
              <span className="mt-1 block text-[10.5px] text-muted-foreground">
                {t("revisit.statManual")}
              </span>
            </div>
          </div>

          {reviewEntries.length > 0 && (
            <div className="flex justify-end pt-2">
              <Button
                type="button"
                variant="ghost"
                size="xs"
                className="h-5 gap-1 rounded px-0 text-[10.5px] text-muted-foreground hover:bg-transparent hover:text-foreground"
                onClick={() => setHistoryOpen(true)}
              >
                <History className="size-3" />
                {t("revisit.historyCount", {
                  count: reviewEntries.length,
                })}
              </Button>
            </div>
          )}

          {visible.length === 0 ? (
            <p className="py-10 text-center text-[11.5px] text-muted-foreground">
              {candidates.length === 0
                ? t("revisit.empty")
                : t("revisit.allReviewed")}
            </p>
          ) : (
            <>
              {graphCandidates.length > 0 && (
                <section className="mt-1">
                  <div className="flex items-center justify-between pt-3 pb-1 text-[10px] font-semibold tracking-[0.065em] text-muted-foreground uppercase">
                    <span>{t("revisit.graphSection")}</span>
                    <span className="font-normal tracking-normal normal-case text-muted-foreground/80">
                      {graphCandidates.length}
                    </span>
                  </div>
                  <p className="mb-1 text-[10px] leading-relaxed text-muted-foreground/85">
                    {t("revisit.graphHint")}
                  </p>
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
                <section className="mt-1">
                  <div className="flex items-center justify-between pt-3 pb-1 text-[10px] font-semibold tracking-[0.065em] text-muted-foreground uppercase">
                    <span>{t("revisit.manualSection")}</span>
                    <span className="font-normal tracking-normal normal-case text-muted-foreground/80">
                      {manualCandidates.length}
                    </span>
                  </div>
                  <p className="mb-1 text-[10px] leading-relaxed text-muted-foreground/85">
                    {t("revisit.manualHint")}
                  </p>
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
    </UtilityDrawer>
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
  const TypeIcon = objectTypeIcon(candidate.targetType);
  const accent = objectTypeAccent(candidate.targetType);
  const trailingLabel = statusKey
    ? t(statusKey)
    : candidate.source === "manual"
      ? t("revisit.manualReminder")
      : candidate.hasManualReminder
        ? t("revisit.containsManual")
        : null;

  return (
    <article className="group border-t border-[color:var(--panel-border)]/70 py-3">
      <div className="flex items-start gap-2.5">
        <span
          className="mt-0.5 grid size-[18px] shrink-0 place-items-center rounded-[6px]"
          style={{
            color: accent,
            backgroundColor: `color-mix(in srgb, ${accent} 11%, var(--card))`,
          }}
          aria-hidden
        >
          <TypeIcon className="size-3" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-3">
            <h3 className="min-w-0 text-[12.5px] leading-[1.42] font-[560] text-foreground/90">
              {candidate.targetTitle}
            </h3>
            {trailingLabel && (
              <span className="shrink-0 text-[10.5px] text-muted-foreground">
                {trailingLabel}
              </span>
            )}
          </div>
          <p className="mt-1 text-[11px] leading-[1.55] text-muted-foreground">
            {reason}
          </p>

          {(candidate.revisitWhen ||
            (candidate.assumptions?.length ?? 0) > 0) && (
            <div className="mt-1.5 grid gap-0.5 text-[10.5px] leading-relaxed text-muted-foreground">
              {candidate.revisitWhen && (
                <p>
                  <span className="font-medium text-foreground/70">
                    {t("revisit.revisitWhen")}：
                  </span>
                  {candidate.revisitWhen}
                </p>
              )}
              {candidate.assumptions && candidate.assumptions.length > 0 && (
                <p>
                  <span className="font-medium text-foreground/70">
                    {t("revisit.assumptions")}：
                  </span>
                  {candidate.assumptions.join("；")}
                </p>
              )}
            </div>
          )}

          {verificationPlan && (
            <details className="mt-1.5 text-[10.5px] leading-relaxed text-muted-foreground">
              <summary className="cursor-pointer font-medium">
                {t("card.verificationPlan")}
              </summary>
              <div className="mt-1 grid gap-0.5">
                {verificationPlan.question && (
                  <p>
                    <span className="font-medium text-foreground/70">
                      {t("card.verificationQuestion")}：
                    </span>
                    {verificationPlan.question}
                  </p>
                )}
                {verificationPlan.method && (
                  <p>
                    <span className="font-medium text-foreground/70">
                      {t("card.verificationMethod")}：
                    </span>
                    {verificationPlan.method}
                  </p>
                )}
                {(verificationPlan.measures?.length ?? 0) > 0 && (
                  <p>
                    <span className="font-medium text-foreground/70">
                      {t("card.verificationMeasures")}：
                    </span>
                    {verificationPlan.measures?.join("；")}
                  </p>
                )}
                {verificationPlan.supportCriteria && (
                  <p>
                    <span className="font-medium text-foreground/70">
                      {t("card.verificationSupport")}：
                    </span>
                    {verificationPlan.supportCriteria}
                  </p>
                )}
                {verificationPlan.refuteCriteria && (
                  <p>
                    <span className="font-medium text-foreground/70">
                      {t("card.verificationRefute")}：
                    </span>
                    {verificationPlan.refuteCriteria}
                  </p>
                )}
              </div>
            </details>
          )}

          {candidate.triggers.length > 0 && (
            <div className="mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-1">
              <span className="text-[9.5px] font-semibold tracking-[0.06em] text-muted-foreground/80 uppercase">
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
                  className="max-w-full truncate text-left text-[10px] text-muted-foreground underline decoration-border underline-offset-2 hover:text-foreground"
                  onClick={onLocate}
                >
                  {triggerLabel(trigger, t)}
                </button>
              ))}
            </div>
          )}

          <div className="mt-2 flex flex-wrap items-center gap-3 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 max-md:opacity-100">
            <button
              type="button"
              className="inline-flex items-center gap-1 text-[10.5px] text-primary transition-colors hover:text-primary/80"
              onClick={onLocate}
            >
              <MapPin className="size-3" />
              {t("revisit.locate")}
            </button>
            <button
              type="button"
              className="inline-flex items-center gap-1 text-[10.5px] text-muted-foreground transition-colors hover:text-foreground"
              onClick={onEdit}
            >
              <Pencil className="size-3" />
              {t("revisit.editCondition")}
            </button>
            <button
              type="button"
              className="inline-flex items-center gap-1 text-[10.5px] text-primary transition-colors hover:text-primary/80"
              onClick={onReview}
            >
              <CheckCircle2 className="size-3" />
              {t("revisit.recordReview")}
            </button>
          </div>
        </div>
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
