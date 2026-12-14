import { useEffect, useMemo, useRef, useState } from "react";
import type {
  BoardSnapshot,
  Decision,
  DecisionAnalysis,
  DecisionAnalysisDraft,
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
import {
  editedEvaluationKeys,
  evaluationKey,
  replaceEvaluation,
  resetEvaluation,
  type DecisionAnalysisEvaluation,
} from "./decision-analysis-edit";
import { DecisionEvaluationEditorDialog } from "./DecisionEvaluationEditorDialog";
import { formatRuleDecision } from "./decision-text";
import {
  DecisionAnalysisMatrix,
  DecisionAssumptionList,
  DecisionGapList,
  DecisionRuleList,
  DecisionScenarioList,
} from "./DecisionAnalysisSections";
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

const COMPOSITION_LABEL_KEYS = {
  alternatives: "decision.composition.alternatives",
  composable: "decision.composition.composable",
  mixed: "decision.composition.mixed",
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
  const [acceptedAnalysis, setAcceptedAnalysis] =
    useState<DecisionAnalysis | null>(null);
  const [editingKey, setEditingKey] = useState<string | null>(null);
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
  const generatedAnalysis = draft?.analysis ?? null;
  const analysis = acceptedAnalysis ?? generatedAnalysis;
  const editedKeys = useMemo(
    () =>
      generatedAnalysis && acceptedAnalysis
        ? editedEvaluationKeys(generatedAnalysis, acceptedAnalysis)
        : new Set<string>(),
    [generatedAnalysis, acceptedAnalysis],
  );
  const evidence =
    draft?.inputSnapshot.members.filter(
      (member) => member.role === "evidence",
    ) ?? [];
  const editingEvaluation =
    editingKey && analysis
      ? (analysis.evaluations.find(
          (evaluation) => evaluationKey(evaluation) === editingKey,
        ) ?? null)
      : null;
  const editingGenerated =
    editingKey && generatedAnalysis
      ? (generatedAnalysis.evaluations.find(
          (evaluation) => evaluationKey(evaluation) === editingKey,
        ) ?? null)
      : null;
  const editingTitle = editingEvaluation
    ? `${titleFor(editingEvaluation.optionId)} × ${titleFor(
        editingEvaluation.criterionId,
      )}`
    : "";

  async function runAnalysis() {
    if (!decision || loading) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setError(null);
    setDraft(null);
    setAcceptedAnalysis(null);
    setEditingKey(null);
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
      if (!controller.signal.aborted) {
        setDraft(result);
        setAcceptedAnalysis(result.analysis);
      }
    } catch (cause) {
      if (!controller.signal.aborted) {
        const code =
          cause instanceof Error
            ? (cause as Error & { code?: string }).code
            : undefined;
        setError(
          code === "TIMEOUT"
            ? t("decision.analysis.timeout")
            : cause instanceof Error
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
      const accepted = acceptedAnalysis ?? draft.analysis;
      const result = await dispatch({
        type: "save_decision_analysis_run",
        decisionId: decision.id,
        expectedRevision: decision.revision,
        expectedFrameRevision: draft.frameRevision,
        inputHash: draft.inputHash,
        inputSnapshot: draft.inputSnapshot,
        generatedAnalysis: draft.analysis,
        acceptedAnalysis: accepted,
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

  function chooseRule(value: string) {
    setSelectedRuleId(value);
    if (!draft) return;
    if (value === "free") {
      setDecisionText(draft.analysis.summary);
      return;
    }
    const rule = draft.analysis.rules.find((item) => item.id === value);
    if (rule) setDecisionText(formatRuleDecision(t, rule, titleFor));
  }

  function saveEvaluation(updated: DecisionAnalysisEvaluation) {
    const base = acceptedAnalysis ?? generatedAnalysis;
    if (!base) return;
    setAcceptedAnalysis(replaceEvaluation(base, updated));
  }

  function resetEditingEvaluation() {
    if (!acceptedAnalysis || !generatedAnalysis || !editingKey) return;
    setAcceptedAnalysis(
      resetEvaluation(acceptedAnalysis, generatedAnalysis, editingKey),
    );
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
      setDecisionText(formatRuleDecision(t, firstRule, titleFor));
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
      setEditingKey(null);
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

  return (
    <>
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

        {draft && analysis && decision && frame && (
          <div className="grid gap-4">
            <p className="text-[0.62rem] text-muted-foreground">
              {savedRunId
                ? t("decision.analysis.savedRun")
                : t("decision.analysis.draftHint")}
            </p>
            {!savedRunId && (
              <p className="text-[0.62rem] text-muted-foreground/80">
                {t("decision.analysis.editableHint")}
              </p>
            )}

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
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-xs font-semibold">
                  {t("decision.analysis.matrix")}
                </h3>
                {editedKeys.size > 0 && (
                  <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[0.58rem] text-primary">
                    {t("decision.edit.editedCount", {
                      count: editedKeys.size,
                    })}
                  </span>
                )}
              </div>
              <DecisionAnalysisMatrix
                frame={frame}
                analysis={analysis}
                titleFor={titleFor}
                onLocateObjects={onLocateObjects}
                onEditEvaluation={(evaluation) =>
                  setEditingKey(evaluationKey(evaluation))
                }
                isEvaluationEdited={(evaluation) =>
                  editedKeys.has(evaluationKey(evaluation))
                }
                editDisabled={Boolean(savedRunId)}
              />
            </section>

            {analysis.scenarioRankings.length > 0 && (
              <section className="grid gap-2">
                <h3 className="text-xs font-semibold">
                  {t("decision.analysis.scenarios")}
                </h3>
                <DecisionScenarioList
                  analysis={analysis}
                  titleFor={titleFor}
                  onLocateObjects={onLocateObjects}
                />
              </section>
            )}

            {analysis.rules.length > 0 && (
              <section className="grid gap-2">
                <h3 className="text-xs font-semibold">
                  {t("decision.analysis.rules")}
                </h3>
                <DecisionRuleList
                  analysis={analysis}
                  titleFor={titleFor}
                  onLocateObjects={onLocateObjects}
                />
              </section>
            )}

            {analysis.missingEvidence.length > 0 && (
              <section className="grid gap-1.5">
                <h3 className="text-xs font-semibold">
                  {t("decision.analysis.missingEvidence")}
                </h3>
                <DecisionGapList analysis={analysis} titleFor={titleFor} />
              </section>
            )}

            {analysis.assumptions.length > 0 && (
              <section className="grid gap-1.5">
                <h3 className="text-xs font-semibold">
                  {t("decision.analysis.assumptions")}
                </h3>
                <DecisionAssumptionList analysis={analysis} />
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
      <DecisionEvaluationEditorDialog
        open={Boolean(editingKey && editingEvaluation)}
        onOpenChange={(next) => {
          if (!next) setEditingKey(null);
        }}
        cellTitle={editingTitle}
        evaluation={editingEvaluation}
        generated={editingGenerated}
        evidence={evidence}
        onSave={saveEvaluation}
        onReset={resetEditingEvaluation}
      />
    </>
  );
}
