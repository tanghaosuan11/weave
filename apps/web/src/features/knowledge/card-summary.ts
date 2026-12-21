/**
 * Compact labels and option summaries derived from existing card text/details.
 * These are presentation helpers only; they never mutate persisted content.
 */
export function shortLabel(title: string, maxChars = 18): string {
  const trimmed = title.trim();
  if (!trimmed) return "";
  const separators = ["｜", "|", "：", ":"];
  let label = trimmed;
  for (const separator of separators) {
    const index = trimmed.indexOf(separator);
    if (index > 0 && index <= Math.max(maxChars * 2, 24)) {
      label = trimmed.slice(0, index).trim();
      break;
    }
  }
  if (label.length > maxChars) {
    label = `${label.slice(0, Math.max(1, maxChars - 1))}…`;
  }
  return label;
}

export function plainTextPreview(markdown: string, maxChars = 140): string {
  const normalized = markdown
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^[>*\-+\d.)\s]+/gm, "")
    .replace(/[*_~]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (normalized.length <= maxChars) return normalized;
  return `${normalized.slice(0, maxChars - 1)}…`;
}

export function extractProbabilityHint(text: string): string | null {
  const normalized = text.replace(/\s+/g, " ");
  const match = normalized.match(
    /(?:条件概率|概率)[^\n]{0,80}?(\d+(?:\.\d+)?\s*(?:[–—\-~～至]\s*\d+(?:\.\d+)?)?\s*%)/,
  );
  if (!match) return null;
  return match[1]!.replace(/\s*([–—\-~～至])\s*/g, "$1").trim();
}

export function extractIndicatorHint(text: string): string | null {
  const match = text.match(/领先指标[：:]\s*([^\n]+)/);
  if (!match) return null;
  const value = match[1]!.replace(/[。；;]\s*$/, "").trim();
  return value.length > 0 ? value : null;
}

export function extractStopLineHint(text: string): string | null {
  const match = text.match(/(?:证伪\/停止线|证伪|停止线)[：:]\s*([^\n]+)/);
  if (!match) return null;
  const value = match[1]!.replace(/[。；;]\s*$/, "").trim();
  return value.length > 0 ? value : null;
}
