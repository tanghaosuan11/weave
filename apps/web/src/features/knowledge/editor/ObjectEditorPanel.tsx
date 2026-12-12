import { useRef, type RefObject } from "react";
import {
  resolveObjectAnnotations,
  type KnowledgeObject,
} from "@thinking/core";
import { Bot, Paperclip } from "lucide-react";
import { useCanvasUI } from "../../../state/canvas-ui";
import { useI18n } from "../../../i18n";
import {
  objectTypeAccent,
  objectTypeIcon,
  objectTypeLabelKey,
} from "../object-type-meta";
import { httpAttachmentPort } from "../attachments/port";
import { MarkdownEditor } from "./MarkdownEditor";
import { useObjectSaveController } from "./use-object-save-controller";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";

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

  const open = Boolean(editingObjectId);

  async function handleOpenChange(next: boolean) {
    if (next) return;
    await flushSave();
    setEditingObject(null);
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

  return (
    <Sheet open={open} onOpenChange={(next) => void handleOpenChange(next)}>
      <SheetContent
        side="right"
        className="w-full gap-0 p-0 sm:max-w-md"
        showCloseButton
      >
        {!editingObjectId || loading || !object || revision == null ? (
          <div className="flex h-full items-center justify-center p-6 text-sm text-muted-foreground">
            {t("editor.loading")}
          </div>
        ) : (
          <InspectorBody
            object={object}
            title={title}
            body={body}
            conflict={Boolean(conflict)}
            editorSession={editorSession}
            setTitle={setTitle}
            setBody={setBody}
            flushSave={flushSave}
            keepLocalAndRebase={keepLocalAndRebase}
            reloadRemote={reloadRemote}
            fileInputRef={fileInputRef}
            onPickFile={() => fileInputRef.current?.click()}
            onFileChange={(file) => void attachFile(file)}
          />
        )}
      </SheetContent>
    </Sheet>
  );
}

function InspectorBody({
  object,
  title,
  body,
  conflict,
  editorSession,
  setTitle,
  setBody,
  flushSave,
  keepLocalAndRebase,
  reloadRemote,
  fileInputRef,
  onPickFile,
  onFileChange,
}: {
  object: KnowledgeObject;
  title: string;
  body: string;
  conflict: boolean;
  editorSession: number;
  setTitle: (value: string) => void;
  setBody: (value: string) => void;
  flushSave: () => Promise<string | null>;
  keepLocalAndRebase: () => void;
  reloadRemote: () => void;
  fileInputRef: RefObject<HTMLInputElement | null>;
  onPickFile: () => void;
  onFileChange: (file: File) => void;
}) {
  const { t } = useI18n();
  const TypeIcon = objectTypeIcon(object.type);
  const accent = objectTypeAccent(object.type);
  const annotations = resolveObjectAnnotations(object);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <SheetHeader className="border-b border-border/80">
        <Badge
          variant="secondary"
          className="w-fit gap-1 font-medium"
          style={{
            background: `color-mix(in oklch, ${accent} 12%, transparent)`,
            color: accent,
          }}
        >
          <TypeIcon className="size-3" />
          {t(objectTypeLabelKey(object.type))}
        </Badge>
        <SheetTitle>{t("editor.titleHeading")}</SheetTitle>
        <SheetDescription>{t("editor.empty")}</SheetDescription>
      </SheetHeader>

      <div className="flex min-h-0 flex-1 flex-col gap-3 p-4">
        <div className="flex items-center justify-between gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="rounded-md"
            disabled={conflict}
            onClick={onPickFile}
          >
            <Paperclip data-icon="inline-start" />
            {t("editor.attach")}
          </Button>
          <input
            ref={fileInputRef}
            type="file"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onFileChange(file);
              e.currentTarget.value = "";
            }}
          />
        </div>

        {conflict && (
          <div
            className="grid gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3"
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

        <div className="grid gap-1.5">
          <Label htmlFor="object-title">{t("editor.fieldTitle")}</Label>
          <Input
            id="object-title"
            value={title}
            disabled={conflict}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={() => void flushSave()}
            className="rounded-md"
          />
        </div>

        <Separator />

        <div className="grid min-h-0 flex-1 gap-1.5">
          <Label>{t("editor.fieldBody")}</Label>
          <ScrollArea className="min-h-0 flex-1 rounded-md border border-border/80">
            <div className="p-1">
              <MarkdownEditor
                editorKey={`${object.id}:${editorSession}`}
                initialMarkdown={body}
                readonly={conflict}
                onMarkdownChange={setBody}
                onBlur={() => void flushSave()}
                variant="panel"
                className="min-h-[12rem]"
              />
            </div>
            {annotations.length > 0 && (
              <div className="grid gap-2 border-t border-border/70 p-2">
                <div className="flex items-center gap-1.5 text-[0.65rem] font-medium tracking-wide text-muted-foreground uppercase">
                  <Bot className="size-3" />
                  {t("editor.aiAdditions")}
                </div>
                {annotations.map((annotation) => (
                  <div
                    key={annotation.id}
                    className="rounded-md border border-border/70 bg-muted/30 px-2 py-1.5 text-xs leading-relaxed"
                  >
                    <div className="mb-1 text-[0.62rem] font-medium text-muted-foreground">
                      {t("editor.aiAddition")}
                    </div>
                    <div className="whitespace-pre-wrap">{annotation.text}</div>
                  </div>
                ))}
              </div>
            )}
          </ScrollArea>
        </div>
      </div>
    </div>
  );
}
