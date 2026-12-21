import { eq } from "drizzle-orm";
import type {
  AnswerAudit,
  AnswerAuditHttpRequest,
  AnswerAuditJobRequest,
  AnswerAuditScope,
  AssistantMessage,
  DiscussionContextSnapshot,
  Message,
  UserMessage,
} from "@thinking/core";
import type { AppDb } from "../infrastructure/db/client.js";
import type { WriteCoordinator } from "../infrastructure/db/write-coordinator.js";
import * as tables from "../infrastructure/db/schema.js";
import type { StoredContextResolution } from "./context-service.js";
import { ProviderTimeoutError } from "./provider/openai-compatible.js";

export type AnswerAuditJobStatus =
  | "pending"
  | "running"
  | "completed"
  | "failed"
  | "cancelled";

export interface AnswerAuditJob {
  messageId: string;
  workspaceId: string;
  discussionId: string;
  boardId: string;
  status: AnswerAuditJobStatus;
  contextHash?: string;
  requestHash?: string;
  auditScope?: AnswerAuditScope;
  errorCode?: string;
  errorMessage?: string;
  createdAt: number;
  updatedAt: number;
}

export interface AnswerAuditJobStore {
  save(job: AnswerAuditJob): void | Promise<void>;
  get(messageId: string): AnswerAuditJob | null;
}

export function createSqliteAnswerAuditJobStore(
  db: AppDb,
  options?: { readDb?: AppDb; coordinator?: WriteCoordinator },
): AnswerAuditJobStore {
  const readDb = options?.readDb ?? db;
  const write = (job: AnswerAuditJob) => {
    db.insert(tables.answerAuditJobs)
      .values({
        messageId: job.messageId,
        workspaceId: job.workspaceId,
        discussionId: job.discussionId,
        boardId: job.boardId,
        status: job.status,
        updatedAt: job.updatedAt,
        payload: JSON.stringify(job),
      })
      .onConflictDoUpdate({
        target: tables.answerAuditJobs.messageId,
        set: {
          status: job.status,
          updatedAt: job.updatedAt,
          payload: JSON.stringify(job),
        },
      })
      .run();
  };
  return {
    save(job) {
      return options?.coordinator
        ? options.coordinator.runExclusive(() => write(job))
        : write(job);
    },
    get(messageId) {
      const row = readDb
        .select()
        .from(tables.answerAuditJobs)
        .where(eq(tables.answerAuditJobs.messageId, messageId))
        .get();
      return row ? (JSON.parse(row.payload) as AnswerAuditJob) : null;
    },
  };
}

export class AnswerAuditServiceError extends Error {
  readonly code:
    | "NOT_FOUND"
    | "NOT_ASSISTANT"
    | "NOT_COMPLETED"
    | "NO_PRECEDING_USER_MESSAGE"
    | "CONTEXT_NOT_FOUND"
    | "CONTEXT_MISMATCH"
    | "NO_CONTEXT_OBJECTS"
    | "ANSWER_TOO_LONG";

  constructor(
    code: AnswerAuditServiceError["code"],
    message: string,
  ) {
    super(message);
    this.code = code;
    this.name = "AnswerAuditServiceError";
  }
}

export interface AnswerAuditQueries {
  getMessage(messageId: string): Message | null;
  listMessages(discussionId: string): Message[];
}

export interface AnswerAuditContextProvider {
  getStoredResolution(
    requestHash: string,
  ): StoredContextResolution | null;
}

export interface AnswerAuditServiceOptions {
  queries: AnswerAuditQueries;
  jobs: AnswerAuditJobStore;
  contextService: AnswerAuditContextProvider;
  auditAnswer: (
    request: AnswerAuditHttpRequest,
    signal?: AbortSignal,
  ) => Promise<AnswerAudit>;
  persistAudit: (messageId: string, audit: AnswerAudit) => Promise<void>;
}

interface ResolvedAuditInput {
  boardId: string;
  contextHash?: string;
  requestHash?: string;
  auditScope: AnswerAuditScope;
  request: AnswerAuditHttpRequest;
}

function buildAuditObjects(
  context: StoredContextResolution["context"],
): AnswerAuditHttpRequest["objects"] {
  const objects = [
    ...context.selectedObjects,
    ...context.relatedObjects,
  ].slice(0, 60);
  return objects.map((object, index) => ({
    alias: `O${index + 1}`,
    objectId: object.id,
    revision: object.revision,
    type: object.type,
    title: object.title,
    bodyExcerpt: object.bodyExcerpt.slice(0, 200_000),
    ...(object.details !== undefined
      ? { details: object.details }
      : {}),
    ...(object.annotations !== undefined
      ? { annotations: object.annotations }
      : {}),
  }));
}

function legacyAuditObjects(
  snapshot: DiscussionContextSnapshot,
): AnswerAuditHttpRequest["objects"] {
  const objects = (snapshot.objects ?? []).slice(0, 60);
  return objects.map((object, index) => ({
    alias: `O${index + 1}`,
    objectId: object.objectId,
    revision: object.revision,
    type: object.type,
    title: object.title,
    bodyExcerpt: object.excerpt.slice(0, 200_000),
    ...(object.details !== undefined
      ? { details: object.details }
      : {}),
    ...(object.annotations !== undefined
      ? { annotations: object.annotations }
      : {}),
  }));
}

export function createAnswerAuditService(
  options: AnswerAuditServiceOptions,
) {
  function resolveInput(message: AssistantMessage): {
    userMessage: UserMessage;
    resolved: ResolvedAuditInput;
  } {
    if (message.status !== "complete") {
      throw new AnswerAuditServiceError(
        "NOT_COMPLETED",
        "Only completed assistant answers can be audited",
      );
    }
    if (!message.content.trim()) {
      throw new AnswerAuditServiceError(
        "NOT_COMPLETED",
        "Assistant answer is empty",
      );
    }
    if (message.content.length > 100_000) {
      throw new AnswerAuditServiceError(
        "ANSWER_TOO_LONG",
        "Assistant answer exceeds the audit request size limit",
      );
    }

    const messages = options.queries.listMessages(message.discussionId);
    const index = messages.findIndex((item) => item.id === message.id);
    let userMessage: UserMessage | null = null;
    for (let i = index - 1; i >= 0; i -= 1) {
      const candidate = messages[i]!;
      if (candidate.role === "user") {
        userMessage = candidate;
        break;
      }
    }
    if (!userMessage) {
      throw new AnswerAuditServiceError(
        "NO_PRECEDING_USER_MESSAGE",
        "No preceding user message found for this answer",
      );
    }

    const snapshot = userMessage.contextSnapshot;
    if (snapshot.requestHash && snapshot.contextHash) {
      const resolution = options.contextService.getStoredResolution(
        snapshot.requestHash,
      );
      if (!resolution) {
        throw new AnswerAuditServiceError(
          "CONTEXT_NOT_FOUND",
          "Stored context resolution is missing",
        );
      }
      if (
        resolution.contextHash !== snapshot.contextHash ||
        resolution.boardId !== snapshot.boardId ||
        resolution.discussionId !== message.discussionId
      ) {
        throw new AnswerAuditServiceError(
          "CONTEXT_MISMATCH",
          "Stored context resolution does not match the message snapshot",
        );
      }
      const objects = buildAuditObjects(resolution.context);
      if (objects.length === 0) {
        throw new AnswerAuditServiceError(
          "NO_CONTEXT_OBJECTS",
          "Resolved context has no knowledge cards to audit against",
        );
      }
      return {
        userMessage,
        resolved: {
          boardId: resolution.boardId,
          contextHash: resolution.contextHash,
          requestHash: resolution.requestHash,
          auditScope: "knowledge_cards_only",
          request: {
            requestId: `audit:${message.id}`,
            boardId: resolution.boardId,
            answer: message.content,
            objects,
          },
        },
      };
    }

    const objects = legacyAuditObjects(snapshot);
    if (objects.length === 0) {
      throw new AnswerAuditServiceError(
        "NO_CONTEXT_OBJECTS",
        "Message snapshot has no knowledge cards to audit against",
      );
    }
    return {
      userMessage,
      resolved: {
        boardId: snapshot.boardId,
        auditScope: "knowledge_cards_only",
        request: {
          requestId: `audit:${message.id}`,
          boardId: snapshot.boardId,
          answer: message.content,
          objects,
        },
      },
    };
  }

  return {
    async start(request: AnswerAuditJobRequest): Promise<AnswerAuditJob> {
      const message = options.queries.getMessage(request.messageId);
      if (!message) {
        throw new AnswerAuditServiceError("NOT_FOUND", "Message not found");
      }
      if (message.role !== "assistant") {
        throw new AnswerAuditServiceError(
          "NOT_ASSISTANT",
          "Only assistant messages can be audited",
        );
      }

      const existing = options.jobs.get(message.id);
      if (
        existing &&
        (existing.status === "pending" || existing.status === "running")
      ) {
        return existing;
      }
      if (existing?.status === "completed" && !request.force) {
        return existing;
      }

      const { resolved } = resolveInput(message);
      const now = Date.now();
      const job: AnswerAuditJob = {
        messageId: message.id,
        workspaceId: message.workspaceId,
        discussionId: message.discussionId,
        boardId: resolved.boardId,
        status: "pending",
        ...(resolved.contextHash
          ? { contextHash: resolved.contextHash }
          : {}),
        ...(resolved.requestHash
          ? { requestHash: resolved.requestHash }
          : {}),
        auditScope: resolved.auditScope,
        createdAt: now,
        updatedAt: now,
      };
      await options.jobs.save(job);

      void (async () => {
        const running: AnswerAuditJob = {
          ...job,
          status: "running",
          updatedAt: Date.now(),
        };
        await options.jobs.save(running);
        try {
          const draftAudit = await options.auditAnswer(resolved.request);
          const audit: AnswerAudit = {
            ...draftAudit,
            ...(resolved.contextHash
              ? { contextHash: resolved.contextHash }
              : {}),
            ...(resolved.requestHash
              ? { requestHash: resolved.requestHash }
              : {}),
            auditScope: resolved.auditScope,
            layers: {
              contextReceipt: "completed",
              claimAttribution: "completed",
              evidenceSupport: "not_run",
            },
          };
          await options.persistAudit(message.id, audit);
          await options.jobs.save({
            ...running,
            status: "completed",
            updatedAt: Date.now(),
          });
        } catch (error) {
          await options.jobs.save({
            ...running,
            status: "failed",
            errorCode:
              error instanceof ProviderTimeoutError
                ? "TIMEOUT"
                : "AUDIT_FAILED",
            errorMessage:
              error instanceof Error ? error.message : "Answer audit failed",
            updatedAt: Date.now(),
          });
        }
      })();

      return job;
    },

    get(messageId: string): AnswerAuditJob | null {
      return options.jobs.get(messageId);
    },
  };
}

export type AnswerAuditService = ReturnType<
  typeof createAnswerAuditService
>;
