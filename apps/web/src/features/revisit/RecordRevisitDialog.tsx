import { useEffect, useState } from "react";
import type { RevisitReviewOutcome } from "@thinking/core";
import { LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { dispatch } from "../../app/commands";
import { describeCommandError } from "../../app/command-result";
import { useCanvasUI } from "../../state/canvas-ui";
import { useI18n, type MessageKey } from "../../i18n";
import type { RevisitCandidate } from "./revisit-candidates";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";

interface RecordRevisitDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  boardId: string | null;
  candidate: RevisitCandidate | null;
}

const OUTCOMES: RevisitReviewOutcome[] = [
  "still_valid",
  "condition_changed",
  "invalidated",
];

const OUTCOME_LABEL: Record<RevisitReviewOutcome, MessageKey> = {
  still_valid: "revisit.outcome.still_valid",
  condition_changed: "revisit.outcome.condition_changed",
  invalidated: "revisit.outcome.invalidated",
};

const OUTCOME_HINT: Record<RevisitReviewOutcome, MessageKey> = {
  still_valid: "revisit.outcomeHint.still_valid",
  condition_changed: "revisit.outcomeHint.condition_changed",
  invalidated: "revisit.outcomeHint.invalidated",
};

export function RecordRevisitDialog({
  open,
  onOpenChange,
  boardId,
  candidate,
}: RecordRevisitDialogProps) {
  const { t } = useI18n();
  const setLastError = useCanvasUI((s) => s.setLastError);
  const [outcome, setOutcome] =
    useState<RevisitReviewOutcome>("still_valid");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setOutcome("still_valid");
    setNote("");
  }, [open, candidate?.key]);

  async function save() {
    if (!boardId || !candidate || saving) return;
    setSaving(true);
    try {
      const result = await dispatch({
        type: "record_revisit_review",
        boardId,
        objectId: candidate.targetObjectId,
        objectRevision: candidate.targetRevision,
        candidateKey: candidate.key,
        outcome,
        ...(note.trim() ? { note: note.trim() } : {}),
      });
      if (!result.ok) {
        setLastError(describeCommandError(result.error));
        return;
      }
      toast.success(t("revisit.reviewSaved"));
      onOpenChange(false);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("revisit.reviewTitle")}</DialogTitle>
          <DialogDescription>{t("revisit.reviewHint")}</DialogDescription>
        </DialogHeader>

        <div className="grid gap-3">
          {candidate && (
            <p className="rounded-lg bg-muted/40 px-2.5 py-1.5 text-xs leading-relaxed text-muted-foreground">
              {candidate.targetTitle}
            </p>
          )}
          <div className="grid gap-1.5">
            {OUTCOMES.map((value) => (
              <label
                key={value}
                className="flex cursor-pointer items-start gap-2 rounded-lg border border-border px-3 py-2 text-sm"
              >
                <input
                  type="radio"
                  name="revisit-outcome"
                  className="mt-0.5 size-4 accent-primary"
                  checked={outcome === value}
                  onChange={() => setOutcome(value)}
                />
                <span className="grid gap-0.5">
                  <span className="font-medium">
                    {t(OUTCOME_LABEL[value])}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {t(OUTCOME_HINT[value])}
                  </span>
                </span>
              </label>
            ))}
          </div>
          <Textarea
            value={note}
            rows={3}
            placeholder={t("revisit.notePlaceholder")}
            onChange={(event) => setNote(event.target.value)}
          />
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={saving}
            onClick={() => onOpenChange(false)}
          >
            {t("common.cancel")}
          </Button>
          <Button
            type="button"
            disabled={saving || !candidate}
            onClick={() => void save()}
          >
            {saving ? (
              <LoaderCircle
                data-icon="inline-start"
                className="animate-spin"
              />
            ) : null}
            {t("revisit.saveReview")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
