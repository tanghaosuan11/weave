import { spawn, type ChildProcess } from "node:child_process";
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
  /**
   * True when the scan hit a bound or skipped a large file that could contain
   * a match. A false/empty result from a truncated search is not exhaustive.
   */
  truncated: boolean;
  skippedLargeFiles: number;
  skippedBinaryFiles: number;
  skippedSymlinks: number;
  skippedExcludedDirectories: number;
  skippedSensitiveFiles: number;
  fetchedAt: number;
}

export interface LocalCodeOperationOptions {
  signal?: AbortSignal;
}

export interface LocalCodeReadOnlyResourceAdapter {
  list(
    input: LocalCodeListInput,
    options?: LocalCodeOperationOptions,
  ): Promise<LocalCodeListResult>;
  readFile(
    input: LocalCodeReadFileInput,
    options?: LocalCodeOperationOptions,
  ): Promise<LocalCodeReadFileResult>;
  search(
    input: LocalCodeSearchInput,
    options?: LocalCodeOperationOptions,
  ): Promise<LocalCodeSearchResult>;
  dispose(): void;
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
  idleTimeoutMs?: number;
  maxOutputBytes?: number;
  now?: () => number;
}

interface WorkerResponse {
  id?: unknown;
  ok?: boolean;
  data?: unknown;
  code?: unknown;
  message?: unknown;
}

interface QueuedJob {
  id: number;
  job: Record<string, unknown>;
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  settled: boolean;
  signal?: AbortSignal;
  abortListener?: () => void;
}

function parseWorkerPayload(raw: unknown): unknown {
  if (!raw || typeof raw !== "object") {
    throw new LocalCodeResourceError(
      "WORKER_FAILED",
      "Local code worker returned invalid output",
    );
  }
  const parsed = raw as WorkerResponse;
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
 * Local read-only code adapter backed by a reusable controlled worker process.
 * The worker receives NDJSON jobs over stdin, runs with an empty environment
 * and serialized execution, and exposes only list/read/search under approved
 * canonical roots. Timeouts, crashes, and oversized output kill the worker;
 * the next queued request starts a fresh process.
 */
export function createLocalCodeReadOnlyResourceAdapter(
  options: LocalCodeReadOnlyResourceAdapterOptions = {},
): LocalCodeReadOnlyResourceAdapter {
  const timeoutMs = options.timeoutMs ?? 5_000;
  const idleTimeoutMs = options.idleTimeoutMs ?? 30_000;
  const maxOutputBytes = options.maxOutputBytes ?? 512 * 1024;
  const now = options.now ?? Date.now;

  let worker: ChildProcess | null = null;
  let stdoutBuffer = "";
  let active: QueuedJob | null = null;
  let activeTimer: ReturnType<typeof setTimeout> | undefined;
  let idleTimer: ReturnType<typeof setTimeout> | undefined;
  let nextId = 1;
  let disposed = false;
  const queue: QueuedJob[] = [];

  function clearActiveTimer() {
    if (activeTimer) {
      clearTimeout(activeTimer);
      activeTimer = undefined;
    }
  }

  function clearIdleTimer() {
    if (idleTimer) {
      clearTimeout(idleTimer);
      idleTimer = undefined;
    }
  }

  function stopWorker() {
    clearIdleTimer();
    const child = worker;
    worker = null;
    stdoutBuffer = "";
    if (child && child.exitCode === null && !child.killed) {
      child.kill("SIGKILL");
    }
  }

  function finishJob(job: QueuedJob, error?: Error, value?: unknown) {
    if (job.settled) return;
    job.settled = true;
    if (job.signal && job.abortListener) {
      job.signal.removeEventListener("abort", job.abortListener);
    }
    if (error) job.reject(error);
    else job.resolve(value);
  }

  function failActive(error: Error) {
    if (!active) return;
    const current = active;
    active = null;
    clearActiveTimer();
    finishJob(current, error);
  }

  function scheduleIdleShutdown() {
    clearIdleTimer();
    if (disposed || active || !worker || idleTimeoutMs <= 0) return;
    idleTimer = setTimeout(() => {
      idleTimer = undefined;
      if (!active && worker) stopWorker();
    }, idleTimeoutMs);
    idleTimer.unref?.();
  }

  function handleWorkerLine(child: ChildProcess, line: string) {
    if (worker !== child || !active || !line.trim()) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      failActive(
        new LocalCodeResourceError(
          "WORKER_FAILED",
          "Local code worker returned invalid output",
        ),
      );
      stopWorker();
      pump();
      return;
    }
    const payload = parsed as WorkerResponse | null;
    if (
      payload &&
      typeof payload === "object" &&
      payload.id !== undefined &&
      payload.id !== active.id
    ) {
      return;
    }
    const current = active;
    active = null;
    clearActiveTimer();
    try {
      finishJob(current, undefined, parseWorkerPayload(payload));
    } catch (error) {
      finishJob(
        current,
        error instanceof Error
          ? error
          : new LocalCodeResourceError(
              "WORKER_FAILED",
              "Local code worker failed",
            ),
      );
    }
    pump();
  }

  function ensureWorker(): ChildProcess {
    if (worker) return worker;
    clearIdleTimer();
    const child = spawn(
      process.execPath,
      ["--input-type=module", "-e", LOCAL_CODE_WORKER_SOURCE],
      {
        stdio: ["pipe", "pipe", "ignore"],
        env: {},
      },
    );
    worker = child;
    stdoutBuffer = "";
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      if (worker !== child || !chunk) return;
      stdoutBuffer += chunk;
      let newlineIndex: number;
      while ((newlineIndex = stdoutBuffer.indexOf("\n")) !== -1) {
        const line = stdoutBuffer.slice(0, newlineIndex);
        stdoutBuffer = stdoutBuffer.slice(newlineIndex + 1);
        if (Buffer.byteLength(line, "utf8") > maxOutputBytes) {
          failActive(
            new LocalCodeResourceError(
              "WORKER_OUTPUT_TOO_LARGE",
              "Local code worker output exceeded the limit",
            ),
          );
          stopWorker();
          pump();
          return;
        }
        handleWorkerLine(child, line);
        if (worker !== child) return;
      }
      if (Buffer.byteLength(stdoutBuffer, "utf8") > maxOutputBytes) {
        failActive(
          new LocalCodeResourceError(
            "WORKER_OUTPUT_TOO_LARGE",
            "Local code worker output exceeded the limit",
          ),
        );
        stopWorker();
        pump();
      }
    });
    child.on("error", () => {
      if (worker !== child) return;
      worker = null;
      stdoutBuffer = "";
      failActive(
        new LocalCodeResourceError(
          "WORKER_FAILED",
          "Local code worker could not start",
        ),
      );
      pump();
    });
    child.on("close", () => {
      if (worker !== child) return;
      worker = null;
      stdoutBuffer = "";
      failActive(
        new LocalCodeResourceError(
          "WORKER_FAILED",
          "Local code worker exited unexpectedly",
        ),
      );
      pump();
    });
    child.stdin.on("error", () => {
      // The close/error handlers report the terminal worker outcome.
    });
    return child;
  }

  function startActive(job: QueuedJob) {
    if (job.settled) {
      pump();
      return;
    }
    const child = ensureWorker();
    if (!child.stdin) {
      stopWorker();
      finishJob(
        job,
        new LocalCodeResourceError(
          "WORKER_FAILED",
          "Local code worker could not accept request",
        ),
      );
      pump();
      return;
    }
    const stdin = child.stdin;
    active = job;
    activeTimer = setTimeout(() => {
      activeTimer = undefined;
      const timedOut = active;
      active = null;
      stopWorker();
      if (timedOut) {
        finishJob(
          timedOut,
          new LocalCodeResourceError(
            "WORKER_TIMEOUT",
            "Local code worker timed out",
          ),
        );
      }
      pump();
    }, timeoutMs);
    activeTimer.unref?.();
    try {
      stdin.write(`${JSON.stringify({ ...job.job, id: job.id })}\n`);
    } catch {
      active = null;
      stopWorker();
      finishJob(
        job,
        new LocalCodeResourceError(
          "WORKER_FAILED",
          "Local code worker could not accept request",
        ),
      );
      pump();
    }
  }

  function pump() {
    if (active) return;
    if (queue.length === 0) {
      scheduleIdleShutdown();
      return;
    }
    const next = queue.shift();
    if (!next) return;
    if (disposed) {
      finishJob(
        next,
        new LocalCodeResourceError(
          "WORKER_DISPOSED",
          "Local code adapter is disposed",
        ),
      );
      return;
    }
    startActive(next);
  }

  function runWorker(
    job: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<unknown> {
    return new Promise((resolve, reject) => {
      if (disposed) {
        reject(
          new LocalCodeResourceError(
            "WORKER_DISPOSED",
            "Local code adapter is disposed",
          ),
        );
        return;
      }
      if (signal?.aborted) {
        reject(
          new LocalCodeResourceError(
            "WORKER_ABORTED",
            "Local code operation was cancelled",
          ),
        );
        return;
      }
      const queued: QueuedJob = {
        id: nextId++,
        job,
        resolve,
        reject,
        settled: false,
        ...(signal ? { signal } : {}),
      };
      if (signal) {
        const onAbort = () => {
          if (queued.settled) return;
          const abortedError = new LocalCodeResourceError(
            "WORKER_ABORTED",
            "Local code operation was cancelled",
          );
          if (active === queued) {
            active = null;
            clearActiveTimer();
            stopWorker();
            finishJob(queued, abortedError);
            pump();
            return;
          }
          const index = queue.indexOf(queued);
          if (index >= 0) queue.splice(index, 1);
          finishJob(queued, abortedError);
        };
        queued.abortListener = onAbort;
        signal.addEventListener("abort", onAbort, { once: true });
      }
      queue.push(queued);
      pump();
    });
  }

  return {
    async list(input, options) {
      const data = (await runWorker(
        {
          op: "list",
          root: input.root,
          ...(input.pathPrefixes ? { pathPrefixes: input.pathPrefixes } : {}),
          ...(input.offset !== undefined ? { offset: input.offset } : {}),
          ...(input.maxEntries !== undefined
            ? { limit: input.maxEntries }
            : {}),
        },
        options?.signal,
      )) as Omit<LocalCodeListResult, "fetchedAt">;
      return { ...data, fetchedAt: now() };
    },

    async readFile(input, options) {
      const hasLineRange =
        input.startLine !== undefined || input.endLine !== undefined;
      const maxBytes =
        input.maxBytes ?? (hasLineRange ? 4 * 1024 * 1024 : undefined);
      const data = (await runWorker(
        {
          op: "read",
          root: input.root,
          path: input.path,
          ...(input.startLine !== undefined
            ? { startLine: input.startLine }
            : {}),
          ...(input.endLine !== undefined ? { endLine: input.endLine } : {}),
          ...(maxBytes !== undefined ? { maxBytes } : {}),
          ...(input.maxChars !== undefined
            ? { maxChars: input.maxChars }
            : {}),
        },
        options?.signal,
      )) as Omit<LocalCodeReadFileResult, "fetchedAt">;
      return { ...data, fetchedAt: now() };
    },

    async search(input, options) {
      const data = (await runWorker(
        {
          op: "search",
          root: input.root,
          query: input.query,
          ...(input.caseSensitive === true ? { caseSensitive: true } : {}),
          ...(input.pathPrefixes ? { pathPrefixes: input.pathPrefixes } : {}),
          ...(input.limit !== undefined ? { limit: input.limit } : {}),
        },
        options?.signal,
      )) as Omit<LocalCodeSearchResult, "fetchedAt">;
      return { ...data, fetchedAt: now() };
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      clearIdleTimer();
      const error = new LocalCodeResourceError(
        "WORKER_DISPOSED",
        "Local code adapter is disposed",
      );
      if (active) {
        const current = active;
        active = null;
        clearActiveTimer();
        finishJob(current, error);
      }
      while (queue.length > 0) {
        const next = queue.shift();
        if (next) finishJob(next, error);
      }
      stopWorker();
    },
  };
}
