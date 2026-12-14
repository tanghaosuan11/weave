const DEFAULT_MAX_LENGTH = 48;

/**
 * Derive a stable short title from free text. This is a heuristic, not an
 * LLM call: prefer a readable clause boundary before hard truncation.
 */
export function deriveShortTitle(
  text: string,
  fallback: string,
  maxLength = DEFAULT_MAX_LENGTH,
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

  const truncated = cleaned.slice(0, maxLength);
  const boundary = findBoundary(truncated);
  if (boundary >= Math.floor(maxLength * 0.5)) {
    return `${truncated.slice(0, boundary).trimEnd()}…`;
  }
  return `${truncated.trimEnd()}…`;
}

function findBoundary(text: string): number {
  let boundary = lastPunctuationBoundary(text);
  // Spaces are useful word boundaries in Latin text, but in CJK text they
  // often separate Latin tokens and can cut a phrase in half.
  if (!/[\u3400-\u9fff]/.test(text)) {
    boundary = Math.max(boundary, text.lastIndexOf(" "));
  }
  return boundary;
}

function lastPunctuationBoundary(text: string): number {
  let boundary = -1;
  for (const marker of ["。", "！", "？", "；", ";", "，", ",", "、"]) {
    boundary = Math.max(boundary, text.lastIndexOf(marker));
  }
  return boundary;
}
