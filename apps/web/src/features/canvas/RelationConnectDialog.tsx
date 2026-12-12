import { useEffect, useState } from "react";
import { RELATION_TYPES, type RelationType } from "@thinking/core";
import { dispatch } from "../../app/commands";
import { describeCommandError } from "../../app/command-result";
import { useCanvasUI } from "../../state/canvas-ui";
import { useI18n } from "../../i18n";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export function RelationConnectDialog() {
  const { t } = useI18n();
  const workspaceId = useCanvasUI((s) => s.workspaceId);
  const draft = useCanvasUI((s) => s.pendingConnection);
  const defaultRelationType = useCanvasUI((s) => s.defaultRelationType);
  const clearPendingConnection = useCanvasUI((s) => s.clearPendingConnection);
  const setDefaultRelationType = useCanvasUI((s) => s.setDefaultRelationType);
  const setLastError = useCanvasUI((s) => s.setLastError);

  const [relationType, setRelationType] =
    useState<RelationType>(defaultRelationType);
  const [statement, setStatement] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!draft) return;
    setRelationType(defaultRelationType);
    setStatement("");
    setSubmitting(false);
  }, [draft, defaultRelationType]);

  async function confirm() {
    if (!workspaceId || !draft) return;
    setSubmitting(true);
    const result = await dispatch({
      type: "create_relation",
      workspaceId,
      sourceObjectId: draft.sourceObjectId,
      targetObjectId: draft.targetObjectId,
      relationType,
      ...(statement.trim() ? { statement: statement.trim() } : {}),
    });
    setSubmitting(false);
    if (!result.ok) {
      setLastError(describeCommandError(result.error));
      return;
    }
    setDefaultRelationType(relationType);
    clearPendingConnection();
  }

  return (
    <Dialog
      open={Boolean(draft)}
      onOpenChange={(open) => {
        if (!open) clearPendingConnection();
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("relation.createTitle")}</DialogTitle>
          {draft && (
            <p className="text-sm text-muted-foreground">
              <strong className="text-foreground">{draft.sourceTitle}</strong>
              <span aria-hidden="true"> → </span>
              <strong className="text-foreground">{draft.targetTitle}</strong>
            </p>
          )}
        </DialogHeader>

        <div className="grid gap-4 py-1">
          <div className="grid gap-2">
            <Label htmlFor="relation-type">{t("relation.type")}</Label>
            <Select
              value={relationType}
              onValueChange={(value) =>
                setRelationType(value as RelationType)
              }
            >
              <SelectTrigger id="relation-type" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {RELATION_TYPES.map((type) => (
                  <SelectItem key={type} value={type}>
                    {type.replace(/_/g, " ")}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="relation-statement">{t("relation.statement")}</Label>
            <Input
              id="relation-statement"
              value={statement}
              placeholder={t("relation.statementPlaceholder")}
              onChange={(e) => setStatement(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void confirm();
              }}
            />
          </div>
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => clearPendingConnection()}
            disabled={submitting}
          >
            {t("relation.cancel")}
          </Button>
          <Button
            type="button"
            disabled={submitting}
            onClick={() => void confirm()}
          >
            {t("relation.create")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
