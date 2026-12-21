import type { MessageKey } from "../../i18n";

const AI_ERROR_KEYS: Record<string, MessageKey> = {
  NETWORK_ERROR: "aiError.network",
  HTTP_ERROR: "aiError.http",
  NO_BODY: "aiError.empty",
  INVALID_MODEL_OUTPUT: "aiError.invalidOutput",
  PROVIDER_ERROR: "aiError.provider",
  CANCELLED: "aiError.cancelled",
  TIMEOUT: "aiError.timeout",
  INCOMPLETE: "aiError.incomplete",
  CONTENT_FILTERED: "aiError.contentFiltered",
};

export function aiErrorKey(code: string): MessageKey {
  return AI_ERROR_KEYS[code] ?? "aiError.generic";
}
