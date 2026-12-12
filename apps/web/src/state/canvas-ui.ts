import { create } from "zustand";
import type {
  BoardId,
  ObjectId,
  PlacementId,
  Point,
  SectionId,
  RelationType,
} from "@thinking/core";

export type ActiveTool = "select" | "connect";

interface CanvasUIState {
  activeBoardId: BoardId | null;
  workspaceId: string | null;
  selectedPlacementIds: PlacementId[];
  selectedSectionIds: SectionId[];
  editingObjectId: ObjectId | null;
  activeTool: ActiveTool;
  draggingPositions: Record<PlacementId, Point>;
  draggingSectionPositions: Record<SectionId, Point>;
  connectSourcePlacementId: PlacementId | null;
  pendingRelationType: RelationType;
  discussionOpen: boolean;
  activeDiscussionId: string | null;
  lastError: string | null;
  dataVersion: number;

  setWorkspace(workspaceId: string): void;
  setActiveBoard(boardId: BoardId | null): void;
  setSelection(placementIds: PlacementId[], sectionIds?: SectionId[]): void;
  setEditingObject(objectId: ObjectId | null): void;
  setActiveTool(tool: ActiveTool): void;
  setDraggingPosition(id: PlacementId, point: Point): void;
  setDraggingSectionPosition(id: SectionId, point: Point): void;
  clearDraggingPositions(): void;
  setConnectSource(id: PlacementId | null): void;
  setPendingRelationType(type: RelationType): void;
  setDiscussionOpen(open: boolean): void;
  setActiveDiscussionId(id: string | null): void;
  setLastError(message: string | null): void;
  bumpDataVersion(): void;
}

export const useCanvasUI = create<CanvasUIState>((set) => ({
  activeBoardId: null,
  workspaceId: null,
  selectedPlacementIds: [],
  selectedSectionIds: [],
  editingObjectId: null,
  activeTool: "select",
  draggingPositions: {},
  draggingSectionPositions: {},
  connectSourcePlacementId: null,
  pendingRelationType: "related_to",
  discussionOpen: true,
  activeDiscussionId: null,
  lastError: null,
  dataVersion: 0,

  setWorkspace: (workspaceId) => set({ workspaceId }),
  setActiveBoard: (boardId) => set({ activeBoardId: boardId }),
  setSelection: (placementIds, sectionIds = []) =>
    set({
      selectedPlacementIds: placementIds,
      selectedSectionIds: sectionIds,
    }),
  setEditingObject: (objectId) => set({ editingObjectId: objectId }),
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
  setConnectSource: (id) => set({ connectSourcePlacementId: id }),
  setPendingRelationType: (type) => set({ pendingRelationType: type }),
  setDiscussionOpen: (open) => set({ discussionOpen: open }),
  setActiveDiscussionId: (id) => set({ activeDiscussionId: id }),
  setLastError: (message) => set({ lastError: message }),
  bumpDataVersion: () => set((s) => ({ dataVersion: s.dataVersion + 1 })),
}));
