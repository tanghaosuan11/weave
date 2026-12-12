import { useEffect, useState } from "react";
import { RELATION_TYPES, type RelationType } from "@thinking/core";
import { ArrowRight } from "lucide-react";
import { dispatch } from "../../app/commands";
import { describeCommandError } from "../../app/command-result";
import { useCanvasUI } from "../../state/canvas-ui";
import { useI18n } from "../../i18n";
import { relationTypeLabelKey } from "../knowledge/object-type-meta";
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
      <DialogContent className="gap-5 rounded-2xl sm:max-w-md">
        <DialogHeader className="gap-3">
          <DialogTitle className="font-heading text-xl">
            {t("relation.createTitle")}
          </DialogTitle>
          {draft && (
            <div className="flex items-center gap-2 rounded-xl border border-border/80 bg-muted/40 px-3 py-2.5 text-sm">
              <strong className="min-w-0 truncate font-medium text-foreground">
                {draft.sourceTitle}
              </strong>
              <ArrowRight className="size-3.5 shrink-0 text-primary" aria-hidden />
              <strong className="min-w-0 truncate font-medium text-foreground">
                {draft.targetTitle}
              </strong>
            </div>
          )}
        </DialogHeader>

        <div className="grid gap-4">
          <div className="grid gap-2">
            <Label htmlFor="relation-type">{t("relation.type")}</Label>
            <Select
              value={relationType}
              onValueChange={(value) =>
                setRelationType(value as RelationType)
              }
            >
              <SelectTrigger id="relation-type" className="w-full rounded-xl">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {RELATION_TYPES.map((type) => (
                  <SelectItem key={type} value={type}>
                    {t(relationTypeLabelKey(type))}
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
              className="rounded-xl"
              onChange={(e) => setStatement(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void confirm();
              }}
            />
          </div>
        </div>

        <DialogFooter className="gap-2 sm:gap-2">
          <Button
            type="button"
            variant="outline"
            className="rounded-xl"
            onClick={() => clearPendingConnection()}
            disabled={submitting}
          >
            {t("relation.cancel")}
          </Button>
          <Button
            type="button"
            className="rounded-xl"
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
