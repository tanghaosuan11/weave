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
      return `evidence:${dependency.ref}:${dependency.sourceRunId ?? ""}:${dependency.sourceFindingId ?? ""}`;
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

export type ProposalDependencyStaleReason =
  | "missing"
  | "changed"
  | "archived"
  | "scope_mismatch";

export interface ProposalInputDependencyStatus {
  dependency: ProposalInputDependency;
  status: "fresh" | "stale";
  reason?: ProposalDependencyStaleReason;
}

export interface ProposalInputDependencyEvaluation {
  fresh: boolean;
  dependencies: ProposalInputDependencyStatus[];
}

export interface ProposalDependencyResolver {
  getObject(
    objectId: string,
  ):
    | Promise<{ workspaceId: string; revision: string } | null | undefined>
    | { workspaceId: string; revision: string }
    | null
    | undefined;
  getRelation(
    relationId: string,
  ):
    | Promise<{ workspaceId: string; revision: string } | null | undefined>
    | { workspaceId: string; revision: string }
    | null
    | undefined;
  getDecision(
    decisionId: string,
  ):
    | Promise<
        | {
            workspaceId: string;
            boardId: string;
            archivedAt?: number;
            frame: { revision: string };
          }
        | null
        | undefined
      >
    | {
        workspaceId: string;
        boardId: string;
        archivedAt?: number;
        frame: { revision: string };
      }
    | null
    | undefined;
}

export interface ProposalDependencyScope {
  workspaceId: string;
  boardId: string;
  inputDependencies?: ProposalInputDependency[];
}

/**
 * Read-only freshness evaluation for Proposal dependencies. Unrelated
 * revisions are never inspected; only recorded object/relation/decision
 * dependencies can make a Proposal stale. Pinned evidence refs remain fresh as
 * immutable observations.
 */
export async function evaluateProposalInputDependencies(
  proposal: ProposalDependencyScope,
  resolver: ProposalDependencyResolver,
): Promise<ProposalInputDependencyEvaluation> {
  const statuses: ProposalInputDependencyStatus[] = [];
  for (const dependency of proposal.inputDependencies ?? []) {
    switch (dependency.kind) {
      case "object_revision": {
        const object = await resolver.getObject(dependency.objectId);
        if (!object) {
          statuses.push({ dependency, status: "stale", reason: "missing" });
        } else if (object.workspaceId !== proposal.workspaceId) {
          statuses.push({
            dependency,
            status: "stale",
            reason: "scope_mismatch",
          });
        } else if (object.revision !== dependency.revision) {
          statuses.push({ dependency, status: "stale", reason: "changed" });
        } else {
          statuses.push({ dependency, status: "fresh" });
        }
        break;
      }
      case "relation_revision": {
        const relation = await resolver.getRelation(dependency.relationId);
        if (!relation) {
          statuses.push({ dependency, status: "stale", reason: "missing" });
        } else if (relation.workspaceId !== proposal.workspaceId) {
          statuses.push({
            dependency,
            status: "stale",
            reason: "scope_mismatch",
          });
        } else if (relation.revision !== dependency.revision) {
          statuses.push({ dependency, status: "stale", reason: "changed" });
        } else {
          statuses.push({ dependency, status: "fresh" });
        }
        break;
      }
      case "decision_revision": {
        const decision = await resolver.getDecision(dependency.decisionId);
        if (!decision) {
          statuses.push({ dependency, status: "stale", reason: "missing" });
        } else if (
          decision.workspaceId !== proposal.workspaceId ||
          decision.boardId !== proposal.boardId
        ) {
          statuses.push({
            dependency,
            status: "stale",
            reason: "scope_mismatch",
          });
        } else if (decision.archivedAt !== undefined) {
          statuses.push({ dependency, status: "stale", reason: "archived" });
        } else if (decision.frame.revision !== dependency.frameRevision) {
          statuses.push({ dependency, status: "stale", reason: "changed" });
        } else {
          statuses.push({ dependency, status: "fresh" });
        }
        break;
      }
      case "evidence":
        statuses.push({ dependency, status: "fresh" });
        break;
    }
  }
  return {
    fresh: statuses.every((item) => item.status === "fresh"),
    dependencies: statuses,
  };
}

function staleMessage(
  dependency: ProposalInputDependency,
  reason: ProposalDependencyStaleReason | undefined,
): string {
  if (reason === "missing") {
    if (dependency.kind === "object_revision") {
      return `Input object ${dependency.objectId} is missing`;
    }
    if (dependency.kind === "relation_revision") {
      return `Input relation ${dependency.relationId} is missing`;
    }
  }
  switch (dependency.kind) {
    case "object_revision":
      return `Input object ${dependency.objectId} changed since proposal`;
    case "relation_revision":
      return `Input relation ${dependency.relationId} changed since proposal`;
    case "decision_revision":
      return `Input decision ${dependency.decisionId} changed since proposal`;
    case "evidence":
      return `Input evidence ${dependency.ref} changed since proposal`;
  }
}

/**
 * Validate mutable Proposal inputs inside the apply transaction. This is the
 * authoritative gate; the read-only freshness route uses the same evaluator
 * so review UI and apply semantics cannot drift.
 */
export async function assertProposalInputDependenciesFresh(
  tx: TransactionContext,
  proposal: ProposalDependencyScope,
): Promise<void> {
  const evaluation = await evaluateProposalInputDependencies(proposal, {
    getObject: (objectId) => tx.get("objects", objectId),
    getRelation: (relationId) => tx.get("relations", relationId),
    getDecision: (decisionId) => tx.get("decisions", decisionId),
  });
  const stale = evaluation.dependencies.find(
    (item) => item.status === "stale",
  );
  if (stale) {
    fail("PROPOSAL_STALE", staleMessage(stale.dependency, stale.reason));
  }
}

export interface ProposalDependencyFreshness {
  kind: ProposalInputDependency["kind"];
  ref: string;
  status: "fresh" | "stale";
  reason?: ProposalDependencyStaleReason;
}

export interface ProposalFreshnessReport {
  proposalId: string;
  fresh: boolean;
  dependencies: ProposalDependencyFreshness[];
}
