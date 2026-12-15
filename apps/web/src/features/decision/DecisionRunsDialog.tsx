import { useEffect, useMemo, useState } from "react";
import type { BoardSnapshot, Decision } from "@thinking/core";
import { inspectDecisionAnalysisRun } from "@thinking/core";
import { AlertTriangle, LocateFixed, Sparkles } from "lucide-react";
import { useI18n } from "../../i18n";
import {
  DecisionAssumptionList,
  DecisionGapList,
  DecisionRuleList,
  DecisionRunMetrics,
  DecisionUncertaintyList,
} from "./DecisionAnalysisSections";
import { DECISION_ROLE_LABEL_KEYS } from "./role-labels";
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
import { cn } from "@/lib/utils";
import { SourceMessagesButton } from "../provenance/SourceMessagesButton";

interface DecisionRunsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  decision: Decision | null;
  snapshot: BoardSnapshot | null | undefined;
  onReanalyze: () => void;
  onLocateObjects?: (objectIds: string[]) => void;
}

function formatDate(timestamp: number, locale: string): string {
  return new Intl.DateTimeFormat(locale === "zh" ? "zh-CN" : "en", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(timestamp);
}

export function DecisionRunsDialog({
  open,
  onOpenChange,
  decision,
  snapshot,
  onReanalyze,
  onLocateObjects,
}: DecisionRunsDialogProps) {
  const { t, locale } = useI18n();
  const runs = useMemo(
    () => decision?.analysisRuns ?? [],
    [decision?.analysisRuns],
  );
  const latestRunId = runs[runs.length - 1]?.id ?? null;
  const [selectedRunId, setSelectedRunId] = useState<string | null>(
    latestRunId,
  );

  useEffect(() => {
    if (!open) return;
    setSelectedRunId(latestRunId);
  }, [open, decision?.id, latestRunId]);

  const objectMap = useMemo(
    () =>
      new Map(
        (snapshot?.placements ?? []).map(({ object }) => [
          object.id,
          {
            objectId: object.id,
            revision: object.revision,
            title: object.title,
          },
        ]),
      ),
    [snapshot],
  );
  const inspections = useMemo(
    () =>
      new Map(
        runs.map((run) => [
          run.id,
          decision
            ? inspectDecisionAnalysisRun(decision, run, objectMap)
            : null,
        ]),
      ),
    [decision, runs, objectMap],
  );
  const selectedRun =
    runs.find((run) => run.id === selectedRunId) ??
    runs[runs.length - 1] ??
    null;
  const inspection = selectedRun ? inspections.get(selectedRun.id) : null;
  const selectedAnalysis = selectedRun?.acceptedAnalysis;

  const titles = useMemo(() => {
    const map = new Map<string, string>();
    for (const run of runs) {
      for (const member of run.inputSnapshot.members) {
        map.set(member.objectId, member.title);
      }
    }
    for (const { object } of snapshot?.placements ?? []) {
      map.set(object.id, object.title);
    }
    return map;
  }, [runs, snapshot]);
  const titleFor = (objectId: string) =>
    titles.get(objectId) ?? objectId.slice(0, 8);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>{t("decision.runs.title")}</DialogTitle>
          <DialogDescription>{t("decision.runs.hint")}</DialogDescription>
        </DialogHeader>

        {runs.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border px-3 py-8 text-center text-sm text-muted-foreground">
            {t("decision.runs.empty")}
          </p>
        ) : (
          <div className="grid gap-3 md:grid-cols-[13rem_minmax(0,1fr)]">
            <div className="grid max-h-[55vh] content-start gap-1 overflow-y-auto pr-1">
              {[...runs].reverse().map((run, index) => {
                const runInspection = inspections.get(run.id);
                const active = run.id === selectedRun?.id;
                return (
                  <button
                    key={run.id}
                    type="button"
                    className={cn(
                      "grid gap-0.5 rounded-md border px-2 py-1.5 text-left transition-colors",
                      active
                        ? "border-primary/50 bg-primary/[0.06]"
                        : "border-border/60 bg-card hover:bg-muted/40",
                    )}
                    onClick={() => setSelectedRunId(run.id)}
                  >
                    <span className="flex items-center justify-between gap-1">
                      <span className="text-[0.68rem] font-medium">
                        {t("decision.runs.run", { index: index + 1 })}
                      </span>
                      {runInspection?.stale && (
                        <Badge
                          variant="outline"
                          className="rounded-full px-1 py-0 text-[0.52rem]"
                        >
                          {t("decision.runs.stale")}
                        </Badge>
                      )}
                    </span>
                    <span className="text-[0.6rem] text-muted-foreground">
                      {formatDate(run.savedAt, locale)}
                    </span>
                  </button>
                );
              })}
            </div>

            {selectedRun && (
              <div className="grid max-h-[55vh] content-start gap-2 overflow-y-auto pr-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge
                    variant="outline"
                    className={cn(
                      "rounded-full",
                      inspection?.stale
                        ? "border-amber-500/40 text-amber-700 dark:text-amber-400"
                        : "border-emerald-500/40 text-emerald-700 dark:text-emerald-400",
                    )}
                  >
                    {inspection?.stale
                      ? t("decision.runs.stale")
                      : t("decision.runs.fresh")}
                  </Badge>
                  <span className="text-[0.62rem] text-muted-foreground">
                    {formatDate(selectedRun.savedAt, locale)}
                  </span>
                  <span className="text-[0.62rem] text-muted-foreground/70">
                    {selectedRun.model.providerId}/{selectedRun.model.modelId}
                  </span>
                  {decision && selectedRun.sourceUserMessageIds.length > 0 && (
                    <SourceMessagesButton
                      sources={selectedRun.sourceUserMessageIds.map(
                        (messageId) => ({
                          kind: "discussion_message",
                          discussionId: decision.primaryDiscussionId,
                          messageId,
                        }),
                      )}
                      label={t("decision.runs.sourceAnchorButton", {
                        count: selectedRun.sourceUserMessageIds.length,
                      })}
                      variant="outline"
                      className="h-5 px-1 text-[0.58rem]"
                    />
                  )}
                </div>
                <p className="text-[0.6rem] text-muted-foreground/70">
                  {t("decision.runs.sourceAnchorHint")}
                </p>

                <p className="text-xs leading-relaxed">
                  {selectedRun.acceptedAnalysis.summary}
                </p>

                {inspection && (
                  <DecisionRunMetrics review={inspection.review} />
                )}

                {inspection?.stale && (
                  <div className="rounded-md border border-amber-500/25 bg-amber-500/[0.04] p-2">
                    <div className="flex items-center gap-1 text-[0.65rem] font-medium text-amber-700 dark:text-amber-400">
                      <AlertTriangle className="size-3" />
                      {t("decision.runs.staleHint")}
                    </div>
                    {inspection.frameChanged && (
                      <p className="mt-1 text-[0.65rem] leading-relaxed text-muted-foreground">
                        {t("decision.runs.frameChanged")}
                      </p>
                    )}
                    {inspection.changedMembers.length > 0 && (
                      <ul className="mt-1 grid gap-0.5">
                        {inspection.changedMembers.slice(0, 5).map((member) => (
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
                                ? t("decision.runs.missing")
                                : t("decision.runs.changed")}
                            </span>
                            {member.kind === "changed" && onLocateObjects && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-xs"
                                title={t("discussion.reentryLocate")}
                                aria-label={t("discussion.reentryLocate")}
                                onClick={() =>
                                  onLocateObjects([member.objectId])
                                }
                              >
                                <LocateFixed />
                              </Button>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                    <p className="mt-1 text-[0.62rem] text-muted-foreground">
                      {t("decision.runs.impact", {
                        evaluations: inspection.impact.evaluations.length,
                        scenarios: inspection.impact.scenarioIds.length,
                        rules: inspection.impact.ruleIds.length,
                      })}
                    </p>
                  </div>
                )}

                {selectedAnalysis && (
                  <>
                    {selectedAnalysis.rules.length > 0 && (
                      <section className="grid gap-1">
                        <h3 className="text-[0.65rem] font-semibold">
                          {t("decision.analysis.rules")}
                        </h3>
                        <DecisionRuleList
                          analysis={selectedAnalysis}
                          titleFor={titleFor}
                          onLocateObjects={onLocateObjects}
                        />
                      </section>
                    )}
                    {selectedAnalysis.missingEvidence.length > 0 && (
                      <section className="grid gap-1">
                        <h3 className="text-[0.65rem] font-semibold">
                          {t("decision.analysis.missingEvidence")}
                        </h3>
                        <DecisionGapList
                          analysis={selectedAnalysis}
                          titleFor={titleFor}
                        />
                      </section>
                    )}
                    {(selectedAnalysis.assumptions.length > 0 ||
                      selectedAnalysis.scenarioRankings.some(
                        (ranking) => ranking.uncertainties.length > 0,
                      ) ||
                      selectedAnalysis.rules.some(
                        (rule) => rule.uncertainties.length > 0,
                      )) && (
                      <section className="grid gap-1">
                        <h3 className="text-[0.65rem] font-semibold">
                          {t("decision.analysis.assumptions")}
                        </h3>
                        <DecisionAssumptionList analysis={selectedAnalysis} />
                        <DecisionUncertaintyList analysis={selectedAnalysis} />
                      </section>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        )}

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
          >
            {t("decision.runs.close")}
          </Button>
          <Button
            type="button"
            onClick={onReanalyze}
            disabled={Boolean(decision?.archivedAt)}
          >
            <Sparkles data-icon="inline-start" />
            {t("decision.runs.reanalyze")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

