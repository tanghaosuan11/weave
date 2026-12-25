import {
  DEFAULT_CARD_HEIGHT,
  DEFAULT_CARD_WIDTH,
  findPlacementPosition,
  resolveBranchPath,
  type KnowledgeObjectType,
} from "@thinking/core";
import { GitBranch } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { dispatch } from "../../app/commands";
import { describeCommandError, readResultString } from "../../app/command-result";
import { useBoardSnapshot } from "../canvas/hooks/use-board-snapshot";
import {
  OBJECT_TYPES,
  objectTypeLabelKey,
} from "../knowledge/object-type-meta";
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
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

export interface BranchCreatedResult {
  discussionId: string;
  objectId: string;
  placementId: string;
}

interface BranchDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Parent card the new option card is attached to via part_of. */
  parentObjectId: string | null;
  parentDiscussionId?: string | null;
  onCreated?: (result: BranchCreatedResult) => void;
}

/**
 * Closed branch dialogs stay unmounted: each open dialog reads the board
 * snapshot, and a board renders one dialog per card.
 */
export function BranchDialog(props: BranchDialogProps) {
  if (!props.open) return null;
  return <BranchDialogContent {...props} />;
}

function BranchDialogContent({
  open,
  onOpenChange,
  parentObjectId,
  parentDiscussionId,
  onCreated,
}: BranchDialogProps) {
  const { t } = useI18n();
  const workspaceId = useCanvasUI((s) => s.workspaceId);
  const boardId = useCanvasUI((s) => s.activeBoardId);
  const setLastError = useCanvasUI((s) => s.setLastError);
  const { snapshot } = useBoardSnapshot(boardId);
  const [cardType, setCardType] = useState<KnowledgeObjectType>("question");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [pending, setPending] = useState(false);

  const parentPlacement = useMemo(
    () =>
      snapshot?.placements.find(
        (item) => item.object.id === parentObjectId,
      ) ?? null,
    [snapshot, parentObjectId],
  );

  useEffect(() => {
    if (!open) return;
    setCardType("question");
    setTitle("");
    setBody("");
    setPending(false);
  }, [open, parentObjectId]);

  const parentTitle =
    parentPlacement?.object.title ??
    (parentObjectId ? parentObjectId.slice(0, 8) : "");

  async function createBranch() {
    if (
      !snapshot ||
      !workspaceId ||
      !boardId ||
      !parentObjectId ||
      !title.trim() ||
      pending
    ) {
      return;
    }
    setPending(true);
    try {
      const size = {
        width: DEFAULT_CARD_WIDTH,
        height: DEFAULT_CARD_HEIGHT,
      };
      const existingRects = [
        ...snapshot.placements.map((item) => ({
          x: item.placement.x,
          y: item.placement.y,
          width: item.placement.width,
          height: item.placement.height,
        })),
        ...snapshot.sections.map((section) => ({
          x: section.x,
          y: section.y,
          width: section.width,
          height: section.height,
        })),
      ];
      let preferredPosition = { x: 120, y: 120 };
      if (parentPlacement) {
        const path = resolveBranchPath({
          anchorObjectId: parentPlacement.object.id,
          availableObjectIds: snapshot.placements.map(
            (item) => item.object.id,
          ),
          relations: snapshot.relations,
        });
        const childPlacements = path.childObjectIds
          .map((id) =>
            snapshot.placements.find((item) => item.object.id === id),
          )
          .filter((item): item is NonNullable<typeof item> => Boolean(item));
        const maxBottom = childPlacements.reduce(
          (bottom, item) =>
            Math.max(bottom, item.placement.y + item.placement.height),
          Number.NEGATIVE_INFINITY,
        );
        preferredPosition = {
          x:
            parentPlacement.placement.x +
            parentPlacement.placement.width +
            120,
          y: Number.isFinite(maxBottom)
            ? maxBottom + 40
            : parentPlacement.placement.y,
        };
      }
      const position = findPlacementPosition({
        preferredPosition,
        size,
        existingRects,
      });
      const created = await dispatch({
        type: "create_object_and_place",
        workspaceId,
        boardId,
        input: {
          type: cardType,
          title: title.trim(),
          body: body.trim(),
          ...(cardType === "evidence"
            ? {
                details: {
                  kind: "evidence" as const,
                  evidence: { sourceKind: "other" as const },
                },
              }
            : {}),
        },
        rect: { ...position, ...size },
      });
      if (!created.ok) {
        setLastError(describeCommandError(created.error));
        toast.error(t("branch.createFailed"));
        return;
      }
      const objectId = readResultString(created.value, "objectId");
      const placementId = readResultString(created.value, "placementId");
      if (!objectId || !placementId) {
        setLastError(t("branch.createFailed"));
        toast.error(t("branch.createFailed"));
        return;
      }
      const relation = await dispatch({
        type: "create_relation",
        workspaceId,
        sourceObjectId: objectId,
        targetObjectId: parentObjectId,
        relationType: "part_of",
      });
      if (!relation.ok) {
        setLastError(describeCommandError(relation.error));
        toast.error(t("branch.createFailed"));
        return;
      }
      const discussion = await dispatch({
        type: "create_discussion",
        boardId,
        title: title.trim(),
        anchorObjectId: objectId,
        ...(parentDiscussionId ? { parentDiscussionId } : {}),
      });
      if (!discussion.ok) {
        setLastError(describeCommandError(discussion.error));
        toast.error(t("branch.createFailed"));
        return;
      }
      const discussionId = readResultString(
        discussion.value,
        "discussionId",
      );
      if (!discussionId) {
        setLastError(t("branch.createFailed"));
        toast.error(t("branch.createFailed"));
        return;
      }
      toast.success(t("branch.created"));
      onCreated?.({ discussionId, objectId, placementId });
      onOpenChange(false);
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <GitBranch className="size-4 opacity-70" />
            {t("branch.dialogTitle", { title: parentTitle })}
          </DialogTitle>
          <DialogDescription>{t("branch.dialogHint")}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <label className="grid gap-1 text-xs font-medium">
            {t("branch.type")}
            <select
              value={cardType}
              onChange={(event) =>
                setCardType(event.target.value as KnowledgeObjectType)
              }
              className="h-8 rounded-md border border-input bg-background px-2 text-sm"
            >
              {OBJECT_TYPES.map((type) => (
                <option key={type} value={type}>
                  {t(objectTypeLabelKey(type))}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-xs font-medium">
            {t("branch.title")}
            <Input
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder={t("branch.titlePlaceholder")}
              maxLength={160}
              autoFocus
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  void createBranch();
                }
              }}
            />
          </label>
          <label className="grid gap-1 text-xs font-medium">
            {t("branch.body")}
            <Textarea
              value={body}
              onChange={(event) => setBody(event.target.value)}
              placeholder={t("branch.bodyPlaceholder")}
              rows={4}
            />
          </label>
        </div>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={() => onOpenChange(false)}
          >
            {t("common.cancel")}
          </Button>
          <Button
            type="button"
            disabled={
              pending ||
              !title.trim() ||
              !parentObjectId ||
              !snapshot ||
              !workspaceId ||
              !boardId
            }
            onClick={() => void createBranch()}
          >
            <GitBranch data-icon="inline-start" />
            {pending ? t("branch.creating") : t("branch.create")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
