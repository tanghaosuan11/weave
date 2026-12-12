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
  REVISION_CONFLICT: "error.REVISION_CONFLICT",
  PROPOSAL_STALE: "error.PROPOSAL_STALE",
  DUPLICATE_RELATION: "error.DUPLICATE_RELATION",
};

export function describeCommandError(error: CommandError): string {
  const key = ERROR_KEYS[error.code];
  if (key) return tNow(key);
  return tNow("error.generic", { code: error.code, message: error.message });
}
