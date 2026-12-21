import type { ProposalInputDependency } from "../../domain/proposal/types.js";
import type { TransactionContext } from "../ports/transaction.js";
import { fail } from "../commands/errors.js";

function dependencyKey(dependency: ProposalInputDependency): string {
  switch (dependency.kind) {
    case "object_revision":
      return `object:${dependency.objectId}@${dependency.revision}`;
    case "relation_revision":
      return `relation:${dependency.relationId}@${dependency.revision}`;
    case "decision_revision":
      return `decision:${dependency.decisionId}@${dependency.frameRevision}`;
    case "evidence":
      return `evidence:${dependency.ref}`;
  }
}

export function normalizeProposalInputDependencies(
  dependencies: ProposalInputDependency[] | undefined,
): ProposalInputDependency[] {
  if (!dependencies || dependencies.length === 0) return [];
  const seen = new Set<string>();
  const result: ProposalInputDependency[] = [];
  for (const dependency of dependencies) {
    const key = dependencyKey(dependency);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(dependency);
  }
  return result;
}

/**
 * Validate mutable Proposal inputs inside the apply transaction. Unrelated
 * revisions are never inspected; only recorded object/relation/decision
 * dependencies can make a Proposal stale. Pinned evidence refs remain valid
 * as observations.
 */
export async function assertProposalInputDependenciesFresh(
  tx: TransactionContext,
  proposal: {
    workspaceId: string;
    boardId: string;
    inputDependencies?: ProposalInputDependency[];
  },
): Promise<void> {
  for (const dependency of proposal.inputDependencies ?? []) {
    switch (dependency.kind) {
      case "object_revision": {
        const object = await tx.get("objects", dependency.objectId);
        if (!object) {
          fail(
            "PROPOSAL_STALE",
            `Input object ${dependency.objectId} is missing`,
          );
        }
        if (
          object.workspaceId !== proposal.workspaceId ||
          object.revision !== dependency.revision
        ) {
          fail(
            "PROPOSAL_STALE",
            `Input object ${dependency.objectId} changed since proposal`,
          );
        }
        break;
      }
      case "relation_revision": {
        const relation = await tx.get("relations", dependency.relationId);
        if (!relation) {
          fail(
            "PROPOSAL_STALE",
            `Input relation ${dependency.relationId} is missing`,
          );
        }
        if (
          relation.workspaceId !== proposal.workspaceId ||
          relation.revision !== dependency.revision
        ) {
          fail(
            "PROPOSAL_STALE",
            `Input relation ${dependency.relationId} changed since proposal`,
          );
        }
        break;
      }
      case "decision_revision": {
        const decision = await tx.get("decisions", dependency.decisionId);
        if (
          !decision ||
          decision.workspaceId !== proposal.workspaceId ||
          decision.boardId !== proposal.boardId ||
          decision.archivedAt !== undefined ||
          decision.frame.revision !== dependency.frameRevision
        ) {
          fail(
            "PROPOSAL_STALE",
            `Input decision ${dependency.decisionId} changed since proposal`,
          );
        }
        break;
      }
      case "evidence":
        break;
    }
  }
}
