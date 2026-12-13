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
  const firstLine =
    text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find(Boolean) ?? "";
  const cleaned = firstLine
    .replace(/^[#>*+\-\s]+/, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return fallback;
  if (cleaned.length <= maxLength) return cleaned;
  return `${cleaned.slice(0, maxLength).trimEnd()}…`;
}
