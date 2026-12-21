import type { AuditEvent } from "@thinking/core";
import { useRemoteQuery } from "../../hooks/use-remote-list";
import { api } from "../../infrastructure/http/api";

const EMPTY_AUDIT_EVENTS: AuditEvent[] = [];

export function useAuditEvents(
  workspaceId: string | null,
  limit = 100,
): AuditEvent[] {
  return useRemoteQuery(
    workspaceId ? `audit-events:${workspaceId}:${limit}` : null,
    () => api.getAuditEvents(workspaceId!, limit),
    EMPTY_AUDIT_EVENTS,
  );
}
