import { create } from "zustand";
import type {
  BoardId,
  CardHeightMode,
  ObjectId,
  PlacementId,
  Point,
  Rect,
  SectionId,
  RelationType,
} from "@thinking/core";

/** Optimistic resize result for BoardCanvas to merge into the snapshot. */
export interface PlacementResizeCommit {
  placementId: PlacementId;
  rect: Rect;
  heightMode: CardHeightMode;
  revision: string;
}

export type ActiveTool = "select" | "connect";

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
  draggingPositions: Record<PlacementId, Point>;
  draggingSectionPositions: Record<SectionId, Point>;
  /** Live rect while NodeResizer is active. */
  resizingRects: Record<PlacementId, Rect>;
  /** One-shot optimistic resize for BoardCanvas to apply. */
  placementResizeCommit: PlacementResizeCommit | null;
  pendingConnection: PendingConnection | null;
  defaultRelationType: RelationType;
  discussionOpen: boolean;
  /** Desktop split-pane width in CSS pixels. */
  discussionWidth: number;
  quickCaptureOpen: boolean;
  /** Prefilled Quick Capture text from a contextual action such as Extract. */
  quickCaptureSeed: string | null;
  revisitOpen: boolean;
  activeDiscussionId: string | null;
  /** One-shot navigation from a knowledge source to a discussion message. */
  pendingDiscussionFocus: {
    discussionId: string;
    messageId: string;
  } | null;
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

  setWorkspace(workspaceId: string): void;
  setActiveBoard(boardId: BoardId | null): void;
  setSelection(placementIds: PlacementId[], sectionIds?: SectionId[]): void;
  setEditingObject(objectId: ObjectId | null): void;
  setEditingPlacement(placementId: PlacementId | null): void;
  setActiveTool(tool: ActiveTool): void;
  setDraggingPosition(id: PlacementId, point: Point): void;
  setDraggingSectionPosition(id: SectionId, point: Point): void;
  clearDraggingPositions(): void;
  setResizingRect(id: PlacementId, rect: Rect): void;
  clearResizingRect(id: PlacementId): void;
  clearResizingRects(): void;
  commitPlacementResize(commit: PlacementResizeCommit): void;
  clearPlacementResizeCommit(): void;
  openPendingConnection(draft: PendingConnection): void;
  clearPendingConnection(): void;
  setDefaultRelationType(type: RelationType): void;
  setDiscussionOpen(open: boolean): void;
  setDiscussionWidth(width: number): void;
  setQuickCaptureOpen(open: boolean): void;
  setQuickCaptureSeed(text: string | null): void;
  openQuickCaptureWithSeed(text: string): void;
  setRevisitOpen(open: boolean): void;
  setActiveDiscussionId(id: string | null): void;
  requestDiscussionFocus(discussionId: string, messageId: string): void;
  clearDiscussionFocus(): void;
  setLastError(message: string | null): void;
  bumpDataVersion(): void;
  requestFitView(): void;
  requestZoomReset(): void;
  requestFocusPlacements(placementIds: PlacementId[]): void;
  requestFocusObjects(objectIds: ObjectId[]): void;
}

export const useCanvasUI = create<CanvasUIState>((set) => ({
  activeBoardId: null,
  workspaceId: null,
  selectedPlacementIds: [],
  selectedSectionIds: [],
  editingObjectId: null,
  editingPlacementId: null,
  activeTool: "select",
  draggingPositions: {},
  draggingSectionPositions: {},
  resizingRects: {},
  placementResizeCommit: null,
  pendingConnection: null,
  defaultRelationType: "related_to",
  discussionOpen: false,
  discussionWidth: 360,
  quickCaptureOpen: false,
  quickCaptureSeed: null,
  revisitOpen: false,
  activeDiscussionId: null,
  pendingDiscussionFocus: null,
  lastError: null,
  dataVersion: 0,
  fitViewNonce: 0,
  zoomResetNonce: 0,
  focusPlacementIds: [],
  focusPlacementNonce: 0,
  focusObjectIds: [],
  focusObjectNonce: 0,

  setWorkspace: (workspaceId) => set({ workspaceId }),
  setActiveBoard: (boardId) =>
    set({
      activeBoardId: boardId,
      editingPlacementId: null,
      editingObjectId: null,
      discussionOpen: false,
      quickCaptureOpen: false,
      quickCaptureSeed: null,
      revisitOpen: false,
      activeDiscussionId: null,
      resizingRects: {},
      draggingPositions: {},
      draggingSectionPositions: {},
      focusPlacementIds: [],
      focusObjectIds: [],
    }),
  setSelection: (placementIds, sectionIds = []) =>
    set({
      selectedPlacementIds: placementIds,
      selectedSectionIds: sectionIds,
    }),
  setEditingObject: (objectId) =>
    set({
      editingObjectId: objectId,
      ...(objectId ? { editingPlacementId: null } : {}),
    }),
  setEditingPlacement: (placementId) =>
    set({
      editingPlacementId: placementId,
      ...(placementId ? { editingObjectId: null } : {}),
    }),
  setActiveTool: (tool) => set({ activeTool: tool }),
  setDraggingPosition: (id, point) =>
    set((state) => ({
      draggingPositions: { ...state.draggingPositions, [id]: point },
    })),
  setDraggingSectionPosition: (id, point) =>
    set((state) => ({
      draggingSectionPositions: {
        ...state.draggingSectionPositions,
        [id]: point,
      },
    })),
  clearDraggingPositions: () =>
    set({ draggingPositions: {}, draggingSectionPositions: {} }),
  setResizingRect: (id, rect) =>
    set((state) => ({
      resizingRects: { ...state.resizingRects, [id]: rect },
    })),
  clearResizingRect: (id) =>
    set((state) => {
      if (!(id in state.resizingRects)) return state;
      const next = { ...state.resizingRects };
      delete next[id];
      return { resizingRects: next };
    }),
  clearResizingRects: () => set({ resizingRects: {} }),
  // Keep resizingRects until BoardCanvas applies the commit and clears it —
  // otherwise routing can run one frame on pre-resize geometry.
  commitPlacementResize: (commit) => set({ placementResizeCommit: commit }),
  clearPlacementResizeCommit: () => set({ placementResizeCommit: null }),
  openPendingConnection: (draft) => set({ pendingConnection: draft }),
  clearPendingConnection: () => set({ pendingConnection: null }),
  setDefaultRelationType: (type) => set({ defaultRelationType: type }),
  setDiscussionOpen: (open) =>
    set(
      open
        ? { discussionOpen: true }
        : { discussionOpen: false, pendingDiscussionFocus: null },
    ),
  setDiscussionWidth: (width) =>
    set({ discussionWidth: Math.min(520, Math.max(300, width)) }),
  setQuickCaptureOpen: (open) =>
    set({
      quickCaptureOpen: open,
      ...(open
        ? { editingObjectId: null, revisitOpen: false }
        : { quickCaptureSeed: null }),
    }),
  setQuickCaptureSeed: (text) => set({ quickCaptureSeed: text }),
  openQuickCaptureWithSeed: (text) =>
    set({
      quickCaptureSeed: text,
      quickCaptureOpen: true,
      editingObjectId: null,
      revisitOpen: false,
    }),
  setRevisitOpen: (open) =>
    set({
      revisitOpen: open,
      ...(open
        ? { editingObjectId: null, quickCaptureOpen: false }
        : {}),
    }),
  setActiveDiscussionId: (id) => set({ activeDiscussionId: id }),
  requestDiscussionFocus: (discussionId, messageId) =>
    set({ pendingDiscussionFocus: { discussionId, messageId } }),
  clearDiscussionFocus: () => set({ pendingDiscussionFocus: null }),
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
}));
