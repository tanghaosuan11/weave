import { useEffect, useMemo, useState, type ReactNode } from "react";
import type {
  BoardSnapshot,
  Decision,
  DecisionAnalysisRun,
  DiscussionOutcome,
} from "@thinking/core";
import { inspectDecisionAnalysisRun } from "@thinking/core";
import {
  AlertTriangle,
  History,
  LoaderCircle,
  Pencil,
  Scale,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import { dispatch } from "../../app/commands";
import { describeCommandError } from "../../app/command-result";
import { useI18n } from "../../i18n";
import {
  DecisionAnalysisMatrix,
  DecisionAssumptionList,
  DecisionGapList,
  DecisionRuleList,
  DecisionRunMetrics,
  DecisionScenarioList,
  DecisionUncertaintyList,
} from "./DecisionAnalysisSections";
import { formatRuleDecision } from "./decision-text";
import { DECISION_ROLE_LABEL_KEYS } from "./role-labels";
import { SourceMessagesButton } from "../provenance/SourceMessagesButton";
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

interface DecisionLensDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  decision: Decision | null;
  snapshot: BoardSnapshot | null | undefined;
  outcomes: DiscussionOutcome[];
  onEditFrame: () => void;
  onAnalyze: () => void;
  onOpenRuns: () => void;
  onLocateObjects?: (objectIds: string[]) => void;
}

export function DecisionLensDialog({
  open,
  onOpenChange,
  decision,
  snapshot,
  outcomes,
  onEditFrame,
  onAnalyze,
  onOpenRuns,
  onLocateObjects,
}: DecisionLensDialogProps) {
  const { t } = useI18n();
  const runs = useMemo(
    () => decision?.analysisRuns ?? [],
    [decision?.analysisRuns],
  );
  const latestRunId = runs[runs.length - 1]?.id ?? null;
  const [selectedRunId, setSelectedRunId] = useState<string | null>(
    latestRunId,
  );
  const [selectedRuleId, setSelectedRuleId] = useState("free");
  const [decisionText, setDecisionText] = useState("");
  const [committing, setCommitting] = useState(false);
  const [commitError, setCommitError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setSelectedRunId(latestRunId);
    setCommitError(null);
  }, [open, decision?.id, latestRunId]);

  const selectedRun =
    runs.find((run) => run.id === selectedRunId) ??
    runs[runs.length - 1] ??
    null;
  const current = decision?.currentDecision;
  const currentOutcome = current
    ? outcomes.find((outcome) => outcome.id === current.outcomeId)
    : undefined;
  const currentRun = current
    ? (runs.find((run) => run.id === current.analysisRunId) ?? null)
    : null;
  const currentRunIndex = current
    ? runs.findIndex((run) => run.id === current.analysisRunId)
    : -1;

  const titles = useMemo(() => {
    const map = new Map<string, string>();
    for (const { object } of snapshot?.placements ?? []) {
      map.set(object.id, object.title);
    }
    for (const run of runs) {
      for (const member of run.inputSnapshot.members) {
        if (!map.has(member.objectId)) {
          map.set(member.objectId, member.title);
        }
      }
    }
    return map;
  }, [snapshot, runs]);
  const titleFor = (objectId: string) =>
    titles.get(objectId) ?? objectId.slice(0, 8);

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

  function inspectRun(run: DecisionAnalysisRun) {
    if (!decision) return null;
    const objects = snapshot
      ? objectMap
      : new Map(
          run.inputSnapshot.members.map((member) => [
            member.objectId,
            {
              objectId: member.objectId,
              revision: member.revision,
              title: member.title,
            },
          ]),
        );
    return inspectDecisionAnalysisRun(decision, run, objects);
  }

  const selectedInspection = selectedRun ? inspectRun(selectedRun) : null;
  const currentInspection = currentRun ? inspectRun(currentRun) : null;
  const staleRunIds = new Set(
    runs.filter((run) => inspectRun(run)?.stale).map((run) => run.id),
  );

  useEffect(() => {
    if (!open) return;
    if (!selectedRun) {
      setSelectedRuleId("free");
      setDecisionText("");
      return;
    }
    const isCurrent = current?.analysisRunId === selectedRun.id;
    const currentText = isCurrent ? currentOutcome?.text : undefined;
    setCommitError(null);
    if (currentText) {
      setSelectedRuleId(current?.ruleId ?? "free");
      setDecisionText(currentText);
      return;
    }
    const firstRule = selectedRun.acceptedAnalysis.rules[0];
    if (firstRule) {
      setSelectedRuleId(firstRule.id);
      setDecisionText(formatRuleDecision(t, firstRule, titleFor));
    } else {
      setSelectedRuleId("free");
      setDecisionText(selectedRun.acceptedAnalysis.summary);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, selectedRun?.id, currentOutcome?.text]);

  function chooseRule(value: string) {
    setSelectedRuleId(value);
    if (!selectedRun) return;
    if (value === "free") {
      setDecisionText(selectedRun.acceptedAnalysis.summary);
      return;
    }
    const rule = selectedRun.acceptedAnalysis.rules.find(
      (item) => item.id === value,
    );
    if (rule) setDecisionText(formatRuleDecision(t, rule, titleFor));
  }

  async function commitDecision() {
    if (
      !decision ||
      !selectedRun ||
      !selectedInspection ||
      selectedInspection.stale ||
      committing
    ) {
      return;
    }
    const text = decisionText.trim();
    if (!text) return;
    setCommitting(true);
    setCommitError(null);
    try {
      const result = await dispatch({
        type: "commit_decision",
        decisionId: decision.id,
        expectedRevision: decision.revision,
        analysisRunId: selectedRun.id,
        ...(selectedRuleId !== "free" ? { ruleId: selectedRuleId } : {}),
        text,
      });
      if (!result.ok) {
        setCommitError(describeCommandError(result.error));
        return;
      }
      toast.success(t("decision.analysis.committed"));
      onOpenChange(false);
    } catch (cause) {
      setCommitError(
        cause instanceof Error
          ? cause.message
          : t("decision.lens.commitFailed"),
      );
    } finally {
      setCommitting(false);
    }
  }

  const analysis = selectedRun?.acceptedAnalysis;
  const runOptions = runs
    .map((run, index) => ({ run, index: index + 1 }))
    .reverse();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-6xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Scale className="size-4 text-primary" />
            {t("decision.lens.title")}
          </DialogTitle>
          <DialogDescription>{t("decision.lens.hint")}</DialogDescription>
        </DialogHeader>

        {!decision ? (
          <p className="rounded-xl border border-dashed border-border px-3 py-8 text-center text-sm text-muted-foreground">
            {t("decision.lens.noDecisionFrame")}
          </p>
        ) : (
          <div className="grid gap-4">
            <section className="grid gap-2 rounded-lg border border-border/70 bg-muted/20 p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="grid min-w-0 gap-0.5">
                  <span className="flex items-center gap-1.5 text-[0.62rem] text-muted-foreground">
                    <Scale className="size-3" />
                    {t("decision.lens.frame")}
                  </span>
                  <h2 className="truncate text-sm font-semibold">
                    {decision.title}
                  </h2>
                  {titleFor(decision.frame.questionObjectId) !==
                    decision.title && (
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      {titleFor(decision.frame.questionObjectId)}
                    </p>
                  )}
                </div>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  disabled={Boolean(decision.archivedAt)}
                  onClick={onEditFrame}
                >
                  <Pencil data-icon="inline-start" />
                  {t("decision.lens.editFrame")}
                </Button>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-[0.62rem] text-muted-foreground">
                <span>
                  {t("decision.analysis.frameCounts", {
                    options: decision.frame.optionObjectIds.length,
                    criteria: decision.frame.criterionObjectIds.length,
                    scenarios: decision.frame.scenarioObjectIds.length,
                    evidence: decision.frame.evidenceObjectIds.length,
                  })}
                </span>
                <span className="text-border">·</span>
                <span>
                  {t("decision.composition")}:{" "}
                  {t(COMPOSITION_LABEL_KEYS[decision.frame.composition])}
                </span>
              </div>
              {decision.frame.compositionNotes && (
                <p className="text-[0.65rem] leading-relaxed text-muted-foreground">
                  {decision.frame.compositionNotes}
                </p>
              )}
              <div className="grid gap-2 sm:grid-cols-2">
                <FrameRoleList
                  label={t("decision.role.option")}
                  ids={decision.frame.optionObjectIds}
                  titleFor={titleFor}
                  onLocateObjects={onLocateObjects}
                />
                <FrameRoleList
                  label={t("decision.role.criterion")}
                  ids={decision.frame.criterionObjectIds}
                  titleFor={titleFor}
                  onLocateObjects={onLocateObjects}
                />
                <FrameRoleList
                  label={t("decision.role.scenario")}
                  ids={decision.frame.scenarioObjectIds}
                  titleFor={titleFor}
                  onLocateObjects={onLocateObjects}
                />
                <FrameRoleList
                  label={t("decision.role.evidence")}
                  ids={decision.frame.evidenceObjectIds}
                  titleFor={titleFor}
                  onLocateObjects={onLocateObjects}
                />
              </div>
            </section>

            <section
              className={cn(
                "grid gap-1.5 rounded-lg border p-3",
                currentOutcome
                  ? "border-primary/20 bg-primary/[0.03]"
                  : "border-dashed border-border/70",
              )}
            >
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <h3 className="text-xs font-semibold">
                  {t("decision.lens.current")}
                </h3>
                <div className="flex flex-wrap items-center gap-1.5 text-[0.62rem] text-muted-foreground">
                  {currentRunIndex >= 0 && (
                    <span>
                      {t("decision.lens.fromRun", {
                        index: currentRunIndex + 1,
                      })}
                    </span>
                  )}
                  {currentInspection?.stale && (
                    <span className="text-amber-700 dark:text-amber-400">
                      {t("decision.lens.staleCurrent")}
                    </span>
                  )}
                </div>
              </div>
              {currentOutcome ? (
                <p className="whitespace-pre-wrap text-xs leading-relaxed">
                  {currentOutcome.text}
                </p>
              ) : (
                <p className="text-[0.68rem] text-muted-foreground">
                  {t("decision.reentry.noDecision")}
                </p>
              )}
            </section>

            {!selectedRun || !analysis ? (
              <section className="grid place-items-center gap-2 rounded-lg border border-dashed border-border/70 px-3 py-8 text-center">
                <p className="max-w-md text-sm leading-relaxed text-muted-foreground">
                  {t("decision.lens.noRun")}
                </p>
                <Button
                  type="button"
                  size="sm"
                  disabled={Boolean(decision.archivedAt)}
                  onClick={onAnalyze}
                >
                  <Sparkles data-icon="inline-start" />
                  {t("decision.lens.generate")}
                </Button>
              </section>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-xs font-semibold">
                      {t("decision.lens.analysis")}
                    </h3>
                    <Select
                      value={selectedRun.id}
                      onValueChange={(value) => setSelectedRunId(value)}
                    >
                      <SelectTrigger
                        size="sm"
                        className="h-7 w-44 text-xs"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {runOptions.map(({ run, index }) => (
                          <SelectItem key={run.id} value={run.id}>
                            {t("decision.runs.run", { index })}
                            {staleRunIds.has(run.id)
                              ? ` · ${t("decision.runs.stale")}`
                              : ""}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Badge
                      variant="outline"
                      className={cn(
                        "rounded-full",
                        selectedInspection?.stale
                          ? "border-amber-500/40 text-amber-700 dark:text-amber-400"
                          : "border-emerald-500/40 text-emerald-700 dark:text-emerald-400",
                      )}
                    >
                      {selectedInspection?.stale
                        ? t("decision.runs.stale")
                        : t("decision.runs.fresh")}
                    </Badge>
                    {decision &&
                      selectedRun.sourceUserMessageIds.length > 0 && (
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
                  <div className="flex flex-wrap gap-1">
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      onClick={onOpenRuns}
                    >
                      <History data-icon="inline-start" />
                      {t("decision.lens.viewRuns")}
                    </Button>
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      disabled={Boolean(decision.archivedAt)}
                      onClick={onAnalyze}
                    >
                      <Sparkles data-icon="inline-start" />
                      {t("decision.lens.reanalyze")}
                    </Button>
                  </div>
                </div>

                {selectedInspection?.stale && (
                  <section className="grid gap-1 rounded-lg border border-amber-500/25 bg-amber-500/[0.04] p-2.5">
                    <div className="flex items-center gap-1.5 text-[0.68rem] font-medium text-amber-700 dark:text-amber-400">
                      <AlertTriangle className="size-3.5" />
                      {t("decision.lens.staleTitle")}
                    </div>
                    <p className="text-[0.65rem] text-muted-foreground">
                      {t("decision.runs.impact", {
                        evaluations:
                          selectedInspection.impact.evaluations.length,
                        scenarios:
                          selectedInspection.impact.scenarioIds.length,
                        rules: selectedInspection.impact.ruleIds.length,
                      })}
                    </p>
                    <ul className="grid gap-0.5">
                      {selectedInspection.changedMembers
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
                                ? t("decision.runs.missing")
                                : t("decision.runs.changed")}
                            </span>
                          </li>
                        ))}
                    </ul>
                    <p className="text-[0.62rem] text-amber-700/90 dark:text-amber-300/90">
                      {t("decision.lens.staleCommit")}
                    </p>
                  </section>
                )}

                <section className="grid gap-1.5">
                  <h3 className="text-xs font-semibold">
                    {t("decision.analysis.summary")}
                  </h3>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    {analysis.summary}
                  </p>
                </section>

                {selectedInspection && (
                  <DecisionRunMetrics review={selectedInspection.review} />
                )}

                <LensSection title={t("decision.analysis.matrix")}>
                  <DecisionAnalysisMatrix
                    frame={decision.frame}
                    analysis={analysis}
                    titleFor={titleFor}
                    onLocateObjects={onLocateObjects}
                  />
                </LensSection>

                {analysis.scenarioRankings.length > 0 && (
                  <LensSection title={t("decision.analysis.scenarios")}>
                    <DecisionScenarioList
                      analysis={analysis}
                      titleFor={titleFor}
                      onLocateObjects={onLocateObjects}
                    />
                  </LensSection>
                )}

                {analysis.rules.length > 0 && (
                  <LensSection title={t("decision.analysis.rules")}>
                    <DecisionRuleList
                      analysis={analysis}
                      titleFor={titleFor}
                      onLocateObjects={onLocateObjects}
                    />
                  </LensSection>
                )}

                <div className="grid gap-3 sm:grid-cols-2">
                  {analysis.missingEvidence.length > 0 && (
                    <LensSection title={t("decision.analysis.missingEvidence")}>
                      <DecisionGapList
                        analysis={analysis}
                        titleFor={titleFor}
                      />
                    </LensSection>
                  )}
                  <LensSection title={t("decision.analysis.assumptions")}>
                    <DecisionAssumptionList analysis={analysis} />
                    <DecisionUncertaintyList analysis={analysis} />
                  </LensSection>
                </div>

                <section
                  className={cn(
                    "grid gap-2 rounded-lg border p-3",
                    selectedInspection?.stale
                      ? "border-border/70 bg-muted/20"
                      : "border-primary/20 bg-primary/[0.03]",
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <h3 className="text-xs font-semibold">
                      {t("decision.lens.commit")}
                    </h3>
                    {current?.analysisRunId === selectedRun.id && (
                      <span className="text-[0.62rem] text-muted-foreground">
                        {t("decision.lens.currentRun")}
                      </span>
                    )}
                  </div>
                  <p className="text-[0.65rem] leading-relaxed text-muted-foreground">
                    {selectedInspection?.stale
                      ? t("decision.lens.staleCommit")
                      : t("decision.lens.commitHint")}
                  </p>
                  <div className="grid gap-2 sm:grid-cols-[minmax(0,12rem)_1fr]">
                    <div className="grid gap-1.5">
                      <span className="text-[0.62rem] font-medium">
                        {t("decision.analysis.rule")}
                      </span>
                      <Select
                        value={selectedRuleId}
                        onValueChange={chooseRule}
                        disabled={
                          Boolean(selectedInspection?.stale) || committing
                        }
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
                        rows={3}
                        maxLength={4000}
                        onChange={(event) =>
                          setDecisionText(event.target.value)
                        }
                        disabled={
                          Boolean(selectedInspection?.stale) || committing
                        }
                        className="min-h-20 resize-y text-xs"
                      />
                    </div>
                  </div>
                  {commitError && (
                    <p className="rounded-md border border-destructive/25 bg-destructive/5 px-2.5 py-2 text-xs text-destructive">
                      {commitError}
                    </p>
                  )}
                  <div className="flex justify-end">
                    <Button
                      type="button"
                      disabled={
                        committing ||
                        Boolean(selectedInspection?.stale) ||
                        Boolean(decision.archivedAt) ||
                        !decisionText.trim()
                      }
                      onClick={() => void commitDecision()}
                    >
                      {committing && (
                        <LoaderCircle className="size-4 animate-spin" />
                      )}
                      {committing
                        ? t("decision.lens.committing")
                        : t("decision.lens.confirm")}
                    </Button>
                  </div>
                </section>
              </>
            )}
          </div>
        )}

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
          >
            {t("decision.lens.close")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function FrameRoleList({
  label,
  ids,
  titleFor,
  onLocateObjects,
}: {
  label: string;
  ids: string[];
  titleFor: (objectId: string) => string;
  onLocateObjects?: (objectIds: string[]) => void;
}) {
  if (ids.length === 0) return null;
  return (
    <div className="grid gap-1">
      <span className="text-[0.6rem] font-medium text-muted-foreground">
        {label} · {ids.length}
      </span>
      <div className="flex flex-wrap gap-1">
        {ids.map((id) => (
          <button
            key={id}
            type="button"
            onClick={() => onLocateObjects?.([id])}
            title={titleFor(id)}
            className="max-w-56 truncate rounded border border-border/70 bg-background/60 px-1.5 py-0.5 text-[0.62rem] text-muted-foreground hover:text-foreground"
          >
            {titleFor(id)}
          </button>
        ))}
      </div>
    </div>
  );
}

function LensSection({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="grid gap-1.5">
      <h3 className="text-xs font-semibold">{title}</h3>
      {children}
    </section>
  );
}
