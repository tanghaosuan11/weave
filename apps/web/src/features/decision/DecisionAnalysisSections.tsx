import type {
  DecisionAnalysis,
  DecisionAnalysisReview,
  DecisionAnalysisSourceRef,
  DecisionFrame,
} from "@thinking/core";
import { Pencil } from "lucide-react";
import { useI18n } from "../../i18n";
import { MatrixTable, type MatrixRow } from "../comparison/MatrixTable";
import { cn } from "@/lib/utils";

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

interface SectionProps {
  analysis: DecisionAnalysis;
  titleFor: (objectId: string) => string;
  onLocateObjects?: (objectIds: string[]) => void;
}

function SourceChips({
  refs,
  onLocateObjects,
}: {
  refs: DecisionAnalysisSourceRef[];
  onLocateObjects?: (objectIds: string[]) => void;
}) {
  const { t } = useI18n();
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
}

export function DecisionRunMetrics({
  review,
}: {
  review: DecisionAnalysisReview;
}) {
  const { t } = useI18n();
  return (
    <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
      <Metric
        label={t("decision.runs.cells")}
        value={`${review.evaluationCount}/${review.expectedEvaluationCount}`}
      />
      <Metric
        label={t("decision.runs.scenarios")}
        value={`${review.scenarioRankingCount}/${review.scenarioCount}`}
      />
      <Metric label={t("decision.runs.rules")} value={String(review.ruleCount)} />
      <Metric
        label={t("decision.runs.unknown")}
        value={String(review.unknownEvaluationCount)}
      />
      <Metric
        label={t("decision.runs.gaps")}
        value={String(review.evidenceGapCount)}
      />
      <Metric
        label={t("decision.runs.assumptions")}
        value={String(review.assumptionCount)}
      />
      <Metric
        label={t("decision.runs.sourced")}
        value={`${review.sourcedEvaluationCount}/${review.evaluationCount}`}
      />
      <Metric
        label={t("decision.runs.usedEvidence")}
        value={String(review.usedEvidenceCount)}
      />
      <Metric
        label={t("decision.runs.uncertainties")}
        value={String(review.uncertaintyCount)}
      />
    </div>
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

export function DecisionAnalysisMatrix({
  frame,
  analysis,
  titleFor,
  onLocateObjects,
  onEditEvaluation,
  isEvaluationEdited,
  editDisabled,
}: {
  frame: DecisionFrame;
  analysis: DecisionAnalysis;
  titleFor: (objectId: string) => string;
  onLocateObjects?: (objectIds: string[]) => void;
  onEditEvaluation?: (
    evaluation: DecisionAnalysis["evaluations"][number],
  ) => void;
  isEvaluationEdited?: (
    evaluation: DecisionAnalysis["evaluations"][number],
  ) => boolean;
  editDisabled?: boolean;
}) {
  const { t } = useI18n();
  const evaluationByPair = new Map(
    analysis.evaluations.map((evaluation) => [
      `${evaluation.optionId}\u001f${evaluation.criterionId}`,
      evaluation,
    ]),
  );
  const rows: MatrixRow[] = frame.optionObjectIds.map((optionId) => ({
    key: optionId,
    header: titleFor(optionId),
    cells: Object.fromEntries(
      frame.criterionObjectIds.map((criterionId) => {
        const evaluation = evaluationByPair.get(
          `${optionId}\u001f${criterionId}`,
        );
        return [
          criterionId,
          evaluation ? (
            <div key={criterionId} className="grid gap-1">
              <div className="flex flex-wrap items-center gap-1">
                <span
                  className={cn(
                    "w-fit rounded border px-1 py-0.5 text-[0.6rem]",
                    ASSESSMENT_CLASSES[evaluation.assessment],
                  )}
                >
                  {t(ASSESSMENT_LABEL_KEYS[evaluation.assessment])}
                </span>
                {isEvaluationEdited?.(evaluation) && (
                  <span className="rounded bg-primary/10 px-1 py-0.5 text-[0.55rem] text-primary">
                    {t("decision.edit.edited")}
                  </span>
                )}
                {onEditEvaluation && (
                  <button
                    type="button"
                    disabled={editDisabled}
                    onClick={() => onEditEvaluation(evaluation)}
                    className="ml-auto inline-flex items-center gap-0.5 text-[0.58rem] text-primary underline-offset-2 hover:underline disabled:cursor-not-allowed disabled:text-muted-foreground/50"
                  >
                    <Pencil className="size-2.5" />
                    {t("decision.edit.open")}
                  </button>
                )}
              </div>
              <span className="text-[0.58rem] text-muted-foreground/80">
                {t(BASIS_LABEL_KEYS[evaluation.basis])}
              </span>
              <p
                className="line-clamp-3 text-[0.62rem] leading-relaxed text-muted-foreground"
                title={evaluation.rationale}
              >
                {evaluation.rationale}
              </p>
              {evaluation.sourceRefs.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    onLocateObjects?.([
                      ...new Set(
                        evaluation.sourceRefs.map((ref) => ref.objectId),
                      ),
                    ])
                  }
                  className="w-fit text-[0.6rem] text-primary underline-offset-2 hover:underline"
                >
                  {t("decision.analysis.sources", {
                    count: evaluation.sourceRefs.length,
                  })}
                </button>
              )}
            </div>
          ) : (
            <span key={criterionId} className="text-muted-foreground">
              {t("decision.analysis.assessment.unknown")}
            </span>
          ),
        ];
      }),
    ),
  }));

  return (
    <MatrixTable
      rowHeader={t("decision.role.option")}
      columns={frame.criterionObjectIds.map((criterionId) => ({
        key: criterionId,
        label: titleFor(criterionId),
      }))}
      rows={rows}
      minWidthClassName="min-w-[44rem]"
    />
  );
}

export function DecisionScenarioList({
  analysis,
  titleFor,
  onLocateObjects,
}: SectionProps) {
  const { t } = useI18n();
  if (analysis.scenarioRankings.length === 0) return null;
  return (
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
                    reason: ranking.notApplicableReason ?? "",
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
          <SourceChips
            refs={ranking.sourceRefs}
            onLocateObjects={onLocateObjects}
          />
        </div>
      ))}
    </div>
  );
}

export function DecisionRuleList({
  analysis,
  titleFor,
  onLocateObjects,
}: SectionProps) {
  const { t } = useI18n();
  if (analysis.rules.length === 0) return null;
  return (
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
              options: rule.then.optionIds.map(titleFor).join(" + "),
            })}
          </p>
          {rule.uncertainties.length > 0 && (
            <p className="text-[0.62rem] text-muted-foreground/80">
              {t("decision.analysis.uncertainties")}:{" "}
              {rule.uncertainties.join("; ")}
            </p>
          )}
          <SourceChips
            refs={rule.sourceRefs}
            onLocateObjects={onLocateObjects}
          />
        </div>
      ))}
    </div>
  );
}

export function DecisionGapList({ analysis, titleFor }: SectionProps) {
  const { t } = useI18n();
  if (analysis.missingEvidence.length === 0) return null;
  return (
    <ul className="grid gap-1 text-[0.68rem] text-muted-foreground">
      {analysis.missingEvidence.map((gap, index) => (
        <li key={`${index}-${gap.reason}`}>
          • {gap.reason}
          {gap.optionId ? ` · ${titleFor(gap.optionId)}` : ""}
          {gap.criterionId ? ` · ${titleFor(gap.criterionId)}` : ""}
          {gap.scenarioId ? ` · ${titleFor(gap.scenarioId)}` : ""}
        </li>
      ))}
    </ul>
  );
}

export function DecisionAssumptionList({ analysis }: { analysis: DecisionAnalysis }) {
  if (analysis.assumptions.length === 0) return null;
  return (
    <ul className="grid gap-1 text-[0.68rem] text-muted-foreground">
      {analysis.assumptions.map((assumption) => (
        <li key={assumption}>• {assumption}</li>
      ))}
    </ul>
  );
}

export function DecisionUncertaintyList({
  analysis,
}: {
  analysis: DecisionAnalysis;
}) {
  const uncertainties = [
    ...new Set([
      ...analysis.scenarioRankings.flatMap(
        (ranking) => ranking.uncertainties,
      ),
      ...analysis.rules.flatMap((rule) => rule.uncertainties),
    ]),
  ];
  if (uncertainties.length === 0) return null;
  return (
    <ul className="grid gap-1 text-[0.68rem] text-muted-foreground">
      {uncertainties.map((uncertainty) => (
        <li key={uncertainty}>? {uncertainty}</li>
      ))}
    </ul>
  );
}
