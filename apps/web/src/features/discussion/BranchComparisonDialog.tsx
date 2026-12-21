import {
  resolveBranchPath,
  type BoardSnapshot,
  type Discussion,
  type DiscussionBranchStatus,
} from "@thinking/core";
import { GitBranch, MapPin, Plus } from "lucide-react";
import { useMemo, useState } from "react";
import {
  objectTypeIcon,
  objectTypeLabelKey,
} from "../knowledge/object-type-meta";
import { useI18n } from "../../i18n";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  branchDiscussionSnippet,
  buildOptionCardsForParent,
  type BranchOptionCard,
} from "./branch-tree";
import { shortLabel } from "../knowledge/card-summary";
import { cn } from "@/lib/utils";

interface BranchComparisonDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  snapshot: BoardSnapshot | null;
  discussions: Discussion[];
  activeDiscussion: Discussion | null;
  onOpenDiscussion: (discussionId: string) => void;
  onLocateObject: (objectId: string) => void;
  onCreateDiscussion: (
    parentDiscussionId: string | null,
    objectId: string,
  ) => Promise<boolean>;
}

const GRID_COLS =
  "grid-cols-[minmax(9rem,1.3fr)_4.5rem_minmax(10rem,1.8fr)_4.5rem_minmax(8rem,1.3fr)_minmax(8rem,1.3fr)_7rem]";

export function BranchComparisonDialog({
  open,
  onOpenChange,
  snapshot,
  discussions,
  activeDiscussion,
  onOpenDiscussion,
  onLocateObject,
  onCreateDiscussion,
}: BranchComparisonDialogProps) {
  const { t } = useI18n();
  const [pendingObjectId, setPendingObjectId] = useState<string | null>(null);
  const [expandedObjectId, setExpandedObjectId] = useState<string | null>(
    null,
  );
  const activeBranch = activeDiscussion?.branch ?? null;

  const parentObjectId = useMemo(() => {
    if (!snapshot || !activeBranch) return null;
    return resolveBranchPath({
      anchorObjectId: activeBranch.anchorObjectId,
      availableObjectIds: snapshot.placements.map((item) => item.object.id),
      relations: snapshot.relations,
    }).parentObjectId;
  }, [snapshot, activeBranch]);

  const siblingCards = useMemo(
    () =>
      buildOptionCardsForParent({
        snapshot,
        discussions,
        parentObjectId,
      }),
    [snapshot, discussions, parentObjectId],
  );
  const childCards = useMemo(
    () =>
      buildOptionCardsForParent({
        snapshot,
        discussions,
        parentObjectId: activeBranch?.anchorObjectId ?? null,
      }),
    [snapshot, discussions, activeBranch],
  );
  const siblingStats = useMemo(() => {
    let active = 0;
    let backtracked = 0;
    let concluded = 0;
    let undiscussed = 0;
    for (const card of siblingCards) {
      if (card.discussions.length === 0) {
        undiscussed += 1;
        continue;
      }
      for (const discussion of card.discussions) {
        const status = discussion.branch?.status ?? "active";
        if (status === "backtracked") backtracked += 1;
        else if (status === "concluded") concluded += 1;
        else active += 1;
      }
    }
    return { active, backtracked, concluded, undiscussed };
  }, [siblingCards]);

  function statusClass(status: DiscussionBranchStatus): string {
    if (status === "backtracked") {
      return "bg-amber-500/12 text-amber-700 dark:text-amber-300";
    }
    if (status === "concluded") {
      return "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300";
    }
    return "bg-primary/10 text-primary";
  }

  function statusLabel(status: DiscussionBranchStatus): string {
    if (status === "backtracked") return t("branch.status.backtracked");
    if (status === "concluded") return t("branch.status.concluded");
    return t("branch.status.active");
  }

  async function startDiscussion(
    card: BranchOptionCard,
    parentDiscussionId: string | null,
  ) {
    setPendingObjectId(card.objectId);
    try {
      const ok = await onCreateDiscussion(parentDiscussionId, card.objectId);
      if (ok) onOpenChange(false);
    } finally {
      setPendingObjectId(null);
    }
  }

  function objectShortTitle(objectId: string): string {
    const title =
      snapshot?.placements.find((item) => item.object.id === objectId)?.object
        .title ?? `Object ${objectId.slice(0, 8)}`;
    return shortLabel(title, 20);
  }

  function renderOptionRow(
    card: BranchOptionCard,
    parentDiscussionId: string | null,
  ) {
    const Icon = objectTypeIcon(card.type);
    const isCurrent = card.objectId === activeBranch?.anchorObjectId;
    const primary = card.discussions[0] ?? null;
    const status = primary?.branch?.status ?? null;
    const snippet = primary ? branchDiscussionSnippet(primary) : "";
    const expanded = expandedObjectId === card.objectId;
    const valueOrDash = (value: string | null) => value?.trim() || t("branch.noValue");
    return (
      <div
        key={card.objectId}
        className={cn(
          "grid gap-1 border-b border-border/50 py-1.5 last:border-b-0",
          isCurrent && "rounded-md bg-primary/[0.04] px-1",
        )}
      >
        <div
          className={cn(
            "grid min-w-[58rem] items-start gap-2 text-[0.64rem]",
            GRID_COLS,
          )}
        >
          <div className="flex min-w-0 items-start gap-1.5">
            <span className="mt-0.5 grid size-4 shrink-0 place-items-center rounded bg-muted text-muted-foreground">
              <Icon className="size-2.5" />
            </span>
            <div className="min-w-0">
              <div className="flex min-w-0 items-center gap-1">
                <span
                  className="min-w-0 truncate font-semibold"
                  title={card.title}
                >
                  {card.shortLabel}
                </span>
                {isCurrent && (
                  <span className="shrink-0 rounded-full bg-primary/12 px-1.5 py-0.5 text-[0.52rem] font-medium text-primary">
                    {t("branch.current")}
                  </span>
                )}
              </div>
              <div className="text-[0.56rem] text-muted-foreground">
                {t(objectTypeLabelKey(card.type))}
              </div>
            </div>
          </div>
          <div>
            {status ? (
              <span
                className={cn(
                  "inline-block rounded-full px-1.5 py-0.5 text-[0.55rem] font-medium",
                  statusClass(status),
                )}
              >
                {statusLabel(status)}
              </span>
            ) : (
              <span className="text-[0.6rem] text-muted-foreground/75">
                {t("branch.noDiscussion")}
              </span>
            )}
          </div>
          <div className="min-w-0">
            <p
              className="line-clamp-2 text-[0.62rem] leading-relaxed text-muted-foreground"
              title={snippet}
            >
              {snippet || (primary ? t("branch.noSummary") : t("branch.noValue"))}
            </p>
          </div>
          <div className="text-[0.62rem] font-medium text-foreground/85">
            {valueOrDash(card.probabilityHint)}
          </div>
          <div
            className="line-clamp-2 text-[0.62rem] text-muted-foreground"
            title={card.indicatorHint ?? ""}
          >
            {valueOrDash(card.indicatorHint)}
          </div>
          <div
            className="line-clamp-2 text-[0.62rem] text-muted-foreground"
            title={card.stopLineHint ?? ""}
          >
            {valueOrDash(card.stopLineHint)}
          </div>
          <div className="flex flex-wrap items-center justify-end gap-1">
            {card.placementId && (
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                className="shrink-0 text-muted-foreground"
                title={t("branch.locateCard")}
                aria-label={t("branch.locateCard")}
                onClick={() => onLocateObject(card.objectId)}
              >
                <MapPin />
              </Button>
            )}
            {primary ? (
              <Button
                type="button"
                size="xs"
                variant={primary.id === activeDiscussion?.id ? "secondary" : "ghost"}
                className="h-5 shrink-0 rounded px-1.5 text-[0.6rem]"
                onClick={() => {
                  onOpenDiscussion(primary.id);
                  onOpenChange(false);
                }}
              >
                {t("branch.openDiscussion")}
              </Button>
            ) : (
              <Button
                type="button"
                size="xs"
                variant="outline"
                className="h-5 shrink-0 rounded px-1.5 text-[0.6rem]"
                disabled={pendingObjectId !== null}
                onClick={() => void startDiscussion(card, parentDiscussionId)}
              >
                <Plus data-icon="inline-start" />
                {t("branch.startDiscussion")}
              </Button>
            )}
            <Button
              type="button"
              size="xs"
              variant="ghost"
              className="h-5 shrink-0 rounded px-1.5 text-[0.6rem]"
              onClick={() =>
                setExpandedObjectId((current) =>
                  current === card.objectId ? null : card.objectId,
                )
              }
            >
              {expanded ? t("branch.collapse") : t("branch.expand")}
            </Button>
          </div>
        </div>
        {expanded && (
          <div className="ml-5 grid min-w-[58rem] gap-1 rounded-md bg-muted/25 p-2 text-[0.64rem]">
            {card.discussions.length === 0 ? (
              <p className="text-muted-foreground">{t("branch.noDiscussion")}</p>
            ) : (
              card.discussions.map((discussion) => (
                <div key={discussion.id} className="grid gap-0.5">
                  <div className="flex min-w-0 items-center gap-1">
                    <span
                      className={cn(
                        "shrink-0 rounded-full px-1.5 py-0.5 text-[0.52rem] font-medium",
                        statusClass(discussion.branch?.status ?? "active"),
                      )}
                    >
                      {statusLabel(discussion.branch?.status ?? "active")}
                    </span>
                    <span
                      className="min-w-0 flex-1 truncate font-medium"
                      title={discussion.title}
                    >
                      {discussion.title}
                    </span>
                  </div>
                  <p className="whitespace-pre-wrap text-muted-foreground">
                    {branchDiscussionSnippet(discussion) || t("branch.noSummary")}
                  </p>
                  {discussion.branch &&
                    ((discussion.branch.conclusionSourceMessageIds?.length ??
                      0) > 0 ||
                      (discussion.branch.conclusionSourceObjectIds?.length ??
                        0) > 0) && (
                      <div className="flex flex-wrap items-center gap-1 text-[0.58rem] text-muted-foreground">
                        <span>
                          {t("branch.conclusionSources", {
                            messages:
                              discussion.branch.conclusionSourceMessageIds
                                ?.length ?? 0,
                            objects:
                              discussion.branch.conclusionSourceObjectIds
                                ?.length ?? 0,
                          })}
                        </span>
                        {discussion.branch.conclusionSourceObjectIds
                          ?.slice(0, 8)
                          .map((objectId) => (
                            <button
                              key={objectId}
                              type="button"
                              className="max-w-[9rem] truncate rounded bg-background/70 px-1 py-0.5 hover:text-foreground"
                              title={objectId}
                              onClick={() => onLocateObject(objectId)}
                            >
                              {objectShortTitle(objectId)}
                            </button>
                          ))}
                      </div>
                    )}
                </div>
              ))
            )}
          </div>
        )}
      </div>
    );
  }

  function renderTableSection(
    title: string,
    cards: BranchOptionCard[],
    parentDiscussionId: string | null,
    emptyLabel?: string,
  ) {
    return (
      <section className="grid gap-1.5">
        <h3 className="text-[0.65rem] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
          {title}
        </h3>
        {cards.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border/70 px-2.5 py-2 text-[0.65rem] text-muted-foreground">
            {emptyLabel}
          </p>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-border/60 bg-card/60 px-2">
            <div
              className={cn(
                "grid min-w-[58rem] items-center gap-2 border-b border-border/60 py-1.5 text-[0.58rem] font-semibold uppercase tracking-[0.04em] text-muted-foreground",
                GRID_COLS,
              )}
            >
              <span>{t("branch.compareOption")}</span>
              <span>{t("branch.compareStatus")}</span>
              <span>{t("branch.compareConclusion")}</span>
              <span>{t("branch.compareProbability")}</span>
              <span>{t("branch.compareIndicators")}</span>
              <span>{t("branch.compareStopLine")}</span>
              <span className="text-right">{t("branch.compareActions")}</span>
            </div>
            {cards.map((card) => renderOptionRow(card, parentDiscussionId))}
          </div>
        )}
      </section>
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(80rem,calc(100vw-2rem))] max-w-none sm:max-w-none">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <GitBranch className="size-4 opacity-70" />
            {t("branch.compareTitle")}
          </DialogTitle>
          <DialogDescription>{t("branch.compareHint")}</DialogDescription>
        </DialogHeader>
        <div className="grid max-h-[72vh] gap-3 overflow-y-auto pr-1">
          {siblingCards.length > 0 && (
            <div className="rounded-md border border-border/55 bg-muted/30 px-2.5 py-1.5 text-[0.65rem] text-muted-foreground">
              {t("branch.compareStats", siblingStats)}
            </div>
          )}
          {siblingCards.length > 0 &&
            renderTableSection(
              t("branch.siblingsLabel"),
              siblingCards,
              activeBranch?.parentDiscussionId ?? null,
            )}
          {renderTableSection(
            t("branch.childrenLabel"),
            childCards,
            activeDiscussion?.id ?? null,
            t("branch.noChildren"),
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
