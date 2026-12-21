import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type {
  AIGatewayEvent,
  AITurnHttpRequest,
  Message,
  UserMessage,
} from "@thinking/core";
import type { StoredContextResolution } from "./context-service.js";
import type { AppDb } from "../infrastructure/db/client.js";
import type { WriteCoordinator } from "../infrastructure/db/write-coordinator.js";
import * as tables from "../infrastructure/db/schema.js";

export type AssistantTurnFailureStatus =
  | "incomplete"
  | "error"
  | "cancelled";

export class AssistantTurnServiceError extends Error {
  readonly code:
    | "NOT_FOUND"
    | "NOT_ASSISTANT"
    | "NOT_STREAMING"
    | "DISCUSSION_MISMATCH";

  constructor(code: AssistantTurnServiceError["code"], message: string) {
    super(message);
    this.code = code;
    this.name = "AssistantTurnServiceError";
  }
}

export interface AssistantTurnPersistence {
  getMessage(messageId: string): Message | null;
  savePartial(messageId: string, content: string): void;
  complete(messageId: string, content: string): Promise<void>;
  fail(
    messageId: string,
    status: AssistantTurnFailureStatus,
    errorCode: string | undefined,
    content: string,
  ): Promise<void>;
}

/**
 * Persist streaming partials directly on the assistant message row.
 * Partial deltas are transient operational state (not undoable domain edits),
 * so they intentionally bypass command history; terminal transitions still go
 * through the command bus.
 */
export function createSqliteAssistantTurnPartialWriter(
  db: AppDb,
  getMessage: (messageId: string) => Message | null,
  coordinator?: WriteCoordinator,
): (messageId: string, content: string) => void {
  const write = (messageId: string, content: string) => {
    const message = getMessage(messageId);
    if (!message || message.role !== "assistant" || message.status !== "streaming") {
      return;
    }
    const next = {
      ...message,
      content,
      updatedAt: Date.now(),
      revision: randomUUID(),
    };
    db.update(tables.messages)
      .set({ payload: JSON.stringify(next) })
      .where(eq(tables.messages.id, messageId))
      .run();
  };
  return (messageId, content) => {
    if (!coordinator) {
      write(messageId, content);
      return;
    }
    void coordinator.runExclusive(() => write(messageId, content)).catch((error) => {
      console.error("Failed to persist assistant partial:", error);
    });
  };
}

interface Subscriber {
  push(event: AIGatewayEvent): void;
  close(): void;
}

interface ActiveTurn {
  controller: AbortController;
  subscribers: Set<Subscriber>;
  pendingEvents: AIGatewayEvent[];
  hasHadSubscriber: boolean;
  finished: boolean;
}

export interface StartAssistantTurnInput {
  messageId: string;
  request: AITurnHttpRequest;
}

export interface AssistantTurnServiceOptions {
  persistence: AssistantTurnPersistence;
  run: (
    request: AITurnHttpRequest,
    signal: AbortSignal,
  ) => AsyncIterable<AIGatewayEvent>;
  partialIntervalMs?: number;
}

function subscribeToTurn(active: ActiveTurn): AsyncIterable<AIGatewayEvent> {
  const queue: AIGatewayEvent[] = [];
  let wake: (() => void) | null = null;
  let closed = false;
  const subscriber: Subscriber = {
    push(event) {
      queue.push(event);
      wake?.();
      wake = null;
    },
    close() {
      closed = true;
      wake?.();
      wake = null;
    },
  };
  active.subscribers.add(subscriber);
  if (!active.hasHadSubscriber) {
    active.hasHadSubscriber = true;
    for (const event of active.pendingEvents) {
      subscriber.push(event);
    }
    active.pendingEvents = [];
  }

  const iterator: AsyncIterator<AIGatewayEvent> = {
    async next() {
      while (queue.length === 0) {
        if (closed || active.finished) {
          active.subscribers.delete(subscriber);
          return { done: true, value: undefined };
        }
        await new Promise<void>((resolve) => {
          wake = resolve;
        });
      }
      return { done: false, value: queue.shift()! };
    },
    async return() {
      active.subscribers.delete(subscriber);
      return { done: true, value: undefined };
    },
  };
  return {
    [Symbol.asyncIterator]() {
      return iterator;
    },
  };
}

function publish(active: ActiveTurn, event: AIGatewayEvent) {
  if (!active.hasHadSubscriber) {
    active.pendingEvents.push(event);
    return;
  }
  for (const subscriber of active.subscribers) {
    subscriber.push(event);
  }
}

export function createAssistantTurnService(
  options: AssistantTurnServiceOptions,
) {
  const activeTurns = new Map<string, ActiveTurn>();
  const partialIntervalMs = options.partialIntervalMs ?? 700;

  async function execute(
    input: StartAssistantTurnInput,
    active: ActiveTurn,
  ) {
    let content = "";
    let lastPartialSave = 0;
    let terminal: AIGatewayEvent | null = null;
    try {
      for await (const event of options.run(
        input.request,
        active.controller.signal,
      )) {
        if (event.type === "delta") {
          content += event.text;
          const now = Date.now();
          if (now - lastPartialSave >= partialIntervalMs) {
            options.persistence.savePartial(input.messageId, content);
            lastPartialSave = now;
          }
          publish(active, event);
          continue;
        }
        if (event.type === "done" || event.type === "error") {
          terminal = event;
          break;
        }
        publish(active, event);
      }

      if (!terminal) {
        terminal = {
          type: "error",
          code: "INCOMPLETE",
          message: "Generation ended without a terminal event",
        };
      }

      if (terminal.type === "done") {
        try {
          await options.persistence.complete(input.messageId, content);
        } catch (error) {
          terminal = {
            type: "error",
            code: "PERSIST_FAILED",
            message:
              error instanceof Error
                ? error.message
                : "Failed to persist assistant turn",
          };
          await options.persistence
            .fail(input.messageId, "error", "PERSIST_FAILED", content)
            .catch(() => undefined);
        }
      } else if (terminal.type === "error") {
        const status: AssistantTurnFailureStatus =
          terminal.code === "CANCELLED"
            ? "cancelled"
            : terminal.code === "INCOMPLETE" ||
                terminal.code === "TIMEOUT"
              ? "incomplete"
              : "error";
        await options.persistence
          .fail(input.messageId, status, terminal.code, content)
          .catch(() => undefined);
      }

      publish(active, terminal);
    } catch (error) {
      const terminalEvent: AIGatewayEvent = {
        type: "error",
        code: "PROVIDER_ERROR",
        message: error instanceof Error ? error.message : "Provider failed",
      };
      await options.persistence
        .fail(
          input.messageId,
          content ? "incomplete" : "error",
          "PROVIDER_ERROR",
          content,
        )
        .catch(() => undefined);
      publish(active, terminalEvent);
    } finally {
      active.finished = true;
      for (const subscriber of active.subscribers) {
        subscriber.close();
      }
      active.subscribers.clear();
      activeTurns.delete(input.messageId);
    }
  }

  return {
    start(input: StartAssistantTurnInput): {
      messageId: string;
      events: () => AsyncIterable<AIGatewayEvent>;
      cancel: () => void;
    } {
      const message = options.persistence.getMessage(input.messageId);
      if (!message) {
        throw new AssistantTurnServiceError("NOT_FOUND", "Message not found");
      }
      if (message.role !== "assistant") {
        throw new AssistantTurnServiceError(
          "NOT_ASSISTANT",
          "Only assistant messages can be streamed",
        );
      }
      if (message.discussionId !== input.request.discussionId) {
        throw new AssistantTurnServiceError(
          "DISCUSSION_MISMATCH",
          "Assistant message belongs to another discussion",
        );
      }
      if (message.status !== "streaming") {
        throw new AssistantTurnServiceError(
          "NOT_STREAMING",
          "Assistant message is not in streaming state",
        );
      }

      const existing = activeTurns.get(input.messageId);
      if (existing) {
        return {
          messageId: input.messageId,
          events: () => subscribeToTurn(existing),
          cancel: () => existing.controller.abort(),
        };
      }

      const active: ActiveTurn = {
        controller: new AbortController(),
        subscribers: new Set(),
        pendingEvents: [],
        hasHadSubscriber: false,
        finished: false,
      };
      activeTurns.set(input.messageId, active);
      void execute(input, active);
      return {
        messageId: input.messageId,
        events: () => subscribeToTurn(active),
        cancel: () => active.controller.abort(),
      };
    },

    cancel(messageId: string): boolean {
      const active = activeTurns.get(messageId);
      if (!active) return false;
      active.controller.abort();
      return true;
    },

    isActive(messageId: string): boolean {
      return activeTurns.has(messageId);
    },
  };
}

export type AssistantTurnService = ReturnType<
  typeof createAssistantTurnService
>;

export class AssistantContinuationServiceError extends Error {
  readonly code:
    | "NOT_FOUND"
    | "NOT_ASSISTANT"
    | "NOT_INCOMPLETE"
    | "NO_PARTIAL_CONTENT"
    | "NO_PRECEDING_USER_MESSAGE"
    | "CONTEXT_NOT_FOUND"
    | "CONTEXT_MISMATCH";

  constructor(
    code: AssistantContinuationServiceError["code"],
    message: string,
  ) {
    super(message);
    this.code = code;
    this.name = "AssistantContinuationServiceError";
  }
}

export interface AssistantContinuationServiceOptions {
  queries: {
    getMessage(messageId: string): Message | null;
    listMessages(discussionId: string): Message[];
  };
  contextService: {
    getStoredResolution(
      requestHash: string,
    ): StoredContextResolution | null;
  };
  turnService: AssistantTurnService;
  startAssistantTurn(input: {
    discussionId: string;
    requestId: string;
  }): Promise<string>;
}

export function createAssistantContinuationService(
  options: AssistantContinuationServiceOptions,
) {
  return {
    async start(messageId: string): Promise<{ messageId: string }> {
      const original = options.queries.getMessage(messageId);
      if (!original) {
        throw new AssistantContinuationServiceError(
          "NOT_FOUND",
          "Message not found",
        );
      }
      if (original.role !== "assistant") {
        throw new AssistantContinuationServiceError(
          "NOT_ASSISTANT",
          "Only assistant messages can be continued",
        );
      }
      if (original.status !== "incomplete") {
        throw new AssistantContinuationServiceError(
          "NOT_INCOMPLETE",
          "Only incomplete assistant answers can be continued",
        );
      }
      if (!original.content.trim()) {
        throw new AssistantContinuationServiceError(
          "NO_PARTIAL_CONTENT",
          "Incomplete answer has no partial content to continue",
        );
      }

      const messages = options.queries.listMessages(original.discussionId);
      const index = messages.findIndex((item) => item.id === original.id);
      let userMessage: UserMessage | null = null;
      for (let i = index - 1; i >= 0; i -= 1) {
        const candidate = messages[i]!;
        if (candidate.role === "user") {
          userMessage = candidate;
          break;
        }
      }
      if (!userMessage) {
        throw new AssistantContinuationServiceError(
          "NO_PRECEDING_USER_MESSAGE",
          "No preceding user message found for this answer",
        );
      }
      const snapshot = userMessage.contextSnapshot;
      if (!snapshot.requestHash || !snapshot.contextHash) {
        throw new AssistantContinuationServiceError(
          "CONTEXT_NOT_FOUND",
          "Original turn has no canonical context identity",
        );
      }
      const resolution = options.contextService.getStoredResolution(
        snapshot.requestHash,
      );
      if (!resolution) {
        throw new AssistantContinuationServiceError(
          "CONTEXT_NOT_FOUND",
          "Stored context resolution is missing",
        );
      }
      if (
        resolution.contextHash !== snapshot.contextHash ||
        resolution.boardId !== snapshot.boardId ||
        resolution.discussionId !== original.discussionId
      ) {
        throw new AssistantContinuationServiceError(
          "CONTEXT_MISMATCH",
          "Stored context resolution does not match the original turn",
        );
      }

      const requestId = randomUUID();
      const continuationMessageId =
        await options.startAssistantTurn({
          discussionId: original.discussionId,
          requestId,
        });
      const prompt = [
        resolution.prompt,
        "",
        "[Continuation request]",
        "The previous answer was cut off before completion. Continue from the exact point where it stopped.",
        "Do not repeat text already written; continue seamlessly.",
        "",
        "[Partial answer so far]",
        original.content,
      ].join("\n");
      const request: AITurnHttpRequest = {
        requestId,
        mode: "answer",
        prompt,
        boardId: resolution.boardId,
        discussionId: original.discussionId,
        context: resolution.context,
      };
      const session = options.turnService.start({
        messageId: continuationMessageId,
        request,
      });
      void (async () => {
        try {
          for await (const _event of session.events()) {
            // The client observes progress by polling the persisted message.
          }
        } catch {
          // Terminal state is persisted by the turn service.
        }
      })();

      return { messageId: continuationMessageId };
    },
  };
}

export type AssistantContinuationService = ReturnType<
  typeof createAssistantContinuationService
>;
