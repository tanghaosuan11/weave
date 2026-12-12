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
  ArrowRightLeft,
  Paperclip,
  Settings2,
  Trash2,
} from "lucide-react";
import type { KnowledgeObjectType } from "@thinking/core";
import type { KnowledgeNodeData } from "../adapter/projector";
import {
  OBJECT_TYPES,
  objectTypeAccent,
  objectTypeIcon,
  objectTypeLabelKey,
} from "../../knowledge/object-type-meta";
import { MarkdownEditor } from "../../knowledge/editor/MarkdownEditor";
import { useObjectSaveController } from "../../knowledge/editor/use-object-save-controller";
import { useCanvasUI } from "../../../state/canvas-ui";
import { useI18n } from "../../../i18n";
import { dispatch } from "../../../app/commands";
import { describeCommandError } from "../../../app/command-result";
import { useEditPointerGate } from "../hooks/use-edit-pointer-gate";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuRadioGroup,
  ContextMenuRadioItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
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
import { CardResizeControls } from "./card/CardResizeControls";
import { hasSemanticFields } from "./card/SemanticFields";
import { SemanticAttributesDialog } from "./card/SemanticAttributesDialog";

const HANDLE_BASE =
  "node-handle !size-2.5 !min-h-2.5 !min-w-2.5 !border-2 !border-card !bg-primary opacity-0 pointer-events-none transition-opacity group-hover/card:pointer-events-auto group-hover/card:opacity-100 group-[.selected]/card:pointer-events-auto group-[.selected]/card:opacity-100 group-[.knowledge-node--focused]/card:pointer-events-auto group-[.knowledge-node--focused]/card:opacity-100";

/** Scrollable without a visible scrollbar (wheel / trackpad still work). */
const SCROLL_INVISIBLE =
  "[scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden";

function KnowledgeNodeComponent({
  id,
  data,
  selected,
}: NodeProps<Node<KnowledgeNodeData, "knowledge">>) {
  const { t } = useI18n();
  const setFocusedPlacement = useCanvasUI((s) => s.setEditingPlacement);
  const setEditingObject = useCanvasUI((s) => s.setEditingObject);
  const setLastError = useCanvasUI((s) => s.setLastError);
  const bumpDataVersion = useCanvasUI((s) => s.bumpDataVersion);
  const focusedPlacementId = useCanvasUI((s) => s.editingPlacementId);
  const focused = focusedPlacementId === data.placementId;
  const Icon = objectTypeIcon(data.objectType);
  const accent = objectTypeAccent(data.objectType);
  const [attrsOpen, setAttrsOpen] = useState(false);
  const [bodyOverflows, setBodyOverflows] = useState(false);
  const bodySurfaceRef = useRef<HTMLDivElement | null>(null);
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
    body,
    details,
    conflict,
    editorSession,
    setBody,
    setDetails,
    flushSave,
    keepLocalAndRebase,
    reloadRemote,
  } = useObjectSaveController(data.objectId, seed, { remoteSync: false });

  const resolvedDetails = details ?? data.details;
  const editingBlocked = Boolean(conflict);
  const canEditAttrs = hasSemanticFields(data.objectType);
  const isResizing = useCanvasUI(
    (s) => Boolean(s.resizingRects[data.placementId]),
  );
  // During resize, pin body layout like Fixed so NodeResizer height sticks.
  const fixedHeight = data.heightMode === "fixed" || isResizing;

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

  const beginBodyEdit = useCallback(
    (point: { clientX: number; clientY: number }) => {
      if (editingBlocked) return;
      setFocusedPlacement(data.placementId);
      setFocusPoint(point);
    },
    [data.placementId, editingBlocked, setFocusedPlacement],
  );

  const bodyGate = useEditPointerGate(beginBodyEdit);

  async function openAttachments() {
    await flushSave();
    setEditingObject(data.objectId);
  }

  async function changeType(targetType: KnowledgeObjectType) {
    if (targetType === data.objectType) return;
    const revision = await flushSave();
    if (!revision) return;
    const result = await dispatch({
      type: "reclassify_object",
      objectId: data.objectId,
      expectedRevision: revision,
      targetType,
    });
    if (!result.ok) {
      setLastError(describeCommandError(result.error));
      if (result.error.code === "REVISION_CONFLICT") bumpDataVersion();
    }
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
        <div className="relative h-full w-full overflow-visible">
          {/* Outside CardShell so overflow-hidden card chrome cannot clip handles. */}
          <CardResizeControls
            nodeId={id}
            selected={selected}
            focused={focused}
            collapsed={data.collapsed}
            data={data}
          />
          <CardShell
            objectType={data.objectType}
            accent={accent}
            selected={selected}
            focused={focused}
            data-id={id}
            className={cn(
              "!overflow-visible",
              fixedHeight && "flex h-full min-h-0 flex-col",
            )}
          >
            <Handle
              type="source"
              id="s-right"
              position={Position.Right}
              className={cn(HANDLE_BASE, "!-right-1.5")}
              isConnectable
            />
            <Handle
              type="target"
              id="t-right"
              position={Position.Right}
              className={cn(HANDLE_BASE, "!-right-1.5")}
              isConnectable
            />
            <Handle
              type="source"
              id="s-left"
              position={Position.Left}
              className={cn(HANDLE_BASE, "!-left-1.5")}
              isConnectable
            />
            <Handle
              type="target"
              id="t-left"
              position={Position.Left}
              className={cn(HANDLE_BASE, "!-left-1.5")}
              isConnectable
            />

            <div
              className={cn(
                "flex min-w-0 flex-col",
                fixedHeight && "h-full min-h-0",
              )}
            >
              <div className="flex min-w-0 max-w-full shrink-0 items-center gap-1.5 overflow-hidden px-3.5 pt-2 pb-0.5">
                <Badge
                  variant="outline"
                  className="max-w-[40%] shrink-0 gap-1 rounded-md border-transparent px-1.5 font-medium tracking-wide uppercase"
                  style={{ color: accent }}
                >
                  <Icon className="size-3 opacity-90" aria-hidden />
                  <span className="truncate">
                    {t(objectTypeLabelKey(data.objectType))}
                  </span>
                </Badge>
                <CardSignals details={resolvedDetails} />

                <div
                  className={cn(
                    "nodrag nopan ml-auto flex shrink-0 items-center opacity-0 pointer-events-none transition-opacity group-hover/card:pointer-events-auto group-hover/card:opacity-100 group-focus-within/card:pointer-events-auto group-focus-within/card:opacity-100",
                    (selected || focused) && "pointer-events-auto opacity-100",
                  )}
                >
                  {canEditAttrs && (
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          onClick={(e) => {
                            e.stopPropagation();
                            setAttrsOpen(true);
                          }}
                        >
                          <Settings2 />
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
                        size="icon-xs"
                        onClick={(e) => {
                          e.stopPropagation();
                          void openAttachments();
                        }}
                      >
                        <Paperclip />
                        <span className="sr-only">
                          {t("toolbar.attachments")}
                        </span>
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>{t("toolbar.attachments")}</TooltipContent>
                  </Tooltip>
                </div>
              </div>

              {conflict && (
                <div
                  className="nodrag nopan mx-3 mb-1.5 flex shrink-0 flex-col gap-1.5 rounded-lg border border-destructive/20 bg-destructive/8 p-2 text-xs"
                  role="alert"
                >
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
                    "relative px-3.5 pt-0.5 pb-2.5 text-[0.8125rem] leading-relaxed text-[color:var(--card-body)]",
                    // `nowheel` keeps RF from zooming while the body scrollport
                    // consumes the wheel / trackpad gesture.
                    fixedHeight
                      ? cn(
                          "nowheel min-h-0 flex-1 overflow-y-auto",
                          SCROLL_INVISIBLE,
                        )
                      : focused
                        ? cn(
                            // Keep a scrollport while editing so long Markdown
                            // does not explode the card; hide the scrollbar.
                            "nowheel max-h-96 cursor-text overflow-y-auto",
                            SCROLL_INVISIBLE,
                          )
                        : "max-h-48 cursor-grab overflow-hidden",
                    !fixedHeight &&
                      !focused &&
                      bodyOverflows &&
                      "[mask-image:linear-gradient(to_bottom,black_calc(100%-1.5rem),transparent)]",
                  )}
                  onMouseDown={(e) => {
                    if (focused) e.stopPropagation();
                  }}
                  onWheel={(e) => {
                    // Belt-and-suspenders: stop RF zoom even if class lookup misses.
                    if (fixedHeight || focused) e.stopPropagation();
                  }}
                >
                  {/*
                    Same CodeMirror Live Preview pipeline for idle + edit.
                    Idle = readonly; focus toggles editable — no react-markdown fork.
                  */}
                  <MarkdownEditor
                    editorKey={`${data.objectId}:${editorSession}`}
                    initialMarkdown={body}
                    readonly={!focused || editingBlocked}
                    capturePointer={focused}
                    focusClientPoint={focusPoint}
                    onFocusClientPointApplied={() => setFocusPoint(null)}
                    onMarkdownChange={setBody}
                    onFocus={() => setFocusedPlacement(data.placementId)}
                    onBlur={() => void flushSave()}
                    placeholder={t("card.bodyHint")}
                    variant="card"
                    className="knowledge-node__cm h-auto min-h-0"
                  />
                  {!focused && !editingBlocked && (
                    <div
                      className={cn(
                        // Keep edges free for NodeResizer hit targets.
                        "absolute z-2 cursor-grab",
                        selected ? "inset-x-3 top-1 bottom-3" : "inset-0",
                      )}
                      aria-hidden
                      onPointerDown={bodyGate.onPointerDown}
                    />
                  )}
                </div>
              )}
            </div>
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
        <ContextMenuSub>
          <ContextMenuSubTrigger className="gap-2 rounded-lg">
            <ArrowRightLeft className="size-3.5" />
            {t("cardMenu.changeType")}
          </ContextMenuSubTrigger>
          <ContextMenuSubContent className="min-w-44 rounded-xl">
            <ContextMenuRadioGroup
              value={data.objectType}
              onValueChange={(value) => {
                if (value !== data.objectType) {
                  void changeType(value as KnowledgeObjectType);
                }
              }}
            >
              {OBJECT_TYPES.map((type) => {
                const TypeIcon = objectTypeIcon(type);
                return (
                  <ContextMenuRadioItem
                    key={type}
                    value={type}
                    className="gap-2 rounded-lg"
                  >
                    <TypeIcon className="size-3.5 opacity-70" />
                    {t(objectTypeLabelKey(type))}
                  </ContextMenuRadioItem>
                );
              })}
            </ContextMenuRadioGroup>
          </ContextMenuSubContent>
        </ContextMenuSub>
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
