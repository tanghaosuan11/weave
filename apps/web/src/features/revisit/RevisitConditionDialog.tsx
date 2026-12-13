import { useEffect, useState } from "react";
import { LoaderCircle, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { dispatch } from "../../app/commands";
import { describeCommandError } from "../../app/command-result";
import { useCanvasUI } from "../../state/canvas-ui";
import { useI18n } from "../../i18n";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

interface RevisitConditionDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  objectId: string;
  objectTitle: string;
  expectedRevision: string;
  condition?: {
    assumptions: string[];
    when?: string;
    rationale?: string;
  };
}

export function RevisitConditionDialog({
  open,
  onOpenChange,
  objectId,
  objectTitle,
  expectedRevision,
  condition,
}: RevisitConditionDialogProps) {
  const { t } = useI18n();
  const setLastError = useCanvasUI((s) => s.setLastError);
  const [assumptions, setAssumptions] = useState("");
  const [when, setWhen] = useState("");
  const [rationale, setRationale] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setAssumptions((condition?.assumptions ?? []).join("\n"));
    setWhen(condition?.when ?? "");
    setRationale(condition?.rationale ?? "");
  }, [open, condition?.assumptions, condition?.when, condition?.rationale]);

  const hasCondition =
    assumptions.trim().length > 0 ||
    when.trim().length > 0 ||
    rationale.trim().length > 0;

  async function removeCondition() {
    if (saving) return;
    setSaving(true);
    try {
      const result = await dispatch({
        type: "update_object",
        objectId,
        expectedRevision,
        patch: { revisit: null },
      });
      if (!result.ok) {
        setLastError(describeCommandError(result.error));
        return;
      }
      toast.success(t("revisit.conditionRemoved"));
      onOpenChange(false);
    } finally {
      setSaving(false);
    }
  }

  async function save() {
    if (saving) return;
    setSaving(true);
    try {
      const assumptionList = assumptions
        .split("\n")
        .map((value) => value.trim())
        .filter(Boolean)
        .slice(0, 6);
      const whenValue = when.trim();
      const rationaleValue = rationale.trim();
      const result = await dispatch({
        type: "update_object",
        objectId,
        expectedRevision,
        patch: {
          revisit:
            assumptionList.length === 0 &&
            !whenValue &&
            !rationaleValue
              ? null
              : {
                  assumptions: assumptionList,
                  ...(whenValue ? { when: whenValue } : {}),
                  ...(rationaleValue ? { rationale: rationaleValue } : {}),
                },
        },
      });
      if (!result.ok) {
        setLastError(describeCommandError(result.error));
        return;
      }
      toast.success(
        hasCondition
          ? t("revisit.conditionSaved")
          : t("revisit.conditionRemoved"),
      );
      onOpenChange(false);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("revisit.conditionTitle")}</DialogTitle>
          <DialogDescription>
            {t("revisit.conditionHint")}
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-3">
          <p className="rounded-lg bg-muted/40 px-2.5 py-1.5 text-xs leading-relaxed text-muted-foreground">
            {objectTitle}
          </p>
          <div className="grid gap-1.5">
            <Label htmlFor="revisit-assumptions">
              {t("revisit.assumptions")}
            </Label>
            <Textarea
              id="revisit-assumptions"
              value={assumptions}
              rows={3}
              placeholder={t("revisit.assumptionsPlaceholder")}
              onChange={(event) => setAssumptions(event.target.value)}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="revisit-when">{t("revisit.revisitWhen")}</Label>
            <Textarea
              id="revisit-when"
              value={when}
              rows={2}
              placeholder={t("revisit.whenPlaceholder")}
              onChange={(event) => setWhen(event.target.value)}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="revisit-rationale">
              {t("revisit.rationaleLabel")}
            </Label>
            <Textarea
              id="revisit-rationale"
              value={rationale}
              rows={2}
              placeholder={t("revisit.rationalePlaceholder")}
              onChange={(event) => setRationale(event.target.value)}
            />
          </div>
        </div>

        <DialogFooter className="gap-2 sm:justify-between">
          <Button
            type="button"
            variant="ghost"
            className="justify-self-start text-muted-foreground"
            disabled={saving || !condition}
            onClick={() => void removeCondition()}
          >
            <Trash2 data-icon="inline-start" />
            {t("revisit.removeCondition")}
          </Button>
          <div className="flex gap-2">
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
              disabled={saving}
              onClick={() => void save()}
            >
              {saving ? (
                <LoaderCircle
                  data-icon="inline-start"
                  className="animate-spin"
                />
              ) : null}
              {t("revisit.saveCondition")}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
