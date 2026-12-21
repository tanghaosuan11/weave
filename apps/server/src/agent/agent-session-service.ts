import { createHash, randomUUID } from "node:crypto";
import {
  existsSync,
  readFileSync,
  readdirSync,
  statSync,
  unlinkSync,
} from "node:fs";
import { join } from "node:path";
import type {
  AgentSessionOperationKind,
  AgentSessionOperationResult,
  AgentSessionOperationStore,
} from "./agent-session-contracts.js";

export type AgentSessionServiceErrorCode =
  | "INVALID_REF"
  | "SESSION_NOT_PERSISTED"
  | "SESSION_NOT_FOUND"
  | "SESSION_ALREADY_INVALIDATED"
  | "OPERATION_FAILED";

export class AgentSessionServiceError extends Error {
  readonly code: AgentSessionServiceErrorCode;

  constructor(code: AgentSessionServiceErrorCode, message: string) {
    super(message);
    this.name = "AgentSessionServiceError";
    this.code = code;
  }
}

export interface ExportPiSessionResult {
  sessionRef: string;
  sessionId: string;
  content: string;
  bytes: number;
  sha256: string;
}

export interface DeletePiSessionResult {
  sessionRef: string;
  deleted: true;
  bytes: number;
}

export interface InvalidatePiSessionResult {
  sessionRef: string;
  invalidated: true;
}

export interface PiSessionServiceOptions {
  sessionDir?: string;
  operations: AgentSessionOperationStore;
  now?: () => number;
  newId?: () => string;
}

export interface PiSessionService {
  exportSession(sessionRef: string): Promise<ExportPiSessionResult>;
  deleteSession(sessionRef: string): Promise<DeletePiSessionResult>;
  invalidateSession(sessionRef: string): Promise<InvalidatePiSessionResult>;
  isSessionUsable(sessionRef: string): Promise<boolean>;
}

const SESSION_REF_PATTERN = /^pi:([A-Za-z0-9-]{8,128})$/;

export function createPiSessionService(
  options: PiSessionServiceOptions,
): PiSessionService {
  const now = options.now ?? Date.now;
  const newId = options.newId ?? randomUUID;
  const sessionDir = options.sessionDir;

  function parseSessionId(sessionRef: string): string {
    const match = SESSION_REF_PATTERN.exec(sessionRef);
    if (!match) {
      throw new AgentSessionServiceError(
        "INVALID_REF",
        "Invalid Pi runtime session reference",
      );
    }
    return match[1] as string;
  }

  function findSessionFile(sessionId: string): string {
    if (!sessionDir) {
      throw new AgentSessionServiceError(
        "SESSION_NOT_PERSISTED",
        "Pi sessions are not persisted; no Weave-managed session directory is configured",
      );
    }
    if (!existsSync(sessionDir)) {
      throw new AgentSessionServiceError(
        "SESSION_NOT_FOUND",
        "Pi session was not found",
      );
    }
    const matches = readdirSync(sessionDir, { withFileTypes: true }).filter(
      (entry) =>
        entry.isFile() && entry.name.endsWith(`_${sessionId}.jsonl`),
    );
    if (matches.length === 0) {
      throw new AgentSessionServiceError(
        "SESSION_NOT_FOUND",
        "Pi session was not found",
      );
    }
    if (matches.length > 1) {
      throw new AgentSessionServiceError(
        "OPERATION_FAILED",
        "Multiple Pi session files match this session reference",
      );
    }
    return join(sessionDir, matches[0]!.name);
  }

  function normalizeError(error: unknown): AgentSessionServiceError {
    if (error instanceof AgentSessionServiceError) return error;
    return new AgentSessionServiceError(
      "OPERATION_FAILED",
      error instanceof Error ? error.message : "Session operation failed",
    );
  }

  async function recordFailed(
    operationId: string,
    sessionRef: string,
    operation: AgentSessionOperationKind,
    createdAt: number,
    error: AgentSessionServiceError,
  ): Promise<void> {
    try {
      await options.operations.recordOperation({
        id: operationId,
        sessionRef,
        operation,
        status: "failed",
        createdAt,
        errorCode: error.code,
        errorMessage: error.message,
      });
    } catch {
      // Preserve the original session operation failure.
    }
  }

  async function executeWithAudit<T>(
    operation: AgentSessionOperationKind,
    sessionRef: string,
    action: (sessionId: string) => T | Promise<T>,
    summarize: (result: T) => AgentSessionOperationResult,
  ): Promise<T> {
    const operationId = newId();
    const createdAt = now();

    let sessionId: string;
    try {
      sessionId = parseSessionId(sessionRef);
    } catch (error) {
      const normalized = normalizeError(error);
      await recordFailed(
        operationId,
        sessionRef,
        operation,
        createdAt,
        normalized,
      );
      throw normalized;
    }

    // Persist execution intent before touching the session file. For delete,
    // a crash after this point leaves an explicit executing record rather than
    // silently losing the audit trail.
    try {
      await options.operations.recordOperation({
        id: operationId,
        sessionRef,
        operation,
        status: "executing",
        createdAt,
      });
    } catch (error) {
      throw new AgentSessionServiceError(
        "OPERATION_FAILED",
        `Session operation intent could not be persisted: ${error instanceof Error ? error.message : "unknown error"}`,
      );
    }

    let result: T;
    try {
      result = await action(sessionId);
    } catch (error) {
      const normalized = normalizeError(error);
      await recordFailed(
        operationId,
        sessionRef,
        operation,
        createdAt,
        normalized,
      );
      throw normalized;
    }

    try {
      await options.operations.recordOperation({
        id: operationId,
        sessionRef,
        operation,
        status: "succeeded",
        createdAt,
        result: summarize(result),
      });
    } catch (error) {
      // The filesystem action already succeeded. Keep the persisted intent
      // in "executing" (outcome unknown) instead of falsely recording a
      // failure over a completed destructive operation.
      throw new AgentSessionServiceError(
        "OPERATION_FAILED",
        `Session operation succeeded but audit finalization failed: ${error instanceof Error ? error.message : "unknown error"}`,
      );
    }
    return result;
  }

  return {
    async exportSession(sessionRef) {
      return executeWithAudit(
        "export",
        sessionRef,
        (sessionId) => {
          const file = findSessionFile(sessionId);
          const content = readFileSync(file, "utf8");
          const bytes = Buffer.byteLength(content, "utf8");
          const sha256 = createHash("sha256").update(content).digest("hex");
          return { sessionRef, sessionId, content, bytes, sha256 };
        },
        (result) => ({ bytes: result.bytes, sha256: result.sha256 }),
      );
    },

    async deleteSession(sessionRef) {
      return executeWithAudit(
        "delete",
        sessionRef,
        (sessionId) => {
          const file = findSessionFile(sessionId);
          const bytes = statSync(file).size;
          unlinkSync(file);
          return { sessionRef, deleted: true as const, bytes };
        },
        (result) => ({ deleted: true, bytes: result.bytes }),
      );
    },

    async invalidateSession(sessionRef) {
      return executeWithAudit(
        "invalidate",
        sessionRef,
        async (sessionId) => {
          if (await options.operations.isInvalidated(sessionRef)) {
            throw new AgentSessionServiceError(
              "SESSION_ALREADY_INVALIDATED",
              "Pi session reference is already invalidated",
            );
          }
          findSessionFile(sessionId);
          return { sessionRef, invalidated: true as const };
        },
        () => ({ invalidated: true }),
      );
    },

    async isSessionUsable(sessionRef) {
      try {
        const sessionId = parseSessionId(sessionRef);
        if (!sessionDir) return false;
        if (await options.operations.isInvalidated(sessionRef)) return false;
        findSessionFile(sessionId);
        return true;
      } catch {
        return false;
      }
    },
  };
}
