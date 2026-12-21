import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import {
  DEFAULT_DISCUSSION_CONTEXT_LIMITS,
  DISCUSSION_CONTEXT_RESOLVER_VERSION,
  resolveBranchPath,
  resolveDiscussionContext,
  type AIContext,
  type BoardSnapshot,
  type BuildContextInput,
  type ContextBudget,
  type ContextPrepareHttpRequest,
  type Decision,
  type Discussion,
  type DiscussionContextSnapshot,
  type DiscussionScope,
  type DiscussionOutcome,
  type KnowledgeObject,
  type Message,
  type PreparedDiscussionContext,
  type ResolvedAITurnHttpRequest,
} from "@thinking/core";
import type { AppDb } from "../infrastructure/db/client.js";
import type { WriteCoordinator } from "../infrastructure/db/write-coordinator.js";
import * as tables from "../infrastructure/db/schema.js";
import type { Queries } from "../infrastructure/queries.js";
import {
  buildSystemPrompt,
  DISCUSSION_SYSTEM_PROMPT_VERSION,
} from "./prompts.js";

export class ContextServiceError extends Error {
  readonly code:
    | "NOT_FOUND"
    | "DISCUSSION_BOARD_MISMATCH"
    | "CONTEXT_BUDGET_EXCEEDED"
    | "CONTEXT_NOT_FOUND"
    | "CONTEXT_IDENTITY_MISMATCH";

  constructor(code: ContextServiceError["code"], message: string) {
    super(message);
    this.code = code;
    this.name = "ContextServiceError";
  }
}

export interface ContextServiceQueries {
  getDiscussion(id: string): Discussion | null;
  getDecision(id: string): Decision | null;
  getBoardSnapshot(id: string): BoardSnapshot | null;
  listMessages(id: string): Message[];
  listDiscussionOutcomes(id: string): DiscussionOutcome[];
  getObject(id: string): KnowledgeObject | null;
}

export interface StoredContextResolution {
  contextHash: string;
  requestHash: string;
  resolverVersion: string;
  provider: string;
  model: string;
  mode: "answer" | "propose";
  systemPromptVersion: string;
  prompt: string;
  boardId: string;
  discussionId: string;
  context: AIContext;
  snapshot: DiscussionContextSnapshot;
  budget: ContextBudget;
  createdAt: number;
}

export interface ContextResolutionStore {
  save(record: StoredContextResolution): void | Promise<void>;
  get(requestHash: string): StoredContextResolution | null;
}

export function createSqliteContextResolutionStore(
  db: AppDb,
  options?: { readDb?: AppDb; coordinator?: WriteCoordinator },
): ContextResolutionStore {
  const readDb = options?.readDb ?? db;
  const write = (record: StoredContextResolution) => {
    db.insert(tables.contextResolutions)
      .values({
        requestHash: record.requestHash,
        contextHash: record.contextHash,
        boardId: record.boardId,
        discussionId: record.discussionId,
        createdAt: record.createdAt,
        payload: JSON.stringify(record),
      })
      .onConflictDoNothing()
      .run();
  };
  return {
    save(record) {
      return options?.coordinator
        ? options.coordinator.runExclusive(() => write(record))
        : write(record);
    },
    get(requestHash) {
      const row = readDb
        .select()
        .from(tables.contextResolutions)
        .where(eq(tables.contextResolutions.requestHash, requestHash))
        .get();
      return row
        ? (JSON.parse(row.payload) as StoredContextResolution)
        : null;
    },
  };
}

export interface ContextServiceOptions {
  queries: ContextServiceQueries;
  store: ContextResolutionStore;
  providerId: string;
  model: string;
  systemPromptVersion?: string;
  modelContextTokens?: number;
  reservedOutputTokens?: number;
  safetyMarginTokens?: number;
}

function sha256(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

const CJK_CHAR_PATTERN =
  /[\u1100-\u11FF\u2E80-\u2FDF\u3040-\u30FF\u3130-\u318F\u3400-\u4DBF\u4E00-\u9FFF\uA960-\uA97F\uAC00-\uD7AF\uF900-\uFAFF\uFF00-\uFFEF]/u;

export const CONTEXT_TOKEN_ESTIMATION_METHOD = "cjk-aware-v1";

export function estimateInputTokens(serialized: string): number {
  // Heuristic until a provider tokenizer is wired in: CJK/wide characters are
  // roughly one token each, other characters roughly four per token.
  let cjkChars = 0;
  let otherChars = 0;
  for (const char of serialized) {
    if (CJK_CHAR_PATTERN.test(char)) cjkChars += 1;
    else otherChars += 1;
  }
  return cjkChars + Math.ceil(otherChars / 4);
}

const MAX_BUDGET_ATTEMPTS = 6;

function scaleContextCharBudget(current: number, ratio: number): number {
  if (current <= 0) return 0;
  const factor = Math.min(0.9, Math.max(0, ratio * 0.9));
  const next = Math.floor(current * factor);
  return next < current ? Math.max(0, next) : Math.max(0, current - 1);
}

export function createContextService(options: ContextServiceOptions) {
  const systemPromptVersion =
    options.systemPromptVersion ?? DISCUSSION_SYSTEM_PROMPT_VERSION;
  const modelContextTokens = options.modelContextTokens ?? 128_000;
  const reservedOutputTokens = options.reservedOutputTokens ?? 8_192;
  const safetyMarginTokens = options.safetyMarginTokens ?? 2_000;

  return {
    async prepare(
      request: ContextPrepareHttpRequest,
    ): Promise<PreparedDiscussionContext> {
      const discussion = options.queries.getDiscussion(request.discussionId);
      if (!discussion) {
        throw new ContextServiceError(
          "NOT_FOUND",
          "Discussion not found",
        );
      }
      if (discussion.boardId !== request.boardId) {
        throw new ContextServiceError(
          "DISCUSSION_BOARD_MISMATCH",
          "Discussion is not on this board",
        );
      }
      const snapshot = options.queries.getBoardSnapshot(request.boardId);
      if (!snapshot) {
        throw new ContextServiceError("NOT_FOUND", "Board not found");
      }

      const mode = request.mode ?? "answer";
      const turnReferenceIds = request.turnReferenceIds ?? [];
      const decision = discussion.decisionId
        ? options.queries.getDecision(discussion.decisionId)
        : null;
      let scope: DiscussionScope = discussion.scope ?? { kind: "open" };
      if (discussion.branch?.anchorObjectId) {
        const path = resolveBranchPath({
          anchorObjectId: discussion.branch.anchorObjectId,
          availableObjectIds: snapshot.placements.map(
            (item) => item.object.id,
          ),
          relations: snapshot.relations,
        });
        if (path.pathObjectIds.length > 0) {
          scope = { kind: "selection", objectIds: path.pathObjectIds };
        }
      }
      const input: BuildContextInput = {
        boardId: request.boardId,
        discussionId: request.discussionId,
        userPrompt: request.prompt,
        selectedObjectIds: turnReferenceIds,
        turnReferenceIds,
        scope,
        pinnedObjectIds: discussion.pinnedObjectIds ?? [],
        ...(discussion.summary ? { summary: discussion.summary } : {}),
        ...(decision && !decision.archivedAt
          ? { decision: { id: decision.id, frame: decision.frame } }
          : {}),
      };

      const availableInputTokens =
        modelContextTokens - reservedOutputTokens - safetyMarginTokens;
      if (availableInputTokens <= 0) {
        throw new ContextServiceError(
          "CONTEXT_BUDGET_EXCEEDED",
          `Available input token budget is ${availableInputTokens}`,
        );
      }
      const systemPrompt = buildSystemPrompt(mode);
      const contextDeps = {
        snapshot,
        messages: options.queries.listMessages(request.discussionId),
        outcomes: options.queries.listDiscussionOutcomes(
          request.discussionId,
        ),
        loadObject: (id: string) => options.queries.getObject(id),
      };

      let maxContextChars: number =
        DEFAULT_DISCUSSION_CONTEXT_LIMITS.maxContextChars;
      let resolved: Awaited<ReturnType<typeof resolveDiscussionContext>> | null =
        null;
      let estimatedInputTokens = 0;
      for (let attempt = 0; ; attempt += 1) {
        const candidate = await resolveDiscussionContext(input, contextDeps, {
          limits: {
            ...DEFAULT_DISCUSSION_CONTEXT_LIMITS,
            maxContextChars,
          },
        });
        const candidateTokens = estimateInputTokens(
          JSON.stringify({
            systemPrompt,
            prompt: request.prompt,
            context: candidate.context,
          }),
        );
        if (candidateTokens <= availableInputTokens) {
          resolved = candidate;
          estimatedInputTokens = candidateTokens;
          break;
        }
        if (attempt >= MAX_BUDGET_ATTEMPTS - 1 || maxContextChars <= 0) {
          throw new ContextServiceError(
            "CONTEXT_BUDGET_EXCEEDED",
            `Estimated input tokens ${candidateTokens} exceed available ${availableInputTokens}`,
          );
        }
        const ratio = availableInputTokens / candidateTokens;
        maxContextChars = scaleContextCharBudget(maxContextChars, ratio);
      }
      if (!resolved) {
        throw new ContextServiceError(
          "CONTEXT_BUDGET_EXCEEDED",
          "Unable to resolve context within the model token budget",
        );
      }

      const resolverVersion = DISCUSSION_CONTEXT_RESOLVER_VERSION;
      const contextHash = sha256({
        resolverVersion,
        context: resolved.context,
      });
      const parameters = { temperature: mode === "answer" ? 0.4 : 0.2 };
      const requestHash = sha256({
        contextHash,
        prompt: request.prompt,
        mode,
        provider: options.providerId,
        model: options.model,
        systemPromptVersion,
        parameters,
      });

      const budget: ContextBudget = {
        estimatedInputTokens,
        availableInputTokens,
        reservedOutputTokens,
        safetyMarginTokens,
        estimationMethod: CONTEXT_TOKEN_ESTIMATION_METHOD,
        modelContextTokens,
        maxContextChars,
      };

      const snapshotWithIdentity: DiscussionContextSnapshot = {
        ...resolved.snapshot,
        contextHash,
        requestHash,
      };
      const record: StoredContextResolution = {
        contextHash,
        requestHash,
        resolverVersion,
        provider: options.providerId,
        model: options.model,
        mode,
        systemPromptVersion,
        prompt: request.prompt,
        boardId: request.boardId,
        discussionId: request.discussionId,
        context: resolved.context,
        snapshot: snapshotWithIdentity,
        budget,
        createdAt: Date.now(),
      };
      await options.store.save(record);

      return {
        contextHash,
        requestHash,
        resolverVersion,
        context: resolved.context,
        snapshot: snapshotWithIdentity,
      };
    },

    getStoredResolution(
      requestHash: string,
    ): StoredContextResolution | null {
      return options.store.get(requestHash);
    },

    loadForTurn(request: ResolvedAITurnHttpRequest): StoredContextResolution {
      const record = options.store.get(request.requestHash);
      if (!record) {
        throw new ContextServiceError(
          "CONTEXT_NOT_FOUND",
          "Resolved context not found",
        );
      }
      if (
        record.contextHash !== request.contextHash ||
        record.boardId !== request.boardId ||
        record.discussionId !== request.discussionId ||
        record.mode !== request.mode ||
        record.prompt !== request.prompt
      ) {
        throw new ContextServiceError(
          "CONTEXT_IDENTITY_MISMATCH",
          "Turn request does not match the stored context resolution",
        );
      }
      return record;
    },
  };
}

export type ContextService = ReturnType<typeof createContextService>;

export type ContextServiceSourceQueries = Pick<
  Queries,
  | "getDiscussion"
  | "getDecision"
  | "getBoardSnapshot"
  | "listMessages"
  | "listDiscussionOutcomes"
  | "getObject"
>;
