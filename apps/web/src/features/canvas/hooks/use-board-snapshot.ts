import { useEffect, useState } from "react";
import type { BoardId, BoardSnapshot } from "@thinking/core";
import { api } from "../../../infrastructure/http/api";
import { useCanvasUI } from "../../../state/canvas-ui";

export function useBoardSnapshot(
  boardId: BoardId | null,
): BoardSnapshot | null | undefined {
  const dataVersion = useCanvasUI((s) => s.dataVersion);
  const [snapshot, setSnapshot] = useState<BoardSnapshot | null | undefined>(
    undefined,
  );

  useEffect(() => {
    let cancelled = false;
    if (!boardId) {
      setSnapshot(null);
      return;
    }
    setSnapshot(undefined);
    void api
      .getBoardSnapshot(boardId)
      .then((data) => {
        if (!cancelled) setSnapshot(data);
      })
      .catch(() => {
        if (!cancelled) setSnapshot(null);
      });
    return () => {
      cancelled = true;
    };
  }, [boardId, dataVersion]);

  return snapshot;
}
