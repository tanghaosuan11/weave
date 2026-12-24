import type {
  AIProposalDraft,
  CommandBus,
  KnowledgeObjectType,
  ProposalInputDependency,
} from "@thinking/core";
import { actorForAgentRun } from "./agent-actor.js";
import { envelope } from "../app/command-bus.js";
import type { Queries } from "../infrastructure/queries.js";
import type { AgentRunStore } from "./contracts.js";
import { deriveAgentProposalId } from "./proposal-tools.js";
import { agentResearchResultSchema } from "./research-result.js";

export type AgentFindingProposalErrorCode =
  | "NOT_FOUND"
  | "RUN_NOT_COMPLETED"
  | "RESEARCH_RESULT_REQUIRED"
  | "DISCUSSION_REQUIRED"
  | "DISCUSSION_MISMATCH"
  | "FINDING_NOT_FOUND"
  | "EVIDENCE_RECORD_MISSING"
  | "PROPOSAL_REJECTED"
  | "COMMAND_FAILED";

export class AgentFindingProposalError extends Error {
  readonly code: AgentFindingProposalErrorCode;
  readonly status: 400 | 404 | 409 | 500;

  constructor(
    code: AgentFindingProposalErrorCode,
    message: string,
    status: 400 | 404 | 409 | 500,
  ) {
    super(message);
    this.name = "AgentFindingProposalError";
    this.code = code;
    this.status = status;
  }
}

export interface PromoteAgentFindingInput {
  runId: string;
  findingId: string;
  type: KnowledgeObjectType;
  title: string;
  body: string;
}

export interface PromoteAgentFindingResult {
  proposalId: string;
  discussionId: string;
  runId: string;
  findingId: string;
  idempotentReplay: boolean;
}

export interface PromoteAgentFindingDependencies {
  runStore: Pick<AgentRunStore, "getRun">;
  queries: Pick<
    Queries,
    "getDiscussion" | "getBoardSnapshot" | "getMessage"
  >;
  bus: Pick<CommandBus, "execute">;
}

/**
 * Promote one immutable Run Finding into a normal pending Proposal draft via
 * the CommandBus. Evidence refs are copied as Proposal input dependencies from
 * the Run's recorded observations (never from free-form client data), and the
 * Run/Finding origin is retained for Proposal Review and object Trace.
 *
 * This never creates or applies a KnowledgeObject by itself; only an explicit
 * Proposal application can do that.
 */
export async function promoteAgentFindingToProposal(
  input: PromoteAgentFindingInput & PromoteAgentFindingDependencies,
): Promise<PromoteAgentFindingResult> {
  const run = await input.runStore.getRun(input.runId);
  if (!run) {
    throw new AgentFindingProposalError(
      "NOT_FOUND",
      "Agent run not found",
      404,
    );
  }
  if (run.status !== "completed") {
    throw new AgentFindingProposalError(
      "RUN_NOT_COMPLETED",
      `Agent run is ${run.status}; only completed runs have Research Results`,
      409,
    );
  }
  const storedResult = run.resultRefs.researchResult;
  const parsedResult = storedResult
    ? agentResearchResultSchema.safeParse(storedResult)
    : null;
  if (!parsedResult?.success) {
    throw new AgentFindingProposalError(
      "RESEARCH_RESULT_REQUIRED",
      "Agent run has no valid Research Result v1",
      409,
    );
  }
  const discussionId = run.taskManifest.initialScope.discussionId;
  if (!discussionId) {
    throw new AgentFindingProposalError(
      "DISCUSSION_REQUIRED",
      "Agent run has no Discussion to attach a Proposal to",
      400,
    );
  }
  const discussion = input.queries.getDiscussion(discussionId);
  if (!discussion) {
    throw new AgentFindingProposalError(
      "NOT_FOUND",
      "Discussion not found",
      404,
    );
  }
  if (
    discussion.workspaceId !== run.taskManifest.initialScope.workspaceId ||
    discussion.boardId !== run.taskManifest.initialScope.boardId
  ) {
    throw new AgentFindingProposalError(
      "DISCUSSION_MISMATCH",
      "Discussion does not belong to the Run's board",
      400,
    );
  }
  const snapshot = input.queries.getBoardSnapshot(discussion.boardId);
  if (
    !snapshot ||
    snapshot.board.workspaceId !== discussion.workspaceId
  ) {
    throw new AgentFindingProposalError(
      "NOT_FOUND",
      "Board not found for the Run's Discussion",
      404,
    );
  }

  const finding = parsedResult.data.findings.find(
    (item) => item.id === input.findingId,
  );
  if (!finding) {
    throw new AgentFindingProposalError(
      "FINDING_NOT_FOUND",
      "Finding not found in this Run's Research Result",
      404,
    );
  }

  const evidenceByRef = new Map(
    (run.resultRefs.evidenceRecords ?? []).map((record) => [
      record.ref,
      record,
    ]),
  );
  const seenRefs = new Set<string>();
  const inputDependencies: ProposalInputDependency[] = [];
  for (const link of finding.evidenceLinks) {
    if (seenRefs.has(link.ref)) continue;
    seenRefs.add(link.ref);
    const record = evidenceByRef.get(link.ref);
    if (!record) {
      throw new AgentFindingProposalError(
        "EVIDENCE_RECORD_MISSING",
        `Evidence record for "${link.ref}" is missing from the Run`,
        409,
      );
    }
    inputDependencies.push({
      kind: "evidence",
      ref: record.ref,
      sourceType: record.sourceType,
      ...(record.revision ? { revision: record.revision } : {}),
      observedAt: record.observedAt,
      ...(record.excerpt
        ? {
            excerpt: record.excerpt,
            excerptTruncated: record.excerptTruncated ?? false,
          }
        : {}),
      sourceRunId: run.id,
      sourceFindingId: finding.id,
    });
  }

  const title = input.title.trim();
  if (!title) {
    throw new AgentFindingProposalError(
      "PROPOSAL_REJECTED",
      "Card title is required",
      400,
    );
  }
  const createOpId = "finding_create";
  const placeOpId = "finding_place";
  const objectRef = "finding_card";
  const draft: AIProposalDraft = {
    schemaVersion: 1,
    summary: `Promote Finding ${finding.id} from Run ${run.id.slice(0, 8)}: ${title.slice(0, 200)}`,
    response: "",
    operations: [
      {
        opId: createOpId,
        type: "create_object",
        ref: objectRef,
        object: {
          type: input.type,
          title,
          body: input.body,
        },
        rationale: `Retain Run ${run.id.slice(0, 8)} Finding ${finding.id} as a reviewable card.`,
      },
      {
        opId: placeOpId,
        type: "place_object",
        object: { kind: "new", ref: objectRef },
        rationale: "Place the promoted card on the board after review.",
      },
    ],
  };

  const linkedMessage = run.resultRefs.discussionMessages?.find(
    (link) => link.discussionId === discussionId,
  );
  const linkedMessageRecord = linkedMessage
    ? input.queries.getMessage(linkedMessage.messageId)
    : null;
  const operationSources =
    linkedMessageRecord &&
    linkedMessageRecord.role === "assistant" &&
    linkedMessageRecord.status === "complete" &&
    linkedMessageRecord.discussionId === discussionId
      ? {
          [createOpId]: [
            {
              kind: "discussion_message" as const,
              discussionId,
              messageId: linkedMessageRecord.id,
            },
          ],
        }
      : undefined;

  const proposalId = deriveAgentProposalId({
    runId: run.id,
    discussionId,
    draft,
  });
  const commandResult = await input.bus.execute(
    envelope(
      {
        type: "create_discussion_proposal",
        proposalId,
        discussionId,
        draft,
        ...(operationSources ? { operationSources } : {}),
        observedBoardRevision: snapshot.board.revision,
        baseObjectRevisions: [],
        ...(inputDependencies.length > 0 ? { inputDependencies } : {}),
      },
      actorForAgentRun(run),
    ),
  );
  if (!commandResult.ok) {
    throw new AgentFindingProposalError(
      "PROPOSAL_REJECTED",
      `${commandResult.error.code}: ${commandResult.error.message}`,
      400,
    );
  }
  const payload = commandResult.value.result as
    | { proposalId?: unknown; discussionId?: unknown; idempotentReplay?: unknown }
    | undefined;
  if (typeof payload?.proposalId !== "string") {
    throw new AgentFindingProposalError(
      "COMMAND_FAILED",
      "Proposal command did not return a proposal id",
      500,
    );
  }
  return {
    proposalId: payload.proposalId,
    discussionId:
      typeof payload.discussionId === "string"
        ? payload.discussionId
        : discussionId,
    runId: run.id,
    findingId: finding.id,
    idempotentReplay: payload.idempotentReplay === true,
  };
}
