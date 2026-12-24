import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { loadConfig } from "./config.js";
import { createOpenAICompatibleProvider } from "./ai/provider/openai-compatible.js";
import { createAIOrchestrator } from "./ai/orchestration.js";
import { createDecisionAnalysisService } from "./ai/decision-analysis.js";
import {
  createContextService,
  createSqliteContextResolutionStore,
} from "./ai/context-service.js";
import {
  createAnswerAuditService,
  createSqliteAnswerAuditJobStore,
} from "./ai/answer-audit-service.js";
import {
  createAssistantContinuationService,
  createAssistantTurnService,
  createSqliteAssistantTurnPartialWriter,
} from "./ai/assistant-turn-service.js";
import { createAiRoutes } from "./http/ai-route.js";
import { createAgentRoutes } from "./http/agent-route.js";
import {
  createMethodRateLimiter,
  createRateLimiter,
} from "./http/rate-limit.js";
import { createAttachmentRoutes } from "./http/attachment-routes.js";
import {
  publishDiscussionOriginAgentRunResult,
  shareAgentRunAnswer,
} from "./agent/agent-answer-sharing.js";
import { promoteAgentFindingToProposal } from "./agent/agent-finding-proposal.js";
import { reconcileAgentInvocation } from "./agent/agent-reconciliation.js";
import { createAgentService } from "./agent/agent-service.js";
import { createReadResearchContextTool } from "./agent/agent-context.js";
import { recoverInterruptedAgentRuns } from "./agent/agent-recovery.js";
import { createSqliteAgentRunStore } from "./agent/agent-run-store-sqlite.js";
import { createSqliteAgentSessionOperationStore } from "./agent/agent-session-operations-sqlite.js";
import { createPiSessionService } from "./agent/agent-session-service.js";
import {
  createFetchWebPageTool,
  createGitHubListTreeTool,
  createGitHubReadFileTool,
  createGitHubSearchCodeTool,
} from "./agent/external-research-tools.js";
import { createLocalCodeReadOnlyResourceAdapter } from "./agent/local-code-resource-adapter.js";
import {
  createLocalWorkspaceListTool,
  createLocalWorkspaceReadFileTool,
  createLocalWorkspaceSearchTool,
} from "./agent/local-code-tools.js";
import { createGitHubReadOnlyResourceAdapter } from "./agent/github-resource-adapter.js";
import { createWeavePiModelRuntime } from "./agent/pi-model.js";
import { createPiRuntimeAdapter } from "./agent/pi-runtime.js";
import { createSubmitCanvasProposalTool } from "./agent/proposal-tools.js";
import { createSearchResearchContextTool } from "./agent/research-tools.js";
import { createSubmitResearchResultTool } from "./agent/research-result-tools.js";
import { createToolGateway } from "./agent/tool-gateway.js";
import { createWebReadOnlyResourceAdapter } from "./agent/web-resource-adapter.js";
import { openDatabase } from "./infrastructure/db/client.js";
import { createSqliteTransactionRunner } from "./infrastructure/db/transaction-runner.js";
import { createWriteCoordinator } from "./infrastructure/db/write-coordinator.js";
import { createAttachmentStore } from "./infrastructure/attachments.js";
import { createServerCommandBus, envelope } from "./app/command-bus.js";
import { createQueries } from "./infrastructure/queries.js";
import { createDataRoutes } from "./http/data-routes.js";
import { createTrustedAgentCommandRoutes } from "./http/trusted-agent-route.js";
import {
  ensureDefaultWorkspace,
  normalizeLegacyObjectDetails,
  recoverStreamingMessages,
} from "./infrastructure/bootstrap.js";

const config = loadConfig();
const { db, sqlite, dbPath, readDb } = openDatabase();
const writeCoordinator = createWriteCoordinator(sqlite);
recoverStreamingMessages(db);
const repairedObjects = normalizeLegacyObjectDetails(db);
if (repairedObjects > 0) {
  console.log(`Repaired typed details on ${repairedObjects} legacy object(s).`);
}
await ensureDefaultWorkspace(db);

const runner = createSqliteTransactionRunner(db, sqlite, writeCoordinator);
const bus = createServerCommandBus(runner);
const queries = createQueries(readDb);
const attachments = createAttachmentStore(db, readDb);

const provider = createOpenAICompatibleProvider({
  apiKey: config.openaiApiKey,
  baseUrl: config.openaiBaseUrl,
  model: config.openaiModel,
  timeoutByMode: config.aiTimeoutByMode,
});
const orchestrator = createAIOrchestrator(provider);
const contextService = createContextService({
  queries,
  store: createSqliteContextResolutionStore(db, {
    readDb,
    coordinator: writeCoordinator,
  }),
  providerId: "openai-compatible",
  model: config.openaiModel,
  modelContextTokens: config.aiContextWindowTokens,
});
const assistantActor = {
  type: "ai" as const,
  provider: "openai-compatible",
  model: config.openaiModel,
};

const agentRunStore = createSqliteAgentRunStore(db, {
  readDb,
  coordinator: writeCoordinator,
});
const recoveredAgentRuns = await recoverInterruptedAgentRuns(agentRunStore);
if (recoveredAgentRuns.recoveredRuns > 0) {
  console.warn(
    `Recovered ${recoveredAgentRuns.recoveredRuns} interrupted AgentRun(s): ${recoveredAgentRuns.waitingForReconciliation} waiting for reconciliation, ${recoveredAgentRuns.unresolvedInvocations} unresolved invocation(s).`,
  );
}
const agentSessionOperations = createSqliteAgentSessionOperationStore(db, {
  readDb,
  coordinator: writeCoordinator,
});
const agentSessionService = createPiSessionService({
  sessionDir: config.agentSessionDir,
  operations: agentSessionOperations,
});
const piModel = await createWeavePiModelRuntime({
  apiKey: config.openaiApiKey,
  baseUrl: config.openaiBaseUrl,
  model: config.openaiModel,
  contextWindowTokens: config.aiContextWindowTokens,
});
const githubResourceAdapter = createGitHubReadOnlyResourceAdapter({
  token: config.githubToken,
});
const webResourceAdapter = createWebReadOnlyResourceAdapter();
const localCodeResourceAdapter = createLocalCodeReadOnlyResourceAdapter();
const agentToolDefinitions = [
  createSearchResearchContextTool(queries),
  createReadResearchContextTool(contextService),
  createSubmitResearchResultTool({ runStore: agentRunStore }),
  createGitHubListTreeTool(githubResourceAdapter),
  createGitHubSearchCodeTool(githubResourceAdapter),
  createGitHubReadFileTool(githubResourceAdapter),
  createLocalWorkspaceListTool(localCodeResourceAdapter),
  createLocalWorkspaceSearchTool(localCodeResourceAdapter),
  createLocalWorkspaceReadFileTool(localCodeResourceAdapter),
  createFetchWebPageTool(webResourceAdapter),
  createSubmitCanvasProposalTool({
    bus,
    queries,
    runStore: agentRunStore,
    actor: {
      type: "ai",
      provider: piModel.providerId,
      model: piModel.model.id,
    },
  }),
];
const agentToolGateway = createToolGateway({
  definitions: agentToolDefinitions,
  store: agentRunStore,
});
const agentRuntime = createPiRuntimeAdapter({
  toolGateway: agentToolGateway,
  toolDefinitions: agentToolDefinitions,
  modelRuntime: piModel.modelRuntime,
  model: piModel.model,
  thinkingLevel: "off",
  sessionDir: config.agentSessionDir,
});
const agentService = createAgentService({
  runtime: agentRuntime,
  runStore: agentRunStore,
  onRunCompleted: async (run) => {
    await publishDiscussionOriginAgentRunResult({
      runId: run.id,
      runStore: agentRunStore,
      getDiscussion: (id) => queries.getDiscussion(id),
      bus,
    });
  },
});
const assistantTurnService = createAssistantTurnService({
  persistence: {
    getMessage: (messageId) => queries.getMessage(messageId),
    savePartial: createSqliteAssistantTurnPartialWriter(
      db,
      (messageId) => queries.getMessage(messageId),
      writeCoordinator,
    ),
    complete: async (messageId, content) => {
      const result = await bus.execute(
        envelope(
          {
            type: "complete_assistant_turn",
            messageId,
            content,
            provider: "openai-compatible",
            model: config.openaiModel,
          },
          assistantActor,
        ),
      );
      if (!result.ok) throw new Error(result.error.message);
    },
    fail: async (messageId, status, errorCode, content) => {
      const result = await bus.execute(
        envelope(
          {
            type: "fail_assistant_turn",
            messageId,
            status,
            ...(errorCode ? { errorCode } : {}),
            ...(content ? { finalContent: content } : {}),
          },
          assistantActor,
        ),
      );
      if (!result.ok) throw new Error(result.error.message);
    },
  },
  run: (request, signal) => orchestrator.runTurn(request, signal),
});
const assistantContinuationService = createAssistantContinuationService({
  queries,
  contextService,
  turnService: assistantTurnService,
  startAssistantTurn: async ({ discussionId, requestId }) => {
    const result = await bus.execute(
      envelope(
        {
          type: "start_assistant_turn",
          discussionId,
          requestId,
        },
        assistantActor,
      ),
    );
    if (!result.ok) throw new Error(result.error.message);
    const value = result.value.result;
    if (
      !value ||
      typeof value !== "object" ||
      !("messageId" in value)
    ) {
      throw new Error("Assistant turn did not return a messageId");
    }
    return String((value as { messageId: unknown }).messageId);
  },
});
const answerAuditService = createAnswerAuditService({
  queries,
  jobs: createSqliteAnswerAuditJobStore(db, {
    readDb,
    coordinator: writeCoordinator,
  }),
  contextService,
  auditAnswer: (request, signal) => orchestrator.auditAnswer(request, signal),
  persistAudit: async (messageId, audit) => {
    const message = queries.getMessage(messageId);
    if (!message || message.role !== "assistant") {
      throw new Error("Assistant message not found");
    }
    const result = await bus.execute(
      envelope(
        {
          type: "record_answer_audit",
          messageId,
          expectedRevision: message.revision,
          audit,
        },
        {
          type: "ai",
          provider: "openai-compatible",
          model: config.openaiModel,
        },
      ),
    );
    if (!result.ok) {
      throw new Error(result.error.message);
    }
  },
});
const analyzeDecision = createDecisionAnalysisService({
  getDecision: (id) => queries.getDecision(id),
  getObject: (id) => queries.getObject(id),
  listMessages: (discussionId) => queries.listMessages(discussionId),
  analyze: (request, signal) => orchestrator.analyzeDecision(request, signal),
  model: {
    providerId: "openai-compatible",
    modelId: config.openaiModel,
  },
});

const app = new Hono();
app.use(
  "*",
  cors({
    origin: ["http://127.0.0.1:5173", "http://localhost:5173"],
    allowMethods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allowHeaders: [
      "Content-Type",
      "Accept",
      "Authorization",
      "X-Weave-Agent-Token",
    ],
    exposeHeaders: [
      "X-RateLimit-Limit",
      "X-RateLimit-Remaining",
      "X-RateLimit-Reset",
      "Retry-After",
    ],
  }),
);

app.get("/health", (c) =>
  c.json({
    ok: true,
    dbPath,
    providerConfigured: Boolean(config.openaiApiKey),
    model: config.openaiModel,
  }),
);

const limit = config.rateLimits;
const commandLimiter = createRateLimiter({
  windowMs: limit.windowMs,
  max: limit.commandMax,
});
const aiLimiter = createMethodRateLimiter({
  read: { windowMs: limit.windowMs, max: limit.aiReadMax },
  write: { windowMs: limit.windowMs, max: limit.aiWriteMax },
});
const agentLimiter = createMethodRateLimiter({
  read: { windowMs: limit.windowMs, max: limit.agentReadMax },
  write: { windowMs: limit.windowMs, max: limit.agentWriteMax },
});
const attachmentLimiter = createRateLimiter({
  windowMs: limit.windowMs,
  max: limit.attachmentMax,
});
const trustedAgentCommandLimiter = createRateLimiter({
  windowMs: limit.windowMs,
  max: limit.trustedAgentCommandMax,
});

app.use("/api/v1/data/commands", commandLimiter);
app.use("/api/v1/data/undo", commandLimiter);
app.use("/api/v1/data/redo", commandLimiter);
app.use("/api/v1/ai/*", aiLimiter);
app.use("/api/v1/data/attachments/*", attachmentLimiter);
app.use("/api/v1/data/attachments", attachmentLimiter);
app.use("/api/v1/agent/*", agentLimiter);
app.use("/api/v1/trusted-agent/*", trustedAgentCommandLimiter);

if (config.trustedAgentToken) {
  app.route(
    "/api/v1/trusted-agent",
    createTrustedAgentCommandRoutes({
      bus,
      token: config.trustedAgentToken,
      actor: {
        type: "ai",
        provider: config.trustedAgentProvider,
        ...(config.trustedAgentModel
          ? { model: config.trustedAgentModel }
          : {}),
      },
    }),
  );
}

app.route(
  "/api/v1/data",
  createDataRoutes({ bus, queries, db, coordinator: writeCoordinator }),
);
app.route(
  "/api/v1/agent",
  createAgentRoutes({
    agentService,
    sessionService: agentSessionService,
    contextService,
    runStore: agentRunStore,
    listRuns: (workspaceId, limit) =>
      agentRunStore.listRunsByWorkspace(workspaceId, limit),
    shareAnswer: (input) =>
      shareAgentRunAnswer({
        ...input,
        runStore: agentRunStore,
        getDiscussion: (discussionId) => queries.getDiscussion(discussionId),
        bus,
      }),
    reconcileInvocation: (input) =>
      reconcileAgentInvocation({
        ...input,
        runStore: agentRunStore,
      }),
    promoteFinding: (input) =>
      promoteAgentFindingToProposal({
        ...input,
        runStore: agentRunStore,
        queries,
        bus,
      }),
    queries,
    runtime: {
      provider: piModel.providerId,
      model: piModel.model.id,
    },
  }),
);
app.route(
  "/api/v1/data/attachments",
  createAttachmentRoutes(attachments, writeCoordinator),
);
app.route(
  "/api/v1/ai",
  createAiRoutes(orchestrator, {
    analyzeDecision,
    contextService,
    answerAuditService,
    assistantTurnService,
    assistantContinuationService,
  }),
);

serve(
  {
    fetch: app.fetch,
    hostname: config.host,
    port: config.port,
  },
  (info) => {
    console.log(`Weave server listening on http://${config.host}:${info.port}`);
    console.log(`SQLite: ${dbPath}`);
    if (!config.openaiApiKey) {
      console.warn(
        "No LLM API key configured (set OPENAI_API_KEY or OPENCODE_API_KEY) — AI will fail until set.",
      );
    }
  },
);
