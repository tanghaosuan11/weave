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

  async function executeWithAudit<T>(
    operation: AgentSessionOperationKind,
    sessionRef: string,
    action: (sessionId: string) => T | Promise<T>,
    summarize: (result: T) => AgentSessionOperationResult,
  ): Promise<T> {
    try {
      const sessionId = parseSessionId(sessionRef);
      const result = await action(sessionId);
      await options.operations.recordOperation({
        id: newId(),
        sessionRef,
        operation,
        status: "succeeded",
        createdAt: now(),
        result: summarize(result),
      });
      return result;
    } catch (error) {
      const code =
        error instanceof AgentSessionServiceError
          ? error.code
          : "OPERATION_FAILED";
      const message =
        error instanceof Error ? error.message : "Session operation failed";
      try {
        await options.operations.recordOperation({
          id: newId(),
          sessionRef,
          operation,
          status: "failed",
          createdAt: now(),
          errorCode: code,
          errorMessage: message,
        });
      } catch {
        // Preserve the original session operation failure.
      }
      throw error instanceof AgentSessionServiceError
        ? error
        : new AgentSessionServiceError("OPERATION_FAILED", message);
    }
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
