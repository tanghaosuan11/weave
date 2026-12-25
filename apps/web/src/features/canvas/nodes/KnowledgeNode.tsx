import {
  lazy,
  memo,
  Suspense,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from "react";
import {
  Handle,
  Position,
  type NodeProps,
  type Node,
} from "@xyflow/react";
import {
  ArrowRightLeft,
  Bot,
  CalendarClock,
  ChevronDown,
  Eye,
  FileText,
  FlaskConical,
  GitBranch,
  Link2,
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
import { MarkdownPreview } from "../../knowledge/MarkdownPreview";
import { useObjectSaveController } from "../../knowledge/editor/use-object-save-controller";

const MarkdownEditor = lazy(async () => {
  const module = await import("../../knowledge/editor/MarkdownEditor");
  return { default: module.MarkdownEditor };
});
import { useCanvasUI } from "../../../state/canvas-ui";
import { useConfirm } from "../../../components/confirm-dialog";
import { useI18n } from "../../../i18n";
import { dispatch } from "../../../app/commands";
import { describeCommandError } from "../../../app/command-result";
import { RelationPresentationContext } from "../relation-presentation-context";
import { SectionFocusContext } from "../section-focus-context";
import { useCardZoomTier } from "../card-zoom-context";
import { resolveCardDetail } from "../presentation/card-detail";
import { recordCanvasNodeRender } from "../debug/canvas-perf";
import {
  extractProbabilityHint,
  plainTextPreview,
} from "../../knowledge/card-summary";
import { BranchDialog } from "../../discussion/BranchDialog";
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
import { CardIdentity } from "./card/CardIdentity";
import { CardTitle } from "./card/CardTitle";
import { CardToolbar } from "./card/CardToolbar";
import { CardEvidenceSource, CardStatus } from "./card/CardSignals";
import { CardResizeControls } from "./card/CardResizeControls";
import { hasSemanticFields } from "./card/SemanticFields";
import { SemanticAttributesDialog } from "./card/SemanticAttributesDialog";

const HANDLE_BASE =
  "node-handle !size-2.5 !min-h-2.5 !min-w-2.5 !border-2 !border-card !bg-[color:var(--canvas-selection)] opacity-0 pointer-events-none transition-opacity group-[.selected]/card:pointer-events-auto group-[.selected]/card:opacity-100 group-[.knowledge-node--focused]/card:pointer-events-auto group-[.knowledge-node--focused]/card:opacity-100";

/** Scrollable without a visible scrollbar (wheel / trackpad still work). */
const SCROLL_INVISIBLE =
  "[scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden";

function KnowledgeNodeComponent({
  id,
  data,
  selected,
}: NodeProps<Node<KnowledgeNodeData, "knowledge">>) {
  recordCanvasNodeRender("knowledge");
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
  const zoomTier = useCardZoomTier();
  const focusedPlacementId = useCanvasUI((s) => s.editingPlacementId);
  const lensReview = useReviewLens((s) => s.review);
  const lensVisible = useReviewLens((s) => s.visible);
  const dismissedFindings = useReviewLens((s) => s.dismissed);
  const focused = focusedPlacementId === data.placementId;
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
  const [toolbarMounted, setToolbarMounted] = useState(false);
  const [bodyOverflows, setBodyOverflows] = useState(false);
  const [bodyExpanded, setBodyExpanded] = useState(false);
  const [bodyViewMode, setBodyViewMode] = useState<"edit" | "preview">(
    "edit",
  );
  const [focusTitleOnEdit, setFocusTitleOnEdit] = useState(false);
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
    title,
    body,
    details,
    conflict,
    editorSession,
    setTitle,
    setBody,
    setDetails,
    flushSave,
    keepLocalAndRebase,
    reloadRemote,
    endEditSession,
  } = useObjectSaveController(data.objectId, seed, { remoteSync: false });

  const resolvedDetails = details ?? data.details;
  const displayTitle = title.trim() ? title : data.title;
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
  const detail = resolveCardDetail({
    density: zoomDensity,
    sectionFocusActive: sectionFocus.active,
    focused,
    selected: Boolean(selected),
    zoomTier,
  });
  const {
    sectionReduced,
    zoomMid,
    showStatus,
    showBody,
    showMetadata,
    unclippedBody,
  } = detail;
  const minimalChrome = sectionReduced || zoomMid;
  const expanded =
    bodyExpanded &&
    !focused &&
    !sectionReduced &&
    !zoomMid &&
    !unclippedBody;
  const compactZoom = !focused && !selected && zoomMid;
  const previewText = zoomMid ? plainTextPreview(body, 140) : "";
  const renderBody =
    !data.collapsed &&
    (sectionReduced || (showBody && (!zoomMid || Boolean(previewText))));
  const evidenceDetails =
    resolvedDetails.kind === "evidence" ? resolvedDetails.evidence : null;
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
      setFocusTitleOnEdit(false);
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
    // Compact/minimal tiers do not offer the expand toggle; skip forced
    // scroll-height reads (and their ResizeObserver) on every tier crossing.
    if (
      !surface ||
      focused ||
      data.collapsed ||
      minimalChrome ||
      unclippedBody
    ) {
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
  }, [body, data.collapsed, focused, minimalChrome, unclippedBody, bodyViewMode]);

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
    if (
      focused ||
      sectionReduced ||
      zoomMid ||
      unclippedBody ||
      data.collapsed ||
      isResizing
    ) {
      setBodyExpanded(false);
    }
  }, [
    focused,
    sectionReduced,
    zoomMid,
    unclippedBody,
    data.collapsed,
    isResizing,
  ]);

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
    const titleElement =
      event.currentTarget.querySelector<HTMLElement>("[data-card-title]");
    const titleRect = titleElement?.getBoundingClientRect();
    const onTitle = Boolean(
      titleRect &&
        event.clientX >= titleRect.left &&
        event.clientX <= titleRect.right &&
        event.clientY >= titleRect.top &&
        event.clientY <= titleRect.bottom,
    );
    setFocusTitleOnEdit(onTitle);
    setFocusedPlacement(data.placementId);
    setFocusPoint(
      onTitle ? null : { clientX: event.clientX, clientY: event.clientY },
    );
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
          onPointerEnter={() => setToolbarMounted(true)}
          onFocusCapture={() => setToolbarMounted(true)}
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
              !data.collapsed &&
                !fixedHeight &&
                !compactZoom &&
                "min-h-[185px]",
              fixedHeight &&
                !expanded &&
                "flex h-full min-h-0 flex-col",
              relationFocusActive &&
                !selected &&
                !focused &&
                "border-[color:var(--canvas-selection)] ring-2 ring-[color:var(--canvas-selection-ring)]",
              draftChange &&
                !selected &&
                !focused &&
                "border-dashed",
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

            {!data.collapsed && (toolbarMounted || focused) && (
              <CardToolbar>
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
                        className="size-6 rounded-md text-[color:var(--card-meta)] hover:text-foreground"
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
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>
                      {bodyViewMode === "preview"
                        ? t("card.editBody")
                        : t("card.previewBody")}
                    </TooltipContent>
                  </Tooltip>
                )}
                {data.annotations.length > 0 && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        aria-label={t("card.aiAdditions", {
                          count: data.annotations.length,
                        })}
                        className="h-6 gap-1 rounded-md px-1.5 text-[0.62rem] font-normal text-[color:var(--card-meta)] hover:text-foreground"
                        onClick={(e) => {
                          e.stopPropagation();
                          void openAttachments();
                        }}
                      >
                        <Bot className="size-3" />
                        <span aria-hidden>{data.annotations.length}</span>
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>
                      {t("card.aiAdditions", {
                        count: data.annotations.length,
                      })}
                    </TooltipContent>
                  </Tooltip>
                )}
                {data.revisit && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        aria-label={t("revisit.hasCondition")}
                        className="size-6 rounded-md text-[color:var(--card-meta)] hover:text-foreground"
                        onClick={(e) => {
                          e.stopPropagation();
                          setRevisitOpen(true);
                        }}
                      >
                        <CalendarClock />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>{t("revisit.hasCondition")}</TooltipContent>
                  </Tooltip>
                )}
                {hasVerificationPlan && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        aria-label={t("card.verificationPlanIcon")}
                        className="size-6 rounded-md text-[color:var(--card-meta)] hover:text-foreground"
                        onClick={(e) => {
                          e.stopPropagation();
                          setAttrsOpen(true);
                        }}
                      >
                        <FlaskConical />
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
                        aria-label={t("card.semanticFields")}
                        className="size-6 rounded-md text-[color:var(--card-meta)] hover:text-foreground"
                        onClick={(e) => {
                          e.stopPropagation();
                          setAttrsOpen(true);
                        }}
                      >
                        <Settings2 />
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
                      aria-label={t("toolbar.attachments")}
                      className="size-6 rounded-md text-[color:var(--card-meta)] hover:text-foreground"
                      onClick={(e) => {
                        e.stopPropagation();
                        void openAttachments();
                      }}
                    >
                      <Paperclip />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>{t("toolbar.attachments")}</TooltipContent>
                </Tooltip>
              </CardToolbar>
            )}

            <div
              className={cn(
                "flex min-w-0 flex-col",
                fixedHeight && !expanded && "h-full min-h-0",
                data.collapsed ? "px-5 py-4" : "p-5",
              )}
            >
              <CardIdentity
                objectType={data.objectType}
                status={
                  showStatus || data.collapsed ? (
                    <CardStatus
                      details={resolvedDetails}
                      objectType={data.objectType}
                    />
                  ) : undefined
                }
              >
                {draftLabel && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span className="max-w-32 truncate rounded border border-dashed border-[color:var(--card-border-hover)] px-1 py-0.5 text-[0.55rem] leading-none font-medium text-[color:var(--canvas-selection)]">
                        {draftLabel}
                      </span>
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
              </CardIdentity>

              <CardTitle
                displayTitle={displayTitle}
                value={title}
                focused={focused}
                focusOnEdit={focusTitleOnEdit}
                disabled={editingBlocked}
                onChange={setTitle}
                onBlur={() => void flushSave()}
                className="mt-3"
              />

              {conflict && (
                <div
                  className="nodrag nopan mt-3 flex shrink-0 flex-col gap-1.5 rounded-lg border border-destructive/20 bg-destructive/8 p-2.5 text-xs"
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

              {renderBody && (
                <div
                  ref={bodySurfaceRef}
                  aria-hidden={sectionReduced || undefined}
                  className={cn(
                    "knowledge-node__body relative mt-3 min-w-0 text-[0.8125rem] leading-[1.75] text-[color:var(--card-body)]",
                    sectionReduced && "invisible",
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
                        : zoomMid
                          ? "cursor-grab"
                          : expanded || unclippedBody
                            ? "cursor-grab"
                            : "max-h-48 cursor-grab overflow-hidden",
                    !fixedHeight &&
                      !focused &&
                      !expanded &&
                      !zoomMid &&
                      !unclippedBody &&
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
                  {zoomMid ? (
                    <p className="line-clamp-2 text-[0.8125rem] leading-[1.75] text-[color:var(--card-body)]">
                      {previewText}
                    </p>
                  ) : focused && bodyViewMode === "edit" ? (
                    <Suspense
                      fallback={
                        <div className="min-h-24 text-[0.8125rem] leading-[1.75] whitespace-pre-wrap text-[color:var(--card-body)]">
                          {plainTextPreview(body, 240)}
                        </div>
                      }
                    >
                      <MarkdownEditor
                        editorKey={`${data.objectId}:${editorSession}`}
                        initialMarkdown={body}
                        readonly={editingBlocked}
                        capturePointer
                        autoFocus={focused && !focusTitleOnEdit}
                        focusClientPoint={focusPoint}
                        onFocusClientPointApplied={() => setFocusPoint(null)}
                        onMarkdownChange={setBody}
                        onFocus={() => setFocusedPlacement(data.placementId)}
                        onBlur={() => void flushSave()}
                        placeholder={t("card.bodyHint")}
                        variant="card"
                        className="knowledge-node__cm h-auto min-h-0"
                      />
                    </Suspense>
                  ) : (
                    <MarkdownPreview
                      markdown={body}
                      title={displayTitle}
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
                        selected ? "inset-x-4 top-2 bottom-4" : "inset-0",
                      )}
                      aria-hidden
                    />
                  )}
                </div>
              )}

              {!data.collapsed &&
                showMetadata &&
                (evidenceDetails ||
                  probabilityHint ||
                  relationTotal > 0 ||
                  data.sourceCount > 0) && (
                  <div className="mt-3 flex min-w-0 items-center gap-3 text-[0.65rem] leading-none text-[color:var(--card-meta)]">
                    <div className="flex min-w-0 flex-1 items-center gap-2">
                      {evidenceDetails ? (
                        <CardEvidenceSource evidence={evidenceDetails} />
                      ) : null}
                      {!evidenceDetails && probabilityHint ? (
                        <span
                          className="min-w-0 truncate text-[color:var(--card-meta)]"
                          title={probabilityHint}
                        >
                          {probabilityHint}
                        </span>
                      ) : null}
                    </div>
                    {(relationTotal > 0 || data.sourceCount > 0) && (
                      <div className="ml-auto flex shrink-0 items-center gap-2.5">
                        {relationTotal > 0 && (
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button
                                type="button"
                                variant="ghost"
                                size="xs"
                                aria-pressed={relationFocusActive}
                                aria-label={`${t("card.toggleRelationsFocus")} · ${t(
                                  "card.relationshipCount",
                                  { n: relationTotal },
                                )}`}
                                className={cn(
                                  "nodrag nopan h-5 gap-1 rounded-md px-0.5 text-[0.65rem] font-normal text-[color:var(--card-meta)] hover:bg-transparent hover:text-foreground",
                                  relationFocusActive &&
                                    "text-[color:var(--canvas-selection)]",
                                )}
                                onPointerDown={(e) => e.stopPropagation()}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  focusRelationPlacement(data.placementId);
                                }}
                              >
                                <Waypoints className="size-3" />
                                <span aria-hidden className="tabular-nums">
                                  {relationTotal}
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
                        {data.sourceCount > 0 && (
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button
                                type="button"
                                variant="ghost"
                                size="xs"
                                aria-label={t("card.sources", {
                                  count: data.sourceCount,
                                })}
                                className="nodrag nopan h-5 gap-1 rounded-md px-0.5 text-[0.65rem] font-normal text-[color:var(--card-meta)] hover:bg-transparent hover:text-foreground"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setEditingObject(data.objectId);
                                }}
                              >
                                <Link2 className="size-3" />
                                <span aria-hidden className="tabular-nums">
                                  {data.sourceCount}
                                </span>
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent>
                              {t("card.sources", {
                                count: data.sourceCount,
                              })}
                            </TooltipContent>
                          </Tooltip>
                        )}
                      </div>
                    )}
                  </div>
                )}
            </div>
            {!focused &&
              !minimalChrome &&
              !data.collapsed &&
              !unclippedBody &&
              bodyOverflows &&
              !expanded && (
                <button
                  type="button"
                  aria-label={t("card.showFullContent")}
                  title={t("card.showFullContent")}
                  className="nodrag nopan absolute bottom-2 left-1/2 z-10 grid size-5 -translate-x-1/2 place-items-center rounded-full border border-[color:var(--card-border)] bg-card text-[color:var(--card-meta)] shadow-none transition-colors hover:text-foreground"
                  onClick={expandBody}
                >
                  <ChevronDown className="size-3" />
                </button>
              )}
          </CardShell>
        </div>
      </ContextMenuTrigger>

      <ContextMenuContent className="min-w-[196px]">
        <ContextMenuItem onSelect={() => void openAttachments()}>
          <FileText className="size-3.5" />
          {t("card.openInspector")}
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => setBranchOpen(true)}>
          <GitBranch className="size-3.5" />
          {t("cardMenu.startBranch")}
        </ContextMenuItem>
        <ContextMenuSub>
          <ContextMenuSubTrigger>
            <ArrowRightLeft className="size-3.5" />
            {t("cardMenu.changeType")}
          </ContextMenuSubTrigger>
          <ContextMenuSubContent sideOffset={4}>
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
                const accent = objectTypeAccent(type);
                return (
                  <ContextMenuRadioItem key={type} value={type}>
                    <span
                      className="grid size-[18px] shrink-0 place-items-center rounded-[6px]"
                      style={{
                        backgroundColor: `color-mix(in srgb, ${accent} 12%, var(--panel))`,
                      }}
                      aria-hidden
                    >
                      <TypeIcon
                        className="size-3"
                        style={{ color: accent }}
                      />
                    </span>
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
          className="nodrag nopan inline-flex shrink-0 items-center gap-0.5 rounded-full border border-[color:var(--card-border)] bg-card px-1.5 py-0.5 text-[0.58rem] leading-none font-medium text-[color:var(--card-meta)] hover:text-foreground"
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
