import { describe, expect, it, vi } from "vitest";
import type {
  AIGatewayEvent,
  AssistantMessage,
  UserMessage,
} from "@thinking/core";
import {
  AssistantContinuationServiceError,
  AssistantTurnServiceError,
  createAssistantContinuationService,
  createAssistantTurnService,
  type AssistantTurnFailureStatus,
  type AssistantTurnPersistence,
  type AssistantTurnService,
} from "./assistant-turn-service.js";
import type { StoredContextResolution } from "./context-service.js";

function streamingMessage(overrides: Partial<AssistantMessage> = {}): AssistantMessage {
  return {
    id: "assistant-1",
    workspaceId: "workspace-1",
    discussionId: "discussion-1",
    requestId: "request-1",
    role: "assistant",
    content: "",
    status: "streaming",
    proposalId: null,
    createdAt: 1,
    updatedAt: 1,
    revision: "rev-a1",
    ...overrides,
  };
}

const userMessage = {
  id: "user-1",
  workspaceId: "workspace-1",
  discussionId: "discussion-1",
  role: "user",
  content: "Prompt",
  status: "complete",
  contextSnapshot: {
    boardId: "board-1",
    selectedObjectIds: [],
    objects: [],
    relations: [],
    recentMessages: [],
    createdAt: 1,
  },
  createdAt: 0,
  updatedAt: 0,
  revision: "rev-u1",
} satisfies UserMessage;

function makePersistence(message = streamingMessage()) {
  const partials: string[] = [];
  const completed: string[] = [];
  const failed: Array<{
    status: AssistantTurnFailureStatus;
    errorCode: string | undefined;
    content: string;
  }> = [];
  const persistence: AssistantTurnPersistence = {
    getMessage: (id) =>
      id === message.id ? message : id === userMessage.id ? userMessage : null,
    savePartial: (_id, content) => {
      partials.push(content);
    },
    complete: async (_id, content) => {
      completed.push(content);
    },
    fail: async (_id, status, errorCode, content) => {
      failed.push({ status, errorCode, content });
    },
  };
  return { persistence, partials, completed, failed };
}

function turnRequest() {
  return {
    requestId: "request-1",
    mode: "answer" as const,
    prompt: "Prompt",
    boardId: "board-1",
    discussionId: "discussion-1",
    context: {
      board: { id: "board-1", title: "Board", revision: "rev-board" },
      selectedObjects: [],
      relatedObjects: [],
      relations: [],
      recentMessages: [],
    },
  };
}

async function collectEvents(
  events: AsyncIterable<AIGatewayEvent>,
): Promise<AIGatewayEvent[]> {
  const received: AIGatewayEvent[] = [];
  for await (const event of events) {
    received.push(event);
  }
  return received;
}

describe("assistant-turn-service", () => {
  it("persists partial deltas and completes through the terminal callback", async () => {
    const { persistence, partials, completed } = makePersistence();
    const service = createAssistantTurnService({
      persistence,
      partialIntervalMs: 0,
      run: async function* () {
        yield { type: "delta" as const, text: "Hello" };
        yield { type: "delta" as const, text: " world" };
        yield { type: "done" as const };
      },
    });
    const session = service.start({
      messageId: "assistant-1",
      request: turnRequest(),
    });
    const events = await collectEvents(session.events());

    expect(events).toEqual([
      { type: "delta", text: "Hello" },
      { type: "delta", text: " world" },
      { type: "done" },
    ]);
    expect(partials.length).toBeGreaterThanOrEqual(1);
    expect(partials.at(-1)).toBe("Hello world");
    expect(completed).toEqual(["Hello world"]);
  });

  it("persists incomplete state when the run ends with INCOMPLETE", async () => {
    const { persistence, failed } = makePersistence();
    const service = createAssistantTurnService({
      persistence,
      run: async function* () {
        yield { type: "delta" as const, text: "half" };
        yield {
          type: "error" as const,
          code: "INCOMPLETE",
          message: "length",
        };
      },
    });
    const session = service.start({
      messageId: "assistant-1",
      request: turnRequest(),
    });
    const events = await collectEvents(session.events());

    expect(events).toEqual([
      { type: "delta", text: "half" },
      { type: "error", code: "INCOMPLETE", message: "length" },
    ]);
    expect(failed).toEqual([
      { status: "incomplete", errorCode: "INCOMPLETE", content: "half" },
    ]);
  });

  it("cancels an active server-owned turn and persists partial content", async () => {
    const { persistence, failed } = makePersistence();
    const service = createAssistantTurnService({
      persistence,
      partialIntervalMs: 0,
      run: async function* (_request, signal) {
        yield { type: "delta" as const, text: "partial" };
        if (!signal.aborted) {
          await new Promise<void>((resolve) => {
            signal.addEventListener("abort", () => resolve(), { once: true });
          });
        }
        yield { type: "error" as const, code: "CANCELLED", message: "Cancelled" };
      },
    });
    const session = service.start({
      messageId: "assistant-1",
      request: turnRequest(),
    });
    const eventsPromise = collectEvents(session.events());
    expect(service.cancel("assistant-1")).toBe(true);
    const events = await eventsPromise;

    expect(events[0]).toEqual({ type: "delta", text: "partial" });
    expect(events.at(-1)).toMatchObject({ type: "error", code: "CANCELLED" });
    expect(failed).toEqual([
      { status: "cancelled", errorCode: "CANCELLED", content: "partial" },
    ]);
  });

  it("continues an incomplete answer using the original stored context and partial text", async () => {
    const incomplete = streamingMessage({
      status: "incomplete",
      content: "partial answer",
    });
    const contextualUser: UserMessage = {
      ...userMessage,
      contextSnapshot: {
        ...userMessage.contextSnapshot,
        contextHash: "c".repeat(64),
        requestHash: "r".repeat(64),
      },
    };
    const resolution = {
      contextHash: "c".repeat(64),
      requestHash: "r".repeat(64),
      boardId: "board-1",
      discussionId: "discussion-1",
      prompt: "Original prompt",
      context: {
        board: { id: "board-1", title: "Board", revision: "rev" },
        selectedObjects: [],
        relatedObjects: [],
        relations: [],
        recentMessages: [],
      },
    } as StoredContextResolution;
    let capturedRequest: unknown = null;
    const turnService = {
      start(input: { messageId: string; request: unknown }) {
        capturedRequest = input.request;
        return {
          messageId: input.messageId,
          events: async function* () {
            yield { type: "done" as const };
          },
          cancel() {},
        };
      },
      cancel: () => false,
      isActive: () => true,
    } as unknown as AssistantTurnService;
    const service = createAssistantContinuationService({
      queries: {
        getMessage: (id) =>
          id === incomplete.id ? incomplete : id === "user-1" ? contextualUser : null,
        listMessages: () => [contextualUser, incomplete],
      },
      contextService: {
        getStoredResolution: (hash) =>
          hash === resolution.requestHash ? resolution : null,
      },
      turnService,
      startAssistantTurn: async () => "assistant-2",
    });

    const result = await service.start("assistant-1");
    expect(result).toEqual({ messageId: "assistant-2" });
    expect(capturedRequest).toMatchObject({
      mode: "answer",
      boardId: "board-1",
      discussionId: "discussion-1",
      context: resolution.context,
    });
    expect((capturedRequest as { prompt: string }).prompt).toContain(
      "Original prompt",
    );
    expect((capturedRequest as { prompt: string }).prompt).toContain(
      "partial answer",
    );
  });

  it("rejects continuing a complete answer", async () => {
    const complete = streamingMessage({ status: "complete", content: "done" });
    const service = createAssistantContinuationService({
      queries: {
        getMessage: () => complete,
        listMessages: () => [userMessage, complete],
      },
      contextService: { getStoredResolution: () => null },
      turnService: {} as AssistantTurnService,
      startAssistantTurn: async () => "assistant-2",
    });
    await expect(service.start("assistant-1")).rejects.toBeInstanceOf(
      AssistantContinuationServiceError,
    );
  });

  it("rejects non-streaming or wrong-discussion messages", () => {
    const { persistence } = makePersistence(streamingMessage({ status: "complete" }));
    const service = createAssistantTurnService({
      persistence,
      run: vi.fn(async function* () {
        yield { type: "done" as const };
      }),
    });
    expect(() =>
      service.start({
        messageId: "assistant-1",
        request: turnRequest(),
      }),
    ).toThrow(AssistantTurnServiceError);
  });
});
