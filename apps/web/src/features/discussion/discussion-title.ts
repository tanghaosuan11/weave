import { deriveShortTitle } from "../../lib/short-title";

const MAX_TITLE_LENGTH = 48;

/**
 * Derive a stable first title from the user's opening message. This is a
 * heuristic, not an LLM call: the user can rename it at any time.
 */
export function autoDiscussionTitle(
  text: string,
  fallback: string,
  maxLength = MAX_TITLE_LENGTH,
): string {
  return deriveShortTitle(text, fallback, maxLength);
}
