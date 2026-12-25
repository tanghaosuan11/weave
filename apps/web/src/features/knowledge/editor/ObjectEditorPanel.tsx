import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import {
  activeObjectAnnotations,
  resolveObjectDetails,
  type Discussion,
  type KnowledgeObject,
  type KnowledgeSource,
  type Message,
  type ObjectAnnotation,
} from "@thinking/core";
import {
  Bot,
  Eye,
  FileText,
  History,
  Link2,
  LoaderCircle,
  MessageSquare,
  Pencil,
  Paperclip,
  Plus,
  Trash2,
  X,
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
  relationTypeLabelKey,
} from "../object-type-meta";
import { httpAttachmentPort } from "../attachments/port";
import { MarkdownEditor } from "./MarkdownEditor";
import { MarkdownPreview } from "../MarkdownPreview";
import { useObjectSaveController } from "./use-object-save-controller";
import { ObjectTraceDialog } from "../trace/ObjectTraceDialog";
import { SourceMessagesButton } from "../../provenance/SourceMessagesButton";
import { AnnotationDetailDialog } from "../../provenance/AnnotationDetailDialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Textarea } from "@/components/ui/textarea";
import { CardIdentity } from "../../canvas/nodes/card/CardIdentity";
import { CardStatus } from "../../canvas/nodes/card/CardSignals";
import { hasSemanticFields, SemanticFields } from "../../canvas/nodes/card/SemanticFields";
import { useBoardSnapshot } from "../../canvas/hooks/use-board-snapshot";
import { plainTextPreview } from "../card-summary";

export function ObjectEditorPanel() {
  const { t } = useI18n();
  const editingObjectId = useCanvasUI((s) => s.editingObjectId);
  const activeAuxPanel = useCanvasUI((s) => s.activeAuxPanel);
  const workspaceId = useCanvasUI((s) => s.workspaceId);
  const setLastError = useCanvasUI((s) => s.setLastError);
  const setEditingObject = useCanvasUI((s) => s.setEditingObject);
  const closeAuxPanel = useCanvasUI((s) => s.closeAuxPanel);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const wasOpenRef = useRef(activeAuxPanel === "inspector");

  const {
    object,
    title,
    body,
    details,
    revision,
    conflict,
    editorSession,
    setTitle,
    setBody,
    setDetails,
    flushSave,
    refreshObject,
    keepLocalAndRebase,
    reloadRemote,
    applyAttachmentSnippet,
    endEditSession,
  } = useObjectSaveController(editingObjectId);

  useEffect(() => {
    const isOpen = activeAuxPanel === "inspector";
    const wasOpen = wasOpenRef.current;
    wasOpenRef.current = isOpen;
    if (!wasOpen || isOpen) return;
    void flushSave();
    endEditSession();
    if (useCanvasUI.getState().editingObjectId) {
      setEditingObject(null);
    }
  }, [activeAuxPanel, endEditSession, flushSave, setEditingObject]);

  async function handleClose() {
    await flushSave();
    endEditSession();
    setEditingObject(null);
    closeAuxPanel();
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

  if (!editingObjectId) {
    return (
      <div className="flex h-full min-h-0 flex-col items-center justify-center gap-2 p-6 text-center text-sm text-muted-foreground">
        <FileText className="size-5 opacity-45" />
        <p className="max-w-56 leading-relaxed">
          {t("panel.inspectorEmpty")}
        </p>
      </div>
    );
  }

  if (!object || revision == null) {
    return (
      <div className="flex h-full min-h-0 items-center justify-center p-6 text-sm text-muted-foreground">
        <LoaderCircle className="mr-2 size-4 animate-spin" />
        {t("editor.loading")}
      </div>
    );
  }

  return (
    <InspectorBody
      object={object}
      title={title}
      body={body}
      details={details ?? object.details}
      conflict={Boolean(conflict)}
      editorSession={editorSession}
      setTitle={setTitle}
      setBody={setBody}
      setDetails={setDetails}
      flushSave={flushSave}
      refreshObject={refreshObject}
      keepLocalAndRebase={keepLocalAndRebase}
      reloadRemote={reloadRemote}
      fileInputRef={fileInputRef}
      onPickFile={() => fileInputRef.current?.click()}
      onFileChange={(file) => void attachFile(file)}
      onClose={() => void handleClose()}
    />
  );
}

function InspectorBody({
  object,
  title,
  body,
  details,
  conflict,
  editorSession,
  setTitle,
  setBody,
  setDetails,
  flushSave,
  refreshObject,
  keepLocalAndRebase,
  reloadRemote,
  fileInputRef,
  onPickFile,
  onFileChange,
  onClose,
}: {
  object: KnowledgeObject;
  title: string;
  body: string;
  details: KnowledgeObject["details"];
  conflict: boolean;
  editorSession: number;
  setTitle: (value: string) => void;
  setBody: (value: string) => void;
  setDetails: (value: KnowledgeObject["details"]) => void;
  flushSave: () => Promise<string | null>;
  refreshObject: () => Promise<string | null>;
  keepLocalAndRebase: () => void;
  reloadRemote: () => void;
  fileInputRef: RefObject<HTMLInputElement | null>;
  onPickFile: () => void;
  onFileChange: (file: File) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const activeBoardId = useCanvasUI((s) => s.activeBoardId);
  const setSelection = useCanvasUI((s) => s.setSelection);
  const requestFocusPlacements = useCanvasUI(
    (s) => s.requestFocusPlacements,
  );
  const setEditingPlacement = useCanvasUI((s) => s.setEditingPlacement);
  const setActiveTool = useCanvasUI((s) => s.setActiveTool);
  const closeAuxPanel = useCanvasUI((s) => s.closeAuxPanel);
  const { snapshot } = useBoardSnapshot(activeBoardId);
  const [traceOpen, setTraceOpen] = useState(false);
  const [bodyMode, setBodyMode] = useState<"edit" | "preview">("edit");
  const resolvedDetails = resolveObjectDetails(object.type, details);
  const placement = snapshot?.placements.find(
    (item) => item.object.id === object.id,
  );
  const relations = useMemo(() => {
    if (!snapshot) return [];
    return snapshot.relations.filter(
      (relation) =>
        relation.sourceObjectId === object.id ||
        relation.targetObjectId === object.id,
    );
  }, [snapshot, object.id]);
  const bodyPreview = plainTextPreview(body, 220);

  function locateObject(objectId: string) {
    const target = snapshot?.placements.find(
      (item) => item.object.id === objectId,
    );
    if (!target) return;
    setSelection([target.placement.id]);
    requestFocusPlacements([target.placement.id]);
    closeAuxPanel();
  }

  function editBodyInCanvas() {
    if (!placement) return;
    setSelection([placement.placement.id]);
    requestFocusPlacements([placement.placement.id]);
    setEditingPlacement(placement.placement.id);
  }

  function startRelationFromHere() {
    if (!placement) return;
    setSelection([placement.placement.id]);
    setActiveTool("connect");
    closeAuxPanel();
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-14 shrink-0 items-center gap-2 border-b border-border/70 px-3 pl-5">
        <div className="min-w-0 flex-1">
          <CardIdentity
            objectType={object.type}
            status={
              <CardStatus
                details={resolvedDetails}
                objectType={object.type}
              />
            }
          />
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          className="size-7 shrink-0 rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
          aria-label={t("panel.close")}
          title={t("panel.close")}
          onClick={onClose}
        >
          <X className="size-3.5" />
        </Button>
      </div>

      <ScrollArea className="min-h-0 min-w-0 flex-1">
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4 px-5 py-4">
          <div>
            <h2 className="text-[17px] leading-[1.45] font-[620] tracking-[-0.015em] break-words text-[color:var(--card-title)]">
              {title.trim() || object.title || t("card.untitled")}
            </h2>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[10.5px] text-muted-foreground">
              <span className="inline-flex items-center gap-1">
                <Link2 className="size-3" />
                {t("card.relationshipCount", { n: relations.length })}
              </span>
              <span aria-hidden>·</span>
              <span>{t("panel.inspectorSubline")}</span>
            </div>
          </div>

          {conflict && (
            <div
              className="grid gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3"
              role="alert"
            >
              <p className="text-xs">{t("editor.conflictBody")}</p>
              <div className="flex flex-wrap justify-end gap-1.5">
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={reloadRemote}
                >
                  {t("editor.loadRemote")}
                </Button>
                <Button type="button" size="xs" onClick={keepLocalAndRebase}>
                  {t("editor.keepMine")}
                </Button>
              </div>
            </div>
          )}

          <section className="min-w-0">
            <div className="mb-1.5 text-[10.5px] font-semibold tracking-[0.075em] text-muted-foreground uppercase">
              {t("panel.structuredProperties")}
            </div>
            <div className="border-t border-border/70">
              <div className="flex min-h-9 items-center gap-2 border-b border-border/70 py-2 text-xs">
                <span className="w-[86px] shrink-0 text-[11px] text-muted-foreground">
                  {t("panel.fieldType")}
                </span>
                <span className="text-foreground/80">
                  {t(objectTypeLabelKey(object.type))}
                </span>
              </div>
              {hasSemanticFields(object.type) ? (
                <div
                  className="py-2.5"
                  onBlur={() => void flushSave()}
                >
                  <SemanticFields
                    objectType={object.type}
                    details={resolvedDetails}
                    disabled={conflict}
                    onChange={(next) => setDetails(next)}
                  />
                </div>
              ) : (
                <div className="border-b border-border/70 py-2 text-[11.5px] text-muted-foreground">
                  {t("panel.noStructuredProperties")}
                </div>
              )}
            </div>
          </section>

          <section className="min-w-0">
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <span className="text-[10.5px] font-semibold tracking-[0.075em] text-muted-foreground uppercase">
                {t("panel.relations")}
              </span>
              <button
                type="button"
                disabled={!placement}
                className="inline-flex items-center gap-1 text-[10.5px] text-muted-foreground transition-colors hover:text-foreground disabled:opacity-40"
                onClick={startRelationFromHere}
              >
                {t("panel.addRelation")}
                <Plus className="size-3" />
              </button>
            </div>
            <div className="border-t border-border/70">
              {relations.length === 0 ? (
                <div className="border-b border-border/70 py-2.5 text-[11.5px] text-muted-foreground">
                  {t("panel.noRelations")}
                </div>
              ) : (
                relations.map((relation) => {
                  const otherId =
                    relation.sourceObjectId === object.id
                      ? relation.targetObjectId
                      : relation.sourceObjectId;
                  const other = snapshot?.placements.find(
                    (item) => item.object.id === otherId,
                  );
                  if (!other) return null;
                  const OtherIcon = objectTypeIcon(other.object.type);
                  const otherAccent = objectTypeAccent(other.object.type);
                  return (
                    <button
                      key={relation.id}
                      type="button"
                      className="flex min-h-10 w-full min-w-0 items-center gap-2 border-b border-border/70 py-1.5 text-left transition-colors hover:text-foreground"
                      onClick={() => locateObject(otherId)}
                    >
                      <span
                        className="grid size-[18px] shrink-0 place-items-center rounded-[6px]"
                        style={{
                          color: otherAccent,
                          backgroundColor: `color-mix(in srgb, ${otherAccent} 12%, var(--card))`,
                        }}
                        aria-hidden
                      >
                        <OtherIcon className="size-3" />
                      </span>
                      <span className="min-w-0 flex-1 truncate text-xs text-foreground/85">
                        {other.object.title || t("card.untitled")}
                      </span>
                      <span className="shrink-0 text-[10.5px] text-muted-foreground">
                        {t(relationTypeLabelKey(relation.type))}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </section>

          <section className="min-w-0">
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[10.5px] font-semibold tracking-[0.075em] text-muted-foreground uppercase">
                {t("panel.sourcesAndTrail")}
              </span>
              <div className="flex items-center gap-1">
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  className="h-6 gap-1 rounded-md px-2 text-[10.5px]"
                  onClick={() => setTraceOpen(true)}
                >
                  <History className="size-3" />
                  {t("editor.trace")}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  className="h-6 gap-1 rounded-md px-2 text-[10.5px]"
                  disabled={conflict}
                  onClick={onPickFile}
                >
                  <Paperclip className="size-3" />
                  {t("editor.attach")}
                </Button>
              </div>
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
            <SourceList object={object} />
            <AnnotationList
              object={object}
              flushSave={flushSave}
              refreshObject={refreshObject}
            />
          </section>

          <section className="min-w-0 border-t border-border/70 pt-3">
            <div className="text-[10.5px] font-semibold tracking-[0.075em] text-muted-foreground uppercase">
              {t("panel.contentSummary")}
            </div>
            <p className="mt-2 line-clamp-4 text-xs leading-[1.7] text-[color:var(--card-body)]">
              {bodyPreview || t("card.bodyHint")}
            </p>
            <div className="mt-2.5 flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="xs"
                className="h-7 gap-1 rounded-md px-2.5 text-[11px]"
                disabled={!placement || conflict}
                onClick={editBodyInCanvas}
              >
                <Pencil className="size-3" />
                {t("panel.editInCanvas")}
              </Button>
            </div>
            <p className="mt-2 text-[10.5px] leading-relaxed text-muted-foreground">
              {t("panel.editInCanvasHint")}
            </p>

            <details className="mt-3 rounded-lg border border-border/70 bg-muted/15">
              <summary className="cursor-pointer px-2.5 py-2 text-[11px] font-medium text-muted-foreground">
                {t("panel.advancedEditor")}
              </summary>
              <div className="grid gap-3 border-t border-border/60 p-2.5">
                <div className="grid gap-1">
                  <Label htmlFor="object-title" className="text-[11px]">
                    {t("editor.fieldTitle")}
                  </Label>
                  <Input
                    id="object-title"
                    value={title}
                    disabled={conflict}
                    onChange={(e) => setTitle(e.target.value)}
                    onBlur={() => void flushSave()}
                    className="h-8 rounded-md text-xs"
                  />
                </div>
                <div className="grid gap-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <Label className="text-[11px]">{t("editor.fieldBody")}</Label>
                    <div className="flex items-center gap-0.5 rounded-md border border-border/70 bg-muted/30 p-0.5">
                      <Button
                        type="button"
                        variant={bodyMode === "edit" ? "secondary" : "ghost"}
                        size="xs"
                        className="h-6 rounded px-1.5 text-[10.5px]"
                        onClick={() => setBodyMode("edit")}
                      >
                        <Pencil className="size-3" />
                        {t("editor.edit")}
                      </Button>
                      <Button
                        type="button"
                        variant={bodyMode === "preview" ? "secondary" : "ghost"}
                        size="xs"
                        className="h-6 rounded px-1.5 text-[10.5px]"
                        onClick={() => setBodyMode("preview")}
                      >
                        <Eye className="size-3" />
                        {t("editor.preview")}
                      </Button>
                    </div>
                  </div>
                  <div className="max-h-72 overflow-y-auto rounded-md border border-border/70 bg-card">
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
                  </div>
                </div>
              </div>
            </details>
          </section>
        </div>
      </ScrollArea>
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
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-2 border-t border-border/70 py-3">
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
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-1.5">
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
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-2 border-t border-border/70 py-3">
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
