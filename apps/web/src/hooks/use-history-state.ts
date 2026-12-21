import type { HistoryState } from "@thinking/core";
import { api } from "../infrastructure/http/api";
import { useRemoteQuery } from "./use-remote-list";

const EMPTY_HISTORY_STATE: HistoryState = {
  canUndo: false,
  canRedo: false,
};

export function useHistoryState(workspaceId: string | null): HistoryState {
  return useRemoteQuery(
    workspaceId ? `history-state:${workspaceId}` : null,
    () => api.getHistoryState(workspaceId!),
    EMPTY_HISTORY_STATE,
  );
}
