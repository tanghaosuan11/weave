import { createHash, randomUUID } from "node:crypto";
import type {
  AgentRunStore,
  AgentSourceExcerpt,
  AgentToolContext,
  AgentToolDefinition,
  AgentToolExecutionOptions,
  AgentToolIntentDescriptor,
  AgentToolInvocationIntent,
  AgentToolInvocationRecord,
  AgentToolResult,
} from "./contracts.js";

export type AgentToolErrorCode =
  | "TOOL_NOT_FOUND"
  | "TOOL_DENIED"
  | "APPROVAL_REQUIRED"
  | "BUDGET_EXCEEDED"
  | "INVALID_INPUT"
  | "ABORTED"
  | "EXECUTION_FAILED";

export class AgentToolError extends Error {
  readonly code: AgentToolErrorCode;
  readonly invocationId?: string;

  constructor(
    code: AgentToolErrorCode,
    message: string,
    invocationId?: string,
  ) {
    super(message);
    this.name = "AgentToolError";
    this.code = code;
    this.invocationId = invocationId;
  }
}

export interface AgentToolGateway {
  listAllowedTools(context: AgentToolContext): string[];
  execute(
    toolId: string,
    input: unknown,
    context: AgentToolContext,
    options?: AgentToolExecutionOptions,
  ): Promise<AgentToolResult>;
}

const MAX_SOURCE_EXCERPT_CHARS = 600;
const DEFAULT_ALLOWED_SIDE_EFFECTS = new Set([
  "read",
  "propose",
  "run_artifact",
]);
const EXTERNAL_NETWORK_TOOL_IDS = new Set([
  "fetch_public_web_page",
  "github_list_repository_tree",
  "github_search_code",
  "github_read_file",
]);

function boundSourceExcerpts(
  sourceRefs: string[],
  excerpts: Record<string, string> | undefined,
): Record<string, AgentSourceExcerpt> | undefined {
  if (!excerpts) return undefined;
  const bounded: Record<string, AgentSourceExcerpt> = {};
  for (const ref of sourceRefs) {
    const raw = excerpts[ref];
    if (typeof raw !== "string") continue;
    const text = raw.trim();
    if (text.length === 0) continue;
    const truncated = text.length > MAX_SOURCE_EXCERPT_CHARS;
    bounded[ref] = {
      text: truncated
        ? `${text.slice(0, MAX_SOURCE_EXCERPT_CHARS)}…`
        : text,
      truncated,
    };
  }
  return Object.keys(bounded).length > 0 ? bounded : undefined;
}

function hasLocalWorkspaceScope(context: AgentToolContext): boolean {
  return context.resourceScopes.some(
    (scope) => scope.kind === "local_workspace",
  );
}

function isForbiddenScopeCombination(
  definition: AgentToolDefinition,
  context: AgentToolContext,
): boolean {
  return (
    hasLocalWorkspaceScope(context) &&
    EXTERNAL_NETWORK_TOOL_IDS.has(definition.id)
  );
}

/**
 * There is no execution-approval platform yet. Mutating environment/command
 * tools are therefore denied by default even if a future manifest lists them;
 * only read-only and reviewable Proposal-draft capabilities are admitted.
 */
function requiresExecutionApproval(
  definition: AgentToolDefinition,
): boolean {
  return !DEFAULT_ALLOWED_SIDE_EFFECTS.has(definition.sideEffect);
}

export interface AgentToolGatewayOptions {
  definitions: AgentToolDefinition[];
  store: AgentRunStore;
  now?: () => number;
  newInvocationId?: () => string;
}

function canonicalizeArguments(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalizeArguments);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([, entry]) => entry !== undefined)
        .sort(([left], [right]) =>
          left < right ? -1 : left > right ? 1 : 0,
        )
        .map(([key, entry]) => [key, canonicalizeArguments(entry)]),
    );
  }
  return value;
}

export function hashAgentToolArguments(input: unknown): string {
  return createHash("sha256")
    .update(JSON.stringify(canonicalizeArguments(input ?? null)))
    .digest("hex");
}

function isAbortFailure(error: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  const code =
    error && typeof error === "object" && "code" in error
      ? (error as { code?: unknown }).code
      : undefined;
  const name = error instanceof Error ? error.name : "";
  return (
    code === "WORKER_ABORTED" ||
    code === "ABORT_ERR" ||
    name === "AbortError"
  );
}

function hasRequiredResourceScope(
  definition: AgentToolDefinition,
  context: AgentToolContext,
): boolean {
  const requiredKinds = definition.resourceScopeKinds ?? [];
  if (requiredKinds.length === 0) return true;
  return requiredKinds.some((kind) =>
    context.resourceScopes.some((scope) => {
      if (scope.kind !== kind) return false;
      if (scope.kind === "board") {
        return scope.boardId === context.boardId;
      }
      return true;
    }),
  );
}

/**
 * Server-side capability gateway. Runtime tool exposure is only an UI hint;
 * every invocation is re-authorized against the server-side RunContext and
 * capability profile before a tool handler can execute.
 */
export function createToolGateway(
  options: AgentToolGatewayOptions,
): AgentToolGateway {
  const now = options.now ?? Date.now;
  const newInvocationId = options.newInvocationId ?? randomUUID;
  const definitions = new Map(
    options.definitions.map((definition) => [definition.id, definition]),
  );

  function record(
    base: Omit<
      AgentToolInvocationRecord,
      | "finishedAt"
      | "status"
      | "errorCode"
      | "errorMessage"
      | "intent"
      | "reconciliation"
      | "resultSummary"
    > & { intent?: AgentToolInvocationIntent },
    outcome: Pick<
      AgentToolInvocationRecord,
      "finishedAt" | "status" | "errorCode" | "errorMessage" | "resultSummary"
    >,
  ): AgentToolInvocationRecord {
    return { ...base, ...outcome };
  }

  return {
    listAllowedTools(context) {
      return [...definitions.values()]
        .filter(
          (definition) =>
            context.capabilityProfile.allowedTools.includes(definition.id) &&
            hasRequiredResourceScope(definition, context) &&
            !isForbiddenScopeCombination(definition, context) &&
            !requiresExecutionApproval(definition),
        )
        .map((definition) => definition.id);
    },

    async execute(toolId, input, context, executionOptions) {
      const definition = definitions.get(toolId);
      if (!definition) {
        throw new AgentToolError(
          "TOOL_NOT_FOUND",
          `Tool "${toolId}" is not registered`,
        );
      }

      const invocationId = newInvocationId();
      const startedAt = now();
      const base = {
        id: invocationId,
        runId: context.runId,
        attemptId: context.attemptId,
        toolId,
        toolVersion: definition.version,
        sideEffect: definition.sideEffect,
        workspaceId: context.workspaceId,
        boardId: context.boardId,
        argumentsHash: hashAgentToolArguments(input),
        startedAt,
      } as const;

      const allowedByProfile =
        context.capabilityProfile.allowedTools.includes(toolId);
      const forbiddenCombination = isForbiddenScopeCombination(
        definition,
        context,
      );
      if (
        !allowedByProfile ||
        !hasRequiredResourceScope(definition, context) ||
        forbiddenCombination
      ) {
        await options.store.recordToolInvocation(
          record(base, {
            finishedAt: now(),
            status: "denied",
            errorCode: "TOOL_DENIED",
            errorMessage: forbiddenCombination
              ? "External network tools cannot be combined with local workspace scopes in the same Run"
              : "Tool or resource scope is not allowed for this run",
          }),
        );
        throw new AgentToolError(
          "TOOL_DENIED",
          `Tool "${toolId}" is not allowed for this run`,
          invocationId,
        );
      }

      if (requiresExecutionApproval(definition)) {
        const message = `Execution approval is required for ${definition.sideEffect} tool "${toolId}"`;
        await options.store.recordToolInvocation(
          record(base, {
            finishedAt: now(),
            status: "denied",
            errorCode: "APPROVAL_REQUIRED",
            errorMessage: message,
          }),
        );
        throw new AgentToolError(
          "APPROVAL_REQUIRED",
          message,
          invocationId,
        );
      }

      const maxToolCalls = context.budget?.maxToolCalls;
      if (typeof maxToolCalls === "number") {
        const existing = await options.store.listToolInvocations(
          context.runId,
        );
        if (existing.length >= maxToolCalls) {
          const message = `Run tool call budget exceeded (max ${maxToolCalls})`;
          await options.store.recordToolInvocation(
            record(base, {
              finishedAt: now(),
              status: "denied",
              errorCode: "BUDGET_EXCEEDED",
              errorMessage: message,
            }),
          );
          throw new AgentToolError(
            "BUDGET_EXCEEDED",
            message,
            invocationId,
          );
        }
      }

      const parsed = definition.inputSchema.safeParse(input);
      if (!parsed.success) {
        await options.store.recordToolInvocation(
          record(base, {
            finishedAt: now(),
            status: "failed",
            errorCode: "INVALID_INPUT",
            errorMessage: parsed.error.message,
          }),
        );
        throw new AgentToolError(
          "INVALID_INPUT",
          `Invalid input for tool "${toolId}": ${parsed.error.message}`,
          invocationId,
        );
      }

      if (executionOptions?.signal?.aborted) {
        await options.store.recordToolInvocation(
          record(base, {
            finishedAt: now(),
            status: "cancelled",
            errorCode: "ABORTED",
            errorMessage: "Tool invocation was cancelled before execution",
          }),
        );
        throw new AgentToolError(
          "ABORTED",
          "Tool invocation was cancelled",
          invocationId,
        );
      }

      let intent: AgentToolInvocationIntent | undefined;
      if (definition.sideEffect !== "read") {
        let descriptor: AgentToolIntentDescriptor = {};
        if (definition.describeIntent) {
          try {
            descriptor =
              definition.describeIntent(parsed.data, context) ?? {};
          } catch (error) {
            const message =
              error instanceof Error
                ? error.message
                : "Tool intent derivation failed";
            await options.store.recordToolInvocation(
              record(base, {
                finishedAt: now(),
                status: "failed",
                errorCode: "INTENT_FAILED",
                errorMessage: message,
              }),
            );
            throw new AgentToolError("EXECUTION_FAILED", message, invocationId);
          }
        }
        intent = {
          toolPolicyVersion: context.toolPolicyVersion,
          recordedAt: now(),
          ...descriptor,
        };
        // Persist the invocation intent before any non-read capability runs.
        // The same invocation id is upserted with the final outcome below.
        await options.store.recordToolInvocation({
          ...base,
          status: "executing",
          intent,
        });
      }
      const invocationBase = intent ? { ...base, intent } : base;
      if (executionOptions?.signal?.aborted) {
        await options.store.recordToolInvocation(
          record(invocationBase, {
            finishedAt: now(),
            status: "cancelled",
            errorCode: "ABORTED",
            errorMessage: "Tool invocation was cancelled before execution",
          }),
        );
        throw new AgentToolError(
          "ABORTED",
          "Tool invocation was cancelled",
          invocationId,
        );
      }

      try {
        const output = await definition.execute(
          parsed.data,
          context,
          executionOptions,
        );
        const evidenceRefs = [
          ...new Set(output.resultRefs?.evidenceRefs ?? []),
        ];
        const proposalIds = [
          ...new Set(output.resultRefs?.proposalIds ?? []),
        ];
        const sourceExcerpts = boundSourceExcerpts(
          output.provenance.sourceRefs,
          output.sourceExcerpts,
        );
        const finishedAt = now();
        await options.store.recordToolInvocation(
          record(invocationBase, {
            finishedAt,
            status: "succeeded",
            resultSummary: {
              sourceType: output.provenance.sourceType,
              sourceRefs: output.provenance.sourceRefs,
              ...(output.provenance.revision
                ? { revision: output.provenance.revision }
                : {}),
              observedAt: output.observedAt ?? finishedAt,
              ...(output.discoveryOnly ? { discoveryOnly: true } : {}),
              truncated: output.truncated,
              trust: output.trust,
              ...(evidenceRefs.length > 0 ? { evidenceRefs } : {}),
              ...(proposalIds.length > 0 ? { proposalIds } : {}),
              ...(sourceExcerpts ? { sourceExcerpts } : {}),
              ...(output.researchResult
                ? { researchResult: output.researchResult }
                : {}),
            },
          }),
        );
        return {
          ...output,
          invocationId,
        };
      } catch (error) {
        const aborted = isAbortFailure(error, executionOptions?.signal);
        if (aborted) {
          if (
            definition.sideEffect !== "read" &&
            definition.sideEffect !== "run_artifact"
          ) {
            const message =
              "Non-read invocation was aborted before a known result; reconcile before retry";
            await options.store.recordToolInvocation(
              record(invocationBase, {
                finishedAt: now(),
                status: "outcome_unknown",
                errorCode: "ABORTED_OUTCOME_UNKNOWN",
                errorMessage: message,
              }),
            );
            throw new AgentToolError("ABORTED", message, invocationId);
          }
          await options.store.recordToolInvocation(
            record(invocationBase, {
              finishedAt: now(),
              status: "cancelled",
              errorCode: "ABORTED",
              errorMessage: "Tool invocation was cancelled",
            }),
          );
          throw new AgentToolError(
            "ABORTED",
            "Tool invocation was cancelled",
            invocationId,
          );
        }
        const message =
          error instanceof Error ? error.message : "Tool execution failed";
        await options.store.recordToolInvocation(
          record(invocationBase, {
            finishedAt: now(),
            status: "failed",
            errorCode: "EXECUTION_FAILED",
            errorMessage: message,
          }),
        );
        throw new AgentToolError(
          "EXECUTION_FAILED",
          message,
          invocationId,
        );
      }
    },
  };
}
