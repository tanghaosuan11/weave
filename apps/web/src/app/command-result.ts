import type { CommandError, CommandResult, JsonValue } from "@thinking/core";
import { tNow } from "../i18n";
import type { MessageKey } from "../i18n";

/** Read a string field from CommandResult.result without coupling to handler shapes. */
export function readResultString(
  result: CommandResult,
  key: string,
): string | null {
  const payload = result.result;
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return null;
  }
  const value = (payload as Record<string, JsonValue>)[key];
  return typeof value === "string" ? value : null;
}

const ERROR_KEYS: Partial<Record<CommandError["code"], MessageKey>> = {
  NOT_FOUND: "error.NOT_FOUND",
  VALIDATION_FAILED: "error.VALIDATION_FAILED",
  REVISION_CONFLICT: "error.REVISION_CONFLICT",
  HISTORY_STATE_CHANGED: "error.HISTORY_STATE_CHANGED",
  DUPLICATE_PLACEMENT: "error.DUPLICATE_PLACEMENT",
  DUPLICATE_RELATION: "error.DUPLICATE_RELATION",
  INVALID_REFERENCE: "error.INVALID_REFERENCE",
  PROPOSAL_DEPENDENCY_MISSING: "error.PROPOSAL_DEPENDENCY_MISSING",
  PROPOSAL_STALE: "error.PROPOSAL_STALE",
  PERMISSION_DENIED: "error.PERMISSION_DENIED",
  INTERNAL_ERROR: "error.INTERNAL_ERROR",
};

export function describeCommandError(error: CommandError): string {
  const key = ERROR_KEYS[error.code];
  if (key) return tNow(key);
  return tNow("error.generic", { code: error.code, message: error.message });
}
