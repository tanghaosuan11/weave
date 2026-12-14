import { useEffect, useMemo, useState } from "react";
import type {
  BoardSnapshot,
  Decision,
  DecisionAnalysis,
  DecisionFrameRole,
} from "@thinking/core";
import { inspectDecisionAnalysisRun } from "@thinking/core";
import { AlertTriangle, LocateFixed, Sparkles } from "lucide-react";
import { useI18n, type MessageKey } from "../../i18n";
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

const ROLE_LABEL_KEYS: Record<DecisionFrameRole, MessageKey> = {
  question: "decision.role.question",
  option: "decision.role.option",
  criterion: "decision.role.criterion",
  scenario: "decision.role.scenario",
  evidence: "decision.role.evidence",
};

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
                </div>

                <p className="text-xs leading-relaxed">
                  {selectedRun.acceptedAnalysis.summary}
                </p>

                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                  <Metric
                    label={t("decision.runs.cells")}
                    value={`${inspection?.review.evaluationCount ?? 0}/${
                      inspection?.review.expectedEvaluationCount ?? 0
                    }`}
                  />
                  <Metric
                    label={t("decision.runs.scenarios")}
                    value={`${inspection?.review.scenarioRankingCount ?? 0}/${
                      inspection?.review.scenarioCount ?? 0
                    }`}
                  />
                  <Metric
                    label={t("decision.runs.rules")}
                    value={String(inspection?.review.ruleCount ?? 0)}
                  />
                  <Metric
                    label={t("decision.runs.unknown")}
                    value={String(
                      inspection?.review.unknownEvaluationCount ?? 0,
                    )}
                  />
                  <Metric
                    label={t("decision.runs.gaps")}
                    value={String(inspection?.review.evidenceGapCount ?? 0)}
                  />
                  <Metric
                    label={t("decision.runs.assumptions")}
                    value={String(inspection?.review.assumptionCount ?? 0)}
                  />
                  <Metric
                    label={t("decision.runs.sourced")}
                    value={`${
                      inspection?.review.sourcedEvaluationCount ?? 0
                    }/${inspection?.review.evaluationCount ?? 0}`}
                  />
                  <Metric
                    label={t("decision.runs.usedEvidence")}
                    value={String(inspection?.review.usedEvidenceCount ?? 0)}
                  />
                  <Metric
                    label={t("decision.runs.uncertainties")}
                    value={String(inspection?.review.uncertaintyCount ?? 0)}
                  />
                </div>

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
                              {t(ROLE_LABEL_KEYS[member.role])}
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

                <RunRules
                  analysis={selectedRun.acceptedAnalysis}
                  titleFor={titleFor}
                />
                <RunGaps
                  analysis={selectedRun.acceptedAnalysis}
                  titleFor={titleFor}
                  t={t}
                />
                <RunUncertainties
                  analysis={selectedRun.acceptedAnalysis}
                  t={t}
                />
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

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border border-border/60 bg-muted/20 px-2 py-1.5">
      <div className="text-[0.58rem] text-muted-foreground">{label}</div>
      <div className="text-sm font-semibold tabular-nums">{value}</div>
    </div>
  );
}

function RunRules({
  analysis,
  titleFor,
}: {
  analysis: DecisionAnalysis;
  titleFor: (objectId: string) => string;
}) {
  const { t } = useI18n();
  if (analysis.rules.length === 0) return null;
  return (
    <section className="grid gap-1">
      <h3 className="text-[0.65rem] font-semibold">
        {t("decision.analysis.rules")}
      </h3>
      <ul className="grid gap-1">
        {analysis.rules.map((rule) => (
          <li
            key={rule.id}
            className="grid gap-0.5 rounded-md border border-border/60 px-2 py-1.5 text-[0.65rem]"
          >
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-medium">{rule.id}</span>
              <span className="text-[0.6rem] text-muted-foreground">
                {t(
                  rule.then.mode === "single"
                    ? "decision.analysis.mode.single"
                    : "decision.analysis.mode.combine",
                )}
              </span>
            </div>
            <p className="text-muted-foreground">
              {t("decision.analysis.ruleWhen", {
                condition: [
                  ...rule.when.scenarioIds.map(titleFor),
                  rule.when.conditionText,
                ].join(" · "),
              })}
            </p>
            <p>
              {t("decision.analysis.ruleThen", {
                options: rule.then.optionIds.map(titleFor).join(" + "),
              })}
            </p>
            {rule.uncertainties.length > 0 && (
              <p className="text-[0.6rem] text-muted-foreground/70">
                {t("decision.analysis.uncertainties")}:{" "}
                {rule.uncertainties.join("; ")}
              </p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function RunGaps({
  analysis,
  titleFor,
  t,
}: {
  analysis: DecisionAnalysis;
  titleFor: (objectId: string) => string;
  t: ReturnType<typeof useI18n>["t"];
}) {
  if (analysis.missingEvidence.length === 0) return null;
  return (
    <section className="grid gap-1">
      <h3 className="text-[0.65rem] font-semibold">
        {t("decision.analysis.missingEvidence")}
      </h3>
      <ul className="grid gap-0.5">
        {analysis.missingEvidence.map((gap, index) => {
          const context = [
            gap.optionId ? titleFor(gap.optionId) : null,
            gap.criterionId ? titleFor(gap.criterionId) : null,
            gap.scenarioId ? titleFor(gap.scenarioId) : null,
          ]
            .filter(Boolean)
            .join(" · ");
          return (
            <li
              key={`${index}-${gap.reason}`}
              className="text-[0.65rem] leading-relaxed text-muted-foreground"
            >
              • {gap.reason}
              {context && (
                <span className="text-muted-foreground/60"> · {context}</span>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function RunUncertainties({
  analysis,
  t,
}: {
  analysis: DecisionAnalysis;
  t: ReturnType<typeof useI18n>["t"];
}) {
  const uncertainties = [
    ...new Set([
      ...analysis.scenarioRankings.flatMap((ranking) => ranking.uncertainties),
      ...analysis.rules.flatMap((rule) => rule.uncertainties),
    ]),
  ];
  if (analysis.assumptions.length === 0 && uncertainties.length === 0) {
    return null;
  }
  return (
    <section className="grid gap-1">
      <h3 className="text-[0.65rem] font-semibold">
        {t("decision.analysis.assumptions")}
      </h3>
      <ul className="grid gap-0.5">
        {analysis.assumptions.map((assumption) => (
          <li
            key={assumption}
            className="text-[0.65rem] leading-relaxed text-muted-foreground"
          >
            • {assumption}
          </li>
        ))}
        {uncertainties.map((uncertainty) => (
          <li
            key={uncertainty}
            className="text-[0.65rem] leading-relaxed text-muted-foreground"
          >
            ? {uncertainty}
          </li>
        ))}
      </ul>
    </section>
  );
}
