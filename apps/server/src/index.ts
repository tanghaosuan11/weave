import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { loadConfig } from "./config.js";
import { createOpenAICompatibleProvider } from "./ai/provider/openai-compatible.js";
import { createAIOrchestrator } from "./ai/orchestration.js";
import { createAiRoutes } from "./http/ai-route.js";
import { openDatabase } from "./infrastructure/db/client.js";
import { createSqliteTransactionRunner } from "./infrastructure/db/transaction-runner.js";
import { createServerCommandBus } from "./app/command-bus.js";
import { createQueries } from "./infrastructure/queries.js";
import { createDataRoutes } from "./http/data-routes.js";
import {
  ensureDefaultWorkspace,
  recoverStreamingMessages,
} from "./infrastructure/bootstrap.js";

const config = loadConfig();
const { db, sqlite, dbPath } = openDatabase();
recoverStreamingMessages(db);
await ensureDefaultWorkspace(db);

const runner = createSqliteTransactionRunner(db, sqlite);
const bus = createServerCommandBus(runner);
const queries = createQueries(db);

const provider = createOpenAICompatibleProvider({
  apiKey: config.openaiApiKey,
  baseUrl: config.openaiBaseUrl,
  model: config.openaiModel,
});
const orchestrator = createAIOrchestrator(provider);

const app = new Hono();
app.use(
  "*",
  cors({
    origin: ["http://127.0.0.1:5173", "http://localhost:5173"],
    allowMethods: ["GET", "POST", "PUT", "OPTIONS"],
    allowHeaders: ["Content-Type", "Accept"],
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

app.route("/api/v1/data", createDataRoutes({ bus, queries, db }));
app.route("/api/v1/ai", createAiRoutes(orchestrator));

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
      console.warn("OPENAI_API_KEY is empty — AI turn will fail until set.");
    }
  },
);
