import { describe, expect, it } from "vitest";
import { ProviderTimeoutError } from "../ai/provider/openai-compatible.js";
import type { ContextService } from "../ai/context-service.js";
import type { AssistantTurnService } from "../ai/assistant-turn-service.js";
import { createAiRoutes } from "./ai-route.js";

const request = {
  requestId: "request-1",
  decisionId: "11111111-1111-4111-8111-111111111111",
  expectedFrameRevision: "frame-1",
};

const boardId = "11111111-1111-4111-8111-111111111111";
const discussionId = "22222222-2222-4222-8222-222222222222";
const assistantMessageId = "33333333-3333-4333-8333-333333333333";

describe("createAiRoutes", () => {
  it("returns 504 TIMEOUT when the provider times out", async () => {
    const app = createAiRoutes(
      {} as Parameters<typeof createAiRoutes>[0],
      {
        analyzeDecision: async () => {
          throw new ProviderTimeoutError(180_000);
        },
      },
    );

    const response = await app.request("/decision-analysis", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(request),
    });

    expect(response.status).toBe(504);
    await expect(response.json()).resolves.toMatchObject({
      code: "TIMEOUT",
    });
  });

  it("rejects legacy direct context on /turn", async () => {
    const app = createAiRoutes(
      {} as Parameters<typeof createAiRoutes>[0],
      {},
    );
    const response = await app.request("/turn", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        requestId: "request-1",
        mode: "answer",
        prompt: "Hello",
        boardId,
        discussionId,
        assistantMessageId,
        context: {
          board: { id: boardId, title: "Board", revision: "rev" },
          selectedObjects: [],
          relatedObjects: [],
          relations: [],
          recentMessages: [],
        },
      }),
    });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      code: "UNRESOLVED_CONTEXT",
    });
  });

  it("requires context hashes and a server-owned assistant message on /turn", async () => {
    const app = createAiRoutes(
      {} as Parameters<typeof createAiRoutes>[0],
      {},
    );
    const response = await app.request("/turn", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        requestId: "request-1",
        mode: "answer",
        prompt: "Hello",
        boardId,
        discussionId,
        contextHash: "a".repeat(64),
        requestHash: "b".repeat(64),
      }),
    });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      code: "VALIDATION_FAILED",
    });
  });

  it("streams a resolved turn through the server-owned assistant turn", async () => {
    const storedContext = {
      board: { id: boardId, title: "Board", revision: "rev" },
      selectedObjects: [],
      relatedObjects: [],
      relations: [],
      recentMessages: [],
    };
    let loadedRequest: unknown = null;
    let startedInput: {
      messageId: string;
      request: { context?: unknown; discussionId?: string };
    } | null = null;
    const contextService = {
      loadForTurn: (turnRequest: unknown) => {
        loadedRequest = turnRequest;
        return { context: storedContext };
      },
    } as unknown as ContextService;
    const assistantTurnService = {
      start: (input: {
        messageId: string;
        request: { context?: unknown; discussionId?: string };
      }) => {
        startedInput = input;
        return {
          messageId: input.messageId,
          async *events() {
            yield { type: "delta" as const, text: "Hi" };
            yield { type: "done" as const };
          },
        };
      },
    } as unknown as AssistantTurnService;
    const app = createAiRoutes(
      {} as Parameters<typeof createAiRoutes>[0],
      { contextService, assistantTurnService },
    );
    const response = await app.request("/turn", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "text/event-stream",
      },
      body: JSON.stringify({
        requestId: "request-1",
        mode: "answer",
        prompt: "Hello",
        boardId,
        discussionId,
        assistantMessageId,
        contextHash: "a".repeat(64),
        requestHash: "b".repeat(64),
      }),
    });

    expect(response.status).toBe(200);
    const text = await response.text();
    expect(text).toContain("event: delta");
    expect(text).toContain("event: done");
    expect(loadedRequest).toMatchObject({
      contextHash: "a".repeat(64),
      requestHash: "b".repeat(64),
      assistantMessageId,
    });
    expect(startedInput?.messageId).toBe(assistantMessageId);
    expect(startedInput?.request.context).toBe(storedContext);
    expect(startedInput?.request.discussionId).toBe(discussionId);
  });
});
