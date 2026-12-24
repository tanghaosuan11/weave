import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from "react";
import {
  Background,
  ControlButton,
  Controls,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  SelectionMode,
  ViewportPortal,
  applyEdgeChanges,
  applyNodeChanges,
  useReactFlow,
  useStore,
  type Connection,
  type Edge,
  type EdgeChange,
  type Node,
  type NodeChange,
  type OnMoveEnd,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  DEFAULT_CARD_HEIGHT,
  DEFAULT_CARD_WIDTH,
  findContainingSection,
  findPlacementPosition,
  type KnowledgeObjectType,
} from "@thinking/core";
import {
  BoxSelect,
  Eye,
  EyeOff,
  GitBranch,
  Hand,
  Maximize2,
  Minus,
  Plus,
  X,
  ZoomIn,
} from "lucide-react";
import { useBoardSnapshot } from "./hooks/use-board-snapshot";
import { projectBoard } from "./adapter/projector";
import { reconcileProjectedNodes } from "./adapter/reconcile-nodes";
import { KnowledgeNode } from "./nodes/KnowledgeNode";
import { SectionNode } from "./nodes/SectionNode";
import { DraftKnowledgeNode } from "./nodes/DraftKnowledgeNode";
import { DraftSectionNode } from "./nodes/DraftSectionNode";
import { RelationEdge } from "./edges/RelationEdge";
import { DraftRelationEdge } from "./edges/DraftRelationEdge";
import { buildDraftPreview } from "./draft-preview";
import { useDraftPreview } from "./draft-preview-store";
import { RelationConnectDialog } from "./RelationConnectDialog";
import { CanvasContextBar } from "./CanvasContextBar";
import { CanvasToolbar } from "./CanvasToolbar";
import { RelationViewBar } from "./RelationViewBar";
import { BranchLayoutPreviewOverlay } from "./BranchLayoutPreviewOverlay";
import { ReadingLayoutPreviewOverlay } from "./ReadingLayoutPreviewOverlay";
import { ReadingLayoutPreviewBar } from "./ReadingLayoutPreviewBar";
import { AppliedBranchLabels } from "./AppliedBranchLabels";
import {
  compactBranchLayout,
  type CompactBranchLayoutResult,
} from "./layout/compact-branch-layout";
import { RoutePerfHud } from "./debug/RoutePerfHud";
import {
  CanvasGestureContext,
  EMPTY_GESTURE_NODE_IDS,
} from "./gesture-context";
import { RelationPresentationContext } from "./relation-presentation-context";
import {
  EMPTY_SECTION_FOCUS,
  SectionFocusContext,
  type SectionFocusContextValue,
} from "./section-focus-context";
import { computeRelationPresentation } from "./presentation/relation-visibility";
import { edgeDensityForZoom } from "./presentation/edge-density";
import { cardZoomTierForZoom } from "./presentation/card-detail";
import { computeSectionRelationFocus } from "./presentation/section-focus";
import { CardZoomContext } from "./card-zoom-context";
import { useRelationViewPersistence } from "./presentation/use-relation-view-persistence";
import {
  CanvasContextMenu,
  type CanvasMenuPoint,
} from "./CanvasContextMenu";
import {
  applyPlacementMove,
  applyPlacementResize,
  applyPlacementSection,
  applySectionMove,
} from "./lib/optimistic";
import {
  previousPortsFromEdges,
  routeRequestFromNodes,
  type RoutedRelationData,
} from "./routing/apply-routes";
import { RouteScheduler } from "./routing/route-scheduler";
import { createWorkerRouteExactRunner } from "./routing/route-worker-runner";
import { resolveKnowledgeDropPosition } from "./collision/resolve-drop-position";
import { nodeRect } from "./geometry/node-geometry";
import {
  isMacPlatform,
  selectionKeyForPlatform,
  selectionModifierLabel,
} from "./interaction";
import { useCanvasUI } from "../../state/canvas-ui";
import { useConfirm } from "../../components/confirm-dialog";
import { dispatch } from "../../app/commands";
import {
  describeCommandError,
  readResultString,
} from "../../app/command-result";
import { api } from "../../infrastructure/http/api";
import { useI18n } from "../../i18n";
import { objectTypeLabelKey } from "../knowledge/object-type-meta";
import { Button } from "@/components/ui/button";

const CANVAS_MIN_ZOOM = 0.12;
const CANVAS_MAX_ZOOM = 2;
const SHOW_PERF_HUD =
  typeof window !== "undefined" &&
  new URLSearchParams(window.location.search).get("perf") === "1";
const IS_MAC =
  typeof navigator !== "undefined" &&
  isMacPlatform(navigator.platform, navigator.userAgent);
const SELECTION_KEY = selectionKeyForPlatform(IS_MAC);
const SELECTION_MODIFIER = selectionModifierLabel(IS_MAC);

const nodeTypes = {
  knowledge: KnowledgeNode,
  section: SectionNode,
  draftKnowledge: DraftKnowledgeNode,
  draftSection: DraftSectionNode,
};

const edgeTypes = {
  relation: RelationEdge,
  draftRelation: DraftRelationEdge,
};

/**
 * Apply the presentation-only compaction to knowledge nodes. Hidden branch
 * cards are removed from the view and visible cards take their compacted
 * positions; source nodes and placement data are never mutated.
 */
function applyBranchCompaction(
  nodes: Node[],
  compaction: CompactBranchLayoutResult | null,
): Node[] {
  if (!compaction || compaction.hiddenIds.length === 0) return nodes;
  const hidden = new Set(compaction.hiddenIds);
  let changed = false;
  const next: Node[] = [];
  for (const node of nodes) {
    if (node.type === "knowledge" && hidden.has(node.id)) {
      changed = true;
      continue;
    }
    if (node.type === "knowledge") {
      const position = compaction.positions[node.id];
      if (
        position &&
        (node.position.x !== position.x || node.position.y !== position.y)
      ) {
        changed = true;
        next.push({ ...node, position });
        continue;
      }
    }
    next.push(node);
  }
  return changed ? next : nodes;
}

function BoardCanvasInner() {
  const { t } = useI18n();
  const confirmDialog = useConfirm();
  const workspaceId = useCanvasUI((s) => s.workspaceId);
  const boardId = useCanvasUI((s) => s.activeBoardId);
  const { snapshot, setSnapshot, refresh } = useBoardSnapshot(boardId);
  const draftProposal = useDraftPreview((s) => s.proposal);
  const clearDraftPreview = useDraftPreview((s) => s.clear);
  const draftPreview = useMemo(() => {
    if (!draftProposal || !snapshot || draftProposal.boardId !== boardId) {
      return null;
    }
    return buildDraftPreview(draftProposal, snapshot);
  }, [draftProposal, snapshot, boardId]);
  const resizingPlacementId = useCanvasUI((s) => s.resizingPlacementId);
  const placementResizeCommit = useCanvasUI((s) => s.placementResizeCommit);
  const clearPlacementResize = useCanvasUI((s) => s.clearPlacementResize);
  const clearPlacementResizeCommit = useCanvasUI(
    (s) => s.clearPlacementResizeCommit,
  );
  const setSelection = useCanvasUI((s) => s.setSelection);
  const selectedPlacementIds = useCanvasUI((s) => s.selectedPlacementIds);
  const setHoveredPlacement = useCanvasUI((s) => s.setHoveredPlacement);
  const setHoveredEdge = useCanvasUI((s) => s.setHoveredEdge);
  const editingPlacementId = useCanvasUI((s) => s.editingPlacementId);
  const setEditingPlacement = useCanvasUI((s) => s.setEditingPlacement);
  const openPendingConnection = useCanvasUI((s) => s.openPendingConnection);
  const setLastError = useCanvasUI((s) => s.setLastError);
  const fitViewNonce = useCanvasUI((s) => s.fitViewNonce);
  const zoomResetNonce = useCanvasUI((s) => s.zoomResetNonce);
  const focusPlacementIds = useCanvasUI((s) => s.focusPlacementIds);
  const focusPlacementNonce = useCanvasUI((s) => s.focusPlacementNonce);
  const focusObjectIds = useCanvasUI((s) => s.focusObjectIds);
  const focusObjectNonce = useCanvasUI((s) => s.focusObjectNonce);
  const branchPathFilterObjectIds = useCanvasUI(
    (s) => s.branchPathFilterObjectIds,
  );
  const branchSubtreeFilterObjectIds = useCanvasUI(
    (s) => s.branchSubtreeFilterObjectIds,
  );
  const clearBranchCanvasFilter = useCanvasUI(
    (s) => s.clearBranchCanvasFilter,
  );
  const evidenceLayerVisible = useCanvasUI((s) => s.evidenceLayerVisible);
  const setEvidenceLayerVisible = useCanvasUI(
    (s) => s.setEvidenceLayerVisible,
  );
  const activeFilterIds =
    branchPathFilterObjectIds ?? branchSubtreeFilterObjectIds;
  const activeFilterKind = branchPathFilterObjectIds
    ? "path"
    : branchSubtreeFilterObjectIds
      ? "subtree"
      : null;
  const relationViewMode = useCanvasUI((s) => s.relationViewMode);
  const relationFocusPlacementId = useCanvasUI(
    (s) => s.relationFocusPlacementId,
  );
  const relationFocusDepth = useCanvasUI((s) => s.relationFocusDepth);
  const enabledRelationTypes = useCanvasUI(
    (s) => s.enabledRelationTypes,
  );
  const edgeDensity = useStore((state) =>
    edgeDensityForZoom(state.transform[2]),
  );
  const cardZoomTier = useStore((state) =>
    cardZoomTierForZoom(state.transform[2]),
  );
  const branchLayoutPreview = useCanvasUI((s) => s.branchLayoutPreview);
  const readingLayoutPreview = useCanvasUI(
    (s) => s.readingLayoutPreview,
  );
  const clearReadingLayoutPreview = useCanvasUI(
    (s) => s.clearReadingLayoutPreview,
  );
  const appliedBranchLayout = useCanvasUI(
    (s) => s.appliedBranchLayout,
  );
  const collapsedBranchCategories = useCanvasUI(
    (s) => s.collapsedBranchCategories,
  );
  const clearBranchLayoutPreview = useCanvasUI(
    (s) => s.clearBranchLayoutPreview,
  );
  const clearAppliedBranchLayout = useCanvasUI(
    (s) => s.clearAppliedBranchLayout,
  );
  const toggleBranchCollapse = useCanvasUI(
    (s) => s.toggleBranchCollapse,
  );
  const focusedSectionId = useCanvasUI((s) => s.focusedSectionId);
  const setFocusedSection = useCanvasUI((s) => s.setFocusedSection);
  const {
    fitView,
    fitBounds,
    setViewport,
    getViewport,
    screenToFlowPosition,
  } = useReactFlow();
  const [canvasMenu, setCanvasMenu] = useState<CanvasMenuPoint | null>(null);
  const viewTimer = useRef<number | null>(null);
  const latestViewport = useRef<{ x: number; y: number; zoom: number } | null>(
    null,
  );
  /** Board whose saved/initial viewport has already been applied. */
  const restoredViewportFor = useRef<string | null>(null);
  const focusedDraftId = useRef<string | null>(null);
  /** Section and child origins captured when a section drag starts. */
  const sectionDragRef = useRef<{
    sectionId: string;
    cards: Map<string, { x: number; y: number }>;
  } | null>(null);
  const [nodes, setNodes] = useState<Node[]>([]);
  const [pendingEditPlacement, setPendingEditPlacement] = useState<{
    boardId: string;
    placementId: string;
  } | null>(null);
  const [activeGestureNodeIds, setActiveGestureNodeIds] =
    useState<ReadonlySet<string>>(EMPTY_GESTURE_NODE_IDS);

  useEffect(() => {
    if (!resizingPlacementId) return;
    setActiveGestureNodeIds(new Set([resizingPlacementId]));
    setHoveredPlacement(null);
    setHoveredEdge(null);
  }, [resizingPlacementId, setHoveredPlacement, setHoveredEdge]);

  const savedViewport =
    snapshot && boardId && snapshot.board.id === boardId
      ? snapshot.viewState?.viewport
      : undefined;

  const projection = useMemo(() => {
    if (!snapshot) return { nodes: [], edges: [] };
    const allowed =
      activeFilterIds && activeFilterIds.length > 0
        ? new Set(activeFilterIds)
        : null;
    if (!allowed && evidenceLayerVisible) {
      return projectBoard(snapshot);
    }
    const placements = snapshot.placements.filter((item) => {
      if (allowed && !allowed.has(item.object.id)) return false;
      if (!evidenceLayerVisible && item.object.type === "evidence") {
        return false;
      }
      return true;
    });
    return projectBoard({
      ...snapshot,
      placements,
      // Keep all relations so visible cards retain their evidence counts;
      // projectBoard drops edges whose endpoints are hidden.
      relations: snapshot.relations,
      sections: allowed ? [] : snapshot.sections,
    });
  }, [snapshot, activeFilterIds, evidenceLayerVisible]);

  useEffect(() => {
    if (
      !activeFilterIds ||
      activeFilterIds.length === 0 ||
      !snapshot
    ) {
      return;
    }
    const existing = new Set(
      snapshot.placements.map((item) => item.object.id),
    );
    if (activeFilterIds.some((id) => !existing.has(id))) {
      clearBranchCanvasFilter();
    }
  }, [snapshot, activeFilterIds, clearBranchCanvasFilter]);

  useRelationViewPersistence(boardId, snapshot);

  const relationPresentation = useMemo(
    () =>
      computeRelationPresentation(
        projection.edges.map((edge) => ({
          id: edge.id,
          source: edge.source,
          target: edge.target,
          relationType:
            edge.data?.relationType ?? ("related_to" as const),
        })),
        {
          mode: relationViewMode,
          focusPlacementId: relationFocusPlacementId,
          focusDepth: relationFocusDepth,
          enabledTypes: enabledRelationTypes,
          edgeDensity,
        },
      ),
    [
      projection.edges,
      relationViewMode,
      relationFocusPlacementId,
      relationFocusDepth,
      enabledRelationTypes,
      edgeDensity,
    ],
  );

  const sectionFocus = useMemo<SectionFocusContextValue>(() => {
    if (!focusedSectionId || !snapshot) return EMPTY_SECTION_FOCUS;
    const focus = computeSectionRelationFocus(
      {
        placements: snapshot.placements,
        relations: snapshot.relations,
        sections: snapshot.sections,
        enabledRelationTypes,
      },
      focusedSectionId,
    );
    if (!focus) return EMPTY_SECTION_FOCUS;
    return {
      active: true,
      focusedSectionId,
      relatedPlacementIds: focus.relatedPlacementIds,
      externalPlacementIds: focus.externalPlacementIds,
      relatedSectionIds: focus.relatedSectionIds,
      edgeRoles: focus.edgeRoles,
    };
  }, [focusedSectionId, snapshot, enabledRelationTypes]);

  useEffect(() => {
    if (!focusedSectionId || !snapshot) return;
    if (!snapshot.sections.some((s) => s.id === focusedSectionId)) {
      setFocusedSection(null);
    }
  }, [focusedSectionId, snapshot, setFocusedSection]);

  // Reconcile the snapshot projection with the controlled node list. Unchanged
  // cards keep their object identity; live resize geometry wins while a
  // NodeResizer gesture is active.
  useEffect(() => {
    setNodes((current) =>
      reconcileProjectedNodes(
        current,
        projection.nodes,
        resizingPlacementId,
      ),
    );
  }, [projection.nodes, resizingPlacementId]);

  // Keep React Flow node selection in sync with external selectors such as
  // the sidebar Card Navigator (which locates + selects a placement).
  useEffect(() => {
    const selected = new Set(selectedPlacementIds);
    setNodes((current) => {
      let changed = false;
      const next = current.map((node) => {
        if (node.type !== "knowledge") return node;
        const want = selected.has(node.id);
        if (Boolean(node.selected) === want) return node;
        changed = true;
        return { ...node, selected: want };
      });
      return changed ? next : current;
    });
  }, [selectedPlacementIds]);

  useEffect(() => {
    if (!pendingEditPlacement || !snapshot) return;
    if (
      pendingEditPlacement.boardId !== boardId ||
      !snapshot.placements.some(
        (item) => item.placement.id === pendingEditPlacement.placementId,
      )
    ) {
      return;
    }
    const placementId = pendingEditPlacement.placementId;
    if (!nodes.some((node) => node.id === placementId)) return;
    setNodes((current) =>
      current.map((node) =>
        node.type === "knowledge"
          ? { ...node, selected: node.id === placementId }
          : node,
      ),
    );
    setSelection([placementId]);
    setEditingPlacement(placementId);
    setPendingEditPlacement(null);
  }, [
    pendingEditPlacement,
    snapshot,
    boardId,
    nodes,
    setSelection,
    setEditingPlacement,
  ]);

  const onNodesChange = useCallback((changes: NodeChange[]) => {
    setNodes((nds) => applyNodeChanges(changes, nds));
  }, []);

  // Freeze routing for the whole drag/resize gesture (including the first frame).
  const [dragActive, setDragActive] = useState(false);
  const isDragging = dragActive || resizingPlacementId !== null;
  useEffect(() => {
    if (!isDragging) return;
    clearBranchLayoutPreview();
    clearReadingLayoutPreview();
    clearAppliedBranchLayout();
  }, [
    isDragging,
    clearBranchLayoutPreview,
    clearReadingLayoutPreview,
    clearAppliedBranchLayout,
  ]);
  useEffect(() => {
    if (!branchLayoutPreview || branchLayoutPreview.boardId !== boardId) {
      return;
    }
    void fitBounds(branchLayoutPreview.bounds, {
      padding: 0.22,
      duration: 220,
    });
  }, [branchLayoutPreview, boardId, fitBounds]);
  useEffect(() => {
    if (!readingLayoutPreview || readingLayoutPreview.boardId !== boardId) {
      return;
    }
    void fitBounds(readingLayoutPreview.bounds, {
      padding: 0.22,
      duration: 220,
    });
  }, [readingLayoutPreview, boardId, fitBounds]);
  const [routedEdges, setRoutedEdges] = useState(() => projection.edges);
  const routedEdgesRef = useRef(routedEdges);
  routedEdgesRef.current = routedEdges;
  const routeSchedulerRef = useRef<RouteScheduler | null>(null);

  const onEdgesChange = useCallback((changes: EdgeChange[]) => {
    setRoutedEdges(
      (edges) => applyEdgeChanges(changes, edges) as typeof edges,
    );
  }, []);

  const applyRoutedEdges = useCallback(
    (next: Array<Edge<RoutedRelationData>>) => {
      setRoutedEdges((current) => {
        const selected = new Set(
          current.filter((edge) => edge.selected).map((edge) => edge.id),
        );
        if (selected.size === 0) return next;
        return next.map((edge) =>
          selected.has(edge.id) ? { ...edge, selected: true } : edge,
        );
      });
    },
    [],
  );

  useEffect(() => {
    const scheduler = new RouteScheduler({
      runExact: createWorkerRouteExactRunner(),
      onResult: applyRoutedEdges,
      onFallback: () => setActiveGestureNodeIds(EMPTY_GESTURE_NODE_IDS),
    });
    routeSchedulerRef.current = scheduler;
    return () => {
      scheduler.dispose();
      if (routeSchedulerRef.current === scheduler) {
        routeSchedulerRef.current = null;
      }
    };
  }, []);

  // Apply the resize result, pin the final box on the local node, and release
  // the gesture. The route scheduler above handles the settled geometry.
  useEffect(() => {
    if (!placementResizeCommit) return;
    const { placementId, rect, heightMode, revision, rollback } =
      placementResizeCommit;
    // Clear immediately so snapshot/node updates cannot re-enter this effect.
    clearPlacementResizeCommit();

    if (!rollback) {
      setSnapshot((prev) =>
        prev
          ? applyPlacementResize(prev, placementId, rect, heightMode, revision)
          : prev,
      );
    }

    setNodes((current) =>
      current.map((n) => {
        if (n.id !== placementId) return n;
        return {
          ...n,
          position: { x: rect.x, y: rect.y },
          width: rect.width,
          height: rect.height,
          // Pin both axes so routing obstacles match the resized box immediately
          // (Auto mode may drop style.height on the next project pass).
          style: {
            ...n.style,
            width: rect.width,
            height: rect.height,
          },
          measured: { width: rect.width, height: rect.height },
        } as Node;
      }),
    );

    clearPlacementResize(placementId);
  }, [
    placementResizeCommit,
    setSnapshot,
    clearPlacementResizeCommit,
    clearPlacementResize,
  ]);

  const displayNodes = useMemo(() => {
    if (!draftPreview) return nodes;
    const changed = nodes.map((node) => {
      const change = draftPreview.objectChanges[node.id];
      return change
        ? { ...node, data: { ...node.data, draftChange: change } }
        : node;
    });
    return [...changed, ...draftPreview.nodes] as Node[];
  }, [nodes, draftPreview]);

  // During drag keep absolute routePoints frozen — no morph, no re-route.
  // Recompute only when isDragging flips false (effect above).
  const displayEdges = useMemo(() => {
    if (!draftPreview) return routedEdges as Edge[];
    const changed = routedEdges.map((edge) => {
      const relationId = (
        edge.data as { relationId?: string } | undefined
      )?.relationId;
      const change = relationId
        ? draftPreview.relationChanges[relationId]
        : undefined;
      return change
        ? { ...edge, data: { ...edge.data, draftChange: change } }
        : edge;
    });
    return [...changed, ...draftPreview.edges] as Edge[];
  }, [routedEdges, draftPreview]);

  const branchCompaction = useMemo(() => {
    if (
      !snapshot ||
      !appliedBranchLayout ||
      appliedBranchLayout.boardId !== boardId
    ) {
      return null;
    }
    const sizes: Record<string, { width: number; height: number }> = {};
    for (const item of snapshot.placements) {
      sizes[item.placement.id] = {
        width: item.placement.width,
        height: item.placement.height,
      };
    }
    return compactBranchLayout({
      rootId: appliedBranchLayout.rootPlacementId,
      positions: appliedBranchLayout.positions,
      branches: appliedBranchLayout.branches,
      sizes,
      collapsed: collapsedBranchCategories,
    });
  }, [
    snapshot,
    appliedBranchLayout,
    boardId,
    collapsedBranchCategories,
  ]);

  const activeBranchCompaction =
    branchCompaction && branchCompaction.hiddenIds.length > 0
      ? branchCompaction
      : null;

  const routeNodes = useMemo(
    () => applyBranchCompaction(nodes, activeBranchCompaction),
    [nodes, activeBranchCompaction],
  );
  const visibleNodes = useMemo(
    () => applyBranchCompaction(displayNodes, activeBranchCompaction),
    [displayNodes, activeBranchCompaction],
  );
  const collapsedBranchPlacementIds = useMemo(
    () => new Set(activeBranchCompaction?.hiddenIds ?? []),
    [activeBranchCompaction],
  );
  const visibleEdges = useMemo(
    () =>
      collapsedBranchPlacementIds.size === 0
        ? displayEdges
        : displayEdges.filter(
            (edge) =>
              !collapsedBranchPlacementIds.has(edge.source) &&
              !collapsedBranchPlacementIds.has(edge.target),
          ),
    [displayEdges, collapsedBranchPlacementIds],
  );

  useEffect(() => {
    const scheduler = routeSchedulerRef.current;
    if (!scheduler) return;
    if (isDragging) {
      scheduler.cancel();
      return;
    }
    const accepted = scheduler.request(
      routeRequestFromNodes(
        routeNodes,
        projection.edges,
        previousPortsFromEdges(routedEdgesRef.current),
      ),
    );
    if (!accepted) {
      setActiveGestureNodeIds(EMPTY_GESTURE_NODE_IDS);
    }
  }, [isDragging, routeNodes, projection.edges]);

  useEffect(() => {
    restoredViewportFor.current = null;
    latestViewport.current = null;
    setNodes([]);
    setActiveGestureNodeIds(EMPTY_GESTURE_NODE_IDS);
    setCanvasMenu(null);
    clearDraftPreview();
  }, [boardId, clearDraftPreview]);

  // Restore / fit only after React Flow has a store. Prefer defaultViewport
  // for saved state (first paint); fitView waits until nodes are measured.
  useEffect(() => {
    if (!boardId || !snapshot || snapshot.board.id !== boardId) return;
    if (restoredViewportFor.current === boardId) return;

    const saved = snapshot.viewState?.viewport;
    if (saved) {
      restoredViewportFor.current = boardId;
      latestViewport.current = saved;
      void setViewport(saved, { duration: 0 });
      return;
    }

    if (snapshot.placements.length === 0) {
      restoredViewportFor.current = boardId;
      return;
    }

    const measured = nodes.some(
      (n) =>
        n.type === "knowledge" &&
        (n.measured?.width ?? 0) > 0 &&
        (n.measured?.height ?? 0) > 0,
    );
    if (!measured) return;

    restoredViewportFor.current = boardId;
    void fitView({ padding: 0.18, minZoom: CANVAS_MIN_ZOOM, maxZoom: 1.05 });
  }, [boardId, snapshot, nodes, setViewport, fitView]);

  useEffect(() => {
    if (fitViewNonce === 0) return;
    void fitView({ padding: 0.18, minZoom: CANVAS_MIN_ZOOM, maxZoom: 1.2 });
  }, [fitViewNonce, fitView]);

  useEffect(() => {
    if (zoomResetNonce === 0) return;
    const current = getViewport();
    void setViewport({ x: current.x, y: current.y, zoom: 1 }, { duration: 0 });
  }, [zoomResetNonce, getViewport, setViewport]);

  useEffect(() => {
    if (focusPlacementNonce === 0 || focusPlacementIds.length === 0) return;
    void fitView({
      nodes: focusPlacementIds.map((id) => ({ id })),
      padding: 0.5,
      minZoom: CANVAS_MIN_ZOOM,
      maxZoom: 1.2,
      duration: 300,
    });
  }, [focusPlacementNonce, focusPlacementIds, fitView]);

  useEffect(() => {
    if (focusObjectNonce === 0 || focusObjectIds.length === 0) return;
    if (!snapshot) return;
    const placementIds = focusObjectIds
      .map(
        (objectId) =>
          snapshot.placements.find((item) => item.object.id === objectId)
            ?.placement.id,
      )
      .filter((id): id is string => Boolean(id));
    if (placementIds.length === 0) return;
    setSelection(placementIds);
    void fitView({
      nodes: placementIds.map((id) => ({ id })),
      padding: 0.5,
      minZoom: CANVAS_MIN_ZOOM,
      maxZoom: 1.2,
      duration: 300,
    });
  }, [
    focusObjectNonce,
    focusObjectIds,
    snapshot,
    setSelection,
    fitView,
  ]);

  // Bring the candidate structure into view when a proposal preview opens.
  // Draft nodes are added in the same render, so wait one frame for React
  // Flow to register them before fitting.
  useEffect(() => {
    const proposalId = draftProposal?.id ?? null;
    if (!proposalId) {
      focusedDraftId.current = null;
      return;
    }
    if (focusedDraftId.current === proposalId || !draftPreview) return;
    const focusIds = [
      ...draftPreview.nodes.map((node) => node.id),
      ...Object.keys(draftPreview.objectChanges),
    ];
    if (focusIds.length === 0) return;
    let innerFrame = 0;
    const frame = requestAnimationFrame(() => {
      innerFrame = requestAnimationFrame(() => {
        if (focusedDraftId.current === proposalId) return;
        focusedDraftId.current = proposalId;
        void fitView({
          nodes: focusIds.map((id) => ({ id })),
          padding: 0.45,
          minZoom: CANVAS_MIN_ZOOM,
          maxZoom: 1.2,
          duration: 300,
        });
      });
    });
    return () => {
      cancelAnimationFrame(frame);
      if (innerFrame) cancelAnimationFrame(innerFrame);
    };
  }, [draftProposal?.id, draftPreview, fitView]);

  const persistViewport = useCallback(
    (viewport: { x: number; y: number; zoom: number }) => {
      if (!boardId) return;
      latestViewport.current = viewport;
      void api.saveViewState({
        boardId,
        viewport: {
          x: viewport.x,
          y: viewport.y,
          zoom: viewport.zoom,
        },
        updatedAt: Date.now(),
      });
    },
    [boardId],
  );

  // Flush pending zoom/pan on refresh or unmount so the last gesture isn't lost.
  useEffect(() => {
    const flush = () => {
      if (viewTimer.current) {
        window.clearTimeout(viewTimer.current);
        viewTimer.current = null;
      }
      if (!boardId || !latestViewport.current) return;
      const viewport = latestViewport.current;
      // keepalive so the request survives page unload.
      void fetch(`/api/v1/data/boards/${boardId}/view-state`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          boardId,
          viewport,
          updatedAt: Date.now(),
        }),
        keepalive: true,
      }).catch(() => {
        /* ignore unload races */
      });
    };
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, [boardId]);

  const endDragGesture = useCallback(() => {
    sectionDragRef.current = null;
    setDragActive(false);
  }, []);

  const handleRevisionConflict = useCallback(async () => {
    setLastError(describeCommandError({ code: "REVISION_CONFLICT", message: "" }));
    endDragGesture();
    await refresh();
  }, [setLastError, endDragGesture, refresh]);

  const onNodeMouseEnter = useCallback(
    (_: ReactMouseEvent, node: Node) => {
      if (dragActive || resizingPlacementId) return;
      if (node.type === "knowledge") setHoveredPlacement(node.id);
    },
    [dragActive, resizingPlacementId, setHoveredPlacement],
  );

  const onNodeMouseLeave = useCallback(() => {
    setHoveredPlacement(null);
  }, [setHoveredPlacement]);

  const onEdgeMouseEnter = useCallback(
    (_: ReactMouseEvent, edge: Edge) => {
      if (dragActive || resizingPlacementId) return;
      setHoveredEdge(edge.id);
    },
    [dragActive, resizingPlacementId, setHoveredEdge],
  );

  const onEdgeMouseLeave = useCallback(() => {
    setHoveredEdge(null);
  }, [setHoveredEdge]);

  const onNodeDragStart = useCallback(
    (_: unknown, node: Node) => {
      setHoveredPlacement(null);
      setHoveredEdge(null);
      setDragActive(true);
      sectionDragRef.current = null;
      if (node.type !== "section" || !snapshot) {
        setActiveGestureNodeIds(new Set([node.id]));
        return;
      }
      const sectionId = String(node.data.sectionId);
      const cards = new Map(
        snapshot.placements
          .filter((item) => item.placement.sectionId === sectionId)
          .map(({ placement }) => [
            placement.id,
            { x: placement.x, y: placement.y },
          ]),
      );
      sectionDragRef.current = { sectionId, cards };
      setActiveGestureNodeIds(new Set(cards.keys()));
    },
    [snapshot, setHoveredPlacement, setHoveredEdge],
  );

  const onNodeDrag = useCallback(
    (_: unknown, node: Node) => {
      setDragActive(true);
      // Knowledge cards are already moved by React Flow through onNodesChange.
      // Sections move their rendered child cards in one local batch per frame.
      if (node.type !== "section") return;
      const drag = sectionDragRef.current;
      if (!drag || drag.sectionId !== String(node.data.sectionId)) return;
      if (!snapshot) return;
      const section = snapshot.sections.find((s) => s.id === drag.sectionId);
      if (!section) return;
      const dx = node.position.x - section.x;
      const dy = node.position.y - section.y;
      setNodes((current) => {
        let changed = false;
        const next = current.map((currentNode) => {
          const origin = drag.cards.get(currentNode.id);
          if (!origin) return currentNode;
          const x = origin.x + dx;
          const y = origin.y + dy;
          if (currentNode.position.x === x && currentNode.position.y === y) {
            return currentNode;
          }
          changed = true;
          return { ...currentNode, position: { x, y } };
        });
        return changed ? next : current;
      });
    },
    [snapshot],
  );

  const onNodeDragStop = useCallback(
    async (_: unknown, node: Node) => {
      if (!snapshot) {
        endDragGesture();
        return;
      }
      try {
        if (node.type === "section") {
          const sectionId = String(node.data.sectionId);
          const section = snapshot.sections.find((s) => s.id === sectionId);
          if (!section) {
            endDragGesture();
            return;
          }
          setSnapshot((prev) =>
            prev ? applySectionMove(prev, sectionId, node.position) : prev,
          );
          endDragGesture();
          const result = await dispatch({
            type: "move_section",
            sectionId,
            expectedRevision: section.revision,
            position: node.position,
          });
          if (!result.ok) {
            if (result.error.code === "REVISION_CONFLICT") {
              await handleRevisionConflict();
              return;
            }
            setLastError(describeCommandError(result.error));
            setSnapshot(snapshot);
          }
          return;
        }

        const item = snapshot.placements.find((p) => p.placement.id === node.id);
        if (!item) {
          endDragGesture();
          return;
        }

        // Card collision: free drag, resolve overlap only on drop.
        const dropPosition = resolveKnowledgeDropPosition({
          node,
          snapshot,
          liveNodes: nodes,
        });
        if (
          dropPosition.x !== node.position.x ||
          dropPosition.y !== node.position.y
        ) {
          setNodes((current) =>
            current.map((n) =>
              n.id === node.id ? { ...n, position: dropPosition } : n,
            ),
          );
        }

        const liveBox = nodeRect({ ...node, position: dropPosition });
        const nextSectionId = findContainingSection(
          liveBox ?? {
            x: dropPosition.x,
            y: dropPosition.y,
            width: item.placement.width,
            height: item.placement.height,
          },
          snapshot.sections,
        );
        const sectionChanged = nextSectionId !== item.placement.sectionId;

        setSnapshot((prev) => {
          if (!prev) return prev;
          let next = applyPlacementMove(prev, node.id, dropPosition);
          if (sectionChanged) {
            next = applyPlacementSection(next, node.id, nextSectionId);
          }
          return next;
        });
        endDragGesture();

        const moveResult = await dispatch({
          type: "move_placement",
          placementId: node.id,
          expectedRevision: item.placement.revision,
          position: dropPosition,
        });
        if (!moveResult.ok) {
          if (moveResult.error.code === "REVISION_CONFLICT") {
            await handleRevisionConflict();
            return;
          }
          setLastError(describeCommandError(moveResult.error));
          setSnapshot(snapshot);
          return;
        }

        if (!sectionChanged) return;

        const nextRevision = readResultString(moveResult.value, "revision");
        if (!nextRevision) {
          setLastError(t("canvas.sectionAssignFailed"));
          await refresh();
          return;
        }

        const assignResult = await dispatch({
          type: "assign_placement_to_section",
          placementId: node.id,
          expectedRevision: nextRevision,
          sectionId: nextSectionId,
        });
        if (!assignResult.ok) {
          if (assignResult.error.code === "REVISION_CONFLICT") {
            await handleRevisionConflict();
            return;
          }
          setLastError(describeCommandError(assignResult.error));
          await refresh();
        }
      } catch (error) {
        endDragGesture();
        console.error(error);
        setLastError(t("canvas.moveFailed"));
        setSnapshot(snapshot);
      }
    },
    [
      snapshot,
      nodes,
      endDragGesture,
      setLastError,
      setSnapshot,
      handleRevisionConflict,
      refresh,
      t,
    ],
  );

  const isValidConnection = useCallback(
    (connection: Connection | { source: string | null; target: string | null }) => {
      if (!connection.source || !connection.target) return false;
      if (connection.source === connection.target) return false;
      if (
        connection.source.startsWith("section:") ||
        connection.target.startsWith("section:")
      ) {
        return false;
      }
      return true;
    },
    [],
  );

  const onConnect = useCallback(
    (connection: Connection) => {
      if (!snapshot || !connection.source || !connection.target) return;
      if (!isValidConnection(connection)) return;
      const sourceItem = snapshot.placements.find(
        (p) => p.placement.id === connection.source,
      );
      const targetItem = snapshot.placements.find(
        (p) => p.placement.id === connection.target,
      );
      if (!sourceItem || !targetItem) return;
      openPendingConnection({
        sourcePlacementId: sourceItem.placement.id,
        targetPlacementId: targetItem.placement.id,
        sourceObjectId: sourceItem.object.id,
        targetObjectId: targetItem.object.id,
        sourceTitle: sourceItem.object.title,
        targetTitle: targetItem.object.title,
      });
    },
    [snapshot, openPendingConnection, isValidConnection],
  );

  const onSelectionChange = useCallback(
    ({ nodes }: { nodes: Node[] }) => {
      const placements = nodes
        .filter((n) => n.type === "knowledge")
        .map((n) => n.id);
      const sections = nodes
        .filter((n) => n.type === "section")
        .map((n) => String(n.data.sectionId));
      setSelection(placements, sections);
      if (editingPlacementId && !placements.includes(editingPlacementId)) {
        setEditingPlacement(null);
      }
    },
    [setSelection, editingPlacementId, setEditingPlacement],
  );

  const createCardAt = useCallback(
    async (
      type: KnowledgeObjectType,
      point: CanvasMenuPoint,
      options?: { enterEdit?: boolean },
    ) => {
      if (!workspaceId || !boardId || !snapshot) return;
      const size = {
        width: DEFAULT_CARD_WIDTH,
        height: DEFAULT_CARD_HEIGHT,
      };
      const flowPoint = screenToFlowPosition({ x: point.x, y: point.y });
      const existingRects = [
        ...snapshot.placements.map((item) => ({
          x: item.placement.x,
          y: item.placement.y,
          width: item.placement.width,
          height: item.placement.height,
        })),
        ...snapshot.sections.map((section) => ({
          x: section.x,
          y: section.y,
          width: section.width,
          height: section.height,
        })),
      ];
      const position = findPlacementPosition({
        preferredPosition: {
          x: flowPoint.x - size.width / 2,
          y: flowPoint.y - size.height / 2,
        },
        size,
        existingRects,
      });
      const details =
        type === "evidence"
          ? {
              kind: "evidence" as const,
              evidence: { sourceKind: "other" as const },
            }
          : { kind: "none" as const };
      const result = await dispatch({
        type: "create_object_and_place",
        workspaceId,
        boardId,
        input: {
          type,
          title: t("toolbar.newObjectTitle", {
            type: t(objectTypeLabelKey(type)),
          }),
          body: "",
          details,
        },
        rect: { ...position, ...size },
      });
      if (!result.ok) {
        setLastError(describeCommandError(result.error));
        return;
      }
      if (options?.enterEdit) {
        const placementId = readResultString(result.value, "placementId");
        if (placementId) {
          setPendingEditPlacement({ boardId, placementId });
        }
      }
    },
    [
      workspaceId,
      boardId,
      snapshot,
      screenToFlowPosition,
      setLastError,
      t,
    ],
  );

  const onPaneClick = useCallback(
    (event: ReactMouseEvent) => {
      if (
        event.detail === 2 &&
        event.button === 0 &&
        workspaceId &&
        boardId &&
        snapshot
      ) {
        event.preventDefault();
        setCanvasMenu(null);
        void createCardAt("note", { x: event.clientX, y: event.clientY }, {
          enterEdit: true,
        });
        return;
      }
      setEditingPlacement(null);
    },
    [
      boardId,
      createCardAt,
      setEditingPlacement,
      snapshot,
      workspaceId,
    ],
  );

  const onPaneContextMenu = useCallback(
    (event: ReactMouseEvent | MouseEvent) => {
      if (event.defaultPrevented) return;
      const target = event.target as HTMLElement | null;
      if (
        target?.closest(
          ".react-flow__node-knowledge, .react-flow__edge, .react-flow__controls, .react-flow__minimap",
        )
      ) {
        return;
      }
      event.preventDefault();
      setCanvasMenu({ x: event.clientX, y: event.clientY });
    },
    [],
  );

  const createCardFromMenu = useCallback(
    async (type: KnowledgeObjectType, point: CanvasMenuPoint) => {
      setCanvasMenu(null);
      await createCardAt(type, point);
    },
    [createCardAt],
  );

  const onNodesDelete = useCallback(
    async (nodes: Node[]) => {
      if (!snapshot) return;
      const knowledge = nodes.filter((n) => n.type === "knowledge");
      if (knowledge.length === 0) return;
      const ok = await confirmDialog({
        title:
          knowledge.length === 1
            ? t("canvas.removeOne")
            : t("canvas.removeMany", { count: knowledge.length }),
        confirmLabel: t("common.remove"),
        destructive: true,
      });
      if (!ok) {
        await refresh();
        return;
      }
      for (const node of knowledge) {
        const item = snapshot.placements.find((p) => p.placement.id === node.id);
        if (!item) continue;
        const result = await dispatch({
          type: "remove_placement",
          placementId: item.placement.id,
          expectedRevision: item.placement.revision,
        });
        if (!result.ok) {
          setLastError(describeCommandError(result.error));
          if (result.error.code === "REVISION_CONFLICT") await refresh();
        }
      }
    },
    [snapshot, setLastError, refresh, t, confirmDialog],
  );

  const onEdgesDelete = useCallback(
    async (edges: Array<{ id: string; data?: { relationId?: string } }>) => {
      if (!snapshot || edges.length === 0) return;
      const ok = await confirmDialog({
        title:
          edges.length === 1
            ? t("canvas.deleteRelationOne")
            : t("canvas.deleteRelationMany", { count: edges.length }),
        confirmLabel: t("common.delete"),
        destructive: true,
      });
      if (!ok) {
        await refresh();
        return;
      }
      for (const edge of edges) {
        const relationId =
          edge.data?.relationId ?? edge.id.replace(/^relation:/, "");
        const relation = snapshot.relations.find((r) => r.id === relationId);
        if (!relation) continue;
        const result = await dispatch({
          type: "delete_relation",
          relationId: relation.id,
          expectedRevision: relation.revision,
        });
        if (!result.ok) {
          setLastError(describeCommandError(result.error));
          if (result.error.code === "REVISION_CONFLICT") await refresh();
        }
      }
    },
    [snapshot, setLastError, refresh, t, confirmDialog],
  );

  const onMoveEnd: OnMoveEnd = useCallback(
    (_event, viewport) => {
      if (!boardId) return;
      latestViewport.current = {
        x: viewport.x,
        y: viewport.y,
        zoom: viewport.zoom,
      };
      if (viewTimer.current) window.clearTimeout(viewTimer.current);
      viewTimer.current = window.setTimeout(() => {
        persistViewport(viewport);
      }, 400);
    },
    [boardId, persistViewport],
  );

  const onInit = useCallback(() => {
    if (!boardId || !snapshot || snapshot.board.id !== boardId) return;
    if (restoredViewportFor.current === boardId) return;
    const saved = snapshot.viewState?.viewport;
    if (!saved) return;
    restoredViewportFor.current = boardId;
    latestViewport.current = saved;
    void setViewport(saved, { duration: 0 });
  }, [boardId, snapshot, setViewport]);

  if (!boardId) {
    return (
      <div className="grid h-full place-items-center text-sm text-muted-foreground">
        {t("canvas.noBoard")}
      </div>
    );
  }

  if (snapshot === undefined) {
    return (
      <div className="grid h-full place-items-center text-sm text-muted-foreground">
        {t("canvas.loading")}
      </div>
    );
  }

  if (snapshot === null) {
    return (
      <div className="grid h-full place-items-center text-sm text-muted-foreground">
        {t("canvas.notFound")}
      </div>
    );
  }

  return (
    <>
      <CanvasGestureContext.Provider value={activeGestureNodeIds}>
      <RelationPresentationContext.Provider value={relationPresentation}>
      <SectionFocusContext.Provider value={sectionFocus}>
      <CardZoomContext.Provider value={cardZoomTier}>
      <ReactFlow
      nodes={visibleNodes}
      edges={visibleEdges}
      nodeTypes={nodeTypes}
      edgeTypes={edgeTypes}
      onNodesChange={onNodesChange}
      onEdgesChange={onEdgesChange}
      onNodeDragStart={onNodeDragStart}
      onNodeDrag={onNodeDrag}
      onNodeDragStop={onNodeDragStop}
      onNodeMouseEnter={onNodeMouseEnter}
      onNodeMouseLeave={onNodeMouseLeave}
      onEdgeMouseEnter={onEdgeMouseEnter}
      onEdgeMouseLeave={onEdgeMouseLeave}
      onConnect={onConnect}
      isValidConnection={isValidConnection}
      onSelectionChange={onSelectionChange}
      onPaneClick={onPaneClick}
      onPaneContextMenu={onPaneContextMenu}
      onNodesDelete={onNodesDelete}
      onEdgesDelete={onEdgesDelete}
      onMoveEnd={onMoveEnd}
      onInit={onInit}
      defaultViewport={savedViewport}
      minZoom={CANVAS_MIN_ZOOM}
      maxZoom={CANVAS_MAX_ZOOM}
      selectionMode={SelectionMode.Partial}
      selectionKeyCode={SELECTION_KEY}
      panOnDrag={[0, 1]}
      multiSelectionKeyCode="Shift"
      deleteKeyCode={
        editingPlacementId ? null : ["Backspace", "Delete"]
      }
      proOptions={{ hideAttribution: true }}
      zoomOnDoubleClick={false}
      nodesDraggable
      elementsSelectable
    >
      <Background
        gap={24}
        size={1.1}
        color="var(--canvas-dot)"
        style={{
          opacity:
            cardZoomTier === "far" ? 0.4 : cardZoomTier === "mid" ? 0.7 : 1,
          transition: "opacity 160ms ease",
        }}
      />
      <Controls
        showInteractive={false}
        showZoom={false}
        showFitView={false}
        className="!overflow-hidden !rounded-lg !border !border-border/70 !bg-card/95 !shadow-sm !backdrop-blur-md"
      >
        <ControlButton
          onClick={() => void fitView({ padding: 0.18, minZoom: CANVAS_MIN_ZOOM, maxZoom: 1.2 })}
          title={t("toolbar.fitView")}
          aria-label={t("toolbar.fitView")}
        >
          <Maximize2 className="size-3.5" />
        </ControlButton>
        <ControlButton
          onClick={() => {
            const current = getViewport();
            void setViewport(
              { ...current, zoom: Math.min(2, current.zoom * 1.2) },
              { duration: 120 },
            );
          }}
          title={t("toolbar.zoomIn")}
          aria-label={t("toolbar.zoomIn")}
        >
          <Plus className="size-3.5" />
        </ControlButton>
        <ControlButton
          onClick={() => {
            const current = getViewport();
            void setViewport(
              { ...current, zoom: Math.max(CANVAS_MIN_ZOOM, current.zoom / 1.2) },
              { duration: 120 },
            );
          }}
          title={t("toolbar.zoomOut")}
          aria-label={t("toolbar.zoomOut")}
        >
          <Minus className="size-3.5" />
        </ControlButton>
      </Controls>
      <MiniMap
        pannable
        zoomable
        className="!overflow-hidden !rounded-lg !border !border-border/70 !bg-card/95 !shadow-sm"
        style={{ width: 128, height: 84 }}
        maskColor="color-mix(in oklch, var(--foreground) 8%, transparent)"
        nodeColor="color-mix(in oklch, var(--canvas-selection) 40%, transparent)"
      />
      {branchLayoutPreview &&
        branchLayoutPreview.boardId === boardId &&
        snapshot && (
          <ViewportPortal>
            <BranchLayoutPreviewOverlay
              placements={snapshot.placements}
              preview={branchLayoutPreview}
            />
          </ViewportPortal>
        )}
      {readingLayoutPreview &&
        readingLayoutPreview.boardId === boardId &&
        snapshot && (
          <ViewportPortal>
            <ReadingLayoutPreviewOverlay
              placements={snapshot.placements}
              sections={snapshot.sections}
              preview={readingLayoutPreview}
            />
          </ViewportPortal>
        )}
      {!branchLayoutPreview &&
        appliedBranchLayout &&
        appliedBranchLayout.boardId === boardId && (
          <ViewportPortal>
            <AppliedBranchLabels
              bands={branchCompaction?.bands ?? []}
              collapsed={collapsedBranchCategories}
              onToggle={toggleBranchCollapse}
            />
          </ViewportPortal>
        )}
      </ReactFlow>
      </CardZoomContext.Provider>
      </SectionFocusContext.Provider>
      </RelationPresentationContext.Provider>
      </CanvasGestureContext.Provider>
      {activeFilterIds && activeFilterIds.length > 0 && (
        <div className="pointer-events-auto absolute top-14 left-3 z-20 flex max-w-[min(26rem,calc(100%-1.5rem))] items-center gap-2 rounded-lg border border-primary/25 bg-card/95 px-2.5 py-1.5 text-xs shadow-sm backdrop-blur-sm">
          <GitBranch className="size-3.5 shrink-0 text-primary" />
          <span className="min-w-0 truncate">
            {activeFilterKind === "subtree"
              ? t("branch.subtreeFilterActive", {
                  count: activeFilterIds.length,
                })
              : t("branch.filterActive", {
                  count: activeFilterIds.length,
                })}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="shrink-0"
            aria-label={t("branch.clearFilter")}
            title={t("branch.clearFilter")}
            onClick={() => clearBranchCanvasFilter()}
          >
            <X />
          </Button>
        </div>
      )}
      {snapshot?.placements.some((item) => item.object.type === "evidence") && (
        <Button
          type="button"
          variant="outline"
          size="xs"
          className="absolute top-3 right-3 z-20 rounded-full bg-card/95 shadow-sm backdrop-blur-sm"
          onClick={() => setEvidenceLayerVisible(!evidenceLayerVisible)}
          title={t(
            evidenceLayerVisible
              ? "canvas.hideEvidenceLayer"
              : "canvas.showEvidenceLayer",
          )}
        >
          {evidenceLayerVisible ? (
            <EyeOff data-icon="inline-start" />
          ) : (
            <Eye data-icon="inline-start" />
          )}
          {t(
            evidenceLayerVisible
              ? "canvas.hideEvidenceLayer"
              : "canvas.showEvidenceLayer",
          )}
        </Button>
      )}
      {edgeDensity === "compact" &&
        relationViewMode !== "network" &&
        (relationViewMode !== "overview" || sectionFocus.active) && (
        <div className="pointer-events-none absolute top-14 right-3 z-10 inline-flex items-center gap-1 rounded-full border border-border/60 bg-card/90 px-2 py-1 text-[0.6rem] text-muted-foreground shadow-sm backdrop-blur-sm">
          <ZoomIn className="size-3" />
          {t("canvas.edgeDensityCompact")}
        </div>
      )}
      {draftPreview &&
        draftProposal &&
        draftPreview.pendingOperationIds.length > 0 && (
        <div className="pointer-events-auto absolute top-24 left-3 z-20 flex max-w-[min(30rem,calc(100%-1.5rem))] items-center gap-2 rounded-lg border border-primary/25 bg-card/95 px-2.5 py-1.5 text-xs shadow-sm backdrop-blur-sm">
          <Eye className="size-3.5 shrink-0 text-primary" />
          <span className="min-w-0 truncate">
            <span className="font-medium">{t("draftPreview.title")}</span>
            <span className="text-muted-foreground">
              {" · "}
              {draftProposal.draft.summary}
            </span>
          </span>
          <span className="shrink-0 text-[0.6rem] text-muted-foreground">
            {t("draftPreview.ops", {
              count: draftPreview.pendingOperationIds.length,
            })}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="shrink-0"
            aria-label={t("draftPreview.exit")}
            title={t("draftPreview.exit")}
            onClick={() => clearDraftPreview()}
          >
            <X />
          </Button>
        </div>
      )}
      <CanvasContextMenu
        point={canvasMenu}
        onOpenChange={(open) => {
          if (!open) setCanvasMenu(null);
        }}
        onCreateCard={(type, point) => void createCardFromMenu(type, point)}
      />
      {SHOW_PERF_HUD && (
        <RoutePerfHud
          nodeCount={nodes.length}
          edgeCount={routedEdges.length}
        />
      )}
      {snapshot && (
        <ReadingLayoutPreviewBar
          snapshot={snapshot}
          setSnapshot={setSnapshot}
          refresh={refresh}
        />
      )}
    </>
  );
}

function BoardCanvasChrome() {
  return <RelationConnectDialog />;
}

export function BoardCanvas() {
  const { t } = useI18n();
  const dockOpen = useCanvasUI((s) => s.rightDockTab !== null);
  return (
    <div className="canvas-host flex h-full min-h-0 w-full min-w-0 flex-1 overflow-hidden bg-[var(--canvas-bg)]">
      <div className="relative h-full min-h-0 min-w-0 flex-1 overflow-hidden [&_.react-flow]:!bg-transparent">
        <ReactFlowProvider>
          <BoardCanvasInner />
        </ReactFlowProvider>
        <div className="pointer-events-none absolute top-3 left-3 z-20 flex max-w-[calc(100%-1.5rem)] flex-wrap items-start gap-1.5">
          <CanvasToolbar />
          <RelationViewBar embedded />
        </div>
        <CanvasContextBar />
        <BoardCanvasChrome />
        {!dockOpen && (
          <div className="pointer-events-none absolute bottom-3 left-1/2 z-10 hidden -translate-x-1/2 items-center gap-1.5 rounded-full border border-border/60 bg-card/85 px-2.5 py-1 text-[0.65rem] text-muted-foreground shadow-sm backdrop-blur-sm select-none sm:flex">
            <BoxSelect className="size-3 opacity-70" />
            <span>
              {t("canvas.hintSelect", { modifier: SELECTION_MODIFIER })}
            </span>
            <span className="px-0.5 text-border">·</span>
            <Hand className="size-3 opacity-70" />
            <span>{t("canvas.hintPan")}</span>
            <span className="px-0.5 text-border">·</span>
            <span>{t("canvas.hintDoubleClickNote")}</span>
          </div>
        )}
      </div>
    </div>
  );
}
