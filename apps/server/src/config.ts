import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { AITaskMode } from "@thinking/core";

const envPath = fileURLToPath(new URL("../.env", import.meta.url));
if (existsSync(envPath)) {
  process.loadEnvFile(envPath);
}

export type AITimeoutByMode = Record<AITaskMode, number>;

export interface ServerRateLimitConfig {
  /** Shared fixed-window length for HTTP rate limiters. */
  windowMs: number;
  /** Public /commands, /undo and /redo requests per client key. 0 disables. */
  commandMax: number;
  aiReadMax: number;
  aiWriteMax: number;
  agentReadMax: number;
  agentWriteMax: number;
  attachmentMax: number;
  /** Separate quota for authenticated trusted Agent command calls. 0 disables. */
  trustedAgentCommandMax: number;
}

export interface ServerConfig {
  host: string;
  port: number;
  openaiApiKey: string;
  openaiBaseUrl: string;
  openaiModel: string;
  githubToken: string;
  agentSessionDir: string;
  aiContextWindowTokens: number;
  aiRequestTimeoutMs: number;
  aiTimeoutByMode: AITimeoutByMode;
  rateLimits: ServerRateLimitConfig;
  trustedAgentToken: string;
  trustedAgentProvider: string;
  trustedAgentModel: string;
}

const DEFAULT_AI_TIMEOUTS: AITimeoutByMode = {
  answer: 300_000,
  propose: 240_000,
  review: 120_000,
  extract: 90_000,
};

function firstNonEmpty(...values: Array<string | undefined>): string {
  for (const value of values) {
    const trimmed = value?.trim();
    if (trimmed) return trimmed;
  }
  return "";
}

function parseTimeout(
  value: string | undefined,
  fallback: number,
): number | undefined {
  if (value === undefined || value.trim() === "") return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 1000 ? parsed : fallback;
}

function parsePositiveInt(
  value: string | undefined,
  fallback: number,
  min: number,
): number {
  if (value === undefined || value.trim() === "") return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= min
    ? Math.floor(parsed)
    : fallback;
}

function parseNonNegativeInt(
  value: string | undefined,
  fallback: number,
): number {
  if (value === undefined || value.trim() === "") return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0
    ? Math.floor(parsed)
    : fallback;
}

export function loadConfig(): ServerConfig {
  const fallbackTimeout = parseTimeout(
    process.env.AI_REQUEST_TIMEOUT_MS,
    DEFAULT_AI_TIMEOUTS.answer,
  );
  const aiTimeoutByMode: AITimeoutByMode = {
    answer:
      parseTimeout(
        process.env.AI_ANSWER_TIMEOUT_MS,
        fallbackTimeout ?? DEFAULT_AI_TIMEOUTS.answer,
      ) ??
      fallbackTimeout ??
      DEFAULT_AI_TIMEOUTS.answer,
    propose:
      parseTimeout(
        process.env.AI_PROPOSE_TIMEOUT_MS,
        fallbackTimeout ?? DEFAULT_AI_TIMEOUTS.propose,
      ) ??
      fallbackTimeout ??
      DEFAULT_AI_TIMEOUTS.propose,
    review:
      parseTimeout(
        process.env.AI_REVIEW_TIMEOUT_MS,
        fallbackTimeout ?? DEFAULT_AI_TIMEOUTS.review,
      ) ??
      fallbackTimeout ??
      DEFAULT_AI_TIMEOUTS.review,
    extract:
      parseTimeout(
        process.env.AI_EXTRACT_TIMEOUT_MS,
        fallbackTimeout ?? DEFAULT_AI_TIMEOUTS.extract,
      ) ??
      fallbackTimeout ??
      DEFAULT_AI_TIMEOUTS.extract,
  };
  return {
    host: process.env.HOST ?? "127.0.0.1",
    port: Number(process.env.PORT ?? "8787"),
    openaiApiKey: firstNonEmpty(
      process.env.OPENAI_API_KEY,
      process.env.OPENCODE_API_KEY,
    ),
    openaiBaseUrl: (
      process.env.OPENAI_BASE_URL ?? "https://api.openai.com/v1"
    ).replace(/\/$/, ""),
    openaiModel: process.env.OPENAI_MODEL ?? "gpt-4o-mini",
    githubToken: firstNonEmpty(
      process.env.GITHUB_TOKEN,
      process.env.GH_TOKEN,
    ),
    agentSessionDir: path.resolve(
      process.env.WEAVE_PI_SESSION_DIR ??
        path.join(process.cwd(), "data", "pi-sessions"),
    ),
    aiContextWindowTokens: parsePositiveInt(
      process.env.AI_CONTEXT_WINDOW_TOKENS,
      128_000,
      16_000,
    ),
    aiRequestTimeoutMs: aiTimeoutByMode.answer,
    aiTimeoutByMode,
    rateLimits: {
      windowMs: parsePositiveInt(
        process.env.WEAVE_RATE_LIMIT_WINDOW_MS,
        60_000,
        1_000,
      ),
      commandMax: parseNonNegativeInt(
        process.env.WEAVE_COMMAND_RATE_LIMIT_MAX,
        600,
      ),
      aiReadMax: parseNonNegativeInt(
        process.env.WEAVE_AI_READ_RATE_LIMIT_MAX,
        120,
      ),
      aiWriteMax: parseNonNegativeInt(
        process.env.WEAVE_AI_WRITE_RATE_LIMIT_MAX,
        20,
      ),
      agentReadMax: parseNonNegativeInt(
        process.env.WEAVE_AGENT_READ_RATE_LIMIT_MAX,
        300,
      ),
      agentWriteMax: parseNonNegativeInt(
        process.env.WEAVE_AGENT_WRITE_RATE_LIMIT_MAX,
        20,
      ),
      attachmentMax: parseNonNegativeInt(
        process.env.WEAVE_ATTACHMENT_RATE_LIMIT_MAX,
        40,
      ),
      trustedAgentCommandMax: parseNonNegativeInt(
        process.env.WEAVE_TRUSTED_AGENT_COMMAND_RATE_LIMIT_MAX,
        1200,
      ),
    },
    trustedAgentToken: firstNonEmpty(process.env.WEAVE_TRUSTED_AGENT_TOKEN),
    trustedAgentProvider:
      process.env.WEAVE_TRUSTED_AGENT_PROVIDER?.trim() || "trusted-local-agent",
    trustedAgentModel: process.env.WEAVE_TRUSTED_AGENT_MODEL?.trim() ?? "",
  };
}
