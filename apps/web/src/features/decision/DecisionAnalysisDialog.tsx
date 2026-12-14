import { useEffect, useMemo, useRef, useState } from "react";
import type {
  BoardSnapshot,
  Decision,
  DecisionAnalysis,
  DecisionAnalysisDraft,
  DecisionAnalysisSourceRef,
  OptionComposition,
} from "@thinking/core";
import { LoaderCircle, Scale, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { dispatch } from "../../app/commands";
import {
  describeCommandError,
  readResultString,
} from "../../app/command-result";
import { useI18n } from "../../i18n";
import { requestDecisionAnalysis } from "./decision-analysis-gateway";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

const COMPOSITION_LABEL_KEYS = {
  alternatives: "decision.composition.alternatives",
  composable: "decision.composition.composable",
  mixed: "decision.composition.mixed",
} as const;

const ASSESSMENT_LABEL_KEYS = {
  favorable: "decision.analysis.assessment.favorable",
  mixed: "decision.analysis.assessment.mixed",
  unfavorable: "decision.analysis.assessment.unfavorable",
  unknown: "decision.analysis.assessment.unknown",
} as const;

const BASIS_LABEL_KEYS = {
  direct: "decision.analysis.basis.direct",
  inference: "decision.analysis.basis.inference",
  unknown: "decision.analysis.basis.unknown",
} as const;

const ASSESSMENT_CLASSES = {
  favorable:
    "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  mixed:
    "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  unfavorable:
    "border-destructive/30 bg-destructive/10 text-destructive",
  unknown: "border-border/70 bg-muted/30 text-muted-foreground",
} as const;

interface DecisionAnalysisDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  decision: Decision | null;
  snapshot: BoardSnapshot | null | undefined;
  sourceMessageIds?: string[];
  onLocateObjects?: (objectIds: string[]) => void;
}

export function DecisionAnalysisDialog({
  open,
  onOpenChange,
  decision,
  snapshot,
  sourceMessageIds,
  onLocateObjects,
}: DecisionAnalysisDialogProps) {
  const { t } = useI18n();
  const [draft, setDraft] = useState<DecisionAnalysisDraft | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedRunId, setSavedRunId] = useState<string | null>(null);
  const [savedRevision, setSavedRevision] = useState<string | null>(null);
  const [committing, setCommitting] = useState(false);
  const [selectedRuleId, setSelectedRuleId] = useState("free");
  const [decisionText, setDecisionText] = useState("");
  const abortRef = useRef<AbortController | null>(null);
  const startedKeyRef = useRef<string | null>(null);

  const objectById = useMemo(
    () =>
      new Map(
        (snapshot?.placements ?? []).map(({ object }) => [
          object.id,
          object,
        ]),
      ),
    [snapshot],
  );
  const titleFor = (objectId: string) =>
    objectById.get(objectId)?.title ?? objectId.slice(0, 8);

  const frame = decision?.frame;
  const analysis = draft?.analysis;
  const evaluationByPair = useMemo(() => {
    const map = new Map<
      string,
      DecisionAnalysis["evaluations"][number]
    >();
    for (const evaluation of analysis?.evaluations ?? []) {
      map.set(
        `${evaluation.optionId}\u001f${evaluation.criterionId}`,
        evaluation,
      );
    }
    return map;
  }, [analysis]);

  async function runAnalysis() {
    if (!decision || loading) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setError(null);
    setDraft(null);
    setSavedRunId(null);
    setSavedRevision(null);
    setSelectedRuleId("free");
    setDecisionText("");
    try {
      const result = await requestDecisionAnalysis(
        {
          requestId: crypto.randomUUID(),
          decisionId: decision.id,
          expectedFrameRevision: decision.frame.revision,
          ...(sourceMessageIds && sourceMessageIds.length > 0
            ? { sourceUserMessageIds: sourceMessageIds }
            : {}),
        },
        controller.signal,
      );
      if (!controller.signal.aborted) setDraft(result);
    } catch (cause) {
      if (!controller.signal.aborted) {
        setError(
          cause instanceof Error
            ? cause.message
            : t("decision.analysis.failed"),
        );
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setLoading(false);
      }
    }
  }

  async function saveDecisionRun(): Promise<{
    runId: string;
    revision: string;
  } | null> {
    if (!decision || !draft) return null;
    if (savedRunId && savedRevision) {
      return { runId: savedRunId, revision: savedRevision };
    }
    if (saving) return null;
    setSaving(true);
    setError(null);
    try {
      const result = await dispatch({
        type: "save_decision_analysis_run",
        decisionId: decision.id,
        expectedRevision: decision.revision,
        expectedFrameRevision: draft.frameRevision,
        inputHash: draft.inputHash,
        inputSnapshot: draft.inputSnapshot,
        generatedAnalysis: draft.analysis,
        acceptedAnalysis: draft.analysis,
        ...(draft.model ? { model: draft.model } : {}),
      });
      if (!result.ok) {
        setError(describeCommandError(result.error));
        return null;
      }
      const runId = readResultString(result.value, "runId");
      const revision = readResultString(result.value, "revision");
      if (!runId || !revision) {
        setError(t("decision.analysis.saveFailed"));
        return null;
      }
      setSavedRunId(runId);
      setSavedRevision(revision);
      toast.success(t("decision.analysis.saved"));
      return { runId, revision };
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : t("decision.analysis.saveFailed"),
      );
      return null;
    } finally {
      setSaving(false);
    }
  }

  function defaultDecisionText(
    rule: DecisionAnalysis["rules"][number],
  ): string {
    const conditionText = rule.when.conditionText.replace(/\s*时$/, "");
    return t("decision.analysis.defaultDecision", {
      condition: [
        ...rule.when.scenarioIds.map(titleFor),
        conditionText,
      ].join(" · "),
      options: rule.then.optionIds.map(titleFor).join(" + "),
    });
  }

  function chooseRule(value: string) {
    setSelectedRuleId(value);
    if (!draft) return;
    if (value === "free") {
      setDecisionText(draft.analysis.summary);
      return;
    }
    const rule = draft.analysis.rules.find((item) => item.id === value);
    if (rule) setDecisionText(defaultDecisionText(rule));
  }

  async function commitDecision() {
    if (!decision || !draft || committing) return;
    const text = decisionText.trim();
    if (!text) {
      setError(t("decision.analysis.commitNeedsText"));
      return;
    }
    const saved = await saveDecisionRun();
    if (!saved) return;
    setCommitting(true);
    setError(null);
    try {
      const result = await dispatch({
        type: "commit_decision",
        decisionId: decision.id,
        expectedRevision: saved.revision,
        analysisRunId: saved.runId,
        ...(selectedRuleId !== "free"
          ? { ruleId: selectedRuleId }
          : {}),
        text,
      });
      if (!result.ok) {
        setError(describeCommandError(result.error));
        return;
      }
      toast.success(t("decision.analysis.committed"));
      onOpenChange(false);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : t("decision.analysis.commitFailed"),
      );
    } finally {
      setCommitting(false);
    }
  }

  useEffect(() => {
    if (!draft) return;
    const firstRule = draft.analysis.rules[0];
    if (firstRule) {
      setSelectedRuleId(firstRule.id);
      setDecisionText(defaultDecisionText(firstRule));
    } else {
      setSelectedRuleId("free");
      setDecisionText(draft.analysis.summary);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft]);

  useEffect(() => {
    if (!open || !decision) {
      startedKeyRef.current = null;
      abortRef.current?.abort();
      abortRef.current = null;
      setLoading(false);
      return;
    }
    const key = `${decision.id}:${decision.frame.revision}`;
    if (startedKeyRef.current === key) return;
    startedKeyRef.current = key;
    void runAnalysis();
    return () => {
      abortRef.current?.abort();
      abortRef.current = null;
      startedKeyRef.current = null;
      setLoading(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, decision?.id, decision?.frame.revision]);

  const sourceChips = (refs: DecisionAnalysisSourceRef[]) => {
    if (refs.length === 0) {
      return (
        <span className="text-[0.62rem] text-muted-foreground/70">
          {t("decision.analysis.noSources")}
        </span>
      );
    }
    return (
      <div className="flex flex-wrap gap-1">
        {refs.map((ref) => (
          <button
            key={`${ref.objectId}-${ref.revision}`}
            type="button"
            onClick={() => onLocateObjects?.([ref.objectId])}
            className="max-w-52 truncate rounded border border-border/70 bg-background/60 px-1.5 py-0.5 text-[0.62rem] text-muted-foreground hover:text-foreground"
            title={ref.title}
          >
            {ref.title}
          </button>
        ))}
      </div>
    );
  };

  const sourcesButton = (refs: DecisionAnalysisSourceRef[]) => {
    if (refs.length === 0) return null;
    return (
      <button
        type="button"
        onClick={() =>
          onLocateObjects?.(
            [...new Set(refs.map((ref) => ref.objectId))],
          )
        }
        className="text-[0.6rem] text-primary underline-offset-2 hover:underline"
      >
        {t("decision.analysis.sources", { count: refs.length })}
      </button>
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Scale className="size-4 text-primary" />
            {t("decision.analysis.title")}
          </DialogTitle>
          <DialogDescription>
            {t("decision.analysis.hint")}
          </DialogDescription>
        </DialogHeader>

        {frame && (
          <div className="grid gap-2 rounded-lg border border-border/70 bg-muted/20 p-2.5">
            <p className="text-xs font-medium">{decision?.title}</p>
            <div className="flex flex-wrap items-center gap-1.5 text-[0.65rem] text-muted-foreground">
              <span>
                {t("decision.analysis.frameCounts", {
                  options: frame.optionObjectIds.length,
                  criteria: frame.criterionObjectIds.length,
                  scenarios: frame.scenarioObjectIds.length,
                  evidence: frame.evidenceObjectIds.length,
                })}
              </span>
              <span className="text-border">·</span>
              <span>
                {t("decision.composition")}:{" "}
                {t(COMPOSITION_LABEL_KEYS[frame.composition])}
              </span>
            </div>
            {frame.compositionNotes && (
              <p className="text-[0.65rem] leading-relaxed text-muted-foreground">
                {frame.compositionNotes}
              </p>
            )}
          </div>
        )}

        {loading && (
          <div className="flex items-center gap-2 rounded-lg border border-border/70 bg-card/70 px-3 py-6 text-sm text-muted-foreground">
            <LoaderCircle className="size-4 animate-spin" />
            {t("decision.analysis.running")}
          </div>
        )}

        {error && (
          <div className="grid gap-2 rounded-lg border border-destructive/25 bg-destructive/5 px-3 py-3 text-xs text-destructive">
            <p>{error}</p>
            <div>
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => void runAnalysis()}
              >
                {t("decision.analysis.retry")}
              </Button>
            </div>
          </div>
        )}

        {analysis && decision && (
          <div className="grid gap-4">
            <p className="text-[0.62rem] text-muted-foreground">
              {t("decision.analysis.draftHint")}
            </p>

            <section className="grid gap-1.5">
              <h3 className="text-xs font-semibold">
                {t("decision.analysis.summary")}
              </h3>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {analysis.summary}
              </p>
            </section>

            {draft.warnings.length > 0 && (
              <section className="grid gap-1 rounded-lg border border-amber-500/30 bg-amber-500/5 p-2.5">
                <h3 className="text-xs font-semibold text-amber-700 dark:text-amber-300">
                  {t("decision.analysis.warnings")}
                </h3>
                <ul className="grid gap-0.5 text-[0.68rem] text-amber-700/90 dark:text-amber-300/90">
                  {draft.warnings.map((warning) => (
                    <li key={warning}>• {warning}</li>
                  ))}
                </ul>
              </section>
            )}

            <section className="grid gap-2">
              <h3 className="text-xs font-semibold">
                {t("decision.analysis.matrix")}
              </h3>
              <div className="overflow-x-auto rounded-lg border border-border/70">
                <table className="w-full min-w-[44rem] border-collapse text-left text-[0.68rem]">
                  <thead>
                    <tr className="bg-muted/40">
                      <th className="border-b border-border/70 px-2 py-1.5 font-medium">
                        {t("decision.role.option")}
                      </th>
                      {frame?.criterionObjectIds.map((criterionId) => (
                        <th
                          key={criterionId}
                          className="border-b border-border/70 px-2 py-1.5 font-medium"
                        >
                          {titleFor(criterionId)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {frame?.optionObjectIds.map((optionId) => (
                      <tr key={optionId} className="align-top">
                        <th className="border-b border-border/60 px-2 py-1.5 text-left font-medium">
                          {titleFor(optionId)}
                        </th>
                        {frame.criterionObjectIds.map((criterionId) => {
                          const evaluation = evaluationByPair.get(
                            `${optionId}\u001f${criterionId}`,
                          );
                          if (!evaluation) {
                            return (
                              <td
                                key={criterionId}
                                className="border-b border-border/60 px-2 py-1.5 text-muted-foreground"
                              >
                                {t("decision.analysis.assessment.unknown")}
                              </td>
                            );
                          }
                          return (
                            <td
                              key={criterionId}
                              className="border-b border-border/60 px-2 py-1.5"
                            >
                              <div className="grid gap-1">
                                <span
                                  className={cn(
                                    "w-fit rounded border px-1 py-0.5 text-[0.6rem]",
                                    ASSESSMENT_CLASSES[
                                      evaluation.assessment
                                    ],
                                  )}
                                >
                                  {t(
                                    ASSESSMENT_LABEL_KEYS[
                                      evaluation.assessment
                                    ],
                                  )}
                                </span>
                                <span className="text-[0.58rem] text-muted-foreground/80">
                                  {t(BASIS_LABEL_KEYS[evaluation.basis])}
                                </span>
                                <p
                                  className="line-clamp-3 text-[0.62rem] leading-relaxed text-muted-foreground"
                                  title={evaluation.rationale}
                                >
                                  {evaluation.rationale}
                                </p>
                                {sourcesButton(evaluation.sourceRefs)}
                              </div>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            {analysis.scenarioRankings.length > 0 && (
              <section className="grid gap-2">
                <h3 className="text-xs font-semibold">
                  {t("decision.analysis.scenarios")}
                </h3>
                <div className="grid gap-2">
                  {analysis.scenarioRankings.map((ranking) => (
                    <div
                      key={ranking.scenarioId}
                      className="grid gap-1 rounded-lg border border-border/70 p-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1">
                        <span className="text-xs font-medium">
                          {titleFor(ranking.scenarioId)}
                        </span>
                        <span className="text-[0.62rem] text-muted-foreground">
                          {ranking.applicable
                            ? `${t("decision.analysis.order")}: ${ranking.orderedOptionIds
                                .map(titleFor)
                                .join(" > ")}`
                            : t("decision.analysis.notApplicable", {
                                reason:
                                  ranking.notApplicableReason ?? "",
                              })}
                        </span>
                      </div>
                      <p className="text-[0.68rem] leading-relaxed text-muted-foreground">
                        {ranking.rationale}
                      </p>
                      {ranking.uncertainties.length > 0 && (
                        <p className="text-[0.62rem] text-muted-foreground/80">
                          {t("decision.analysis.uncertainties")}:{" "}
                          {ranking.uncertainties.join("; ")}
                        </p>
                      )}
                      {sourceChips(ranking.sourceRefs)}
                    </div>
                  ))}
                </div>
              </section>
            )}

            {analysis.rules.length > 0 && (
              <section className="grid gap-2">
                <h3 className="text-xs font-semibold">
                  {t("decision.analysis.rules")}
                </h3>
                <div className="grid gap-2">
                  {analysis.rules.map((rule) => (
                    <div
                      key={rule.id}
                      className="grid gap-1 rounded-lg border border-border/70 p-2.5"
                    >
                      <div className="flex items-center gap-2">
                        <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[0.62rem] font-medium text-primary">
                          {rule.id}
                        </span>
                        <span className="text-[0.62rem] text-muted-foreground">
                          {t(
                            rule.then.mode === "combine"
                              ? "decision.analysis.mode.combine"
                              : "decision.analysis.mode.single",
                          )}
                        </span>
                      </div>
                      <p className="text-[0.68rem] leading-relaxed">
                        {t("decision.analysis.ruleWhen", {
                          condition: [
                            ...rule.when.scenarioIds.map(titleFor),
                            rule.when.conditionText,
                          ].join(" · "),
                        })}
                      </p>
                      <p className="text-[0.68rem] leading-relaxed">
                        {t("decision.analysis.ruleThen", {
                          options: rule.then.optionIds
                            .map(titleFor)
                            .join(" + "),
                        })}
                      </p>
                      {rule.uncertainties.length > 0 && (
                        <p className="text-[0.62rem] text-muted-foreground/80">
                          {t("decision.analysis.uncertainties")}:{" "}
                          {rule.uncertainties.join("; ")}
                        </p>
                      )}
                      {sourceChips(rule.sourceRefs)}
                    </div>
                  ))}
                </div>
              </section>
            )}

            {analysis.missingEvidence.length > 0 && (
              <section className="grid gap-1.5">
                <h3 className="text-xs font-semibold">
                  {t("decision.analysis.missingEvidence")}
                </h3>
                <ul className="grid gap-1 text-[0.68rem] text-muted-foreground">
                  {analysis.missingEvidence.map((gap, index) => (
                    <li key={`${index}-${gap.reason}`}>
                      • {gap.reason}
                      {gap.optionId
                        ? ` · ${titleFor(gap.optionId)}`
                        : ""}
                      {gap.criterionId
                        ? ` · ${titleFor(gap.criterionId)}`
                        : ""}
                      {gap.scenarioId
                        ? ` · ${titleFor(gap.scenarioId)}`
                        : ""}
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {analysis.assumptions.length > 0 && (
              <section className="grid gap-1.5">
                <h3 className="text-xs font-semibold">
                  {t("decision.analysis.assumptions")}
                </h3>
                <ul className="grid gap-1 text-[0.68rem] text-muted-foreground">
                  {analysis.assumptions.map((assumption) => (
                    <li key={assumption}>• {assumption}</li>
                  ))}
                </ul>
              </section>
            )}

            <section className="grid gap-2 rounded-lg border border-primary/20 bg-primary/[0.03] p-3">
              <div className="flex flex-wrap items-center justify-between gap-1">
                <h3 className="text-xs font-semibold">
                  {t("decision.analysis.commit")}
                </h3>
                {savedRunId && (
                  <span className="text-[0.62rem] text-muted-foreground">
                    {t("decision.analysis.savedRun")}
                  </span>
                )}
              </div>
              <p className="text-[0.65rem] leading-relaxed text-muted-foreground">
                {t("decision.analysis.commitHint")}
              </p>
              <div className="grid gap-2 sm:grid-cols-[minmax(0,12rem)_1fr]">
                <div className="grid gap-1.5">
                  <span className="text-[0.62rem] font-medium">
                    {t("decision.analysis.rule")}
                  </span>
                  <Select
                    value={selectedRuleId}
                    onValueChange={chooseRule}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {analysis.rules.map((rule) => (
                        <SelectItem key={rule.id} value={rule.id}>
                          {rule.id}
                        </SelectItem>
                      ))}
                      <SelectItem value="free">
                        {t("decision.analysis.freeText")}
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid gap-1.5">
                  <span className="text-[0.62rem] font-medium">
                    {t("decision.analysis.decisionText")}
                  </span>
                  <Textarea
                    value={decisionText}
                    rows={4}
                    maxLength={4000}
                    onChange={(event) =>
                      setDecisionText(event.target.value)
                    }
                    className="min-h-24 resize-y text-xs"
                  />
                </div>
              </div>
            </section>
          </div>
        )}

        <DialogFooter className="flex flex-wrap justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
          >
            {t("decision.analysis.close")}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={loading || !decision}
            onClick={() => void runAnalysis()}
          >
            <Sparkles data-icon="inline-start" />
            {t("decision.analysis.reanalyze")}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={saving || !draft || Boolean(savedRunId)}
            onClick={() => void saveDecisionRun()}
          >
            {saving
              ? t("decision.analysis.saving")
              : savedRunId
                ? t("decision.analysis.saved")
                : t("decision.analysis.save")}
          </Button>
          <Button
            type="button"
            disabled={committing || saving || !draft}
            onClick={() => void commitDecision()}
          >
            {committing
              ? t("decision.analysis.committing")
              : t("decision.analysis.confirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
