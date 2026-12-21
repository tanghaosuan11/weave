import { spawn } from "node:child_process";
import { LOCAL_CODE_WORKER_SOURCE } from "./local-code-worker.js";

export interface LocalCodeTreeEntry {
  path: string;
  type: "tree" | "blob";
  size?: number;
}

export interface LocalCodeListInput {
  root: string;
  pathPrefixes?: string[];
  offset?: number;
  maxEntries?: number;
}

export interface LocalCodeListResult {
  entries: LocalCodeTreeEntry[];
  offset: number;
  limit: number;
  totalEntries: number;
  nextOffset?: number;
  truncated: boolean;
  fetchedAt: number;
}

export interface LocalCodeReadFileInput {
  root: string;
  path: string;
  startLine?: number;
  endLine?: number;
  maxBytes?: number;
  maxChars?: number;
}

export interface LocalCodeReadFileResult {
  path: string;
  sizeBytes: number;
  content: string;
  truncated: boolean;
  contentSha256: string;
  startLine: number;
  endLine: number;
  totalLines: number;
  fetchedAt: number;
}

export interface LocalCodeSearchInput {
  root: string;
  query: string;
  caseSensitive?: boolean;
  pathPrefixes?: string[];
  limit?: number;
}

export interface LocalCodeSearchMatch {
  path: string;
  line: number;
  column: number;
  excerpt: string;
}

export interface LocalCodeSearchResult {
  matches: LocalCodeSearchMatch[];
  scannedFiles: number;
  scannedBytes: number;
  truncated: boolean;
  fetchedAt: number;
}

export interface LocalCodeReadOnlyResourceAdapter {
  list(input: LocalCodeListInput): Promise<LocalCodeListResult>;
  readFile(input: LocalCodeReadFileInput): Promise<LocalCodeReadFileResult>;
  search(input: LocalCodeSearchInput): Promise<LocalCodeSearchResult>;
}

export class LocalCodeResourceError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "LocalCodeResourceError";
    this.code = code;
  }
}

export interface LocalCodeReadOnlyResourceAdapterOptions {
  timeoutMs?: number;
  maxOutputBytes?: number;
  now?: () => number;
}

interface WorkerResponse {
  ok?: boolean;
  data?: unknown;
  code?: unknown;
  message?: unknown;
}

function parseWorkerResponse(stdout: string): unknown {
  let parsed: WorkerResponse;
  try {
    parsed = JSON.parse(stdout) as WorkerResponse;
  } catch {
    throw new LocalCodeResourceError(
      "WORKER_FAILED",
      "Local code worker returned invalid output",
    );
  }
  if (parsed.ok === true) return parsed.data;
  const code =
    typeof parsed.code === "string" && /^[A-Z_]+$/.test(parsed.code)
      ? parsed.code
      : "WORKER_FAILED";
  const message =
    typeof parsed.message === "string"
      ? parsed.message
      : "Local code worker failed";
  throw new LocalCodeResourceError(code, message);
}

/**
 * Local read-only code adapter. Every operation spawns the fixed worker script
 * with an empty environment, a timeout, and bounded stdout; the worker only
 * exposes list/read/search under the approved canonical root.
 */
export function createLocalCodeReadOnlyResourceAdapter(
  options: LocalCodeReadOnlyResourceAdapterOptions = {},
): LocalCodeReadOnlyResourceAdapter {
  const timeoutMs = options.timeoutMs ?? 5_000;
  const maxOutputBytes = options.maxOutputBytes ?? 512 * 1024;
  const now = options.now ?? Date.now;

  function runWorker(job: Record<string, unknown>): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const child = spawn(
        process.execPath,
        ["--input-type=module", "-e", LOCAL_CODE_WORKER_SOURCE],
        {
          stdio: ["pipe", "pipe", "ignore"],
          env: {},
        },
      );
      let settled = false;
      let stdout = "";
      let timer: ReturnType<typeof setTimeout> | undefined;
      const finish = (error: Error | null, value?: unknown) => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        if (error) reject(error);
        else resolve(value);
      };
      timer = setTimeout(() => {
        child.kill("SIGKILL");
        finish(
          new LocalCodeResourceError(
            "WORKER_TIMEOUT",
            "Local code worker timed out",
          ),
        );
      }, timeoutMs);
      timer.unref?.();
      child.stdout.setEncoding("utf8");
      child.stdout.on("data", (chunk: string) => {
        if (settled) return;
        stdout += chunk;
        if (Buffer.byteLength(stdout, "utf8") > maxOutputBytes) {
          child.kill("SIGKILL");
          finish(
            new LocalCodeResourceError(
              "WORKER_OUTPUT_TOO_LARGE",
              "Local code worker output exceeded the limit",
            ),
          );
        }
      });
      child.on("error", () => {
        finish(
          new LocalCodeResourceError(
            "WORKER_FAILED",
            "Local code worker could not start",
          ),
        );
      });
      child.on("close", () => {
        if (settled) return;
        try {
          finish(null, parseWorkerResponse(stdout));
        } catch (error) {
          finish(
            error instanceof Error
              ? error
              : new LocalCodeResourceError(
                  "WORKER_FAILED",
                  "Local code worker failed",
                ),
          );
        }
      });
      child.stdin.on("error", () => {
        // The close/error handlers report the terminal worker outcome.
      });
      child.stdin.end(JSON.stringify(job));
    });
  }

  return {
    async list(input) {
      const data = (await runWorker({
        op: "list",
        root: input.root,
        ...(input.pathPrefixes ? { pathPrefixes: input.pathPrefixes } : {}),
        ...(input.offset !== undefined ? { offset: input.offset } : {}),
        ...(input.maxEntries !== undefined
          ? { limit: input.maxEntries }
          : {}),
      })) as Omit<LocalCodeListResult, "fetchedAt">;
      return { ...data, fetchedAt: now() };
    },

    async readFile(input) {
      const hasLineRange =
        input.startLine !== undefined || input.endLine !== undefined;
      const maxBytes =
        input.maxBytes ?? (hasLineRange ? 4 * 1024 * 1024 : undefined);
      const data = (await runWorker({
        op: "read",
        root: input.root,
        path: input.path,
        ...(input.startLine !== undefined
          ? { startLine: input.startLine }
          : {}),
        ...(input.endLine !== undefined ? { endLine: input.endLine } : {}),
        ...(maxBytes !== undefined ? { maxBytes } : {}),
        ...(input.maxChars !== undefined ? { maxChars: input.maxChars } : {}),
      })) as Omit<LocalCodeReadFileResult, "fetchedAt">;
      return { ...data, fetchedAt: now() };
    },

    async search(input) {
      const data = (await runWorker({
        op: "search",
        root: input.root,
        query: input.query,
        ...(input.caseSensitive === true ? { caseSensitive: true } : {}),
        ...(input.pathPrefixes ? { pathPrefixes: input.pathPrefixes } : {}),
        ...(input.limit !== undefined ? { limit: input.limit } : {}),
      })) as Omit<LocalCodeSearchResult, "fetchedAt">;
      return { ...data, fetchedAt: now() };
    },
  };
}
