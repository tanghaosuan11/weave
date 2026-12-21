import type { AgentRuntimeRequest, AgentToolContext } from "./contracts.js";

/**
 * Derive the server-side capability context from the persisted TaskManifest.
 * Runtime-supplied tool arguments never contribute identity or scope here.
 */
export function createAgentToolContext(
  request: AgentRuntimeRequest,
): AgentToolContext {
  const scope = request.manifest.initialScope;
  return {
    runId: request.runId,
    attemptId: request.attemptId,
    workspaceId: scope.workspaceId,
    boardId: scope.boardId,
    ...(scope.discussionId ? { discussionId: scope.discussionId } : {}),
    capabilityProfile: request.manifest.capabilityProfile,
    resourceScopes: request.manifest.resourceScopes,
    toolPolicyVersion: request.manifest.toolPolicyVersion,
    ...(request.manifest.contextSnapshotRef
      ? { contextSnapshotRef: request.manifest.contextSnapshotRef }
      : {}),
    ...(request.manifest.budget
      ? { budget: request.manifest.budget }
      : {}),
  };
}
