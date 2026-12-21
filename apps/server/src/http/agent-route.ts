import { Hono } from "hono";
import { z } from "zod";
import type { AgentTaskManifest } from "../agent/contracts.js";
import type { createAgentService } from "../agent/agent-service.js";
import type { AgentRunStore } from "../agent/contracts.js";
import type { Queries } from "../infrastructure/queries.js";

export const AGENT_RESEARCH_CAPABILITY_PROFILE = {
  id: "research_readonly_v1",
  allowedTools: [
    "search_research_context",
    "github_read_file",
    "fetch_public_web_page",
    "submit_canvas_proposal",
  ],
} as const;

export const AGENT_TOOL_POLICY_VERSION = "research-readonly-v1";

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

const startAgentRunRequestSchema = z
  .strictObject({
    boardId: z.string().uuid(),
    discussionId: z.string().uuid().optional(),
    taskGoal: z.string().trim().min(1).max(4000),
    taskConstraints: z
      .array(z.string().trim().min(1).max(500))
      .max(10)
      .optional(),
    repositoryScopes: z.array(repositoryScopeInputSchema).max(3).optional(),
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
  readonly code: "NOT_FOUND" | "BOARD_MISMATCH";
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

  const constraints = [
    "Read-only research",
    "Do not modify external systems",
    "Only create reviewable Proposal drafts; never apply them",
    ...(input.taskConstraints ?? []),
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

  return {
    taskGoal: input.taskGoal,
    taskConstraints: constraints,
    initialScope: {
      workspaceId: board.workspaceId,
      boardId: board.id,
      ...(input.discussionId ? { discussionId: input.discussionId } : {}),
    },
    capabilityProfile: {
      id: AGENT_RESEARCH_CAPABILITY_PROFILE.id,
      allowedTools: [...AGENT_RESEARCH_CAPABILITY_PROFILE.allowedTools],
    },
    resourceScopes,
    toolPolicyVersion: AGENT_TOOL_POLICY_VERSION,
    runtimeRequirements: {
      runtime: "pi",
      ...(runtime?.provider ? { provider: runtime.provider } : {}),
      ...(runtime?.model ? { model: runtime.model } : {}),
    },
  };
}

export interface AgentRouteOptions {
  agentService?: ReturnType<typeof createAgentService>;
  runStore: Pick<AgentRunStore, "getRun" | "listToolInvocations">;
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
    let manifest: AgentTaskManifest;
    try {
      manifest = buildAgentResearchManifest(
        parsed.data,
        options.queries,
        options.runtime,
      );
    } catch (error) {
      if (error instanceof AgentRouteError) {
        return c.json(
          { code: error.code, message: error.message },
          error.status,
        );
      }
      throw error;
    }
    try {
      const run = await options.agentService.run(manifest);
      return c.json(run);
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

  app.get("/runs/:runId", async (c) => {
    const run = await options.runStore.getRun(c.req.param("runId"));
    if (!run) {
      return c.json({ code: "NOT_FOUND", message: "Agent run not found" }, 404);
    }
    return c.json(run);
  });

  app.get("/runs/:runId/invocations", async (c) => {
    const runId = c.req.param("runId");
    const run = await options.runStore.getRun(runId);
    if (!run) {
      return c.json({ code: "NOT_FOUND", message: "Agent run not found" }, 404);
    }
    return c.json(await options.runStore.listToolInvocations(runId));
  });

  return app;
}
