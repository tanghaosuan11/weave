import type { KnowledgeSource } from "../../domain/common/types.js";
import type { TransactionContext } from "../ports/transaction.js";
import { fail, requireEntity } from "../commands/errors.js";

export interface KnowledgeSourceScope {
  workspaceId: string;
  /** When set, the source discussion must belong to this board. */
  boardId?: string | null;
  /** When set, all sources must come from this discussion. */
  discussionId?: string;
}

/**
 * Validate discussion-message provenance before it is attached to a new
 * object, relation, annotation, or proposal operation.
 */
export async function validateKnowledgeSources(
  tx: TransactionContext,
  sources: KnowledgeSource[] | undefined,
  scope: KnowledgeSourceScope,
): Promise<KnowledgeSource[]> {
  if (!sources || sources.length === 0) return [];
  const seen = new Set<string>();
  const resolved: KnowledgeSource[] = [];
  for (const source of sources) {
    const key = `${source.discussionId}:${source.messageId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const discussion = requireEntity(
      await tx.get("discussions", source.discussionId),
      "Source discussion not found",
    );
    if (discussion.workspaceId !== scope.workspaceId) {
      fail(
        "INVALID_REFERENCE",
        "Source discussion belongs to another workspace",
      );
    }
    if (scope.discussionId && discussion.id !== scope.discussionId) {
      fail(
        "INVALID_REFERENCE",
        "Source discussion is outside this proposal",
      );
    }
    if (scope.boardId && discussion.boardId !== scope.boardId) {
      fail(
        "INVALID_REFERENCE",
        "Source discussion is not on this board",
      );
    }
    const message = requireEntity(
      await tx.get("messages", source.messageId),
      "Source message not found",
    );
    if (message.discussionId !== source.discussionId) {
      fail(
        "INVALID_REFERENCE",
        "Source message is outside its discussion",
      );
    }
    if (message.workspaceId !== scope.workspaceId) {
      fail(
        "INVALID_REFERENCE",
        "Source message belongs to another workspace",
      );
    }
    resolved.push(source);
  }
  if (resolved.length > 8) {
    fail("VALIDATION_FAILED", "A provenance list supports at most 8 sources");
  }
  return resolved;
}

export async function validateOperationSources(
  tx: TransactionContext,
  operationSources: Record<string, KnowledgeSource[]> | undefined,
  scope: KnowledgeSourceScope,
): Promise<Record<string, KnowledgeSource[]>> {
  if (!operationSources) return {};
  const resolved: Record<string, KnowledgeSource[]> = {};
  for (const [opId, sources] of Object.entries(operationSources)) {
    const validated = await validateKnowledgeSources(tx, sources, scope);
    if (validated.length > 0) resolved[opId] = validated;
  }
  return resolved;
}
