import {
  useCallback,
  useEffect,
  type Dispatch,
  type SetStateAction,
} from "react";
import type { BoardId, BoardSnapshot } from "@thinking/core";
import { useCanvasUI } from "../../../state/canvas-ui";
import {
  ensureBoardSnapshot,
  refreshBoardSnapshot,
  useBoardSnapshotStore,
} from "./board-snapshot-store";

/**
 * Stale-while-revalidate board read model backed by one shared store.
 * Never clears the current snapshot on refresh — that would unmount React Flow
 * and look like a full page reload after every drag save.
 */
export function useBoardSnapshot(boardId: BoardId | null): {
  snapshot: BoardSnapshot | null | undefined;
  setSnapshot: Dispatch<SetStateAction<BoardSnapshot | null | undefined>>;
  refresh: () => Promise<void>;
} {
  const dataVersion = useCanvasUI((s) => s.dataVersion);
  const snapshot = useBoardSnapshotStore((s) => {
    if (!boardId) return null;
    const entry = s.entries[boardId];
    return entry ? entry.snapshot : undefined;
  });

  const setSnapshot = useCallback<Dispatch<
    SetStateAction<BoardSnapshot | null | undefined>
  >>(
    (update) => {
      if (!boardId) return;
      useBoardSnapshotStore.getState().setSnapshot(boardId, update);
    },
    [boardId],
  );

  const refresh = useCallback(async () => {
    if (!boardId) return;
    await refreshBoardSnapshot(boardId);
  }, [boardId]);

  useEffect(() => {
    if (!boardId) return;
    void ensureBoardSnapshot(boardId, dataVersion);
  }, [boardId, dataVersion]);

  return { snapshot, setSnapshot, refresh };
}
