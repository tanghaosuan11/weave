import {
  AlertTriangle,
  BookmarkCheck,
  FileDiff,
  GitPullRequest,
  HelpCircle,
  History,
  Link2,
  LocateFixed,
  LayoutGrid,
  Scale,
  Sparkles,
} from "lucide-react";
import { useI18n } from "../../i18n";
import { relationTypeLabelKey } from "../knowledge/object-type-meta";
import { DECISION_ROLE_LABEL_KEYS } from "../decision/role-labels";
import { Button } from "@/components/ui/button";
import type { ReEntryState } from "./re-entry";

export interface ReEntryPanelProps {
  state: ReEntryState;
  onLocateObjects: (objectIds: string[]) => void;
  onOpenDecisionHistory?: () => void;
  onOpenDecisionLens?: () => void;
  onReanalyzeDecision?: () => void;
}

function formatTime(timestamp: number, locale: string): string {
  return new Intl.DateTimeFormat(locale === "zh" ? "zh-CN" : "en", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(timestamp);
}

export function ReEntryPanel({
  state,
  onLocateObjects,
  onOpenDecisionHistory,
  onOpenDecisionLens,
  onReanalyzeDecision,
}: ReEntryPanelProps) {
  const { t, locale } = useI18n();
  if (!state.hasContent) return null;

  return (
    <section className="rounded-lg border border-primary/15 bg-primary/[0.025] p-3">
      <div className="flex items-center gap-2">
        <History className="size-3.5 text-primary/80" />
        <span className="text-xs font-medium">
          {t("discussion.reentryTitle")}
        </span>
      </div>
      <p className="mt-1 text-[0.65rem] leading-relaxed text-muted-foreground">
        {t("discussion.reentryHint")}
      </p>

      <div className="mt-2 grid gap-2">
        {state.decision && (
          <div className="rounded-md border border-border/60 bg-card/60 px-2.5 py-2">
            <div className="flex items-center gap-1.5 text-[0.65rem] font-medium text-muted-foreground">
              <Scale className="size-3" />
              {t("decision.reentry.current")}
            </div>
            {state.decision.currentDecisionText ? (
              <p className="mt-1 line-clamp-3 text-xs leading-relaxed">
                {state.decision.currentDecisionText}
              </p>
            ) : (
              <p className="mt-1 text-[0.68rem] text-muted-foreground">
                {t("decision.reentry.noDecision")}
              </p>
            )}
            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[0.62rem] text-muted-foreground">
              <span>
                {state.decision.latestRunAt
                  ? t("decision.reentry.latestRun", {
                      time: formatTime(state.decision.latestRunAt, locale),
                    })
                  : t("decision.reentry.noRun")}
              </span>
              {state.decision.runCount > 0 && (
                <>
                  <span className="text-border">·</span>
                  <span>
                    {t("decision.reentry.runCount", {
                      count: state.decision.runCount,
                    })}
                  </span>
                </>
              )}
              {state.decision.stale ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 px-1.5 py-0.5 text-[0.58rem] text-amber-700 dark:text-amber-400">
                  <AlertTriangle className="size-2.5" />
                  {t("decision.reentry.stale")}
                </span>
              ) : state.decision.latestRunId ? (
                <span className="text-[0.58rem] text-emerald-700 dark:text-emerald-400">
                  {t("decision.reentry.fresh")}
                </span>
              ) : null}
            </div>

            {state.decision.stale && (
              <div className="mt-1.5 rounded border border-amber-500/25 bg-amber-500/[0.04] px-2 py-1.5">
                {state.decision.frameChanged && (
                  <p className="text-[0.65rem] leading-relaxed text-muted-foreground">
                    {t("decision.reentry.frameChanged")}
                  </p>
                )}
                {state.decision.changedMembers.length > 0 && (
                  <>
                    <p className="text-[0.62rem] font-medium text-muted-foreground">
                      {t("decision.reentry.changed", {
                        count: state.decision.changedMembers.length,
                      })}
                    </p>
                    <ul className="mt-0.5 grid gap-0.5">
                      {state.decision.changedMembers
                        .slice(0, 3)
                        .map((member) => (
                          <li
                            key={member.objectId}
                            className="flex items-center gap-1.5 text-[0.65rem] text-muted-foreground"
                          >
                            <span className="shrink-0 rounded bg-muted px-1 py-0.5 text-[0.56rem]">
                              {t(DECISION_ROLE_LABEL_KEYS[member.role])}
                            </span>
                            <span className="min-w-0 flex-1 truncate">
                              {member.title}
                            </span>
                            <span className="shrink-0 text-[0.6rem] text-muted-foreground/70">
                              {member.kind === "missing"
                                ? t("decision.reentry.missing")
                                : t("decision.reentry.changedKind")}
                            </span>
                          </li>
                        ))}
                      {state.decision.changedMembers.length > 3 && (
                        <li className="text-[0.62rem] text-muted-foreground/70">
                          {t("discussion.reentryMore", {
                            count: state.decision.changedMembers.length - 3,
                          })}
                        </li>
                      )}
                    </ul>
                  </>
                )}
                {(state.decision.affectedEvaluationCount > 0 ||
                  state.decision.affectedRuleIds.length > 0) && (
                  <p className="mt-1 text-[0.62rem] text-muted-foreground">
                    {t("decision.reentry.impact", {
                      evaluations: state.decision.affectedEvaluationCount,
                      rules: state.decision.affectedRuleIds.length,
                    })}
                  </p>
                )}
              </div>
            )}

            {(state.decision.evidenceGapCount > 0 ||
              state.decision.unknownEvaluationCount > 0) && (
              <p className="mt-1 text-[0.62rem] text-muted-foreground/80">
                {t("decision.reentry.reviewHint", {
                  gaps: state.decision.evidenceGapCount,
                  unknown: state.decision.unknownEvaluationCount,
                })}
              </p>
            )}

            {(onOpenDecisionLens ||
              onOpenDecisionHistory ||
              onReanalyzeDecision) && (
              <div className="mt-1.5 flex flex-wrap justify-end gap-1">
                {onOpenDecisionLens && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="xs"
                    onClick={onOpenDecisionLens}
                  >
                    <LayoutGrid data-icon="inline-start" />
                    {t("decision.lens.open")}
                  </Button>
                )}
                {onOpenDecisionHistory && state.decision.runCount > 0 && (
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={onOpenDecisionHistory}
                  >
                    <History data-icon="inline-start" />
                    {t("decision.reentry.history")}
                  </Button>
                )}
                {onReanalyzeDecision && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={onReanalyzeDecision}
                  >
                    <Sparkles data-icon="inline-start" />
                    {t("decision.reentry.reanalyze")}
                  </Button>
                )}
              </div>
            )}
          </div>
        )}

        {state.newOutcomes.length > 0 && (
          <div>
            <div className="flex items-center gap-1.5 text-[0.65rem] font-medium text-muted-foreground">
              <BookmarkCheck className="size-3" />
              {t("discussion.reentryNewOutcomes", {
                count: state.newOutcomes.length,
              })}
            </div>
            <ul className="mt-1 grid gap-0.5">
              {state.newOutcomes.slice(0, 3).map((outcome) => (
                <li
                  key={outcome.id}
                  className="line-clamp-2 text-[0.68rem] leading-relaxed text-muted-foreground"
                >
                  • {outcome.text}
                </li>
              ))}
              {state.newOutcomes.length > 3 && (
                <li className="text-[0.62rem] text-muted-foreground/70">
                  {t("discussion.reentryMore", {
                    count: state.newOutcomes.length - 3,
                  })}
                </li>
              )}
            </ul>
          </div>
        )}

        {state.unresolved.length > 0 && (
          <div>
            <div className="flex items-center gap-1.5 text-[0.65rem] font-medium text-muted-foreground">
              <HelpCircle className="size-3" />
              {t("discussion.reentryUnresolved", {
                count: state.unresolved.length,
              })}
            </div>
            <ul className="mt-1 grid gap-0.5">
              {state.unresolved.slice(0, 3).map((claim, index) => (
                <li
                  key={`${index}-${claim.text}`}
                  className="line-clamp-2 text-[0.68rem] leading-relaxed text-muted-foreground"
                >
                  • {claim.text}
                </li>
              ))}
              {state.unresolved.length > 3 && (
                <li className="text-[0.62rem] text-muted-foreground/70">
                  {t("discussion.reentryMore", {
                    count: state.unresolved.length - 3,
                  })}
                </li>
              )}
            </ul>
          </div>
        )}

        {state.pendingProposals.length > 0 && (
          <div className="rounded-md border border-border/60 bg-card/60 px-2 py-1.5">
            <div className="flex items-center gap-1.5 text-[0.65rem] font-medium text-muted-foreground">
              <GitPullRequest className="size-3" />
              {t("discussion.reentryPendingProposals", {
                count: state.pendingProposals.length,
              })}
            </div>
            <p className="mt-0.5 text-[0.62rem] leading-relaxed text-muted-foreground/80">
              {t("discussion.reentryPendingProposalsHint")}
            </p>
          </div>
        )}

        {state.objectChanges.length > 0 && (
          <div>
            <div className="flex items-center gap-1.5 text-[0.65rem] font-medium text-muted-foreground">
              <FileDiff className="size-3" />
              {t("discussion.reentryChangedObjects", {
                count: state.objectChanges.length,
              })}
            </div>
            <ul className="mt-1 grid gap-0.5">
              {state.objectChanges.slice(0, 5).map((change) => (
                <li
                  key={change.objectId}
                  className="flex items-center gap-1.5 text-[0.68rem] text-muted-foreground"
                >
                  <span className="min-w-0 flex-1 truncate">
                    {change.title}
                  </span>
                  <span className="shrink-0 text-[0.62rem] text-muted-foreground/70">
                    {change.kind === "changed"
                      ? t("discussion.reentryChanged")
                      : t("discussion.reentryNotOnBoard")}
                  </span>
                  {change.kind === "changed" && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      title={t("discussion.reentryLocate")}
                      aria-label={t("discussion.reentryLocate")}
                      onClick={() => onLocateObjects([change.objectId])}
                    >
                      <LocateFixed />
                    </Button>
                  )}
                </li>
              ))}
              {state.objectChanges.length > 5 && (
                <li className="text-[0.62rem] text-muted-foreground/70">
                  {t("discussion.reentryMore", {
                    count: state.objectChanges.length - 5,
                  })}
                </li>
              )}
            </ul>
          </div>
        )}

        {state.relationChanges.length > 0 && (
          <div>
            <div className="flex items-center gap-1.5 text-[0.65rem] font-medium text-muted-foreground">
              <Link2 className="size-3" />
              {t("discussion.reentryChangedRelations", {
                count: state.relationChanges.length,
              })}
            </div>
            <ul className="mt-1 grid gap-0.5">
              {state.relationChanges.slice(0, 5).map((change) => (
                <li
                  key={change.relationId}
                  className="flex items-center gap-1.5 text-[0.68rem] text-muted-foreground"
                >
                  <span className="min-w-0 flex-1 truncate">
                    {change.sourceTitle} → {change.targetTitle} ·{" "}
                    {t(relationTypeLabelKey(change.type))}
                  </span>
                  <span className="shrink-0 text-[0.62rem] text-muted-foreground/70">
                    {change.kind === "changed"
                      ? t("discussion.reentryChanged")
                      : t("discussion.reentryNotVisible")}
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    title={t("discussion.reentryLocate")}
                    aria-label={t("discussion.reentryLocate")}
                    onClick={() =>
                      onLocateObjects([
                        change.sourceObjectId,
                        change.targetObjectId,
                      ])
                    }
                  >
                    <LocateFixed />
                  </Button>
                </li>
              ))}
              {state.relationChanges.length > 5 && (
                <li className="text-[0.62rem] text-muted-foreground/70">
                  {t("discussion.reentryMore", {
                    count: state.relationChanges.length - 5,
                  })}
                </li>
              )}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}
