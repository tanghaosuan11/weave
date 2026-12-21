import {
  memo,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from "react";
import { Handle, Position, type NodeProps, type Node } from "@xyflow/react";
import {
  ArrowRightLeft,
  Bot,
  CalendarClock,
  ChevronDown,
  Eye,
  FlaskConical,
  GitBranch,
  MessageSquare,
  Paperclip,
  Pencil,
  Settings2,
  Trash2,
  Waypoints,
} from "lucide-react";
import type { KnowledgeObjectType, ThinkingReview } from "@thinking/core";
import type { KnowledgeNodeData } from "../adapter/projector";
import {
  REVIEW_FINDING_ICON,
  reviewFindingLabelKey,
} from "../../review/review-finding-meta";
import { useReviewLens } from "../../review/review-lens";
import {
  OBJECT_TYPES,
  objectTypeAccent,
  objectTypeIcon,
  objectTypeLabelKey,
} from "../../knowledge/object-type-meta";
import { MarkdownEditor } from "../../knowledge/editor/MarkdownEditor";
import { MarkdownPreview } from "../../knowledge/MarkdownPreview";
import { useObjectSaveController } from "../../knowledge/editor/use-object-save-controller";
import { useCanvasUI } from "../../../state/canvas-ui";
import { useConfirm } from "../../../components/confirm-dialog";
import { useI18n } from "../../../i18n";
import { dispatch } from "../../../app/commands";
import { describeCommandError } from "../../../app/command-result";
import { RelationPresentationContext } from "../relation-presentation-context";
import { SectionFocusContext } from "../section-focus-context";
import { shouldReduceCardDetail } from "../presentation/card-detail";
import {
  extractProbabilityHint,
  plainTextPreview,
} from "../../knowledge/card-summary";
import { BranchDialog } from "../../discussion/BranchDialog";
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
  const confirmDialog = useConfirm();
  const setFocusedPlacement = useCanvasUI((s) => s.setEditingPlacement);
  const setEditingObject = useCanvasUI((s) => s.setEditingObject);
  const setLastError = useCanvasUI((s) => s.setLastError);
  const bumpDataVersion = useCanvasUI((s) => s.bumpDataVersion);
  const setSelection = useCanvasUI((s) => s.setSelection);
  const setActiveDiscussionId = useCanvasUI((s) => s.setActiveDiscussionId);
  const setDiscussionOpen = useCanvasUI((s) => s.setDiscussionOpen);
  const setRevisitOpen = useCanvasUI((s) => s.setRevisitOpen);
  const evidenceLayerVisible = useCanvasUI((s) => s.evidenceLayerVisible);
  const setEvidenceLayerVisible = useCanvasUI(
    (s) => s.setEvidenceLayerVisible,
  );
  const requestFocusPlacements = useCanvasUI((s) => s.requestFocusPlacements);
  const relationViewMode = useCanvasUI((s) => s.relationViewMode);
  const relationFocusPlacementId = useCanvasUI(
    (s) => s.relationFocusPlacementId,
  );
  const focusRelationPlacement = useCanvasUI(
    (s) => s.focusRelationPlacement,
  );
  const relationPresentation = useContext(RelationPresentationContext);
  const sectionFocus = useContext(SectionFocusContext);
  const focusedPlacementId = useCanvasUI((s) => s.editingPlacementId);
  const lensReview = useReviewLens((s) => s.review);
  const lensVisible = useReviewLens((s) => s.visible);
  const dismissedFindings = useReviewLens((s) => s.dismissed);
  const focused = focusedPlacementId === data.placementId;
  const Icon = objectTypeIcon(data.objectType);
  const accent = objectTypeAccent(data.objectType);
  const draftChange = data.draftChange;
  const draftLabel = draftChange
    ? draftChange.kind === "update"
      ? t("draftPreview.objectUpdate")
      : draftChange.kind === "annotation"
        ? t("draftPreview.annotation")
        : draftChange.kind === "place"
          ? t("draftPreview.place")
          : `${t("draftPreview.reclassify")} → ${
              draftChange.nextType
                ? t(objectTypeLabelKey(draftChange.nextType))
                : ""
            }`
    : null;
  const draftDetail =
    draftChange?.kind === "annotation"
      ? draftChange.text
      : draftChange?.fields?.join(" · ");
  const [attrsOpen, setAttrsOpen] = useState(false);
  const [branchOpen, setBranchOpen] = useState(false);
  const [bodyOverflows, setBodyOverflows] = useState(false);
  const [bodyExpanded, setBodyExpanded] = useState(false);
  const [bodyViewMode, setBodyViewMode] = useState<"edit" | "preview">(
    "edit",
  );
  const [expandedRootHeight, setExpandedRootHeight] = useState<
    number | null
  >(null);
  const bodySurfaceRef = useRef<HTMLDivElement | null>(null);
  const cardSurfaceRef = useRef<HTMLDivElement | null>(null);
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
    endEditSession,
  } = useObjectSaveController(data.objectId, seed, { remoteSync: false });

  const resolvedDetails = details ?? data.details;
  const editingBlocked = Boolean(conflict);
  const canEditAttrs = hasSemanticFields(data.objectType);
  const hasVerificationPlan =
    resolvedDetails.kind === "hypothesis" &&
    Boolean(resolvedDetails.verificationPlan);
  const isResizing = useCanvasUI(
    (s) => s.resizingPlacementId === data.placementId,
  );
  // During resize, pin body layout like Fixed so NodeResizer height sticks.
  const fixedHeight = data.heightMode === "fixed" || isResizing;
  const relationTotal =
    data.relationStats.supporting +
    data.relationStats.contradicting +
    data.relationStats.related;
  const relationFocusActive =
    relationViewMode === "focus" &&
    relationFocusPlacementId === data.placementId;
  const relationFocusDimmed =
    relationPresentation.mode === "focus" &&
    relationPresentation.focusNodeIds.size > 0 &&
    !relationPresentation.focusNodeIds.has(data.placementId);
  const sectionFocusDimmed =
    sectionFocus.active &&
    !sectionFocus.relatedPlacementIds.has(data.placementId);
  const nodeDimmed = sectionFocus.active
    ? sectionFocusDimmed
    : relationFocusDimmed;
  const zoomDensity = relationPresentation.edgeDensity;
  const semanticFar =
    !focused && !selected && zoomDensity === "compact";
  const semanticMid =
    !focused && !selected && zoomDensity === "balanced";
  const reducedDetail =
    shouldReduceCardDetail({
      density: zoomDensity,
      sectionFocusActive: sectionFocus.active,
      focused,
      selected: Boolean(selected),
    }) || semanticFar;
  const minimalChrome = reducedDetail || semanticMid;
  const expanded = bodyExpanded && !focused && !reducedDetail;
  const probabilityHint = useMemo(
    () =>
      data.objectType === "hypothesis"
        ? extractProbabilityHint(body)
        : null,
    [body, data.objectType],
  );

  // The idle card no longer mounts CodeMirror. Flush explicitly when focus
  // leaves the card so switching cards cannot defer a pending edit.
  const wasFocusedRef = useRef(focused);
  useEffect(() => {
    if (wasFocusedRef.current && !focused) {
      void (async () => {
        await flushSave();
        endEditSession();
      })();
      setBodyViewMode("edit");
    }
    wasFocusedRef.current = focused;
  }, [focused, flushSave, endEditSession]);

  const lensFindings = useMemo(() => {
    if (!lensVisible || !lensReview) return [];
    return lensReview.findings.filter(
      (finding) =>
        !dismissedFindings[finding.key] &&
        finding.targets.some(
          (target) =>
            target.kind === "object" && target.objectId === data.objectId,
        ),
    );
  }, [lensVisible, lensReview, dismissedFindings, data.objectId]);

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
  }, [body, data.collapsed, focused, bodyViewMode]);

  useEffect(() => {
    if (!expanded) return;
    function onPointerDown(event: PointerEvent) {
      const card = cardSurfaceRef.current;
      const target = event.target;
      if (
        card &&
        target instanceof globalThis.Node &&
        !card.contains(target)
      ) {
        setBodyExpanded(false);
      }
    }
    document.addEventListener("pointerdown", onPointerDown, true);
    return () =>
      document.removeEventListener("pointerdown", onPointerDown, true);
  }, [expanded]);

  const wasSelectedRef = useRef(selected);
  useEffect(() => {
    if (wasSelectedRef.current && !selected) {
      setBodyExpanded(false);
    }
    wasSelectedRef.current = selected;
  }, [selected]);

  useEffect(() => {
    if (focused || reducedDetail || data.collapsed || isResizing) {
      setBodyExpanded(false);
    }
  }, [focused, reducedDetail, data.collapsed, isResizing]);

  useEffect(() => {
    if (!bodyExpanded) setExpandedRootHeight(null);
  }, [bodyExpanded]);

  function expandBody() {
    const height = cardSurfaceRef.current?.offsetHeight;
    if (height && height > 0) setExpandedRootHeight(height);
    setBodyExpanded(true);
  }

  function handleDoubleClick(event: ReactMouseEvent<HTMLDivElement>) {
    if (editingBlocked) return;
    const target = event.target as HTMLElement | null;
    if (
      target?.closest(
        "button, a, input, textarea, select, [role='button'], .nodrag",
      )
    ) {
      return;
    }
    event.stopPropagation();
    setFocusedPlacement(data.placementId);
    setFocusPoint({ clientX: event.clientX, clientY: event.clientY });
  }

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
    const ok = await confirmDialog({
      title: t("canvas.removeOne"),
      confirmLabel: t("common.remove"),
      destructive: true,
    });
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
        <div
          ref={cardSurfaceRef}
          onDoubleClick={handleDoubleClick}
          style={
            expanded && expandedRootHeight
              ? { height: expandedRootHeight }
              : undefined
          }
          className={cn(
            "relative h-full w-full overflow-visible transition-[opacity,filter] duration-150",
            nodeDimmed && !selected && !focused && "opacity-45 saturate-50",
          )}
        >
          {/* Outside CardShell so overflow-hidden card chrome cannot clip handles. */}
          <CardResizeControls
            nodeId={id}
            selected={selected}
            focused={focused}
            collapsed={data.collapsed}
            expanded={expanded}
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
              fixedHeight &&
                !expanded &&
                "flex h-full min-h-0 flex-col",
              relationFocusActive &&
                !selected &&
                !focused &&
                "border-primary/45 shadow-sm ring-2 ring-primary/12",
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
                fixedHeight && !expanded && "h-full min-h-0",
              )}
            >
              <div className="flex min-w-0 max-w-full shrink-0 items-center gap-1.5 overflow-hidden px-3.5 pt-2 pb-0.5">
                <Badge
                  variant="outline"
                  className="max-w-[40%] shrink-0 gap-1 rounded-md border-transparent px-1.5 font-medium tracking-wide uppercase"
                  style={{
                    color: accent,
                    backgroundColor: `color-mix(in oklch, ${accent} 10%, transparent)`,
                    borderColor: `color-mix(in oklch, ${accent} 24%, transparent)`,
                  }}
                >
                  <Icon className="size-3 opacity-90" aria-hidden />
                  <span className="truncate">
                    {t(objectTypeLabelKey(data.objectType))}
                  </span>
                </Badge>
                {draftLabel && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Badge
                        variant="outline"
                        className="h-auto shrink-0 rounded border-dashed border-primary/35 px-1.5 py-0 text-[0.55rem] font-normal text-primary/80"
                      >
                        {draftLabel}
                      </Badge>
                    </TooltipTrigger>
                    {draftDetail && (
                      <TooltipContent className="max-w-64">
                        {draftDetail}
                      </TooltipContent>
                    )}
                  </Tooltip>
                )}
                {lensFindings.length > 0 && (
                  <LensFindingMarker
                    findings={lensFindings}
                    onLocate={() => {
                      setSelection([data.placementId]);
                      requestFocusPlacements([data.placementId]);
                    }}
                  />
                )}
                {!minimalChrome && (
                  <CardSignals
                    details={resolvedDetails}
                    objectType={data.objectType}
                  />
                )}

                {!reducedDetail && data.annotations.length > 0 && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        className="nodrag nopan h-5 shrink-0 gap-1 rounded-md px-1 text-[0.62rem] text-primary/80"
                        onClick={(e) => {
                          e.stopPropagation();
                          void openAttachments();
                        }}
                      >
                        <Bot className="size-3" />
                        <span aria-hidden>{data.annotations.length}</span>
                        <span className="sr-only">
                          {t("card.aiAdditions", {
                            count: data.annotations.length,
                          })}
                        </span>
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>
                      {t("card.aiAdditions", {
                        count: data.annotations.length,
                      })}
                    </TooltipContent>
                  </Tooltip>
                )}

                {!reducedDetail && data.sourceCount > 0 && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        className="nodrag nopan h-5 shrink-0 gap-1 rounded-md px-1 text-[0.62rem] text-primary/80"
                        onClick={(e) => {
                          e.stopPropagation();
                          setEditingObject(data.objectId);
                        }}
                      >
                        <MessageSquare className="size-3" />
                        <span aria-hidden>{data.sourceCount}</span>
                        <span className="sr-only">
                          {t("card.sources", { count: data.sourceCount })}
                        </span>
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>
                      {t("card.sources", { count: data.sourceCount })}
                    </TooltipContent>
                  </Tooltip>
                )}

                {!reducedDetail && data.revisit && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        className="nodrag nopan h-5 shrink-0 gap-1 rounded-md px-1 text-[0.62rem] text-primary/80"
                        onClick={(e) => {
                          e.stopPropagation();
                          setRevisitOpen(true);
                        }}
                      >
                        <CalendarClock className="size-3" />
                        <span className="sr-only">
                          {t("revisit.hasCondition")}
                        </span>
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>{t("revisit.hasCondition")}</TooltipContent>
                  </Tooltip>
                )}

                {relationTotal > 0 && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        aria-pressed={relationFocusActive}
                        className={cn(
                          "nodrag nopan h-5 shrink-0 gap-1 rounded-md px-1 text-[0.62rem] text-muted-foreground hover:text-foreground",
                          relationFocusActive && "bg-primary/10 text-primary",
                        )}
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          focusRelationPlacement(data.placementId);
                        }}
                      >
                        <Waypoints className="size-3" />
                        <span aria-hidden>{relationTotal}</span>
                        <span className="sr-only">
                          {t("card.toggleRelationsFocus")} ·{" "}
                          {t("card.relationshipCount", {
                            n: relationTotal,
                          })}
                        </span>
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent className="max-w-64">
                      <div className="grid gap-0.5 text-xs">
                        <span className="font-medium">
                          {t("card.toggleRelationsFocus")}
                        </span>
                        <span className="text-muted-foreground">
                          {t("card.relationsTooltip", {
                            supports: data.relationStats.supporting,
                            contradicts: data.relationStats.contradicting,
                            related: data.relationStats.related,
                          })}
                        </span>
                      </div>
                    </TooltipContent>
                  </Tooltip>
                )}

                <div
                  className={cn(
                    "nodrag nopan ml-auto flex shrink-0 items-center opacity-0 pointer-events-none transition-opacity group-hover/card:pointer-events-auto group-hover/card:opacity-100 group-focus-within/card:pointer-events-auto group-focus-within/card:opacity-100",
                    (selected || focused) && "pointer-events-auto opacity-100",
                  )}
                >
                  {focused && (
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          aria-pressed={bodyViewMode === "preview"}
                          aria-label={
                            bodyViewMode === "preview"
                              ? t("card.editBody")
                              : t("card.previewBody")
                          }
                          onClick={(e) => {
                            e.stopPropagation();
                            setBodyViewMode((mode) =>
                              mode === "edit" ? "preview" : "edit",
                            );
                          }}
                        >
                          {bodyViewMode === "preview" ? (
                            <Pencil />
                          ) : (
                            <Eye />
                          )}
                          <span className="sr-only">
                            {bodyViewMode === "preview"
                              ? t("card.editBody")
                              : t("card.previewBody")}
                          </span>
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>
                        {bodyViewMode === "preview"
                          ? t("card.editBody")
                          : t("card.previewBody")}
                      </TooltipContent>
                    </Tooltip>
                  )}
                  {hasVerificationPlan && (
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
                          <FlaskConical />
                          <span className="sr-only">
                            {t("card.verificationPlanIcon")}
                          </span>
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>
                        {t("card.verificationPlanIcon")}
                      </TooltipContent>
                    </Tooltip>
                  )}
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

              {data.title.trim() && (
                <div className="min-w-0 shrink-0 px-3.5 pb-1 pt-0.5">
                  <h3
                    className="truncate text-[0.86rem] font-semibold leading-snug tracking-tight text-[color:var(--card-foreground)]"
                    title={data.title}
                  >
                    {focused ? data.title : data.shortTitle || data.title}
                  </h3>
                  {minimalChrome &&
                    (probabilityHint ||
                      (!evidenceLayerVisible &&
                        data.objectType !== "evidence" &&
                        data.relationStats.supporting > 0)) && (
                      <div className="mt-1 flex flex-wrap items-center gap-1">
                        {probabilityHint && (
                          <span className="rounded-full bg-primary/10 px-1.5 py-0.5 text-[0.56rem] font-medium text-primary">
                            {probabilityHint}
                          </span>
                        )}
                        {!evidenceLayerVisible &&
                          data.objectType !== "evidence" &&
                          data.relationStats.supporting > 0 && (
                            <button
                              type="button"
                              className="nodrag nopan rounded-full bg-muted px-1.5 py-0.5 text-[0.56rem] font-medium text-muted-foreground hover:bg-muted/80 hover:text-foreground"
                              onClick={(event) => {
                                event.stopPropagation();
                                setEvidenceLayerVisible(true);
                              }}
                            >
                              {t("card.evidenceCount", {
                                count: data.relationStats.supporting,
                              })}
                            </button>
                          )}
                      </div>
                    )}
                </div>
              )}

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
                  aria-hidden={reducedDetail || undefined}
                  className={cn(
                    "knowledge-node__body relative px-3.5 pt-0.5 pb-2.5 text-[0.8125rem] leading-relaxed text-[color:var(--card-body)]",
                    reducedDetail && "invisible",
                    // `nowheel` keeps RF from zooming while the body scrollport
                    // consumes the wheel / trackpad gesture.
                    fixedHeight
                      ? expanded
                        ? "cursor-grab"
                        : cn(
                            "nowheel min-h-0 flex-1 overflow-y-auto",
                            SCROLL_INVISIBLE,
                          )
                      : focused
                        ? cn(
                            // Keep a scrollport while editing/previewing so
                            // long Markdown does not explode the card.
                            "nowheel max-h-96 overflow-y-auto",
                            bodyViewMode === "preview"
                              ? "cursor-default"
                              : "cursor-text",
                            SCROLL_INVISIBLE,
                          )
                        : expanded
                          ? "cursor-grab"
                          : "max-h-48 cursor-grab overflow-hidden",
                    !fixedHeight &&
                      !focused &&
                      !expanded &&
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
                  {semanticMid && !reducedDetail ? (
                    <p className="line-clamp-2 text-[0.72rem] leading-snug text-muted-foreground">
                      {plainTextPreview(body, 140)}
                    </p>
                  ) : focused && bodyViewMode === "edit" ? (
                    <MarkdownEditor
                      editorKey={`${data.objectId}:${editorSession}`}
                      initialMarkdown={body}
                      readonly={editingBlocked}
                      capturePointer
                      autoFocus={focused}
                      focusClientPoint={focusPoint}
                      onFocusClientPointApplied={() => setFocusPoint(null)}
                      onMarkdownChange={setBody}
                      onFocus={() => setFocusedPlacement(data.placementId)}
                      onBlur={() => void flushSave()}
                      placeholder={t("card.bodyHint")}
                      variant="card"
                      className="knowledge-node__cm h-auto min-h-0"
                    />
                  ) : (
                    <MarkdownPreview
                      markdown={body}
                      emptyLabel={t("card.bodyHint")}
                      interactive={focused && bodyViewMode === "preview"}
                      className="min-h-10"
                    />
                  )}
                  {!focused && !editingBlocked && (
                    <div
                      className={cn(
                        // Keep edges free for NodeResizer hit targets.
                        "absolute z-2 cursor-grab",
                        selected ? "inset-x-3 top-1 bottom-3" : "inset-0",
                      )}
                      aria-hidden
                    />
                  )}
                </div>
              )}
            </div>
            {!focused &&
              !minimalChrome &&
              !data.collapsed &&
              bodyOverflows &&
              !expanded && (
                <button
                  type="button"
                  aria-label={t("card.showFullContent")}
                  title={t("card.showFullContent")}
                  className="nodrag nopan absolute bottom-1.5 left-1/2 z-10 grid size-5 -translate-x-1/2 place-items-center rounded-full border border-border/70 bg-card/95 text-muted-foreground shadow-sm backdrop-blur-sm transition-colors hover:text-foreground"
                  onClick={expandBody}
                >
                  <ChevronDown className="size-3" />
                </button>
              )}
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
        <ContextMenuItem
          className="gap-2 rounded-lg"
          onSelect={() => setBranchOpen(true)}
        >
          <GitBranch className="size-3.5" />
          {t("cardMenu.startBranch")}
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

      <BranchDialog
        open={branchOpen}
        onOpenChange={setBranchOpen}
        parentObjectId={data.objectId}
        onCreated={({ discussionId, placementId }) => {
          setActiveDiscussionId(discussionId);
          setDiscussionOpen(true);
          setSelection([placementId]);
          requestFocusPlacements([placementId]);
        }}
      />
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

function LensFindingMarker({
  findings,
  onLocate,
}: {
  findings: ThinkingReview["findings"];
  onLocate: () => void;
}) {
  const { t } = useI18n();
  const first = findings[0];
  if (!first) return null;
  const Icon = REVIEW_FINDING_ICON[first.kind];

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={t(reviewFindingLabelKey(first.kind))}
          className="nodrag nopan inline-flex shrink-0 items-center gap-0.5 rounded-full border border-primary/20 bg-primary/5 px-1.5 py-0 text-[0.6rem] font-medium text-primary"
          onClick={(event) => {
            event.stopPropagation();
            onLocate();
          }}
        >
          <Icon className="size-2.5" />
          {findings.length > 1 && <span>{findings.length}</span>}
        </button>
      </TooltipTrigger>
      <TooltipContent className="max-w-64">
        <div className="grid gap-1">
          {findings.slice(0, 3).map((finding) => (
            <p key={finding.key} className="text-xs leading-relaxed">
              <span className="font-medium">
                {t(reviewFindingLabelKey(finding.kind))}
              </span>
              : {finding.explanation}
            </p>
          ))}
        </div>
      </TooltipContent>
    </Tooltip>
  );
}

/**
 * Position, size, dragging and z-index are applied by the React Flow node
 * wrapper. Card content only depends on identity, data and selection, so a
 * moving card does not need to re-render its Markdown editor every frame.
 */
export const KnowledgeNode = memo(
  KnowledgeNodeComponent,
  (prev, next) =>
    prev.id === next.id &&
    prev.selected === next.selected &&
    prev.data === next.data,
);
