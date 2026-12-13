import { useMemo, useState } from "react";
import type { MessageKey } from "../../i18n";
import {
  CalendarClock,
  Check,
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
  type RevisitCandidate,
  type RevisitTrigger,
} from "./revisit-candidates";
import { RevisitConditionDialog } from "./RevisitConditionDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";

const DISMISSED_STORAGE_KEY = "weave.revisit.dismissed.v1";
const MAX_DISMISSED = 200;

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
  const [dismissed, setDismissed] = useState<Record<string, number>>(() =>
    readDismissed(),
  );
  const [editing, setEditing] = useState<RevisitCandidate | null>(null);

  const candidates = useMemo(
    () => (snapshot ? findRevisitCandidates(snapshot) : []),
    [snapshot],
  );
  const visible = candidates.filter((candidate) => !dismissed[candidate.key]);
  const dismissedCount = candidates.length - visible.length;

  function persist(next: Record<string, number>) {
    setDismissed(next);
    try {
      window.localStorage.setItem(
        DISMISSED_STORAGE_KEY,
        JSON.stringify(trimDismissed(next)),
      );
    } catch {
      // Revisit dismissals are best-effort local state.
    }
  }

  function markReviewed(candidate: RevisitCandidate) {
    persist({ ...dismissed, [candidate.key]: Date.now() });
  }

  function restoreDismissed() {
    if (!snapshot) return;
    const next = { ...dismissed };
    let changed = false;
    for (const candidate of candidates) {
      if (candidate.key in next) {
        delete next[candidate.key];
        changed = true;
      }
    }
    if (changed) persist(next);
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
          <div className="flex items-center justify-between gap-2">
            <Badge variant="outline" className="rounded-full">
              {t("revisit.count", { count: visible.length })}
            </Badge>
            {dismissedCount > 0 && (
              <Button
                type="button"
                variant="ghost"
                size="xs"
                className="h-auto rounded-md px-1.5 py-0.5 text-[0.68rem]"
                onClick={restoreDismissed}
              >
                {t("revisit.restoreDismissed", { count: dismissedCount })}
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
              visible.map((candidate) => (
                <CandidateCard
                  key={candidate.key}
                  candidate={candidate}
                  onLocate={() => locate(candidate)}
                  onEdit={() => setEditing(candidate)}
                  onReviewed={() => markReviewed(candidate)}
                />
              ))
            )}
          </div>
        </ScrollArea>

        <RevisitConditionDialog
          open={Boolean(editing)}
          onOpenChange={(open) => {
            if (!open) setEditing(null);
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
      </SheetContent>
    </Sheet>
  );
}

function CandidateCard({
  candidate,
  onLocate,
  onEdit,
  onReviewed,
}: {
  candidate: RevisitCandidate;
  onLocate: () => void;
  onEdit: () => void;
  onReviewed: () => void;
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
          onClick={onReviewed}
        >
          <Check data-icon="inline-start" />
          {t("revisit.markReviewed")}
        </Button>
      </div>
    </article>
  );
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
