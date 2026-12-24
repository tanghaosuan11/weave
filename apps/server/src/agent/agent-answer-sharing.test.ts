import { describe, expect, it } from "vitest";
import { createServerCommandBus, envelope } from "../app/command-bus.js";
import { ensureDefaultWorkspace } from "../infrastructure/bootstrap.js";
import { openDatabase } from "../infrastructure/db/client.js";
import { createSqliteTransactionRunner } from "../infrastructure/db/transaction-runner.js";
import { createQueries } from "../infrastructure/queries.js";
import { createInMemoryAgentRunStore } from "./agent-run-store.js";
import type { AgentRunRecord } from "./contracts.js";
import {
  agentRunAnswerRequestId,
  shareAgentRunAnswer,
} from "./agent-answer-sharing.js";

async function createHarness() {
  const { db, sqlite } = openDatabase(":memory:");
  const bus = createServerCommandBus(
    createSqliteTransactionRunner(db, sqlite),
  );
  const queries = createQueries(db);
  const boot = await ensureDefaultWorkspace(db);
  const discussion = await bus.execute(
    envelope({
      type: "create_discussion",
      boardId: boot.board.id,
      title: "Research result discussion",
    }),
  );
  if (!discussion.ok) throw new Error("create discussion failed");
  const discussionId = String(
    (discussion.value.result as { discussionId: string }).discussionId,
  );
  return {
    bus,
    queries,
    workspaceId: boot.workspace.id,
    boardId: boot.board.id,
    discussionId,
  };
}

function completedRun(input: {
  workspaceId: string;
  boardId: string;
  discussionId?: string;
  answerText?: string;
  status?: AgentRunRecord["status"];
  proposalIds?: string[];
}): AgentRunRecord {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    taskManifest: {
      taskGoal: "Research governance",
      taskConstraints: [],
      initialScope: {
        workspaceId: input.workspaceId,
        boardId: input.boardId,
        ...(input.discussionId ? { discussionId: input.discussionId } : {}),
      },
      capabilityProfile: { id: "research", allowedTools: [] },
      resourceScopes: [{ kind: "board", boardId: input.boardId }],
      toolPolicyVersion: "v1",
    },
    status: input.status ?? "completed",
    currentAttempt: {
      attemptId: "attempt-1",
      runtime: "pi",
      provider: "weave-provider",
      model: "weave-model",
      status: input.status ?? "completed",
      startedAt: 1,
      finishedAt: 2,
    },
    runtimeSessionRefs: ["pi:test"],
    resultRefs: {
      ...(input.answerText !== undefined
        ? { answerText: input.answerText }
        : {}),
      evidenceRefs: [],
      proposalIds: input.proposalIds ?? [],
    },
    createdAt: 1,
    updatedAt: 2,
  };
}

describe("agent answer sharing", () => {
  it("appends a completed run answer to its discussion idempotently", async () => {
    const harness = await createHarness();
    const run = completedRun({
      workspaceId: harness.workspaceId,
      boardId: harness.boardId,
      discussionId: harness.discussionId,
      answerText: "The repository uses an explicit permission gate.",
      proposalIds: ["proposal-single"],
    });
    const runStore = createInMemoryAgentRunStore();
    await runStore.saveRun(run);
    const input = {
      runId: run.id,
      runStore,
      getDiscussion: harness.queries.getDiscussion,
      bus: harness.bus,
      now: () => 12_345,
    };

    const first = await shareAgentRunAnswer(input);
    expect(first).toMatchObject({
      discussionId: harness.discussionId,
      reused: false,
    });
    const linkedRun = await runStore.getRun(run.id);
    expect(linkedRun?.updatedAt).toBe(12_345);
    expect(linkedRun?.resultRefs.discussionMessages).toEqual([
      {
        discussionId: harness.discussionId,
        messageId: first.messageId,
        requestId: agentRunAnswerRequestId(run.id),
        sharedAt: 12_345,
      },
    ]);
    const messages = harness.queries.listMessages(harness.discussionId);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({
      id: first.messageId,
      role: "assistant",
      status: "complete",
      content: "The repository uses an explicit permission gate.",
      provider: "weave-provider",
      model: "weave-model",
      proposalId: "proposal-single",
      requestId: agentRunAnswerRequestId(run.id),
    });
    expect(
      harness.queries
        .listAuditEvents(harness.workspaceId)
        .find((event) => event.commandType === "append_assistant_answer")
        ?.actor,
    ).toEqual({
      type: "ai",
      provider: "weave-provider",
      model: "weave-model",
    });

    const replay = await shareAgentRunAnswer({
      ...input,
      discussionId: harness.discussionId,
    });
    expect(replay).toEqual({
      messageId: first.messageId,
      discussionId: harness.discussionId,
      reused: true,
    });
    expect((await runStore.getRun(run.id))?.resultRefs.discussionMessages).toHaveLength(1);
    expect(harness.queries.listMessages(harness.discussionId)).toHaveLength(1);
  });

  it("validates run state, answer presence, and discussion board scope", async () => {
    const harness = await createHarness();
    const base = {
      workspaceId: harness.workspaceId,
      boardId: harness.boardId,
      discussionId: harness.discussionId,
      answerText: "Answer",
    };
    const share = (run: AgentRunRecord | null, discussionId?: string) => {
      let stored = run;
      const runStore = {
        async getRun() {
          return stored;
        },
        async saveRun(next: AgentRunRecord) {
          stored = next;
        },
      };
      return shareAgentRunAnswer({
        runId: "11111111-1111-4111-8111-111111111111",
        ...(discussionId ? { discussionId } : {}),
        runStore,
        getDiscussion: harness.queries.getDiscussion,
        bus: harness.bus,
      });
    };

    await expect(share(null)).rejects.toMatchObject({
      code: "NOT_FOUND",
      status: 404,
    });
    await expect(
      share(completedRun({ ...base, status: "running" })),
    ).rejects.toMatchObject({
      code: "RUN_NOT_COMPLETED",
      status: 409,
    });
    await expect(
      share(completedRun({ ...base, answerText: undefined })),
    ).rejects.toMatchObject({
      code: "NO_ANSWER",
      status: 409,
    });
    await expect(
      share(
        completedRun({
          workspaceId: harness.workspaceId,
          boardId: harness.boardId,
          answerText: "Answer",
        }),
      ),
    ).rejects.toMatchObject({
      code: "DISCUSSION_REQUIRED",
      status: 400,
    });

    const otherBoard = await harness.bus.execute(
      envelope({
        type: "create_board",
        workspaceId: harness.workspaceId,
        title: "Other board",
      }),
    );
    expect(otherBoard.ok).toBe(true);
    if (!otherBoard.ok) return;
    const otherBoardId = String(
      (otherBoard.value.result as { boardId: string }).boardId,
    );
    const otherDiscussion = await harness.bus.execute(
      envelope({
        type: "create_discussion",
        boardId: otherBoardId,
        title: "Other discussion",
      }),
    );
    expect(otherDiscussion.ok).toBe(true);
    if (!otherDiscussion.ok) return;
    const otherDiscussionId = String(
      (otherDiscussion.value.result as { discussionId: string })
        .discussionId,
    );
    await expect(
      share(completedRun(base), otherDiscussionId),
    ).rejects.toMatchObject({
      code: "DISCUSSION_MISMATCH",
      status: 400,
    });
    expect(
      harness.queries.listMessages(harness.discussionId),
    ).toHaveLength(0);
  });
});
