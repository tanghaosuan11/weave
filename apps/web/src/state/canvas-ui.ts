import { create } from "zustand";
import {
  RELATION_TYPES,
  type BoardId,
  type CardHeightMode,
  type DiscussionId,
  type ObjectId,
  type PlacementId,
  type Point,
  type Rect,
  type SectionId,
  type RelationType,
} from "@thinking/core";
import type { RelationViewMode } from "../features/canvas/presentation/relation-visibility";
import type { BranchCategory } from "../features/canvas/layout/rooted-branch-layout";
import { saveActiveBoardPreference } from "./active-board-preference";

/** Optimistic resize result for BoardCanvas to merge into the snapshot. */
export interface PlacementResizeCommit {
  placementId: PlacementId;
  rect: Rect;
  heightMode: CardHeightMode;
  revision: string;
  /** Restore local geometry without touching the snapshot (command failed). */
  rollback?: boolean;
}

export type ActiveTool = "select" | "pan" | "connect";
/** On-demand right-hand auxiliary panels. */
export type AuxPanel = "inspector" | "discussion" | "agent";

/** Node ids whose geometry is changing during a drag/resize gesture. */
export const EMPTY_GESTURE_NODE_IDS: ReadonlySet<string> = new Set<string>();

const MINIMAP_VISIBLE_STORAGE_KEY = "weave.canvas.minimap.v1";

function readMinimapVisible(): boolean {
  if (typeof window === "undefined") return true;
  try {
    const raw = window.localStorage.getItem(MINIMAP_VISIBLE_STORAGE_KEY);
    return raw === null ? true : raw === "1";
  } catch {
    return true;
  }
}

function saveMinimapVisible(visible: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      MINIMAP_VISIBLE_STORAGE_KEY,
      visible ? "1" : "0",
    );
  } catch {
    // Best-effort preference; storage can be unavailable.
  }
}

/** Transient ghost preview for rooted branch layout; never persisted. */
export interface BranchLayoutPreview {
  boardId: BoardId;
  rootPlacementId: PlacementId;
  positions: Record<string, { x: number; y: number }>;
  branches: Record<string, BranchCategory>;
  /** Flow-space bounds of the ghost cards, used to frame the preview. */
  bounds: Rect;
}

/** Transient ghost preview for section-aware reading layout; never persisted. */
export interface ReadingLayoutPreview {
  boardId: BoardId;
  rootPlacementId: PlacementId;
  placements: Record<string, Point>;
  sections: Record<string, Point>;
  /** Flow-space bounds of the ghost groups, used to frame the preview. */
  bounds: Rect;
}

/** One-shot handoff from Discussion into the Agent research sheet. */
export interface AgentLaunchSeed {
  boardId: BoardId;
  discussionId: DiscussionId;
  objectIds: ObjectId[];
  goal?: string;
  priorRunId?: string;
}

/** One-shot Discussion composer draft seeded by a Finding review action. */
export interface DiscussionDraftSeed {
  discussionId: string;
  text: string;
  focusMessageId?: string;
}

/** Transient draft opened by React Flow onConnect; confirmed via RelationConnectDialog. */
export interface PendingConnection {
  sourcePlacementId: PlacementId;
  targetPlacementId: PlacementId;
  sourceObjectId: ObjectId;
  targetObjectId: ObjectId;
  sourceTitle: string;
  targetTitle: string;
}

interface CanvasUIState {
  activeBoardId: BoardId | null;
  workspaceId: string | null;
  selectedPlacementIds: PlacementId[];
  selectedSectionIds: SectionId[];
  /** On-demand inspector sheet (attachments). */
  editingObjectId: ObjectId | null;
  /** Focused canvas card — disables canvas Delete while typing in Live Preview. */
  editingPlacementId: PlacementId | null;
  activeTool: ActiveTool;
  /** Hovered card; used only for edge focus/dimming. */
  hoveredPlacementId: PlacementId | null;
  /** Hovered relation edge id; used only for labels/styles. */
  hoveredEdgeId: string | null;
  /** Whether any relation edge is selected, derived from React Flow selection. */
  hasSelectedEdge: boolean;
  /** Node ids whose geometry is changing in the current drag/resize gesture. */
  activeGestureNodeIds: ReadonlySet<PlacementId>;
  /** Relation view preference, mirrored to per-board localStorage. */
  relationViewMode: RelationViewMode;
  /** Locked Focus root placement (board-specific). */
  relationFocusPlacementId: PlacementId | null;
  relationFocusDepth: 1 | 2;
  /** Relation types visible in Focus / Network and Overview hover preview. */
  enabledRelationTypes: RelationType[];
  /** Pending branch layout ghost preview awaiting explicit apply/cancel. */
  branchLayoutPreview: BranchLayoutPreview | null;
  /** Pending reading-layout ghost preview awaiting explicit apply/cancel. */
  readingLayoutPreview: ReadingLayoutPreview | null;
  /** Most recently applied branch layout; drives band labels/collapse. */
  appliedBranchLayout: BranchLayoutPreview | null;
  collapsedBranchCategories: BranchCategory[];
  /** Transient section relation focus; presentation-only cross-region view. */
  focusedSectionId: SectionId | null;
  /** Card currently being resized; live size lives on the React Flow node. */
  resizingPlacementId: PlacementId | null;
  /** One-shot optimistic resize for BoardCanvas to apply. */
  placementResizeCommit: PlacementResizeCommit | null;
  pendingConnection: PendingConnection | null;
  defaultRelationType: RelationType;
  discussionOpen: boolean;
  /** Desktop auxiliary panel width in CSS pixels. */
  discussionWidth: number;
  /** Currently visible right-hand auxiliary panel; null means closed. */
  activeAuxPanel: AuxPanel | null;
  /** Movable/resizable Card Navigator floating over the canvas (right by default). */
  cardNavigatorOpen: boolean;
  quickCaptureOpen: boolean;
  /** Prefilled Quick Capture text from a contextual action such as Extract. */
  quickCaptureSeed: string | null;
  revisitOpen: boolean;
  historyOpen: boolean;
  agentOpen: boolean;
  agentLaunchSeed: AgentLaunchSeed | null;
  activeDiscussionId: string | null;
  /** One-shot navigation from a knowledge source to a discussion message. */
  pendingDiscussionFocus: {
    discussionId: string;
    messageId: string;
  } | null;
  /** One-shot Discussion composer draft for non-destructive Finding reviews. */
  discussionDraftSeed: DiscussionDraftSeed | null;
  lastError: string | null;
  dataVersion: number;
  /** Bumped by Toolbar → BoardCanvas listens and fits / resets zoom. */
  fitViewNonce: number;
  zoomResetNonce: number;
  /** Focus a specific set of cards (Thinking Review locate). */
  focusPlacementIds: PlacementId[];
  focusPlacementNonce: number;
  /** Focus by object id; BoardCanvas resolves placements from its snapshot. */
  focusObjectIds: ObjectId[];
  focusObjectNonce: number;
  /** Transient branch-path canvas filter (null shows the full board). */
  branchPathFilterObjectIds: ObjectId[] | null;
  /** Transient branch-subtree canvas filter (mutually exclusive with path). */
  branchSubtreeFilterObjectIds: ObjectId[] | null;
  /** Whether evidence cards are shown on the canvas (hidden by default). */
  evidenceLayerVisible: boolean;
  /** Whether the minimap is expanded; collapsed minimap unmounts its SVG. */
  minimapVisible: boolean;

  setWorkspace(workspaceId: string): void;
  setActiveBoard(boardId: BoardId | null): void;
  setSelection(placementIds: PlacementId[], sectionIds?: SectionId[]): void;
  setEditingObject(objectId: ObjectId | null): void;
  setEditingPlacement(placementId: PlacementId | null): void;
  setActiveTool(tool: ActiveTool): void;
  setHoveredPlacement(id: PlacementId | null): void;
  setHoveredEdge(id: string | null): void;
  setHasSelectedEdge(selected: boolean): void;
  setActiveGestureNodeIds(ids: ReadonlySet<PlacementId>): void;
  setRelationViewMode(mode: RelationViewMode): void;
  restoreRelationView(preference: {
    mode: RelationViewMode;
    focusPlacementId: PlacementId | null;
    focusDepth: 1 | 2;
    enabledRelationTypes: RelationType[];
    appliedBranchLayout?: BranchLayoutPreview | null;
    collapsedBranchCategories?: BranchCategory[];
    focusedSectionId?: SectionId | null;
  }): void;
  focusRelationPlacement(placementId: PlacementId): void;
  clearRelationFocus(): void;
  setRelationFocusDepth(depth: 1 | 2): void;
  toggleRelationType(type: RelationType): void;
  setBranchLayoutPreview(preview: BranchLayoutPreview): void;
  clearBranchLayoutPreview(): void;
  setReadingLayoutPreview(preview: ReadingLayoutPreview): void;
  clearReadingLayoutPreview(): void;
  setAppliedBranchLayout(layout: BranchLayoutPreview): void;
  clearAppliedBranchLayout(): void;
  toggleBranchCollapse(category: BranchCategory): void;
  setFocusedSection(sectionId: SectionId | null): void;
  toggleFocusedSection(sectionId: SectionId): void;
  beginPlacementResize(id: PlacementId): void;
  clearPlacementResize(id: PlacementId): void;
  commitPlacementResize(commit: PlacementResizeCommit): void;
  clearPlacementResizeCommit(): void;
  openPendingConnection(draft: PendingConnection): void;
  clearPendingConnection(): void;
  setDefaultRelationType(type: RelationType): void;
  setDiscussionOpen(open: boolean): void;
  setDiscussionWidth(width: number): void;
  openAuxPanel(panel: AuxPanel): void;
  closeAuxPanel(): void;
  openCardNavigator(): void;
  closeCardNavigator(): void;
  toggleCardNavigator(): void;
  setQuickCaptureOpen(open: boolean): void;
  setQuickCaptureSeed(text: string | null): void;
  openQuickCaptureWithSeed(text: string): void;
  setRevisitOpen(open: boolean): void;
  setHistoryOpen(open: boolean): void;
  setAgentOpen(open: boolean): void;
  openAgentWithContext(seed: AgentLaunchSeed): void;
  clearAgentLaunchSeed(): void;
  setActiveDiscussionId(id: string | null): void;
  requestDiscussionFocus(discussionId: string, messageId: string): void;
  clearDiscussionFocus(): void;
  openDiscussionWithDraft(seed: DiscussionDraftSeed): void;
  clearDiscussionDraftSeed(): void;
  setLastError(message: string | null): void;
  bumpDataVersion(): void;
  requestFitView(): void;
  requestZoomReset(): void;
  requestFocusPlacements(placementIds: PlacementId[]): void;
  requestFocusObjects(objectIds: ObjectId[]): void;
  setBranchPathFilter(objectIds: ObjectId[] | null): void;
  setBranchSubtreeFilter(objectIds: ObjectId[] | null): void;
  clearBranchCanvasFilter(): void;
  setEvidenceLayerVisible(visible: boolean): void;
  setMinimapVisible(visible: boolean): void;
}

export const useCanvasUI = create<CanvasUIState>((set) => ({
  activeBoardId: null,
  workspaceId: null,
  selectedPlacementIds: [],
  selectedSectionIds: [],
  editingObjectId: null,
  editingPlacementId: null,
  activeTool: "select",
  hoveredPlacementId: null,
  hoveredEdgeId: null,
  hasSelectedEdge: false,
  activeGestureNodeIds: EMPTY_GESTURE_NODE_IDS,
  relationViewMode: "overview",
  relationFocusPlacementId: null,
  relationFocusDepth: 1,
  enabledRelationTypes: [...RELATION_TYPES],
  branchLayoutPreview: null,
  readingLayoutPreview: null,
  appliedBranchLayout: null,
  collapsedBranchCategories: [],
  focusedSectionId: null,
  resizingPlacementId: null,
  placementResizeCommit: null,
  pendingConnection: null,
  defaultRelationType: "related_to",
  discussionOpen: false,
  discussionWidth: 420,
  activeAuxPanel: null,
  cardNavigatorOpen: false,
  quickCaptureOpen: false,
  quickCaptureSeed: null,
  revisitOpen: false,
  historyOpen: false,
  agentOpen: false,
  agentLaunchSeed: null,
  activeDiscussionId: null,
  pendingDiscussionFocus: null,
  discussionDraftSeed: null,
  lastError: null,
  dataVersion: 0,
  fitViewNonce: 0,
  zoomResetNonce: 0,
  focusPlacementIds: [],
  focusPlacementNonce: 0,
  focusObjectIds: [],
  focusObjectNonce: 0,
  branchPathFilterObjectIds: null,
  branchSubtreeFilterObjectIds: null,
  evidenceLayerVisible: false,
  minimapVisible: readMinimapVisible(),

  setWorkspace: (workspaceId) => set({ workspaceId }),
  setActiveBoard: (boardId) =>
    set((state) => {
      if (boardId && state.workspaceId) {
        saveActiveBoardPreference({
          workspaceId: state.workspaceId,
          boardId,
        });
      }
      return {
        activeBoardId: boardId,
        selectedPlacementIds: [],
        selectedSectionIds: [],
        editingPlacementId: null,
        editingObjectId: null,
        discussionOpen: false,
        activeAuxPanel: null,
        cardNavigatorOpen: false,
        activeTool: "select" as const,
        quickCaptureOpen: false,
        quickCaptureSeed: null,
        revisitOpen: false,
        agentOpen: false,
        agentLaunchSeed: null,
        activeDiscussionId: null,
        discussionDraftSeed: null,
        pendingDiscussionFocus: null,
        hoveredPlacementId: null,
        hoveredEdgeId: null,
        hasSelectedEdge: false,
        activeGestureNodeIds: EMPTY_GESTURE_NODE_IDS,
        relationViewMode: "overview" as const,
        relationFocusPlacementId: null,
        relationFocusDepth: 1 as const,
        enabledRelationTypes: [...RELATION_TYPES],
        branchLayoutPreview: null,
        readingLayoutPreview: null,
        appliedBranchLayout: null,
        collapsedBranchCategories: [],
        focusedSectionId: null,
        resizingPlacementId: null,
        focusPlacementIds: [],
        focusObjectIds: [],
        branchPathFilterObjectIds: null,
        branchSubtreeFilterObjectIds: null,
        evidenceLayerVisible: false,
      };
    }),
  setSelection: (placementIds, sectionIds = []) =>
    set({
      selectedPlacementIds: placementIds,
      selectedSectionIds: sectionIds,
    }),
  setEditingObject: (objectId) =>
    set((state) =>
      objectId
        ? {
            editingObjectId: objectId,
            editingPlacementId: null,
            activeAuxPanel: "inspector",
            discussionOpen: false,
            agentOpen: false,
          }
        : {
            editingObjectId: null,
            ...(state.activeAuxPanel === "inspector"
              ? { activeAuxPanel: null }
              : {}),
          },
    ),
  setEditingPlacement: (placementId) =>
    set((state) =>
      placementId
        ? {
            editingPlacementId: placementId,
            editingObjectId: null,
            ...(state.activeAuxPanel === "inspector"
              ? { activeAuxPanel: null }
              : {}),
          }
        : {
            editingPlacementId: null,
            editingObjectId: null,
            ...(state.activeAuxPanel === "inspector"
              ? { activeAuxPanel: null }
              : {}),
          },
    ),
  setActiveTool: (tool) => set({ activeTool: tool }),
  setHoveredPlacement: (id) => set({ hoveredPlacementId: id }),
  setHoveredEdge: (id) => set({ hoveredEdgeId: id }),
  setHasSelectedEdge: (selected) =>
    set((state) =>
      state.hasSelectedEdge === selected
        ? state
        : { hasSelectedEdge: selected },
    ),
  setActiveGestureNodeIds: (ids) =>
    set((state) =>
      state.activeGestureNodeIds === ids
        ? state
        : { activeGestureNodeIds: ids },
    ),
  setRelationViewMode: (mode) =>
    set((state) => ({
      relationViewMode: mode,
      branchLayoutPreview: null,
      readingLayoutPreview: null,
      appliedBranchLayout: null,
      collapsedBranchCategories: [],
      focusedSectionId: null,
      ...(mode === "focus" && !state.relationFocusPlacementId
        ? {
            relationFocusPlacementId:
              state.selectedPlacementIds[0] ?? null,
          }
        : {}),
    })),
  restoreRelationView: (preference) =>
    set({
      relationViewMode: preference.mode,
      relationFocusPlacementId: preference.focusPlacementId,
      relationFocusDepth: preference.focusDepth,
      enabledRelationTypes: RELATION_TYPES.filter((type) =>
        preference.enabledRelationTypes.includes(type),
      ),
      branchLayoutPreview: null,
      readingLayoutPreview: null,
      appliedBranchLayout: preference.appliedBranchLayout ?? null,
      collapsedBranchCategories: preference.appliedBranchLayout
        ? (preference.collapsedBranchCategories ?? [])
        : [],
      focusedSectionId: preference.focusedSectionId ?? null,
    }),
  focusRelationPlacement: (placementId) =>
    set((state) => {
      const togglingOff =
        state.relationViewMode === "focus" &&
        state.relationFocusPlacementId === placementId;
      return togglingOff
        ? {
            relationViewMode: "overview",
            relationFocusPlacementId: null,
            branchLayoutPreview: null,
            appliedBranchLayout: null,
            collapsedBranchCategories: [],
            focusedSectionId: null,
          }
        : {
            relationViewMode: "focus",
            relationFocusPlacementId: placementId,
            branchLayoutPreview: null,
            appliedBranchLayout: null,
            collapsedBranchCategories: [],
            focusedSectionId: null,
          };
    }),
  clearRelationFocus: () =>
    set((state) => ({
      relationFocusPlacementId: null,
      branchLayoutPreview: null,
      appliedBranchLayout: null,
      collapsedBranchCategories: [],
      focusedSectionId: null,
      ...(state.relationViewMode === "focus"
        ? { relationViewMode: "overview" as const }
        : {}),
    })),
  setRelationFocusDepth: (depth) =>
    set({
      relationFocusDepth: depth,
      branchLayoutPreview: null,
      appliedBranchLayout: null,
      collapsedBranchCategories: [],
      focusedSectionId: null,
    }),
  toggleRelationType: (type) =>
    set((state) => {
      const enabled = state.enabledRelationTypes.includes(type);
      return {
        enabledRelationTypes: RELATION_TYPES.filter((candidate) =>
          enabled
            ? candidate !== type &&
              state.enabledRelationTypes.includes(candidate)
            : candidate === type ||
              state.enabledRelationTypes.includes(candidate),
        ),
        branchLayoutPreview: null,
        appliedBranchLayout: null,
        collapsedBranchCategories: [],
        focusedSectionId: null,
      };
    }),
  setBranchLayoutPreview: (preview) =>
    set({
      branchLayoutPreview: preview,
      readingLayoutPreview: null,
      appliedBranchLayout: null,
      collapsedBranchCategories: [],
      focusedSectionId: null,
    }),
  clearBranchLayoutPreview: () =>
    set((state) =>
      state.branchLayoutPreview ? { branchLayoutPreview: null } : state,
    ),
  setReadingLayoutPreview: (preview) =>
    set({
      readingLayoutPreview: preview,
      branchLayoutPreview: null,
      appliedBranchLayout: null,
      collapsedBranchCategories: [],
      focusedSectionId: null,
    }),
  clearReadingLayoutPreview: () =>
    set((state) =>
      state.readingLayoutPreview ? { readingLayoutPreview: null } : state,
    ),
  setAppliedBranchLayout: (layout) =>
    set({
      appliedBranchLayout: layout,
      collapsedBranchCategories: [],
    }),
  clearAppliedBranchLayout: () =>
    set((state) =>
      state.appliedBranchLayout
        ? {
            appliedBranchLayout: null,
            collapsedBranchCategories: [],
          }
        : state,
    ),
  toggleBranchCollapse: (category) =>
    set((state) => ({
      collapsedBranchCategories: state.collapsedBranchCategories.includes(
        category,
      )
        ? state.collapsedBranchCategories.filter(
            (candidate) => candidate !== category,
          )
        : [...state.collapsedBranchCategories, category],
    })),
  setFocusedSection: (sectionId) => set({ focusedSectionId: sectionId }),
  toggleFocusedSection: (sectionId) =>
    set((state) => ({
      focusedSectionId:
        state.focusedSectionId === sectionId ? null : sectionId,
    })),
  beginPlacementResize: (id) => set({ resizingPlacementId: id }),
  clearPlacementResize: (id) =>
    set((state) =>
      state.resizingPlacementId === id ? { resizingPlacementId: null } : state,
    ),
  // Keep the gesture active until BoardCanvas applies the commit and clears it —
  // otherwise routing can run one frame on pre-resize geometry.
  commitPlacementResize: (commit) => set({ placementResizeCommit: commit }),
  clearPlacementResizeCommit: () => set({ placementResizeCommit: null }),
  openPendingConnection: (draft) => set({ pendingConnection: draft }),
  clearPendingConnection: () => set({ pendingConnection: null }),
  setDefaultRelationType: (type) => set({ defaultRelationType: type }),
  setDiscussionOpen: (open) =>
    set((state) =>
      open
        ? {
            activeAuxPanel: "discussion",
            discussionOpen: true,
            agentOpen: false,
          }
        : {
            activeAuxPanel:
              state.activeAuxPanel === "discussion"
                ? null
                : state.activeAuxPanel,
            discussionOpen: false,
            pendingDiscussionFocus: null,
            discussionDraftSeed: null,
          },
    ),
  setDiscussionWidth: (width) =>
    set({ discussionWidth: Math.min(520, Math.max(340, width)) }),
  openAuxPanel: (panel) =>
    set({
      activeAuxPanel: panel,
      discussionOpen: panel === "discussion",
      agentOpen: panel === "agent",
    }),
  closeAuxPanel: () =>
    set({
      activeAuxPanel: null,
      discussionOpen: false,
      agentOpen: false,
      pendingDiscussionFocus: null,
      discussionDraftSeed: null,
    }),
  openCardNavigator: () => set({ cardNavigatorOpen: true }),
  closeCardNavigator: () => set({ cardNavigatorOpen: false }),
  toggleCardNavigator: () =>
    set((state) => ({ cardNavigatorOpen: !state.cardNavigatorOpen })),
  setQuickCaptureOpen: (open) =>
    set((state) => ({
      quickCaptureOpen: open,
      ...(open
        ? {
            editingObjectId: null,
            ...(state.activeAuxPanel === "inspector"
              ? { activeAuxPanel: null }
              : {}),
            revisitOpen: false,
          }
        : { quickCaptureSeed: null }),
    })),
  setQuickCaptureSeed: (text) => set({ quickCaptureSeed: text }),
  openQuickCaptureWithSeed: (text) =>
    set((state) => ({
      quickCaptureSeed: text,
      quickCaptureOpen: true,
      editingObjectId: null,
      ...(state.activeAuxPanel === "inspector"
        ? { activeAuxPanel: null }
        : {}),
      revisitOpen: false,
    })),
  setRevisitOpen: (open) =>
    set((state) => ({
      revisitOpen: open,
      ...(open
        ? {
            editingObjectId: null,
            ...(state.activeAuxPanel === "inspector"
              ? { activeAuxPanel: null }
              : {}),
            quickCaptureOpen: false,
          }
        : {}),
    })),
  setHistoryOpen: (open) => set({ historyOpen: open }),
  setAgentOpen: (open) =>
    set((state) =>
      open
        ? {
            activeAuxPanel: "agent",
            agentOpen: true,
            discussionOpen: false,
          }
        : {
            activeAuxPanel:
              state.activeAuxPanel === "agent" ? null : state.activeAuxPanel,
            agentOpen: false,
          },
    ),
  openAgentWithContext: (seed) =>
    set({
      activeAuxPanel: "agent",
      agentOpen: true,
      agentLaunchSeed: seed,
      discussionOpen: false,
      editingObjectId: null,
      cardNavigatorOpen: false,
      quickCaptureOpen: false,
      revisitOpen: false,
      historyOpen: false,
    }),
  clearAgentLaunchSeed: () => set({ agentLaunchSeed: null }),
  setActiveDiscussionId: (id) => set({ activeDiscussionId: id }),
  requestDiscussionFocus: (discussionId, messageId) =>
    set({ pendingDiscussionFocus: { discussionId, messageId } }),
  clearDiscussionFocus: () => set({ pendingDiscussionFocus: null }),
  openDiscussionWithDraft: (seed) =>
    set({
      activeAuxPanel: "discussion",
      discussionOpen: true,
      activeDiscussionId: seed.discussionId,
      discussionDraftSeed: seed,
      pendingDiscussionFocus: seed.focusMessageId
        ? {
            discussionId: seed.discussionId,
            messageId: seed.focusMessageId,
          }
        : null,
      editingObjectId: null,
      cardNavigatorOpen: false,
      quickCaptureOpen: false,
      quickCaptureSeed: null,
      revisitOpen: false,
      historyOpen: false,
      agentOpen: false,
      agentLaunchSeed: null,
    }),
  clearDiscussionDraftSeed: () => set({ discussionDraftSeed: null }),
  setLastError: (message) => set({ lastError: message }),
  bumpDataVersion: () => set((s) => ({ dataVersion: s.dataVersion + 1 })),
  requestFitView: () => set((s) => ({ fitViewNonce: s.fitViewNonce + 1 })),
  requestZoomReset: () =>
    set((s) => ({ zoomResetNonce: s.zoomResetNonce + 1 })),
  requestFocusPlacements: (placementIds) =>
    set((s) => ({
      focusPlacementIds: placementIds,
      focusPlacementNonce: s.focusPlacementNonce + 1,
    })),
  requestFocusObjects: (objectIds) =>
    set((s) => ({
      focusObjectIds: objectIds,
      focusObjectNonce: s.focusObjectNonce + 1,
    })),
  setBranchPathFilter: (objectIds) =>
    set({
      branchPathFilterObjectIds:
        objectIds && objectIds.length > 0
          ? [...new Set(objectIds)]
          : null,
      branchSubtreeFilterObjectIds: null,
    }),
  setBranchSubtreeFilter: (objectIds) =>
    set({
      branchSubtreeFilterObjectIds:
        objectIds && objectIds.length > 0
          ? [...new Set(objectIds)]
          : null,
      branchPathFilterObjectIds: null,
    }),
  clearBranchCanvasFilter: () =>
    set({
      branchPathFilterObjectIds: null,
      branchSubtreeFilterObjectIds: null,
    }),
  setEvidenceLayerVisible: (visible) =>
    set({ evidenceLayerVisible: visible }),
  setMinimapVisible: (visible) => {
    saveMinimapVisible(visible);
    set({ minimapVisible: visible });
  },
}));
