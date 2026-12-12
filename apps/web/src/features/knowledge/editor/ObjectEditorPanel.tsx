import { useRef } from "react";
import { Paperclip, X } from "lucide-react";
import { useCanvasUI } from "../../../state/canvas-ui";
import { useI18n } from "../../../i18n";
import { httpAttachmentPort } from "../attachments/port";
import { MarkdownEditor } from "./MarkdownEditor";
import { useObjectSaveController } from "./use-object-save-controller";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";

export function ObjectEditorPanel() {
  const { t } = useI18n();
  const editingObjectId = useCanvasUI((s) => s.editingObjectId);
  const workspaceId = useCanvasUI((s) => s.workspaceId);
  const setEditingObject = useCanvasUI((s) => s.setEditingObject);
  const setLastError = useCanvasUI((s) => s.setLastError);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const {
    object,
    title,
    body,
    revision,
    conflict,
    editorSession,
    loading,
    setTitle,
    setBody,
    flushSave,
    keepLocalAndRebase,
    reloadRemote,
    applyAttachmentSnippet,
  } = useObjectSaveController(editingObjectId);

  if (!editingObjectId) {
    return (
      <aside className="flex min-h-0 flex-col justify-center border-l border-border bg-card/70 p-6 text-sm text-muted-foreground backdrop-blur-md max-[1100px]:max-h-[40vh] max-[1100px]:border-t max-[1100px]:border-l-0">
        <p>{t("editor.empty")}</p>
      </aside>
    );
  }

  if (loading || !object || revision == null) {
    return (
      <aside className="flex min-h-0 flex-col border-l border-border bg-card/70 p-6 text-muted-foreground backdrop-blur-md">
        {t("editor.loading")}
      </aside>
    );
  }

  async function attachFile(file: File) {
    if (!workspaceId || conflict) return;
    try {
      const meta = await httpAttachmentPort.upload(file, workspaceId);
      const snippet = httpAttachmentPort.toMarkdownRef(meta);
      applyAttachmentSnippet(snippet);
    } catch (error) {
      setLastError(
        error instanceof Error ? error.message : t("editor.uploadFailed"),
      );
    }
  }

  async function handleClose() {
    await flushSave();
    setEditingObject(null);
  }

  return (
    <aside className="flex min-h-0 flex-col gap-3 border-l border-border bg-card/80 p-4 backdrop-blur-md max-[1100px]:max-h-[40vh] max-[1100px]:border-t max-[1100px]:border-l-0">
      <header className="flex items-start justify-between gap-3">
        <div>
          <Badge
            variant="secondary"
            className="mb-1 font-mono text-[0.65rem] uppercase"
          >
            {object.type}
          </Badge>
          <h2 className="text-base font-semibold tracking-tight">
            {t("editor.titleHeading")}
          </h2>
        </div>
        <div className="flex shrink-0 gap-1">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={Boolean(conflict)}
            onClick={() => fileInputRef.current?.click()}
          >
            <Paperclip data-icon="inline-start" />
            {t("editor.attach")}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={() => void handleClose()}
          >
            <X />
            <span className="sr-only">{t("editor.close")}</span>
          </Button>
        </div>
        <input
          ref={fileInputRef}
          type="file"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void attachFile(file);
            e.currentTarget.value = "";
          }}
        />
      </header>

      {conflict && (
        <div
          className="grid gap-2 rounded-xl border border-destructive/30 bg-destructive/5 p-3"
          role="alert"
        >
          <p className="text-sm">{t("editor.conflictBody")}</p>
          <div className="flex flex-wrap justify-end gap-2">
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

      <div className="grid gap-2">
        <Label htmlFor="object-title">{t("editor.fieldTitle")}</Label>
        <Input
          id="object-title"
          value={title}
          disabled={Boolean(conflict)}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={() => void flushSave()}
        />
      </div>

      <Separator />

      <div className="grid min-h-0 flex-1 gap-2">
        <Label>{t("editor.fieldBody")}</Label>
        <ScrollArea className="min-h-0 flex-1 rounded-xl border border-border">
          <div className="p-1">
            <MarkdownEditor
              editorKey={`${object.id}:${editorSession}`}
              initialMarkdown={body}
              readonly={Boolean(conflict)}
              onMarkdownChange={setBody}
              onBlur={() => void flushSave()}
            />
          </div>
        </ScrollArea>
      </div>
    </aside>
  );
}
