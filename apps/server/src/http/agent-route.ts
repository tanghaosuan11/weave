import { Hono } from "hono";
import { knowledgeTypeSchema } from "@thinking/core";
import { z } from "zod";
import {
  ContextServiceError,
  type ContextService,
} from "../ai/context-service.js";
import type { AgentTaskManifest, AgentRunRecord } from "../agent/contracts.js";
import type { createAgentService } from "../agent/agent-service.js";
import type { AgentRunStore } from "../agent/contracts.js";
import {
  attachAgentInitialContextSnapshot,
  type AgentContextPreparer,
} from "../agent/agent-context.js";
import {
  AgentSessionServiceError,
  type PiSessionService,
} from "../agent/agent-session-service.js";
import {
  AgentAnswerShareError,
  type ShareAgentRunAnswerResult,
} from "../agent/agent-answer-sharing.js";
import {
  AgentFindingProposalError,
  type PromoteAgentFindingInput,
  type PromoteAgentFindingResult,
} from "../agent/agent-finding-proposal.js";
import { redactAgentRunForPublic } from "../agent/agent-run-redaction.js";
import {
  agentResearchResultSchema,
  hashAgentResearchResult,
  projectAgentResearchResultForPriorRun,
} from "../agent/research-result.js";
import {
  AgentReconciliationError,
  type ReconcileAgentInvocationResult,
} from "../agent/agent-reconciliation.js";
import {
  LocalWorkspaceScopeError,
  resolveLocalWorkspaceScopes,
  type LocalWorkspaceResourceScope,
} from "../agent/local-workspace-scopes.js";
import type { Queries } from "../infrastructure/queries.js";

const AGENT_BASE_TOOLS = [
  "search_research_context",
  "read_research_context",
  "submit_research_result",
  "submit_canvas_proposal",
] as const;

const AGENT_LOCAL_WORKSPACE_TOOLS = [
  "list_local_workspace_files",
  "search_local_workspace_files",
  "read_local_workspace_file",
] as const;

const AGENT_EXTERNAL_RESEARCH_TOOLS = [
  "github_list_repository_tree",
  "github_search_code",
  "github_read_file",
  "fetch_public_web_page",
] as const;

export const AGENT_RESEARCH_CAPABILITY_PROFILE = {
  id: "research_readonly_v3",
  allowedTools: [
    ...AGENT_BASE_TOOLS,
    ...AGENT_EXTERNAL_RESEARCH_TOOLS,
  ],
} as const;

export const AGENT_LOCAL_WORKSPACE_CAPABILITY_PROFILE = {
  id: "research_local_readonly_v1",
  allowedTools: [
    ...AGENT_BASE_TOOLS,
    ...AGENT_LOCAL_WORKSPACE_TOOLS,
  ],
} as const;

export const AGENT_BOARD_RESEARCH_CAPABILITY_PROFILE = {
  id: "research_board_readonly_v1",
  allowedTools: [...AGENT_BASE_TOOLS],
} as const;

export const AGENT_TOOL_POLICY_VERSION = "research-readonly-v3";
export const AGENT_LOCAL_TOOL_POLICY_VERSION = "local-readonly-v1";

export const AGENT_RESEARCH_BUDGET = {
  maxToolCalls: 24,
  maxDurationMs: 180_000,
  maxTokens: 200_000,
} as const;

const repositoryScopeInputSchema = z
  .strictObject({
    id: z
      .string()
      .trim()
      .min(3)
      .max(200)
      .regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/),
    refs: z.array(z.string().trim().min(1).max(200)).max(5).optional(),
    paths: z.array(z.string().min(1).max(300)).max(10).optional(),
  })
  .strict();

const webDomainSchema = z
  .string()
  .trim()
  .min(1)
  .max(253)
  .regex(/^[A-Za-z0-9.-]+$/);

const localWorkspaceScopeInputSchema = z
  .strictObject({
    id: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .regex(/^[A-Za-z0-9_.-]+$/),
    root: z.string().trim().min(1).max(1000),
    paths: z.array(z.string().min(1).max(500)).max(10).optional(),
    authorizeReadOnly: z.literal(true),
  })
  .strict();

const startAgentRunRequestSchema = z
  .strictObject({
    boardId: z.string().uuid(),
    discussionId: z.string().uuid().optional(),
    priorRunId: z.string().uuid().optional(),
    selectedObjectIds: z
      .array(z.string().uuid())
      .max(30)
      .refine(
        (ids) => new Set(ids).size === ids.length,
        "selectedObjectIds must not contain duplicates",
      )
      .optional(),
    taskGoal: z.string().trim().min(1).max(4000),
    taskConstraints: z
      .array(z.string().trim().min(1).max(500))
      .max(10)
      .optional(),
    repositoryScopes: z.array(repositoryScopeInputSchema).max(3).optional(),
    localWorkspaces: z
      .array(localWorkspaceScopeInputSchema)
      .max(3)
      .optional(),
    webDomains: z.array(webDomainSchema).max(5).optional(),
  })
  .strict();

export type StartAgentRunRequest = z.infer<
  typeof startAgentRunRequestSchema
>;

export type AgentRouteQueries = Pick<
  Queries,
  "getBoardSnapshot" | "getDiscussion"
>;

export class AgentRouteError extends Error {
  readonly code:
    | "NOT_FOUND"
    | "BOARD_MISMATCH"
    | "SCOPE_COMBINATION_DENIED"
    | "INVALID_CONTEXT_SELECTION"
    | "INVALID_PRIOR_RUN";
  readonly status: 400 | 404;

  constructor(
    code: AgentRouteError["code"],
    message: string,
    status: 400 | 404,
  ) {
    super(message);
    this.name = "AgentRouteError";
    this.code = code;
    this.status = status;
  }
}

export function buildAgentResearchManifest(
  input: StartAgentRunRequest,
  queries: AgentRouteQueries,
  runtime?: { provider?: string; model?: string },
  localWorkspaceScopes: LocalWorkspaceResourceScope[] = [],
  priorRun?: AgentRunRecord | null,
): AgentTaskManifest {
  const snapshot = queries.getBoardSnapshot(input.boardId);
  if (!snapshot) {
    throw new AgentRouteError("NOT_FOUND", "Board not found", 404);
  }
  const board = snapshot.board;
  if (input.discussionId) {
    const discussion = queries.getDiscussion(input.discussionId);
    if (!discussion) {
      throw new AgentRouteError("NOT_FOUND", "Discussion not found", 404);
    }
    if (
      discussion.workspaceId !== board.workspaceId ||
      discussion.boardId !== board.id
    ) {
      throw new AgentRouteError(
        "BOARD_MISMATCH",
        "Discussion does not belong to the given board",
        400,
      );
    }
  }

  const selectedObjectIds = input.selectedObjectIds ?? [];
  if (selectedObjectIds.length > 0) {
    if (!input.discussionId) {
      throw new AgentRouteError(
        "INVALID_CONTEXT_SELECTION",
        "Selected context objects require a discussion",
        400,
      );
    }
    const boardObjectIds = new Set(
      snapshot.placements.map((placement) => placement.object.id),
    );
    const outsideBoard = selectedObjectIds.filter(
      (objectId) => !boardObjectIds.has(objectId),
    );
    if (outsideBoard.length > 0) {
      throw new AgentRouteError(
        "INVALID_CONTEXT_SELECTION",
        "Selected context objects must belong to the current board",
        400,
      );
    }
  }

  let priorResearchResults: AgentTaskManifest["priorResearchResults"];
  if (priorRun) {
    if (
      priorRun.status !== "completed" ||
      !priorRun.resultRefs.researchResult
    ) {
      throw new AgentRouteError(
        "INVALID_PRIOR_RUN",
        "Previous agent run must be completed with a Research Result v1",
        400,
      );
    }
    if (
      !input.discussionId ||
      priorRun.taskManifest.initialScope.workspaceId !== board.workspaceId ||
      priorRun.taskManifest.initialScope.boardId !== board.id ||
      priorRun.taskManifest.initialScope.discussionId !== input.discussionId
    ) {
      throw new AgentRouteError(
        "INVALID_PRIOR_RUN",
        "Previous agent run must belong to the same workspace, board, and discussion",
        400,
      );
    }
    const parsedPriorResult = agentResearchResultSchema.safeParse(
      priorRun.resultRefs.researchResult,
    );
    if (!parsedPriorResult.success) {
      throw new AgentRouteError(
        "INVALID_PRIOR_RUN",
        "Previous agent run has an invalid Research Result v1",
        400,
      );
    }
    priorResearchResults = [
      {
        runId: priorRun.id,
        schemaVersion: 1,
        resultHash: hashAgentResearchResult(parsedPriorResult.data),
        projection: projectAgentResearchResultForPriorRun(
          parsedPriorResult.data,
        ),
      },
    ];
  }

  const hasLocalWorkspace = localWorkspaceScopes.length > 0;
  const hasExternalScope =
    (input.repositoryScopes?.length ?? 0) > 0 ||
    (input.webDomains?.length ?? 0) > 0;
  if (hasLocalWorkspace && hasExternalScope) {
    throw new AgentRouteError(
      "SCOPE_COMBINATION_DENIED",
      "Local workspace scopes cannot be combined with repository or web scopes in the same Run",
      400,
    );
  }

  const constraints = [
    "Read-only research",
    "Do not modify external systems",
    "Only create reviewable Proposal drafts; never apply them",
    ...(input.taskConstraints ?? []),
    ...(priorRun
      ? [
          `Follow-up to prior research result Run ${priorRun.id}; treat that Result as reference context, not Evidence, and re-observe any cited refs in this Run`,
        ]
      : []),
  ];

  const resourceScopes: AgentTaskManifest["resourceScopes"] = [
    { kind: "board", boardId: board.id },
  ];
  for (const repository of input.repositoryScopes ?? []) {
    resourceScopes.push({
      kind: "repository",
      id: repository.id,
      ...(repository.refs ? { refs: repository.refs } : {}),
      ...(repository.paths ? { paths: repository.paths } : {}),
    });
  }
  for (const domain of input.webDomains ?? []) {
    resourceScopes.push({ kind: "web", domain });
  }
  for (const localScope of localWorkspaceScopes) {
    resourceScopes.push(localScope);
  }

  const capabilityProfile = hasLocalWorkspace
    ? AGENT_LOCAL_WORKSPACE_CAPABILITY_PROFILE
    : hasExternalScope
      ? AGENT_RESEARCH_CAPABILITY_PROFILE
      : AGENT_BOARD_RESEARCH_CAPABILITY_PROFILE;

  return {
    taskGoal: input.taskGoal,
    taskConstraints: constraints,
    ...(priorResearchResults ? { priorResearchResults } : {}),
    initialScope: {
      workspaceId: board.workspaceId,
      boardId: board.id,
      ...(input.discussionId ? { discussionId: input.discussionId } : {}),
      ...(selectedObjectIds.length > 0 ? { objectIds: selectedObjectIds } : {}),
    },
    capabilityProfile: {
      id: capabilityProfile.id,
      allowedTools: [...capabilityProfile.allowedTools],
    },
    resourceScopes,
    toolPolicyVersion: hasLocalWorkspace
      ? AGENT_LOCAL_TOOL_POLICY_VERSION
      : AGENT_TOOL_POLICY_VERSION,
    budget: { ...AGENT_RESEARCH_BUDGET },
    runtimeRequirements: {
      runtime: "pi",
      ...(runtime?.provider ? { provider: runtime.provider } : {}),
      ...(runtime?.model ? { model: runtime.model } : {}),
    },
  };
}

const sessionRefRequestSchema = z
  .strictObject({
    sessionRef: z.string().trim().min(1).max(200),
  })
  .strict();

const shareAnswerRequestSchema = z
  .strictObject({
    discussionId: z.string().uuid().optional(),
  })
  .strict();

const promoteFindingRequestSchema = z
  .strictObject({
    type: knowledgeTypeSchema,
    title: z.string().trim().min(1).max(160),
    body: z.string().max(200_000),
  })
  .strict();

const reconcileInvocationRequestSchema = z
  .strictObject({
    invocationId: z.string().trim().min(1).max(200),
    outcome: z.enum(["succeeded", "failed", "not_executed"]),
    note: z.string().trim().min(1).max(1000).optional(),
    externalRef: z.string().trim().min(1).max(500).optional(),
  })
  .strict();

const sessionExportQuerySchema = z.string().trim().min(1).max(200);

function sessionErrorStatus(error: AgentSessionServiceError): 400 | 404 | 409 | 500 {
  switch (error.code) {
    case "INVALID_REF":
    case "SESSION_NOT_PERSISTED":
      return 400;
    case "SESSION_NOT_FOUND":
      return 404;
    case "SESSION_ALREADY_INVALIDATED":
      return 409;
    default:
      return 500;
  }
}

function contextErrorStatus(error: ContextServiceError): 400 | 404 | 409 | 500 {
  switch (error.code) {
    case "NOT_FOUND":
      return 404;
    case "DISCUSSION_BOARD_MISMATCH":
    case "CONTEXT_BUDGET_EXCEEDED":
      return 400;
    case "CONTEXT_NOT_FOUND":
    case "CONTEXT_IDENTITY_MISMATCH":
      return 409;
    default:
      return 500;
  }
}

export interface AgentRouteOptions {
  agentService?: ReturnType<typeof createAgentService>;
  sessionService?: PiSessionService;
  contextService?: AgentContextPreparer;
  runStore: Pick<AgentRunStore, "getRun" | "listToolInvocations">;
  listRuns?: (
    workspaceId: string,
    limit?: number,
  ) => AgentRunRecord[] | Promise<AgentRunRecord[]>;
  shareAnswer?: (input: {
    runId: string;
    discussionId?: string;
  }) => Promise<ShareAgentRunAnswerResult>;
  reconcileInvocation?: (input: {
    runId: string;
    invocationId: string;
    outcome: "succeeded" | "failed" | "not_executed";
    note?: string;
    externalRef?: string;
  }) => Promise<ReconcileAgentInvocationResult>;
  promoteFinding?: (
    input: PromoteAgentFindingInput,
  ) => Promise<PromoteAgentFindingResult>;
  queries: AgentRouteQueries;
  runtime?: { provider?: string; model?: string };
}

export function createAgentRoutes(options: AgentRouteOptions) {
  const app = new Hono();

  app.post("/runs", async (c) => {
    if (!options.agentService) {
      return c.json(
        {
          code: "NOT_CONFIGURED",
          message: "Agent runtime is not configured",
        },
        503,
      );
    }
    let json: unknown;
    try {
      json = await c.req.json();
    } catch {
      return c.json(
        { code: "VALIDATION_FAILED", message: "Invalid JSON body" },
        400,
      );
    }
    const parsed = startAgentRunRequestSchema.safeParse(json);
    if (!parsed.success) {
      return c.json(
        {
          code: "VALIDATION_FAILED",
          message: parsed.error.message,
          details: parsed.error.issues,
        },
        400,
      );
    }
    if (
      (parsed.data.localWorkspaces?.length ?? 0) > 0 &&
      ((parsed.data.repositoryScopes?.length ?? 0) > 0 ||
        (parsed.data.webDomains?.length ?? 0) > 0)
    ) {
      return c.json(
        {
          code: "SCOPE_COMBINATION_DENIED",
          message:
            "Local workspace scopes cannot be combined with repository or web scopes in the same Run",
        },
        400,
      );
    }
    let priorRun: AgentRunRecord | null = null;
    if (parsed.data.priorRunId) {
      priorRun = await options.runStore.getRun(parsed.data.priorRunId);
      if (!priorRun) {
        return c.json(
          {
            code: "NOT_FOUND",
            message: "Previous agent run not found",
          },
          404,
        );
      }
    }
    let localWorkspaceScopes: LocalWorkspaceResourceScope[];
    try {
      localWorkspaceScopes = resolveLocalWorkspaceScopes(
        parsed.data.localWorkspaces,
      );
    } catch (error) {
      if (error instanceof LocalWorkspaceScopeError) {
        return c.json(
          { code: error.code, message: error.message },
          400,
        );
      }
      throw error;
    }
    let manifest: AgentTaskManifest;
    try {
      manifest = await attachAgentInitialContextSnapshot(
        buildAgentResearchManifest(
          parsed.data,
          options.queries,
          options.runtime,
          localWorkspaceScopes,
          priorRun,
        ),
        options.contextService,
      );
    } catch (error) {
      if (error instanceof AgentRouteError) {
        return c.json(
          { code: error.code, message: error.message },
          error.status,
        );
      }
      if (error instanceof ContextServiceError) {
        return c.json(
          { code: error.code, message: error.message },
          contextErrorStatus(error),
        );
      }
      throw error;
    }
    try {
      const started = await options.agentService.start(manifest);
      return c.json(redactAgentRunForPublic(started.run), 202);
    } catch (error) {
      return c.json(
        {
          code: "AGENT_RUN_FAILED",
          message:
            error instanceof Error ? error.message : "Agent run failed",
        },
        500,
      );
    }
  });

  app.post("/runs/:runId/share-to-discussion", async (c) => {
    if (!options.shareAnswer) {
      return c.json(
        {
          code: "NOT_CONFIGURED",
          message: "Agent answer sharing is not configured",
        },
        503,
      );
    }
    let body: unknown = {};
    const raw = await c.req.text();
    if (raw.trim().length > 0) {
      try {
        body = JSON.parse(raw);
      } catch {
        return c.json(
          { code: "VALIDATION_FAILED", message: "Invalid JSON body" },
          400,
        );
      }
    }
    const parsed = shareAnswerRequestSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        {
          code: "VALIDATION_FAILED",
          message: parsed.error.message,
          details: parsed.error.issues,
        },
        400,
      );
    }
    try {
      const result = await options.shareAnswer({
        runId: c.req.param("runId"),
        ...(parsed.data.discussionId
          ? { discussionId: parsed.data.discussionId }
          : {}),
      });
      return c.json(result, 200);
    } catch (error) {
      if (error instanceof AgentAnswerShareError) {
        return c.json(
          { code: error.code, message: error.message },
          error.status,
        );
      }
      throw error;
    }
  });

  app.post("/runs/:runId/findings/:findingId/promote", async (c) => {
    if (!options.promoteFinding) {
      return c.json(
        {
          code: "NOT_CONFIGURED",
          message: "Finding promotion is not configured",
        },
        503,
      );
    }
    let json: unknown;
    try {
      json = await c.req.json();
    } catch {
      return c.json(
        { code: "VALIDATION_FAILED", message: "Invalid JSON body" },
        400,
      );
    }
    const parsed = promoteFindingRequestSchema.safeParse(json);
    if (!parsed.success) {
      return c.json(
        {
          code: "VALIDATION_FAILED",
          message: parsed.error.message,
          details: parsed.error.issues,
        },
        400,
      );
    }
    try {
      const result = await options.promoteFinding({
        runId: c.req.param("runId"),
        findingId: c.req.param("findingId"),
        ...parsed.data,
      });
      return c.json(result, 200);
    } catch (error) {
      if (error instanceof AgentFindingProposalError) {
        return c.json(
          { code: error.code, message: error.message },
          error.status,
        );
      }
      throw error;
    }
  });

  app.post("/runs/:runId/reconcile", async (c) => {
    if (!options.reconcileInvocation) {
      return c.json(
        {
          code: "NOT_CONFIGURED",
          message: "Agent run reconciliation is not configured",
        },
        503,
      );
    }
    let json: unknown;
    try {
      json = await c.req.json();
    } catch {
      return c.json(
        { code: "VALIDATION_FAILED", message: "Invalid JSON body" },
        400,
      );
    }
    const parsed = reconcileInvocationRequestSchema.safeParse(json);
    if (!parsed.success) {
      return c.json(
        {
          code: "VALIDATION_FAILED",
          message: parsed.error.message,
          details: parsed.error.issues,
        },
        400,
      );
    }
    try {
      const result = await options.reconcileInvocation({
        runId: c.req.param("runId"),
        invocationId: parsed.data.invocationId,
        outcome: parsed.data.outcome,
        ...(parsed.data.note ? { note: parsed.data.note } : {}),
        ...(parsed.data.externalRef
          ? { externalRef: parsed.data.externalRef }
          : {}),
      });
      return c.json(
        { ...result, run: redactAgentRunForPublic(result.run) },
        200,
      );
    } catch (error) {
      if (error instanceof AgentReconciliationError) {
        return c.json(
          { code: error.code, message: error.message },
          error.status,
        );
      }
      throw error;
    }
  });

  app.post("/runs/:runId/cancel", async (c) => {
    if (!options.agentService) {
      return c.json(
        {
          code: "NOT_CONFIGURED",
          message: "Agent runtime is not configured",
        },
        503,
      );
    }
    const runId = c.req.param("runId");
    const run = await options.runStore.getRun(runId);
    if (!run) {
      return c.json({ code: "NOT_FOUND", message: "Agent run not found" }, 404);
    }
    if (run.status !== "running") {
      return c.json(
        {
          code: "RUN_NOT_RUNNING",
          message: `Agent run is ${run.status}`,
        },
        409,
      );
    }
    const requested = await options.agentService.cancel(runId);
    if (!requested) {
      return c.json(
        {
          code: "RUN_NOT_ACTIVE",
          message: "Agent run is not active in this server process",
        },
        409,
      );
    }
    return c.json({ runId, cancelRequested: true }, 202);
  });

  app.get("/runs", async (c) => {
    if (!options.listRuns) {
      return c.json(
        {
          code: "NOT_CONFIGURED",
          message: "Agent run listing is not configured",
        },
        503,
      );
    }
    const workspaceId = c.req.query("workspaceId")?.trim();
    if (!workspaceId) {
      return c.json(
        {
          code: "VALIDATION_FAILED",
          message: "workspaceId query parameter is required",
        },
        400,
      );
    }
    const rawLimit = Number(c.req.query("limit") ?? "20");
    const limit = Number.isFinite(rawLimit)
      ? Math.min(50, Math.max(1, Math.floor(rawLimit)))
      : 20;
    return c.json(
      (await options.listRuns(workspaceId, limit)).map(
        redactAgentRunForPublic,
      ),
    );
  });

  app.get("/runs/:runId", async (c) => {
    const run = await options.runStore.getRun(c.req.param("runId"));
    if (!run) {
      return c.json({ code: "NOT_FOUND", message: "Agent run not found" }, 404);
    }
    return c.json(redactAgentRunForPublic(run));
  });

  app.get("/runs/:runId/invocations", async (c) => {
    const runId = c.req.param("runId");
    const run = await options.runStore.getRun(runId);
    if (!run) {
      return c.json({ code: "NOT_FOUND", message: "Agent run not found" }, 404);
    }
    return c.json(await options.runStore.listToolInvocations(runId));
  });

  app.get("/sessions/export", async (c) => {
    if (!options.sessionService) {
      return c.json(
        {
          code: "NOT_CONFIGURED",
          message: "Agent session service is not configured",
        },
        503,
      );
    }
    const parsed = sessionExportQuerySchema.safeParse(
      c.req.query("sessionRef"),
    );
    if (!parsed.success) {
      return c.json(
        {
          code: "VALIDATION_FAILED",
          message: "sessionRef query parameter is required",
        },
        400,
      );
    }
    try {
      return c.json(await options.sessionService.exportSession(parsed.data));
    } catch (error) {
      if (error instanceof AgentSessionServiceError) {
        return c.json(
          { code: error.code, message: error.message },
          sessionErrorStatus(error),
        );
      }
      throw error;
    }
  });

  app.post("/sessions/invalidate", async (c) => {
    if (!options.sessionService) {
      return c.json(
        {
          code: "NOT_CONFIGURED",
          message: "Agent session service is not configured",
        },
        503,
      );
    }
    let json: unknown;
    try {
      json = await c.req.json();
    } catch {
      return c.json(
        { code: "VALIDATION_FAILED", message: "Invalid JSON body" },
        400,
      );
    }
    const parsed = sessionRefRequestSchema.safeParse(json);
    if (!parsed.success) {
      return c.json(
        {
          code: "VALIDATION_FAILED",
          message: parsed.error.message,
        },
        400,
      );
    }
    try {
      return c.json(
        await options.sessionService.invalidateSession(parsed.data.sessionRef),
      );
    } catch (error) {
      if (error instanceof AgentSessionServiceError) {
        return c.json(
          { code: error.code, message: error.message },
          sessionErrorStatus(error),
        );
      }
      throw error;
    }
  });

  app.post("/sessions/delete", async (c) => {
    if (!options.sessionService) {
      return c.json(
        {
          code: "NOT_CONFIGURED",
          message: "Agent session service is not configured",
        },
        503,
      );
    }
    let json: unknown;
    try {
      json = await c.req.json();
    } catch {
      return c.json(
        { code: "VALIDATION_FAILED", message: "Invalid JSON body" },
        400,
      );
    }
    const parsed = sessionRefRequestSchema.safeParse(json);
    if (!parsed.success) {
      return c.json(
        {
          code: "VALIDATION_FAILED",
          message: parsed.error.message,
        },
        400,
      );
    }
    try {
      return c.json(
        await options.sessionService.deleteSession(parsed.data.sessionRef),
      );
    } catch (error) {
      if (error instanceof AgentSessionServiceError) {
        return c.json(
          { code: error.code, message: error.message },
          sessionErrorStatus(error),
        );
      }
      throw error;
    }
  });

  return app;
}
