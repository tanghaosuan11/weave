import type { CommandBus } from "@thinking/core";
import { envelope } from "../app/command-bus.js";
import { actorForAgentRun } from "./agent-actor.js";
import type { Queries } from "../infrastructure/queries.js";
import type { AgentRunRecord, AgentRunStore } from "./contracts.js";

export type AgentAnswerShareErrorCode =
  | "NOT_FOUND"
  | "RUN_NOT_COMPLETED"
  | "NO_ANSWER"
  | "DISCUSSION_REQUIRED"
  | "DISCUSSION_MISMATCH"
  | "COMMAND_FAILED";

export class AgentAnswerShareError extends Error {
  readonly code: AgentAnswerShareErrorCode;
  readonly status: 400 | 404 | 409 | 500;

  constructor(
    code: AgentAnswerShareErrorCode,
    message: string,
    status: 400 | 404 | 409 | 500,
  ) {
    super(message);
    this.name = "AgentAnswerShareError";
    this.code = code;
    this.status = status;
  }
}

export interface ShareAgentRunAnswerResult {
  messageId: string;
  discussionId: string;
  reused: boolean;
}

/** Deterministic request id links the Discussion message back to its Run. */
export function agentRunAnswerRequestId(runId: string): string {
  return `agent-run:${runId}`;
}

export interface ShareAgentRunAnswerInput {
  runId: string;
  discussionId?: string;
  runStore: Pick<AgentRunStore, "getRun" | "saveRun">;
  getDiscussion: Pick<Queries, "getDiscussion">["getDiscussion"];
  bus: Pick<CommandBus, "execute">;
  now?: () => number;
}

/**
 * Promote a completed Run's answer/result into a Discussion as a normal
 * completed assistant message. Discussion-origin Runs call this automatically
 * after completion; the explicit share endpoint remains an idempotent retry and
 * compatibility path for other Runs. The Pi transcript is not copied and the
 * structured Research Result stays authoritative on the Run; only a readable
 * summary joins Working Context for subsequent turns.
 */
export async function shareAgentRunAnswer(
  input: ShareAgentRunAnswerInput,
): Promise<ShareAgentRunAnswerResult> {
  const run = await input.runStore.getRun(input.runId);
  if (!run) {
    throw new AgentAnswerShareError(
      "NOT_FOUND",
      "Agent run not found",
      404,
    );
  }
  if (run.status !== "completed") {
    throw new AgentAnswerShareError(
      "RUN_NOT_COMPLETED",
      `Agent run is ${run.status}; only completed answers can be shared`,
      409,
    );
  }
  const content =
    run.resultRefs.researchResult?.summary.trim() ||
    run.resultRefs.answerText?.trim();
  if (!content) {
    throw new AgentAnswerShareError(
      "NO_ANSWER",
      "Agent run has no answer or research result to share",
      409,
    );
  }
  const discussionId =
    input.discussionId ?? run.taskManifest.initialScope.discussionId;
  if (!discussionId) {
    throw new AgentAnswerShareError(
      "DISCUSSION_REQUIRED",
      "Select a discussion on the Run's board before sharing the answer",
      400,
    );
  }
  const discussion = input.getDiscussion(discussionId);
  if (!discussion) {
    throw new AgentAnswerShareError(
      "NOT_FOUND",
      "Discussion not found",
      404,
    );
  }
  if (
    discussion.workspaceId !== run.taskManifest.initialScope.workspaceId ||
    discussion.boardId !== run.taskManifest.initialScope.boardId
  ) {
    throw new AgentAnswerShareError(
      "DISCUSSION_MISMATCH",
      "Discussion does not belong to the Run's board",
      400,
    );
  }

  const provider =
    run.currentAttempt.provider ??
    run.taskManifest.runtimeRequirements?.provider ??
    run.currentAttempt.runtime;
  const model =
    run.currentAttempt.model ?? run.taskManifest.runtimeRequirements?.model;
  const requestId = agentRunAnswerRequestId(run.id);
  // The Discussion message model carries one proposal reference. Attach it
  // when the Run produced exactly one Proposal; multi-proposal Runs remain
  // traceable through the Run Audit refs.
  const proposalId =
    run.resultRefs.proposalIds.length === 1
      ? run.resultRefs.proposalIds[0]
      : undefined;
  const result = await input.bus.execute(
    envelope(
      {
        type: "append_assistant_answer",
        discussionId,
        requestId,
        content,
        ...(provider ? { provider } : {}),
        ...(model ? { model } : {}),
        ...(proposalId ? { proposalId } : {}),
      },
      actorForAgentRun(run),
    ),
  );
  if (!result.ok) {
    throw new AgentAnswerShareError(
      "COMMAND_FAILED",
      `${result.error.code}: ${result.error.message}`,
      500,
    );
  }
  const payload = result.value.result as
    | { messageId?: unknown; reused?: unknown }
    | undefined;
  if (typeof payload?.messageId !== "string") {
    throw new AgentAnswerShareError(
      "COMMAND_FAILED",
      "Answer command did not return a message id",
      500,
    );
  }
  const messageId = payload.messageId;
  const existingLinks = run.resultRefs.discussionMessages ?? [];
  const alreadyLinked = existingLinks.some(
    (link) =>
      link.discussionId === discussionId && link.messageId === messageId,
  );
  if (!alreadyLinked) {
    const now = input.now ?? Date.now;
    const sharedAt = now();
    const nextRun: AgentRunRecord = {
      ...run,
      resultRefs: {
        ...run.resultRefs,
        discussionMessages: [
          ...existingLinks.filter(
            (link) =>
              link.discussionId !== discussionId ||
              link.messageId === messageId,
          ),
          {
            discussionId,
            messageId,
            requestId,
            sharedAt,
          },
        ],
      },
      updatedAt: sharedAt,
    };
    await input.runStore.saveRun(nextRun);
  }
  return {
    messageId,
    discussionId,
    reused: payload.reused === true,
  };
}

export interface PublishDiscussionOriginAgentRunResultInput
  extends Omit<ShareAgentRunAnswerInput, "runId" | "discussionId"> {
  runId: string;
}

/**
 * Automatic post-completion projection for Discussion-origin Runs. Runs that
 * were not started with a Discussion, never completed, or have neither a
 * structured Result nor an answer are left to explicit sharing. Replays return
 * the same Discussion message through deterministic requestId idempotency.
 */
export async function publishDiscussionOriginAgentRunResult(
  input: PublishDiscussionOriginAgentRunResultInput,
): Promise<ShareAgentRunAnswerResult | null> {
  const run = await input.runStore.getRun(input.runId);
  if (!run || run.status !== "completed") return null;
  const discussionId = run.taskManifest.initialScope.discussionId;
  if (!discussionId) return null;
  if (
    !run.resultRefs.researchResult &&
    !run.resultRefs.answerText?.trim()
  ) {
    return null;
  }
  return shareAgentRunAnswer({
    ...input,
    runId: run.id,
    discussionId,
  });
}
