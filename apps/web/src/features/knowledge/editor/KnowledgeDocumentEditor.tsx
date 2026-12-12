import { useEffect, useRef } from "react";
import { Check, LoaderCircle } from "lucide-react";
import type { KnowledgeObjectType } from "@thinking/core";
import { useObjectSaveController } from "./use-object-save-controller";
import { MarkdownEditor } from "./MarkdownEditor";
import { useI18n } from "../../../i18n";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

interface KnowledgeDocumentEditorProps {
  open: boolean;
  objectId: string | null;
  objectType?: KnowledgeObjectType;
  onClose: () => void;
}

/**
 * Full-size Markdown document editor (Crepe TopBar + writing surface).
 * Opened from canvas double-click; shares ObjectSaveController with the side panel.
 */
export function KnowledgeDocumentEditor({
  open,
  objectId,
  objectType,
  onClose,
}: KnowledgeDocumentEditorProps) {
  const { t } = useI18n();
  const {
    object,
    title,
    body,
    revision,
    conflict,
    editorSession,
    loading,
    saving,
    setTitle,
    setBody,
    flushSave,
    keepLocalAndRebase,
    reloadRemote,
  } = useObjectSaveController(open ? objectId : null);

  const flushRef = useRef(flushSave);
  flushRef.current = flushSave;

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
        event.preventDefault();
        void flushSave();
      }
    }
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [open, flushSave]);

  async function handleOpenChange(next: boolean) {
    if (next) return;
    await flushRef.current();
    onClose();
  }

  const typeLabel = objectType ?? object?.type;

  return (
    <Dialog open={open} onOpenChange={(next) => void handleOpenChange(next)}>
      <DialogContent
        showCloseButton
        className="flex h-[min(88vh,900px)] w-[min(920px,calc(100%-2rem))] max-w-none flex-col gap-0 overflow-hidden p-0 sm:max-w-none"
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-3">
          <div className="flex min-w-0 items-center gap-2">
            {typeLabel ? (
              <Badge
                variant="secondary"
                className="font-mono text-[0.65rem] uppercase"
              >
                {typeLabel}
              </Badge>
            ) : null}
            <div className="min-w-0">
              <DialogTitle className="truncate text-base font-semibold">
                {t("docEditor.title")}
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground">
                {t("docEditor.subtitle")}
              </DialogDescription>
            </div>
          </div>
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            {saving ? (
              <>
                <LoaderCircle className="size-3.5 animate-spin" />
                {t("inline.saving")}
              </>
            ) : (
              <>
                <Check className="size-3.5 text-primary" />
                {t("inline.saved")}
              </>
            )}
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void handleOpenChange(false)}
            >
              {t("inline.done")}
            </Button>
          </div>
        </div>

        {conflict && (
          <div
            className="grid gap-2 border-b border-destructive/30 bg-destructive/5 px-5 py-3"
            role="alert"
          >
            <p className="text-sm">{t("editor.conflictBody")}</p>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={reloadRemote}
              >
                {t("editor.loadRemote")}
              </Button>
              <Button type="button" size="sm" onClick={keepLocalAndRebase}>
                {t("editor.keepMine")}
              </Button>
            </div>
          </div>
        )}

        {loading || !objectId || revision == null ? (
          <div className="flex flex-1 items-center justify-center gap-2 text-muted-foreground">
            <LoaderCircle className="size-4 animate-spin" />
            {t("editor.loading")}
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="border-b border-border px-5 py-4">
              <Input
                value={title}
                disabled={Boolean(conflict)}
                onChange={(e) => setTitle(e.target.value)}
                onBlur={() => void flushSave()}
                placeholder={t("editor.fieldTitle")}
                className="h-auto border-0 bg-transparent px-0 text-2xl font-semibold tracking-tight shadow-none focus-visible:ring-0"
              />
            </div>
            <div className="min-h-0 flex-1 overflow-auto px-2 pb-4 pt-1">
              <MarkdownEditor
                editorKey={`${objectId}:${editorSession}`}
                initialMarkdown={body}
                readonly={Boolean(conflict)}
                onMarkdownChange={setBody}
                onBlur={() => void flushSave()}
                variant="document"
                className="h-full min-h-[28rem]"
              />
            </div>
            <p className="border-t border-border px-5 py-2 text-xs text-muted-foreground">
              {t("docEditor.hints")}
            </p>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
