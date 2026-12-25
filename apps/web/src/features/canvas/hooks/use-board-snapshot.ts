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
 * Concurrent board-snapshot reads for the same board/data version share one
 * request and parsed payload. Every mounted snapshot consumer (canvas chrome,
 * panels, dialogs) runs its fetch effect in the same commit, so without this
 * a single command would fan out into one full snapshot request per consumer.
 */
const inFlightSnapshots = new Map<string, Promise<BoardSnapshot>>();

export function fetchBoardSnapshot(
  boardId: BoardId,
  dataVersion: number,
): Promise<BoardSnapshot> {
  const key = `${boardId}:${dataVersion}`;
  const existing = inFlightSnapshots.get(key);
  if (existing) return existing;
  const request = api.getBoardSnapshot(boardId).finally(() => {
    if (inFlightSnapshots.get(key) === request) {
      inFlightSnapshots.delete(key);
    }
  });
  inFlightSnapshots.set(key, request);
  return request;
}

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
    void fetchBoardSnapshot(boardId, dataVersion)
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
