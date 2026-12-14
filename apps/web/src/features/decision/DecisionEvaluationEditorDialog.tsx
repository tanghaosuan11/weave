import { useEffect, useState } from "react";
import type { DecisionAnalysisInputSnapshotMember } from "@thinking/core";
import { useI18n } from "../../i18n";
import {
  evaluationEquals,
  type DecisionAnalysisEvaluation,
} from "./decision-analysis-edit";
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

type Assessment = DecisionAnalysisEvaluation["assessment"];
type Basis = DecisionAnalysisEvaluation["basis"];

const ASSESSMENT_OPTIONS: Assessment[] = [
  "favorable",
  "mixed",
  "unfavorable",
  "unknown",
];
const BASIS_OPTIONS: Basis[] = ["direct", "inference", "unknown"];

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

interface DecisionEvaluationEditorDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  cellTitle: string;
  evaluation: DecisionAnalysisEvaluation | null;
  generated: DecisionAnalysisEvaluation | null;
  evidence: DecisionAnalysisInputSnapshotMember[];
  onSave: (evaluation: DecisionAnalysisEvaluation) => void;
  onReset: () => void;
}

export function DecisionEvaluationEditorDialog({
  open,
  onOpenChange,
  cellTitle,
  evaluation,
  generated,
  evidence,
  onSave,
  onReset,
}: DecisionEvaluationEditorDialogProps) {
  const { t } = useI18n();
  const [assessment, setAssessment] = useState<Assessment>("unknown");
  const [basis, setBasis] = useState<Basis>("unknown");
  const [rationale, setRationale] = useState("");
  const [sourceIds, setSourceIds] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !evaluation) return;
    setAssessment(evaluation.assessment);
    setBasis(evaluation.basis);
    setRationale(evaluation.rationale);
    setSourceIds(
      new Set(evaluation.sourceRefs.map((ref) => ref.objectId)),
    );
    setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, evaluation?.optionId, evaluation?.criterionId]);

  if (!evaluation) return null;

  const sourceRefs = evidence
    .filter((member) => sourceIds.has(member.objectId))
    .map((member) => ({
      objectId: member.objectId,
      revision: member.revision,
      title: member.title,
    }));
  const current: DecisionAnalysisEvaluation = {
    ...evaluation,
    assessment,
    basis,
    rationale: rationale.trim(),
    sourceRefs,
  };
  const edited = generated
    ? !evaluationEquals(current, generated)
    : false;

  function toggleSource(objectId: string) {
    setSourceIds((current) => {
      const next = new Set(current);
      if (next.has(objectId)) next.delete(objectId);
      else next.add(objectId);
      return next;
    });
  }

  function save() {
    if (!rationale.trim()) {
      setError(t("decision.edit.needsRationale"));
      return;
    }
    if (basis !== "unknown" && sourceRefs.length === 0) {
      setError(t("decision.edit.needsSources"));
      return;
    }
    onSave(current);
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("decision.edit.title")}</DialogTitle>
          <DialogDescription>{cellTitle}</DialogDescription>
        </DialogHeader>

        <div className="grid gap-3">
          <p className="rounded-md border border-border/60 bg-muted/20 px-2.5 py-1.5 text-[0.65rem] leading-relaxed text-muted-foreground">
            {t("decision.edit.hint")}
          </p>

          <div className="grid grid-cols-2 gap-2">
            <label className="grid gap-1.5">
              <span className="text-[0.62rem] font-medium">
                {t("decision.edit.assessment")}
              </span>
              <Select
                value={assessment}
                onValueChange={(value) =>
                  setAssessment(value as Assessment)
                }
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ASSESSMENT_OPTIONS.map((value) => (
                    <SelectItem key={value} value={value}>
                      {t(ASSESSMENT_LABEL_KEYS[value])}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
            <label className="grid gap-1.5">
              <span className="text-[0.62rem] font-medium">
                {t("decision.edit.basis")}
              </span>
              <Select
                value={basis}
                onValueChange={(value) => setBasis(value as Basis)}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {BASIS_OPTIONS.map((value) => (
                    <SelectItem key={value} value={value}>
                      {t(BASIS_LABEL_KEYS[value])}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
          </div>

          <label className="grid gap-1.5">
            <span className="text-[0.62rem] font-medium">
              {t("decision.edit.rationale")}
            </span>
            <Textarea
              value={rationale}
              rows={4}
              maxLength={800}
              onChange={(event) => setRationale(event.target.value)}
              className="min-h-24 resize-y text-xs"
            />
          </label>

          <div className="grid gap-1.5">
            <span className="text-[0.62rem] font-medium">
              {t("decision.edit.sources")}
            </span>
            {evidence.length === 0 ? (
              <p className="text-[0.65rem] text-muted-foreground">
                {t("decision.edit.noSources")}
              </p>
            ) : (
              <div className="grid max-h-40 gap-1 overflow-y-auto rounded-md border border-border/60 p-2">
                {evidence.map((member) => (
                  <label
                    key={member.objectId}
                    className="flex cursor-pointer items-start gap-2 text-[0.68rem] leading-relaxed"
                  >
                    <input
                      type="checkbox"
                      checked={sourceIds.has(member.objectId)}
                      onChange={() => toggleSource(member.objectId)}
                      className="mt-0.5"
                    />
                    <span className="min-w-0">
                      <span className="block truncate">{member.title}</span>
                      {member.excerpt && (
                        <span className="mt-0.5 block line-clamp-1 text-[0.6rem] text-muted-foreground/70">
                          {member.excerpt}
                        </span>
                      )}
                    </span>
                  </label>
                ))}
              </div>
            )}
            <span className="text-[0.6rem] text-muted-foreground/70">
              {t("decision.edit.sourceCount", {
                count: sourceRefs.length,
              })}
            </span>
          </div>

          {error && (
            <p className="rounded-md border border-destructive/25 bg-destructive/5 px-2.5 py-2 text-xs text-destructive">
              {error}
            </p>
          )}
        </div>

        <DialogFooter className="flex-wrap">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
          >
            {t("decision.edit.cancel")}
          </Button>
          {edited && (
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                onReset();
                onOpenChange(false);
              }}
            >
              {t("decision.edit.reset")}
            </Button>
          )}
          <Button type="button" onClick={save}>
            {t("decision.edit.save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
