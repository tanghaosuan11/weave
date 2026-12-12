import {
  useCallback,
  useEffect,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import type { BoardId, BoardSnapshot } from "@thinking/core";
import { api } from "../../../infrastructure/http/api";
import { useCanvasUI } from "../../../state/canvas-ui";

/**
 * Stale-while-revalidate board read model.
 * Never clears the current snapshot on refresh — that would unmount React Flow
 * and look like a full page reload after every drag save.
 */
export function useBoardSnapshot(boardId: BoardId | null): {
  snapshot: BoardSnapshot | null | undefined;
  setSnapshot: Dispatch<SetStateAction<BoardSnapshot | null | undefined>>;
  refresh: () => Promise<void>;
} {
  const dataVersion = useCanvasUI((s) => s.dataVersion);
  const [snapshot, setSnapshot] = useState<BoardSnapshot | null | undefined>(
    undefined,
  );

  const refresh = useCallback(async () => {
    if (!boardId) {
      setSnapshot(null);
      return;
    }
    const data = await api.getBoardSnapshot(boardId);
    setSnapshot(data);
  }, [boardId]);

  useEffect(() => {
    let cancelled = false;
    if (!boardId) {
      setSnapshot(null);
      return;
    }
    // Keep previous snapshot visible while fetching.
    void api
      .getBoardSnapshot(boardId)
      .then((data) => {
        if (!cancelled) setSnapshot(data);
      })
      .catch(() => {
        if (!cancelled) setSnapshot((prev) => (prev === undefined ? null : prev));
      });
    return () => {
      cancelled = true;
    };
  }, [boardId, dataVersion]);

  return { snapshot, setSnapshot, refresh };
}
