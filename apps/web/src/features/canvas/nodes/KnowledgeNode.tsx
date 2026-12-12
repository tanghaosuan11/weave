import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Handle, Position, type NodeProps, type Node } from "@xyflow/react";
import {
  Check,
  LoaderCircle,
  Paperclip,
  Settings2,
  Trash2,
} from "lucide-react";
import type { KnowledgeNodeData } from "../adapter/projector";
import {
  objectTypeAccent,
  objectTypeIcon,
  objectTypeLabelKey,
} from "../../knowledge/object-type-meta";
import { MarkdownEditor } from "../../knowledge/editor/MarkdownEditor";
import { MarkdownPreview } from "../../knowledge/MarkdownPreview";
import { useObjectSaveController } from "../../knowledge/editor/use-object-save-controller";
import { useCanvasUI } from "../../../state/canvas-ui";
import { useI18n } from "../../../i18n";
import { dispatch } from "../../../app/commands";
import { describeCommandError } from "../../../app/command-result";
import { useEditPointerGate } from "../hooks/use-edit-pointer-gate";
import { Button } from "@/components/ui/button";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { CardShell } from "./card/CardShell";
import { CardSignals } from "./card/CardSignals";
import { hasSemanticFields } from "./card/SemanticFields";
import { SemanticAttributesDialog } from "./card/SemanticAttributesDialog";

function KnowledgeNodeComponent({
  id,
  data,
  selected,
}: NodeProps<Node<KnowledgeNodeData, "knowledge">>) {
  const { t } = useI18n();
  const setFocusedPlacement = useCanvasUI((s) => s.setEditingPlacement);
  const setEditingObject = useCanvasUI((s) => s.setEditingObject);
  const setLastError = useCanvasUI((s) => s.setLastError);
  const focusedPlacementId = useCanvasUI((s) => s.editingPlacementId);
  const focused = focusedPlacementId === data.placementId;
  const Icon = objectTypeIcon(data.objectType);
  const accent = objectTypeAccent(data.objectType);
  const [attrsOpen, setAttrsOpen] = useState(false);
  const [bodyOverflows, setBodyOverflows] = useState(false);
  const [editingTitle, setEditingTitle] = useState(false);
  const bodySurfaceRef = useRef<HTMLDivElement | null>(null);
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const [focusPoint, setFocusPoint] = useState<{
    clientX: number;
    clientY: number;
  } | null>(null);

  const seed = useMemo(
    () => ({
      title: data.title,
      body: data.body,
      revision: data.objectRevision,
      details: data.details,
    }),
    [data.title, data.body, data.objectRevision, data.details],
  );

  const {
    title,
    body,
    details,
    conflict,
    editorSession,
    saving,
    setTitle,
    setBody,
    setDetails,
    flushSave,
    keepLocalAndRebase,
    reloadRemote,
  } = useObjectSaveController(data.objectId, seed, { remoteSync: false });

  const resolvedDetails = details ?? data.details;
  const editingBlocked = Boolean(conflict);
  const canEditAttrs = hasSemanticFields(data.objectType);
  const displayTitle = title.trim() || t("card.untitled");
  const bodyEmpty = !body.trim();

  useEffect(() => {
    const surface = bodySurfaceRef.current;
    if (!surface || focused) {
      setBodyOverflows(false);
      return;
    }
    const measure = () => {
      setBodyOverflows(surface.scrollHeight > surface.clientHeight + 1);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(surface);
    return () => observer.disconnect();
  }, [body, data.collapsed, focused]);

  useEffect(() => {
    if (!editingTitle) return;
    titleInputRef.current?.focus();
    titleInputRef.current?.select();
  }, [editingTitle]);

  useEffect(() => {
    if (!focused) setEditingTitle(false);
  }, [focused]);

  const beginBodyEdit = useCallback(
    (point: { clientX: number; clientY: number }) => {
      if (editingBlocked) return;
      setFocusedPlacement(data.placementId);
      setFocusPoint(point);
    },
    [data.placementId, editingBlocked, setFocusedPlacement],
  );

  const bodyGate = useEditPointerGate(beginBodyEdit);

  const beginTitleEdit = useCallback(() => {
    if (editingBlocked) return;
    setFocusedPlacement(data.placementId);
    setEditingTitle(true);
  }, [data.placementId, editingBlocked, setFocusedPlacement]);

  async function openAttachments() {
    await flushSave();
    setEditingObject(data.objectId);
  }

  async function removeFromBoard() {
    const ok = window.confirm(t("canvas.removeOne"));
    if (!ok) return;
    await flushSave();
    const result = await dispatch({
      type: "remove_placement",
      placementId: data.placementId,
      expectedRevision: data.placementRevision,
    });
    if (!result.ok) {
      setLastError(describeCommandError(result.error));
    }
  }

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div>
          <CardShell
            objectType={data.objectType}
            accent={accent}
            selected={selected}
            focused={focused}
            data-id={id}
          >
            <Handle
              type="source"
              id="s-right"
              position={Position.Right}
              className="node-handle"
              isConnectable
            />
            <Handle
              type="target"
              id="t-right"
              position={Position.Right}
              className="node-handle"
              isConnectable
            />
            <Handle
              type="source"
              id="s-left"
              position={Position.Left}
              className="node-handle"
              isConnectable
            />
            <Handle
              type="target"
              id="t-left"
              position={Position.Left}
              className="node-handle"
              isConnectable
            />

            <div className="knowledge-node__header">
              <div className="knowledge-node__type-row">
                <span className="knowledge-node__type-icon" aria-hidden>
                  <Icon />
                </span>
                <span className="knowledge-node__type">
                  {t(objectTypeLabelKey(data.objectType))}
                </span>

                <div className="knowledge-node__type-actions nodrag nopan">
                  {canEditAttrs && (
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          className="size-6 rounded-md"
                          onClick={(e) => {
                            e.stopPropagation();
                            setAttrsOpen(true);
                          }}
                        >
                          <Settings2 className="size-3" />
                          <span className="sr-only">
                            {t("card.semanticFields")}
                          </span>
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>{t("card.semanticFields")}</TooltipContent>
                    </Tooltip>
                  )}
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        className="size-6 rounded-md"
                        onClick={(e) => {
                          e.stopPropagation();
                          void openAttachments();
                        }}
                      >
                        <Paperclip className="size-3" />
                        <span className="sr-only">
                          {t("toolbar.attachments")}
                        </span>
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>{t("toolbar.attachments")}</TooltipContent>
                  </Tooltip>
                  <span className="knowledge-node__edit-status">
                    {saving ? (
                      <>
                        <LoaderCircle className="size-3 animate-spin" />
                        {t("inline.saving")}
                      </>
                    ) : (
                      <>
                        <Check className="size-3" />
                        {t("inline.saved")}
                      </>
                    )}
                  </span>
                </div>
              </div>

              {editingTitle ? (
                <input
                  ref={titleInputRef}
                  className="knowledge-node__title-input nodrag nopan"
                  value={title}
                  disabled={editingBlocked}
                  aria-label={t("editor.fieldTitle")}
                  onChange={(e) => setTitle(e.target.value)}
                  onBlur={() => {
                    setEditingTitle(false);
                    void flushSave();
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      (e.target as HTMLInputElement).blur();
                    }
                    if (e.key === "Escape") {
                      e.preventDefault();
                      setEditingTitle(false);
                    }
                  }}
                />
              ) : (
                <h3
                  className="knowledge-node__title"
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    beginTitleEdit();
                  }}
                >
                  {displayTitle}
                </h3>
              )}
            </div>

            {conflict && (
              <div className="knowledge-node__conflict nodrag nopan" role="alert">
                <p>{t("editor.conflictBody")}</p>
                <div className="flex justify-end gap-1">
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

            {!data.collapsed && (
              <div
                ref={bodySurfaceRef}
                className={cn(
                  "knowledge-node__body",
                  focused
                    ? "knowledge-node__body--editor knowledge-node__body--focused"
                    : "knowledge-node__body--preview",
                  !focused && bodyOverflows && "knowledge-node__body--clipped",
                )}
                onMouseDown={(e) => {
                  if (focused) e.stopPropagation();
                }}
              >
                {focused ? (
                  <MarkdownEditor
                    editorKey={`${data.objectId}:${editorSession}`}
                    initialMarkdown={body}
                    readonly={editingBlocked}
                    capturePointer
                    focusClientPoint={focusPoint}
                    onFocusClientPointApplied={() => setFocusPoint(null)}
                    onMarkdownChange={setBody}
                    onFocus={() => setFocusedPlacement(data.placementId)}
                    onBlur={() => void flushSave()}
                    variant="card"
                    className="knowledge-node__cm"
                  />
                ) : (
                  <>
                    <MarkdownPreview
                      markdown={body}
                      emptyLabel={
                        bodyEmpty ? t("card.bodyHint") : undefined
                      }
                    />
                    {!editingBlocked && (
                      <div
                        className="knowledge-node__edit-gate"
                        aria-hidden
                        onPointerDown={bodyGate.onPointerDown}
                      />
                    )}
                  </>
                )}
              </div>
            )}

            <CardSignals
              objectType={data.objectType}
              details={resolvedDetails}
              relationStats={data.relationStats}
            />
          </CardShell>
        </div>
      </ContextMenuTrigger>

      <ContextMenuContent className="min-w-44 rounded-xl">
        <ContextMenuItem
          className="gap-2 rounded-lg"
          onSelect={() => void openAttachments()}
        >
          <Paperclip className="size-3.5" />
          {t("cardMenu.openPanel")}
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem
          variant="destructive"
          className="gap-2 rounded-lg"
          onSelect={() => void removeFromBoard()}
        >
          <Trash2 className="size-3.5" />
          {t("cardMenu.remove")}
        </ContextMenuItem>
      </ContextMenuContent>

      <SemanticAttributesDialog
        open={attrsOpen}
        onOpenChange={setAttrsOpen}
        objectType={data.objectType}
        details={resolvedDetails}
        disabled={editingBlocked}
        onChange={setDetails}
        onDone={() => void flushSave()}
      />
    </ContextMenu>
  );
}

export const KnowledgeNode = memo(KnowledgeNodeComponent);
