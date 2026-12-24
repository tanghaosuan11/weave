import { useEffect, useState } from "react";
import type { Board } from "@thinking/core";
import { LoaderCircle, Pencil } from "lucide-react";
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
import { Input } from "@/components/ui/input";

export interface BoardRenameDialogProps {
  board: Board | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function BoardRenameDialog({
  board,
  open,
  onOpenChange,
}: BoardRenameDialogProps) {
  const { t } = useI18n();
  const setLastError = useCanvasUI((s) => s.setLastError);
  const [title, setTitle] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || !board) return;
    setTitle(board.title);
    setSaving(false);
  }, [board?.id, board?.title, open]);

  async function save() {
    if (!board || saving) return;
    const nextTitle = title.trim();
    if (!nextTitle) return;
    if (nextTitle === board.title) {
      onOpenChange(false);
      return;
    }
    setSaving(true);
    const result = await dispatch({
      type: "update_board",
      boardId: board.id,
      expectedRevision: board.revision,
      patch: { title: nextTitle },
    });
    setSaving(false);
    if (!result.ok) {
      setLastError(describeCommandError(result.error));
      return;
    }
    toast.success(t("board.renamed"));
    onOpenChange(false);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!saving) onOpenChange(next);
      }}
    >
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Pencil className="size-4 text-primary" />
            {t("board.renameTitle")}
          </DialogTitle>
          <DialogDescription>{t("board.renameHint")}</DialogDescription>
        </DialogHeader>
        <Input
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              void save();
            }
          }}
          maxLength={160}
          autoFocus
        />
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
            disabled={saving || !title.trim()}
            onClick={() => void save()}
          >
            {saving && (
              <LoaderCircle
                data-icon="inline-start"
                className="animate-spin"
              />
            )}
            {t("board.save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
