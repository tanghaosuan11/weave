import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const envPath = fileURLToPath(new URL("../.env", import.meta.url));
if (existsSync(envPath)) {
  process.loadEnvFile(envPath);
}

export interface ServerConfig {
  host: string;
  port: number;
  openaiApiKey: string;
  openaiBaseUrl: string;
  openaiModel: string;
  aiRequestTimeoutMs: number;
}

function firstNonEmpty(...values: Array<string | undefined>): string {
  for (const value of values) {
    const trimmed = value?.trim();
    if (trimmed) return trimmed;
  }
  return "";
}

export function loadConfig(): ServerConfig {
  const timeout = Number(process.env.AI_REQUEST_TIMEOUT_MS ?? "180000");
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
    aiRequestTimeoutMs:
      Number.isFinite(timeout) && timeout >= 1000 ? timeout : 180000,
  };
}
