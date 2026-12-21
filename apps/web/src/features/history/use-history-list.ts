import type { HistoryListPage } from "@thinking/core";
import { useRemoteQuery } from "../../hooks/use-remote-list";
import { api } from "../../infrastructure/http/api";

const EMPTY_HISTORY_PAGE: HistoryListPage = {
  entries: [],
  totalEntries: 0,
  totalBytes: 0,
  limit: 50,
};

export function useHistoryList(
  workspaceId: string | null,
  limit = 50,
): HistoryListPage {
  return useRemoteQuery(
    workspaceId ? `history-list:${workspaceId}:${limit}` : null,
    () => api.getHistory(workspaceId!, limit),
    EMPTY_HISTORY_PAGE,
  );
}
