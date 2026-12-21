import { describe, expect, it, vi } from "vitest";
import type {
  AnswerAudit,
  AnswerAuditHttpRequest,
  AssistantMessage,
  Message,
  UserMessage,
} from "@thinking/core";
import {
  AnswerAuditServiceError,
  createAnswerAuditService,
  type AnswerAuditJob,
  type AnswerAuditJobStore,
} from "./answer-audit-service.js";
import type { StoredContextResolution } from "./context-service.js";

function memoryJobStore(): AnswerAuditJobStore & {
  jobs: Map<string, AnswerAuditJob>;
} {
  const jobs = new Map<string, AnswerAuditJob>();
  return {
    jobs,
    save(job) {
      jobs.set(job.messageId, job);
    },
    get(messageId) {
      return jobs.get(messageId) ?? null;
    },
  };
}

const userMessage = {
  id: "user-1",
  workspaceId: "workspace-1",
  discussionId: "discussion-1",
  role: "user",
  content: "Analyze this.",
  status: "complete",
  createdAt: 1,
  updatedAt: 1,
  revision: "rev-user",
  contextSnapshot: {
    boardId: "board-1",
    selectedObjectIds: [],
    contextHash: "c".repeat(64),
    requestHash: "r".repeat(64),
    objects: [
      {
        objectId: "note-1",
        revision: "rev-note",
        type: "note",
        title: "Truncated snapshot card",
        excerpt: "only 100 chars",
        origin: { type: "user" },
      },
    ],
    relations: [],
    recentMessages: [],
    createdAt: 1,
  },
} satisfies UserMessage;

const assistantMessage = {
  id: "assistant-1",
  workspaceId: "workspace-1",
  discussionId: "discussion-1",
  requestId: "request-1",
  role: "assistant",
  content: "A".repeat(20_000),
  status: "complete",
  proposalId: null,
  createdAt: 2,
  updatedAt: 2,
  revision: "rev-assistant",
} satisfies AssistantMessage;

function storedResolution(): StoredContextResolution {
  return {
    contextHash: "c".repeat(64),
    requestHash: "r".repeat(64),
    resolverVersion: "discussion-context-v10",
    provider: "test",
    model: "test-model",
    mode: "answer",
    systemPromptVersion: "test-system",
    prompt: "Analyze this.",
    boardId: "board-1",
    discussionId: "discussion-1",
    budget: {
      estimatedInputTokens: 1,
      availableInputTokens: 10,
      reservedOutputTokens: 1,
      safetyMarginTokens: 1,
      estimationMethod: "test",
    },
    createdAt: 1,
    context: {
      board: { id: "board-1", title: "Board", revision: "board-rev" },
      selectedObjects: [
        {
          id: "note-1",
          revision: "rev-note",
          includedAs: "turn_reference",
          type: "note",
          title: "Full canonical card",
          tags: [],
          bodyExcerpt: "B".repeat(30_000),
          details: { kind: "none" },
          origin: { type: "user" },
        },
      ],
      relatedObjects: [],
      relations: [],
      recentMessages: [],
    },
    snapshot: userMessage.contextSnapshot,
  } as StoredContextResolution;
}

const draftAudit: AnswerAudit = {
  schemaVersion: 1,
  auditedAt: 10,
  claims: [
    {
      text: "A claim",
      provenance: { kind: "board", objects: [{ objectId: "note-1", revision: "rev-note", title: "Full canonical card" }] },
    },
  ],
};

async function waitForJob(
  get: (messageId: string) => AnswerAuditJob | null,
  messageId: string,
): Promise<AnswerAuditJob> {
  for (let index = 0; index < 20; index += 1) {
    const job = get(messageId);
    if (job && (job.status === "completed" || job.status === "failed")) {
      return job;
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  throw new Error("Audit job did not finish");
}

describe("answer-audit-service", () => {
  it("runs the audit against the stored canonical context and persists metadata", async () => {
    const jobs = memoryJobStore();
    let captured: AnswerAuditHttpRequest | null = null;
    const persisted: AnswerAudit[] = [];
    const service = createAnswerAuditService({
      queries: {
        getMessage: (id) =>
          id === "assistant-1"
            ? assistantMessage
            : id === "user-1"
              ? userMessage
              : null,
        listMessages: () => [userMessage, assistantMessage] as Message[],
      },
      jobs,
      contextService: { getStoredResolution: () => storedResolution() },
      auditAnswer: async (request) => {
        captured = request;
        return draftAudit;
      },
      persistAudit: async (_messageId, audit) => {
        persisted.push(audit);
      },
    });

    service.start({ messageId: "assistant-1" });
    const job = await waitForJob((id) => service.get(id), "assistant-1");

    expect(job.status).toBe("completed");
    expect(captured?.answer.length).toBe(20_000);
    expect(captured?.objects[0]?.bodyExcerpt.length).toBe(30_000);
    expect(captured?.objects[0]?.title).toBe("Full canonical card");
    expect(persisted[0]).toMatchObject({
      contextHash: "c".repeat(64),
      requestHash: "r".repeat(64),
      auditScope: "knowledge_cards_only",
      layers: {
        contextReceipt: "completed",
        claimAttribution: "completed",
        evidenceSupport: "not_run",
      },
    });
  });

  it("rejects a message whose canonical context resolution is missing", async () => {
    const jobs = memoryJobStore();
    const service = createAnswerAuditService({
      queries: {
        getMessage: () => assistantMessage,
        listMessages: () => [userMessage, assistantMessage] as Message[],
      },
      jobs,
      contextService: { getStoredResolution: () => null },
      auditAnswer: vi.fn(),
      persistAudit: vi.fn(),
    });

    await expect(
      service.start({ messageId: "assistant-1" }),
    ).rejects.toBeInstanceOf(AnswerAuditServiceError);
  });

  it("reuses a completed job unless a forced recheck is requested", async () => {
    const jobs = memoryJobStore();
    const auditAnswer = vi.fn(async () => draftAudit);
    const service = createAnswerAuditService({
      queries: {
        getMessage: () => assistantMessage,
        listMessages: () => [userMessage, assistantMessage] as Message[],
      },
      jobs,
      contextService: { getStoredResolution: () => storedResolution() },
      auditAnswer,
      persistAudit: vi.fn(async () => undefined),
    });

    service.start({ messageId: "assistant-1" });
    await waitForJob((id) => service.get(id), "assistant-1");
    expect(auditAnswer).toHaveBeenCalledTimes(1);

    const reused = await service.start({ messageId: "assistant-1" });
    expect(reused.status).toBe("completed");
    expect(auditAnswer).toHaveBeenCalledTimes(1);

    await service.start({ messageId: "assistant-1", force: true });
    await waitForJob((id) => service.get(id), "assistant-1");
    expect(auditAnswer).toHaveBeenCalledTimes(2);
  });
});
