import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import {
  activeObjectAnnotations,
  type Discussion,
  type KnowledgeObject,
  type KnowledgeSource,
  type Message,
  type ObjectAnnotation,
} from "@thinking/core";
import {
  Bot,
  Eye,
  History,
  LoaderCircle,
  MessageSquare,
  Pencil,
  Paperclip,
  Trash2,
} from "lucide-react";
import { dispatch } from "../../../app/commands";
import { describeCommandError } from "../../../app/command-result";
import { api } from "../../../infrastructure/http/api";
import { useConfirm } from "../../../components/confirm-dialog";
import { useCanvasUI } from "../../../state/canvas-ui";
import { useI18n } from "../../../i18n";
import {
  objectTypeAccent,
  objectTypeIcon,
  objectTypeLabelKey,
} from "../object-type-meta";
import { httpAttachmentPort } from "../attachments/port";
import { MarkdownEditor } from "./MarkdownEditor";
import { MarkdownPreview } from "../MarkdownPreview";
import { useObjectSaveController } from "./use-object-save-controller";
import { ObjectTraceDialog } from "../trace/ObjectTraceDialog";
import { SourceMessagesButton } from "../../provenance/SourceMessagesButton";
import { AnnotationDetailDialog } from "../../provenance/AnnotationDetailDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";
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
    refreshObject,
    keepLocalAndRebase,
    reloadRemote,
    applyAttachmentSnippet,
    endEditSession,
  } = useObjectSaveController(editingObjectId);

  const open = Boolean(editingObjectId);

  async function handleOpenChange(next: boolean) {
    if (next) return;
    await flushSave();
    endEditSession();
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
            refreshObject={refreshObject}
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
  refreshObject,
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
  refreshObject: () => Promise<string | null>;
  keepLocalAndRebase: () => void;
  reloadRemote: () => void;
  fileInputRef: RefObject<HTMLInputElement | null>;
  onPickFile: () => void;
  onFileChange: (file: File) => void;
}) {
  const { t } = useI18n();
  const TypeIcon = objectTypeIcon(object.type);
  const accent = objectTypeAccent(object.type);
  const activeBoardId = useCanvasUI((s) => s.activeBoardId);
  const [traceOpen, setTraceOpen] = useState(false);
  const [bodyMode, setBodyMode] = useState<"edit" | "preview">("edit");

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
            onClick={() => setTraceOpen(true)}
          >
            <History data-icon="inline-start" />
            {t("editor.trace")}
          </Button>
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
          <div className="flex items-center justify-between gap-2">
            <Label>{t("editor.fieldBody")}</Label>
            <div className="flex items-center gap-0.5 rounded-md border border-border/70 bg-muted/30 p-0.5">
              <Button
                type="button"
                variant={bodyMode === "edit" ? "secondary" : "ghost"}
                size="xs"
                className="h-6 rounded px-1.5 text-[0.66rem]"
                onClick={() => setBodyMode("edit")}
              >
                <Pencil className="size-3" />
                {t("editor.edit")}
              </Button>
              <Button
                type="button"
                variant={bodyMode === "preview" ? "secondary" : "ghost"}
                size="xs"
                className="h-6 rounded px-1.5 text-[0.66rem]"
                onClick={() => setBodyMode("preview")}
              >
                <Eye className="size-3" />
                {t("editor.preview")}
              </Button>
            </div>
          </div>
          <ScrollArea className="min-h-0 flex-1 rounded-md border border-border/80">
            {bodyMode === "edit" ? (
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
            ) : (
              <div className="p-3">
                <MarkdownPreview
                  markdown={body}
                  title={title}
                  interactive
                  className="min-h-24"
                />
              </div>
            )}
            <AnnotationList
              object={object}
              flushSave={flushSave}
              refreshObject={refreshObject}
            />
            <SourceList object={object} />
          </ScrollArea>
        </div>
      </div>
      <ObjectTraceDialog
        open={traceOpen}
        onOpenChange={setTraceOpen}
        objectId={object.id}
        objectTitle={object.title}
        boardId={activeBoardId}
      />
    </div>
  );
}

function SourceList({ object }: { object: KnowledgeObject }) {
  const { t } = useI18n();
  const activeBoardId = useCanvasUI((s) => s.activeBoardId);
  const setActiveBoard = useCanvasUI((s) => s.setActiveBoard);
  const setEditingObject = useCanvasUI((s) => s.setEditingObject);
  const setActiveDiscussionId = useCanvasUI(
    (s) => s.setActiveDiscussionId,
  );
  const setDiscussionOpen = useCanvasUI((s) => s.setDiscussionOpen);
  const requestDiscussionFocus = useCanvasUI(
    (s) => s.requestDiscussionFocus,
  );
  const [details, setDetails] = useState<
    Record<
      string,
      { discussion: Discussion | null; message: Message | null }
    >
  >({});
  const [loading, setLoading] = useState(false);

  const sources = useMemo(() => {
    const seen = new Set<string>();
    return (object.sources ?? []).filter((source) => {
      const key = `${source.discussionId}:${source.messageId}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [object.sources]);
  const sourceKey = sources
    .map((source) => `${source.discussionId}:${source.messageId}`)
    .join("|");

  useEffect(() => {
    if (sources.length === 0) {
      setDetails({});
      return;
    }
    let cancelled = false;
    setLoading(true);
    const discussionIds = [...new Set(sources.map((source) => source.discussionId))];
    void Promise.all(
      discussionIds.map(async (discussionId) => {
        const [discussion, messages] = await Promise.all([
          api.getDiscussion(discussionId).catch(() => null),
          api.listMessages(discussionId).catch(() => []),
        ]);
        return { discussionId, discussion, messages };
      }),
    )
      .then((results) => {
        if (cancelled) return;
        const next: typeof details = {};
        for (const source of sources) {
          const result = results.find(
            (item) => item.discussionId === source.discussionId,
          );
          next[`${source.discussionId}:${source.messageId}`] = {
            discussion: result?.discussion ?? null,
            message:
              result?.messages.find(
                (message) => message.id === source.messageId,
              ) ?? null,
          };
        }
        setDetails(next);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // sourceKey captures the source set; the object array is rebuilt by the editor.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceKey]);

  async function openSource(source: KnowledgeSource) {
    const key = `${source.discussionId}:${source.messageId}`;
    const discussion =
      details[key]?.discussion ??
      (await api.getDiscussion(source.discussionId).catch(() => null));
    if (!discussion) return;
    setEditingObject(null);
    if (discussion.boardId !== activeBoardId) {
      setActiveBoard(discussion.boardId);
    }
    setActiveDiscussionId(discussion.id);
    setDiscussionOpen(true);
    requestDiscussionFocus(discussion.id, source.messageId);
  }

  return (
    <div className="mt-4 grid gap-2 border-t border-border/70 px-3.5 py-3">
      <div className="flex items-center gap-1.5 text-[0.65rem] font-semibold tracking-wide text-muted-foreground uppercase">
        <MessageSquare className="size-3.5" />
        {t("editor.sources")}
        {sources.length > 0 && (
          <span className="font-normal normal-case text-muted-foreground/70">
            ({sources.length})
          </span>
        )}
      </div>
      {sources.length === 0 ? (
        <p className="text-xs leading-relaxed text-muted-foreground">
          {object.origin.type === "user"
            ? t("editor.sourceUserCreated")
            : t("editor.noSources")}
        </p>
      ) : loading && Object.keys(details).length === 0 ? (
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <LoaderCircle className="size-3 animate-spin" />
          {t("editor.sourcesLoading")}
        </p>
      ) : (
        <div className="grid gap-1.5">
          {sources.map((source) => {
            const key = `${source.discussionId}:${source.messageId}`;
            const detail = details[key];
            const excerpt = detail?.message?.content
              .replace(/\s+/g, " ")
              .trim()
              .slice(0, 140);
            return (
              <button
                key={key}
                type="button"
                className="grid gap-0.5 rounded-lg border border-border/70 bg-card px-2.5 py-2 text-left transition-colors hover:border-primary/30 hover:bg-primary/[0.03]"
                onClick={() => void openSource(source)}
              >
                <span className="truncate text-xs font-medium">
                  {detail?.discussion?.title ??
                    t("editor.sourceDiscussionUnavailable")}
                </span>
                <span className="line-clamp-2 text-[0.68rem] leading-relaxed text-muted-foreground">
                  {detail?.message
                    ? `${detail.message.role === "user" ? t("discussion.roleUser") : t("discussion.roleAssistant")} · ${excerpt}`
                    : t("editor.sourceMessageUnavailable")}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function AnnotationList({
  object,
  flushSave,
  refreshObject,
}: {
  object: KnowledgeObject;
  flushSave: () => Promise<string | null>;
  refreshObject: () => Promise<string | null>;
}) {
  const { t } = useI18n();
  const confirmDialog = useConfirm();
  const setLastError = useCanvasUI((s) => s.setLastError);
  const annotations = activeObjectAnnotations(object);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [traceAnnotationId, setTraceAnnotationId] = useState<string | null>(
    null,
  );
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setEditingId(null);
    setDraft("");
    setError(null);
  }, [object.id]);

  if (annotations.length === 0) return null;

  function beginEdit(annotation: ObjectAnnotation) {
    setEditingId(annotation.id);
    setDraft(annotation.text);
    setError(null);
  }

  function cancelEdit() {
    setEditingId(null);
    setDraft("");
    setError(null);
  }

  async function saveEdit(annotation: ObjectAnnotation) {
    const text = draft.trim();
    if (!text) {
      setError(t("editor.annotationEmpty"));
      return;
    }
    const revision = await flushSave();
    if (!revision) return;
    setBusy(true);
    const result = await dispatch({
      type: "update_object_annotation",
      objectId: object.id,
      annotationId: annotation.id,
      expectedRevision: revision,
      text,
    });
    setBusy(false);
    if (!result.ok) {
      setLastError(describeCommandError(result.error));
      return;
    }
    await refreshObject();
    cancelEdit();
  }

  async function removeAnnotation(annotation: ObjectAnnotation) {
    const ok = await confirmDialog({
      title: t("editor.removeAnnotationConfirm"),
      confirmLabel: t("common.remove"),
      destructive: true,
    });
    if (!ok) return;
    const revision = await flushSave();
    if (!revision) return;
    setBusy(true);
    const result = await dispatch({
      type: "remove_object_annotation",
      objectId: object.id,
      annotationId: annotation.id,
      expectedRevision: revision,
    });
    setBusy(false);
    if (!result.ok) {
      setLastError(describeCommandError(result.error));
      return;
    }
    await refreshObject();
    if (editingId === annotation.id) cancelEdit();
  }

  return (
    <div className="grid gap-2 border-t border-border/70 p-2">
      <div className="flex items-center gap-1.5 text-[0.65rem] font-medium tracking-wide text-muted-foreground uppercase">
        <Bot className="size-3" />
        {t("editor.aiAdditions")}
      </div>
      {annotations.map((annotation) => {
        const editing = editingId === annotation.id;
        return (
          <div
            key={annotation.id}
            className="rounded-md border border-border/70 bg-muted/30 px-2 py-1.5 text-xs leading-relaxed"
          >
            <div className="mb-1 flex items-center justify-between gap-2">
              <span className="text-[0.62rem] font-medium text-muted-foreground">
                {annotation.editedAt
                  ? t("editor.aiAdditionEdited")
                  : t("editor.aiAddition")}
              </span>
              {!editing && (
                <div className="flex items-center gap-0.5">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    disabled={busy}
                    aria-label={t("trace.annotationTitle")}
                    title={t("trace.annotationTitle")}
                    onClick={() => setTraceAnnotationId(annotation.id)}
                  >
                    <History />
                  </Button>
                  {annotation.sources && annotation.sources.length > 0 && (
                    <SourceMessagesButton
                      sources={annotation.sources}
                      variant="outline"
                      className="h-5 px-1 text-[0.58rem]"
                    />
                  )}
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    disabled={busy}
                    aria-label={t("editor.editAnnotation")}
                    title={t("editor.editAnnotation")}
                    onClick={() => beginEdit(annotation)}
                  >
                    <Pencil />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    disabled={busy}
                    aria-label={t("editor.removeAnnotation")}
                    title={t("editor.removeAnnotation")}
                    onClick={() => void removeAnnotation(annotation)}
                  >
                    <Trash2 />
                  </Button>
                </div>
              )}
            </div>
            {editing ? (
              <div className="grid gap-1.5">
                <Textarea
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  rows={4}
                  className="min-h-20 resize-y text-xs"
                  disabled={busy}
                />
                {error && (
                  <p className="text-[0.68rem] text-destructive">{error}</p>
                )}
                <div className="flex justify-end gap-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    disabled={busy}
                    onClick={cancelEdit}
                  >
                    {t("editor.annotationCancel")}
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    disabled={busy}
                    onClick={() => void saveEdit(annotation)}
                  >
                    {t("editor.annotationSave")}
                  </Button>
                </div>
              </div>
            ) : (
              <div className="whitespace-pre-wrap">{annotation.text}</div>
            )}
            {!editing && annotation.originalText && (
              <details className="mt-1">
                <summary className="cursor-pointer text-[0.62rem] text-muted-foreground">
                  {t("editor.originalAiText")}
                </summary>
                <p className="mt-1 whitespace-pre-wrap text-[0.68rem] text-muted-foreground">
                  {annotation.originalText}
                </p>
              </details>
            )}
          </div>
        );
      })}
      <AnnotationDetailDialog
        open={Boolean(traceAnnotationId)}
        onOpenChange={(next) => {
          if (!next) setTraceAnnotationId(null);
        }}
        objectId={object.id}
        annotationId={traceAnnotationId ?? ""}
      />
    </div>
  );
}
