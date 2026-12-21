import type { AgentRunRecord, AgentTaskManifest } from "./contracts.js";

function mapLocalWorkspaceScopes(
  manifest: AgentTaskManifest,
  mode: "redact-root" | "portable-export",
): AgentTaskManifest {
  const resourceScopes = Array.isArray(manifest.resourceScopes)
    ? manifest.resourceScopes
    : [];
  return {
    ...manifest,
    resourceScopes: resourceScopes.map((scope) => {
      if (scope.kind !== "local_workspace") return scope;
      const { root: _root, ...withoutRoot } = scope;
      if (mode === "portable-export") {
        return {
          ...withoutRoot,
          approval: { kind: "authorization_required" },
        };
      }
      return withoutRoot;
    }),
  };
}

/**
 * Public API representation of a Run: local workspace roots stay server-side.
 * Approval timestamps remain visible as audit metadata.
 */
export function redactAgentRunForPublic(run: AgentRunRecord): AgentRunRecord {
  return {
    ...run,
    taskManifest: mapLocalWorkspaceScopes(run.taskManifest, "redact-root"),
  };
}

/**
 * Portable Workspace export representation: neither the absolute root nor a
 * reusable read-only approval may leave the current server. Imported scopes
 * always require explicit re-authorization.
 */
export function redactAgentRunForExport(run: AgentRunRecord): AgentRunRecord {
  return {
    ...run,
    taskManifest: mapLocalWorkspaceScopes(run.taskManifest, "portable-export"),
  };
}
