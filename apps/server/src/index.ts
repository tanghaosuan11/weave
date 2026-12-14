import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { loadConfig } from "./config.js";
import { createOpenAICompatibleProvider } from "./ai/provider/openai-compatible.js";
import { createAIOrchestrator } from "./ai/orchestration.js";
import { createDecisionAnalysisService } from "./ai/decision-analysis.js";
import { createAiRoutes } from "./http/ai-route.js";
import { createRateLimiter } from "./http/rate-limit.js";
import { createAttachmentRoutes } from "./http/attachment-routes.js";
import { openDatabase } from "./infrastructure/db/client.js";
import { createSqliteTransactionRunner } from "./infrastructure/db/transaction-runner.js";
import { createAttachmentStore } from "./infrastructure/attachments.js";
import { createServerCommandBus } from "./app/command-bus.js";
import { createQueries } from "./infrastructure/queries.js";
import { createDataRoutes } from "./http/data-routes.js";
import {
  ensureDefaultWorkspace,
  normalizeLegacyObjectDetails,
  recoverStreamingMessages,
} from "./infrastructure/bootstrap.js";

const config = loadConfig();
const { db, sqlite, dbPath } = openDatabase();
recoverStreamingMessages(db);
const repairedObjects = normalizeLegacyObjectDetails(db);
if (repairedObjects > 0) {
  console.log(`Repaired typed details on ${repairedObjects} legacy object(s).`);
}
await ensureDefaultWorkspace(db);

const runner = createSqliteTransactionRunner(db, sqlite);
const bus = createServerCommandBus(runner);
const queries = createQueries(db);
const attachments = createAttachmentStore(db);

const provider = createOpenAICompatibleProvider({
  apiKey: config.openaiApiKey,
  baseUrl: config.openaiBaseUrl,
  model: config.openaiModel,
  timeoutMs: config.aiRequestTimeoutMs,
});
const orchestrator = createAIOrchestrator(provider);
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
    allowHeaders: ["Content-Type", "Accept"],
    exposeHeaders: [
      "X-RateLimit-Limit",
      "X-RateLimit-Remaining",
      "X-RateLimit-Reset",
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

const commandLimiter = createRateLimiter({ windowMs: 60_000, max: 180 });
const aiLimiter = createRateLimiter({ windowMs: 60_000, max: 20 });
const attachmentLimiter = createRateLimiter({ windowMs: 60_000, max: 40 });

app.use("/api/v1/data/commands", commandLimiter);
app.use("/api/v1/data/undo", commandLimiter);
app.use("/api/v1/data/redo", commandLimiter);
app.use("/api/v1/ai/*", aiLimiter);
app.use("/api/v1/data/attachments/*", attachmentLimiter);
app.use("/api/v1/data/attachments", attachmentLimiter);

app.route("/api/v1/data", createDataRoutes({ bus, queries, db }));
app.route("/api/v1/data/attachments", createAttachmentRoutes(attachments));
app.route("/api/v1/ai", createAiRoutes(orchestrator, { analyzeDecision }));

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
