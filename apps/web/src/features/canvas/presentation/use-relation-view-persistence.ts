import { useEffect, useRef } from "react";
import type { BoardId, BoardSnapshot } from "@thinking/core";
import { useCanvasUI } from "../../../state/canvas-ui";
import {
  loadRelationViewPreference,
  saveRelationViewPreference,
} from "./relation-view-persistence";

/**
 * Restore and persist the per-board relation view state.
 *
 * The relation mode, locked Focus root, depth and filters live in transient
 * canvas state; this hook mirrors them into localStorage so a browser refresh
 * returns to the same view. Invalid/deleted Focus roots fall back to Overview.
 */
export function useRelationViewPersistence(
  boardId: BoardId | null,
  snapshot: BoardSnapshot | null | undefined,
): void {
  const mode = useCanvasUI((s) => s.relationViewMode);
  const focusPlacementId = useCanvasUI(
    (s) => s.relationFocusPlacementId,
  );
  const focusDepth = useCanvasUI((s) => s.relationFocusDepth);
  const enabledRelationTypes = useCanvasUI(
    (s) => s.enabledRelationTypes,
  );
  const restoreRelationView = useCanvasUI(
    (s) => s.restoreRelationView,
  );
  const clearRelationFocus = useCanvasUI((s) => s.clearRelationFocus);
  const appliedBranchLayout = useCanvasUI(
    (s) => s.appliedBranchLayout,
  );
  const collapsedBranchCategories = useCanvasUI(
    (s) => s.collapsedBranchCategories,
  );
  const focusedSectionId = useCanvasUI((s) => s.focusedSectionId);
  const hydratedBoard = useRef<BoardId | null>(null);
  const skipNextSave = useRef(false);

  useEffect(() => {
    if (!boardId || !snapshot || snapshot.board.id !== boardId) return;
    if (hydratedBoard.current === boardId) return;
    hydratedBoard.current = boardId;
    const saved = loadRelationViewPreference(boardId);
    if (!saved) return;

    const rootExists = saved.focusPlacementId
      ? snapshot.placements.some(
          (item) => item.placement.id === saved.focusPlacementId,
        )
      : false;
    const restoredFocusId = rootExists
      ? saved.focusPlacementId
      : null;
    const savedBranchLayout =
      saved.mode === "focus" &&
      saved.branchLayout &&
      saved.branchLayout.rootPlacementId === restoredFocusId
        ? saved.branchLayout
        : null;
    const placementById = new Map(
      snapshot.placements.map((item) => [
        item.placement.id,
        item.placement,
      ]),
    );
    const branchLayoutMatches =
      savedBranchLayout !== null &&
      Object.entries(savedBranchLayout.positions).every(([id, point]) => {
        const placement = placementById.get(id);
        return (
          placement !== undefined &&
          Math.abs(placement.x - point.x) <= 2 &&
          Math.abs(placement.y - point.y) <= 2
        );
      });
    const appliedBranchLayout =
      savedBranchLayout && branchLayoutMatches
        ? { ...savedBranchLayout, boardId }
        : null;
    const restoredFocusedSectionId =
      saved.focusedSectionId &&
      snapshot.sections.some(
        (section) => section.id === saved.focusedSectionId,
      )
        ? saved.focusedSectionId
        : null;
    skipNextSave.current = true;
    restoreRelationView({
      mode: saved.mode,
      focusPlacementId: restoredFocusId,
      focusDepth: saved.focusDepth,
      enabledRelationTypes: saved.enabledRelationTypes,
      appliedBranchLayout,
      collapsedBranchCategories: appliedBranchLayout
        ? saved.collapsedBranchCategories
        : [],
      focusedSectionId: restoredFocusedSectionId,
    });
  }, [boardId, snapshot, restoreRelationView]);

  useEffect(() => {
    if (!boardId || hydratedBoard.current !== boardId) return;
    if (skipNextSave.current) {
      skipNextSave.current = false;
      return;
    }
    saveRelationViewPreference(boardId, {
      mode,
      focusPlacementId,
      focusDepth,
      enabledRelationTypes,
      branchLayout:
        mode === "focus" &&
        appliedBranchLayout &&
        appliedBranchLayout.boardId === boardId
          ? appliedBranchLayout
          : undefined,
      collapsedBranchCategories:
        appliedBranchLayout?.boardId === boardId
          ? collapsedBranchCategories
          : undefined,
      focusedSectionId: focusedSectionId ?? undefined,
    });
  }, [
    boardId,
    mode,
    focusPlacementId,
    focusDepth,
    enabledRelationTypes,
    appliedBranchLayout,
    collapsedBranchCategories,
    focusedSectionId,
  ]);

  // A persisted Focus root can disappear after a deletion or a board refresh.
  useEffect(() => {
    if (!boardId || !snapshot || snapshot.board.id !== boardId) return;
    if (mode !== "focus" || !focusPlacementId) return;
    if (
      snapshot.placements.some(
        (item) => item.placement.id === focusPlacementId,
      )
    ) {
      return;
    }
    clearRelationFocus();
  }, [boardId, snapshot, mode, focusPlacementId, clearRelationFocus]);
}
