import { useEffect, useState } from "react";
import {
  defaultDetailsForType,
  type AIProposalDraft,
  type DiscussionOutcome,
  type KnowledgeObjectType,
} from "@thinking/core";
import { LoaderCircle, TrendingUp } from "lucide-react";
import { toast } from "sonner";
import { dispatch } from "../../app/commands";
import { describeCommandError } from "../../app/command-result";
import { useI18n } from "../../i18n";
import {
  OBJECT_TYPES,
  objectTypeLabelKey,
} from "../knowledge/object-type-meta";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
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
import { Textarea } from "@/components/ui/textarea";

export interface PromoteOutcomeDialogProps {
  outcome: DiscussionOutcome | null;
  boardRevision: string | null;
  onOpenChange: (open: boolean) => void;
  onCreated: () => void;
}

function defaultType(outcome: DiscussionOutcome): KnowledgeObjectType {
  switch (outcome.kind) {
    case "decision":
      return "conclusion";
    case "open_question":
      return "question";
    case "next_step":
      return "note";
    case "finding":
      return "claim";
  }
}

function defaultTitle(outcome: DiscussionOutcome, fallback: string): string {
  const firstLine =
    outcome.text
      .split("\n")
      .map((line) => line.trim())
      .find((line) => line.length > 0) ?? "";
  return firstLine.slice(0, 80) || fallback;
}

export function PromoteOutcomeDialog({
  outcome,
  boardRevision,
  onOpenChange,
  onCreated,
}: PromoteOutcomeDialogProps) {
  const { t } = useI18n();
  const [type, setType] = useState<KnowledgeObjectType>("claim");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!outcome) return;
    setType(defaultType(outcome));
    setTitle(
      defaultTitle(outcome, t("discussion.promoteUntitled")),
    );
    setBody(outcome.text);
    setBusy(false);
    setError(null);
  }, [outcome?.id, t]);

  async function promote() {
    if (!outcome || !boardRevision || busy) return;
    const nextTitle = title.trim();
    if (!nextTitle) return;
    const createOpId = "promotion_create";
    const placeOpId = "promotion_place";
    const objectRef = "promotion_object";
    const draft: AIProposalDraft = {
      schemaVersion: 1,
      summary: t("discussion.promoteSummary", {
        title: nextTitle.slice(0, 120),
      }),
      response: "",
      operations: [
        {
          opId: createOpId,
          type: "create_object",
          ref: objectRef,
          object: {
            type,
            title: nextTitle,
            body,
            details: defaultDetailsForType(type),
          },
          rationale: t("discussion.promoteRationale"),
        },
        {
          opId: placeOpId,
          type: "place_object",
          object: { kind: "new", ref: objectRef },
          rationale: t("discussion.promotePlaceRationale"),
        },
      ],
    };

    setBusy(true);
    setError(null);
    try {
      const result = await dispatch({
        type: "create_discussion_proposal",
        discussionId: outcome.discussionId,
        draft,
        operationSources: {
          [createOpId]: outcome.sourceMessageIds.map((messageId) => ({
            kind: "discussion_message" as const,
            discussionId: outcome.discussionId,
            messageId,
          })),
        },
        baseBoardRevision: boardRevision,
        baseObjectRevisions: [],
        promotionSource: {
          outcomeId: outcome.id,
          outcomeRevision: outcome.revision,
          createObjectOpId: createOpId,
          placeObjectOpId: placeOpId,
        },
      });
      if (!result.ok) {
        setError(describeCommandError(result.error));
        return;
      }
      toast.success(t("discussion.promoteReady"));
      onCreated();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : t("discussion.promoteFailed"),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={Boolean(outcome)}
      onOpenChange={(next) => {
        if (!busy) onOpenChange(next);
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <TrendingUp className="size-4 text-primary" />
            {t("discussion.promoteTitle")}
          </DialogTitle>
          <DialogDescription>
            {t("discussion.promoteHint")}
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-3">
          <div className="grid gap-1.5">
            <Label>{t("discussion.promoteType")}</Label>
            <Select
              value={type}
              onValueChange={(value) =>
                setType(value as KnowledgeObjectType)
              }
            >
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {OBJECT_TYPES.map((objectType) => (
                  <SelectItem key={objectType} value={objectType}>
                    {t(objectTypeLabelKey(objectType))}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="promote-title">
              {t("discussion.promoteCardTitle")}
            </Label>
            <Input
              id="promote-title"
              value={title}
              maxLength={160}
              onChange={(event) => setTitle(event.target.value)}
            />
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="promote-body">
              {t("discussion.promoteBody")}
            </Label>
            <Textarea
              id="promote-body"
              value={body}
              rows={7}
              className="min-h-32 resize-y text-sm"
              onChange={(event) => setBody(event.target.value)}
            />
          </div>

          {error && (
            <p className="rounded-md border border-destructive/25 bg-destructive/5 px-2.5 py-2 text-xs text-destructive">
              {error}
            </p>
          )}
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => onOpenChange(false)}
          >
            {t("common.cancel")}
          </Button>
          <Button
            type="button"
            disabled={busy || !title.trim() || !boardRevision}
            onClick={() => void promote()}
          >
            {busy ? (
              <LoaderCircle className="size-4 animate-spin" />
            ) : (
              <TrendingUp className="size-4" />
            )}
            {busy
              ? t("discussion.promoteCreating")
              : t("discussion.promoteSubmit")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
