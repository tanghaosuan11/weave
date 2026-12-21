import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { AITaskMode } from "@thinking/core";

const envPath = fileURLToPath(new URL("../.env", import.meta.url));
if (existsSync(envPath)) {
  process.loadEnvFile(envPath);
}

export type AITimeoutByMode = Record<AITaskMode, number>;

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
  };
}
