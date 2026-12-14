import type { KnowledgeObject } from "@thinking/core";
import { LoaderCircle } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { dispatch } from "../../app/commands";
import { describeCommandError } from "../../app/command-result";
import { useCanvasUI } from "../../state/canvas-ui";
import { useI18n, type MessageKey } from "../../i18n";
import type { RevisitCandidate } from "./revisit-candidates";
import { nextStatusForInvalidated } from "./revisit-candidates";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface RevisitStatusDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  candidate: RevisitCandidate | null;
  object: KnowledgeObject | undefined;
}

function statusLabel(
  object: KnowledgeObject,
  status: string,
  t: (key: MessageKey) => string,
): string {
  if (object.type === "hypothesis") {
    return t(`hypothesisStatus.${status}` as MessageKey);
  }
  if (object.type === "conclusion") {
    return t(`conclusionStatus.${status}` as MessageKey);
  }
  return status;
}

export function RevisitStatusDialog({
  open,
  onOpenChange,
  candidate,
  object,
}: RevisitStatusDialogProps) {
  const { t } = useI18n();
  const setLastError = useCanvasUI((s) => s.setLastError);
  const [saving, setSaving] = useState(false);

  const currentStatus =
    object?.type === "hypothesis" && object.details.kind === "hypothesis"
      ? object.details.status
      : object?.type === "conclusion" &&
          object.details.kind === "conclusion"
        ? object.details.status
        : null;
  const nextStatus = object ? nextStatusForInvalidated(object) : null;

  async function confirm() {
    if (!candidate || !object || !nextStatus || saving) return;
    setSaving(true);
    try {
      const details = object.details;
      let nextDetails = details;
      if (object.type === "hypothesis" && details.kind === "hypothesis") {
        nextDetails = { ...details, status: "refuted" };
      } else if (
        object.type === "conclusion" &&
        details.kind === "conclusion"
      ) {
        nextDetails = { ...details, status: "draft" };
      }
      const result = await dispatch({
        type: "update_object",
        objectId: object.id,
        expectedRevision: candidate.targetRevision,
        patch: { details: nextDetails },
      });
      if (!result.ok) {
        setLastError(describeCommandError(result.error));
        return;
      }
      toast.success(t("revisit.statusUpdated"));
      onOpenChange(false);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("revisit.statusTitle")}</DialogTitle>
          <DialogDescription>{t("revisit.statusHint")}</DialogDescription>
        </DialogHeader>

        <div className="grid gap-3 text-sm">
          {candidate && (
            <p className="rounded-lg bg-muted/40 px-2.5 py-1.5 text-xs leading-relaxed text-muted-foreground">
              {candidate.targetTitle}
            </p>
          )}
          {object && currentStatus && nextStatus ? (
            <div className="grid gap-1 rounded-lg border border-border px-3 py-2 text-xs">
              <p>
                <span className="text-muted-foreground">
                  {t("revisit.statusCurrent")}：
                </span>
                {statusLabel(object, currentStatus, t)}
              </p>
              <p>
                <span className="text-muted-foreground">
                  {t("revisit.statusNext")}：
                </span>
                <span className="font-medium">
                  {statusLabel(object, nextStatus, t)}
                </span>
              </p>
            </div>
          ) : (
            <p className="rounded-lg border border-dashed border-border px-3 py-3 text-xs leading-relaxed text-muted-foreground">
              {t("revisit.statusNoChange")}
            </p>
          )}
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
            disabled={saving || !nextStatus}
            onClick={() => void confirm()}
          >
            {saving ? (
              <LoaderCircle
                data-icon="inline-start"
                className="animate-spin"
              />
            ) : null}
            {t("revisit.statusConfirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
