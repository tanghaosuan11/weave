import type {
  AnswerClaimAudit,
  DiscussionContextSnapshot,
} from "@thinking/core";
import { LoaderCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { dispatch } from "../../app/commands";
import { describeCommandError } from "../../app/command-result";
import { useCanvasUI } from "../../state/canvas-ui";
import { useI18n, type MessageKey } from "../../i18n";
import { objectTypeLabelKey } from "../knowledge/object-type-meta";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

type Kind = "board" | "inference" | "external" | "unverified";

const KINDS: Kind[] = ["board", "inference", "external", "unverified"];

const KIND_LABEL: Record<Kind, MessageKey> = {
  board: "discussion.auditBoard",
  inference: "discussion.auditInference",
  external: "discussion.auditExternal",
  unverified: "discussion.auditUnverified",
};

const KIND_HINT: Record<Kind, MessageKey> = {
  board: "discussion.correctHint.board",
  inference: "discussion.correctHint.inference",
  external: "discussion.correctHint.external",
  unverified: "discussion.correctHint.unverified",
};

interface CorrectClaimDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  messageId: string;
  expectedRevision: string;
  claimIndex: number;
  claim: AnswerClaimAudit | null;
  contextObjects: DiscussionContextSnapshot["objects"];
}

export function CorrectClaimDialog({
  open,
  onOpenChange,
  messageId,
  expectedRevision,
  claimIndex,
  claim,
  contextObjects,
}: CorrectClaimDialogProps) {
  const { t } = useI18n();
  const setLastError = useCanvasUI((s) => s.setLastError);
  const [kind, setKind] = useState<Kind>("unverified");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [restoring, setRestoring] = useState(false);

  useEffect(() => {
    if (!open || !claim) return;
    setKind(claim.provenance.kind);
    setSelectedIds(
      claim.provenance.kind === "board"
        ? claim.provenance.objects.map((source) => source.objectId)
        : claim.provenance.kind === "inference"
          ? claim.provenance.basedOn.map((source) => source.objectId)
          : [],
    );
  }, [open, claim, claimIndex]);

  const needsSources = kind === "board" || kind === "inference";
  const canSave =
    !saving && (!needsSources || kind === "inference" || selectedIds.length > 0);

  function toggleObject(objectId: string) {
    setSelectedIds((current) => {
      if (current.includes(objectId)) {
        return current.filter((id) => id !== objectId);
      }
      if (current.length >= 3) return current;
      return [...current, objectId];
    });
  }

  function selectKind(next: Kind) {
    setKind(next);
    if (next === "external" || next === "unverified") {
      setSelectedIds([]);
    }
  }

  async function save() {
    if (!claim || !canSave) return;
    setSaving(true);
    try {
      const provenance =
        kind === "board"
          ? { kind: "board" as const, objectIds: selectedIds }
          : kind === "inference"
            ? { kind: "inference" as const, basedOnObjectIds: selectedIds }
            : { kind };
      const result = await dispatch({
        type: "correct_answer_claim",
        messageId,
        expectedRevision,
        claimIndex,
        provenance,
      });
      if (!result.ok) {
        setLastError(describeCommandError(result.error));
        return;
      }
      toast.success(t("discussion.correctSaved"));
      onOpenChange(false);
    } finally {
      setSaving(false);
    }
  }

  async function restore() {
    if (!claim?.review || restoring) return;
    setRestoring(true);
    try {
      const result = await dispatch({
        type: "restore_answer_claim",
        messageId,
        expectedRevision,
        claimIndex,
      });
      if (!result.ok) {
        setLastError(describeCommandError(result.error));
        return;
      }
      toast.success(t("discussion.restoredToast"));
      onOpenChange(false);
    } finally {
      setRestoring(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-hidden sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("discussion.correctTitle")}</DialogTitle>
          <DialogDescription>
            {t("discussion.correctHint")}
          </DialogDescription>
        </DialogHeader>

        <div className="grid max-h-[62vh] gap-3 overflow-y-auto pr-1">
          {claim && (
            <p className="rounded-lg bg-muted/40 px-2.5 py-2 text-xs leading-relaxed text-muted-foreground">
              “{claim.text}”
            </p>
          )}
          {claim?.review && (
            <div className="grid gap-1.5">
              <p className="text-[0.68rem] text-muted-foreground">
                {t("discussion.originalKind")}：
                {t(KIND_LABEL[claim.review.originalProvenance.kind])}
              </p>
              {claim.review.restoredAt === undefined ? (
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  className="justify-self-start"
                  disabled={saving || restoring}
                  onClick={() => void restore()}
                >
                  {restoring ? (
                    <LoaderCircle
                      data-icon="inline-start"
                      className="animate-spin"
                    />
                  ) : null}
                  {t("discussion.restore")}
                </Button>
              ) : (
                <p className="text-[0.68rem] text-muted-foreground">
                  {t("discussion.restoredModel")}
                </p>
              )}
            </div>
          )}

          <div className="grid gap-1.5">
            <span className="text-xs font-medium text-muted-foreground">
              {t("discussion.correctKind")}
            </span>
            {KINDS.map((value) => (
              <label
                key={value}
                className="flex cursor-pointer items-start gap-2 rounded-lg border border-border px-3 py-2 text-sm"
              >
                <input
                  type="radio"
                  name="claim-kind"
                  className="mt-0.5 size-4 accent-primary"
                  checked={kind === value}
                  onChange={() => selectKind(value)}
                />
                <span className="grid gap-0.5">
                  <span className="font-medium">{t(KIND_LABEL[value])}</span>
                  <span className="text-xs text-muted-foreground">
                    {t(KIND_HINT[value])}
                  </span>
                </span>
              </label>
            ))}
          </div>

          {needsSources && (
            <div className="grid gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-muted-foreground">
                  {t("discussion.correctSources")}
                </span>
                <span className="text-[0.65rem] text-muted-foreground">
                  {t("discussion.correctMax")}
                </span>
              </div>
              <p className="text-[0.65rem] leading-relaxed text-muted-foreground">
                {t("discussion.correctSourcesHint")}
              </p>
              {contextObjects.length === 0 ? (
                <p className="rounded-lg border border-dashed border-border px-3 py-3 text-xs text-muted-foreground">
                  {t("discussion.correctSourcesEmpty")}
                </p>
              ) : (
                <div className="grid gap-1">
                  {contextObjects.map((object) => {
                    const checked = selectedIds.includes(object.objectId);
                    return (
                      <label
                        key={object.objectId}
                        className="flex cursor-pointer items-start gap-2 rounded-md border border-border/70 px-2 py-1.5 text-xs"
                      >
                        <input
                          type="checkbox"
                          className="mt-0.5 size-3.5 shrink-0 rounded border-border accent-primary"
                          checked={checked}
                          onChange={() => toggleObject(object.objectId)}
                        />
                        <span className="min-w-0">
                          <span className="mr-1 text-[0.6rem] text-muted-foreground uppercase">
                            {t(objectTypeLabelKey(object.type))}
                          </span>
                          <span className="font-medium">{object.title}</span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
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
          <Button type="button" disabled={!canSave} onClick={() => void save()}>
            {saving ? (
              <LoaderCircle
                data-icon="inline-start"
                className="animate-spin"
              />
            ) : null}
            {t("discussion.correctSave")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
