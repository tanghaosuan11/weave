import type { AnswerClaimAudit } from "@thinking/core";

export interface CitationSegment {
  text: string;
  claimIndex?: number;
  claim?: AnswerClaimAudit;
}

const MAX_CITATIONS = 24;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function findMatches(
  text: string,
  claim: string,
): Array<{ start: number; end: number }> {
  const trimmed = claim.trim();
  if (!trimmed) return [];
  const tokens = trimmed.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return [];
  const pattern = tokens.map(escapeRegExp).join("\\s+");
  const regex = new RegExp(pattern, "g");
  const matches: Array<{ start: number; end: number }> = [];
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    matches.push({ start: match.index, end: match.index + match[0].length });
    if (match[0].length === 0) regex.lastIndex += 1;
  }
  if (matches.length === 0) {
    const exact = text.indexOf(trimmed);
    if (exact >= 0) {
      matches.push({ start: exact, end: exact + trimmed.length });
    }
  }
  return matches;
}

/**
 * Locate audited claims inside the rendered answer. Whitespace may differ
 * between the stored claim and the answer, so tokens are joined by \s+.
 * Overlapping matches keep the longer claim, and at most MAX_CITATIONS
 * markers are produced.
 */
/**
 * Convert audited claim spans into inline Markdown citation links so the
 * message can be rendered with the normal Markdown/math pipeline.
 */
export function buildCitationMarkdown(
  text: string,
  claims: AnswerClaimAudit[],
): string {
  if (claims.length === 0) return text;
  return buildCitationSegments(text, claims)
    .map((segment) =>
      segment.claim && segment.claimIndex !== undefined
        ? `${segment.text}[${segment.claimIndex + 1}](citation:${segment.claimIndex})`
        : segment.text,
    )
    .join("");
}

export function buildCitationSegments(
  text: string,
  claims: AnswerClaimAudit[],
): CitationSegment[] {
  const candidates: Array<{
    start: number;
    end: number;
    claimIndex: number;
    claim: AnswerClaimAudit;
  }> = [];
  claims.forEach((claim, claimIndex) => {
    for (const match of findMatches(text, claim.text)) {
      candidates.push({ ...match, claimIndex, claim });
    }
  });
  candidates.sort(
    (a, b) =>
      a.start - b.start ||
      b.end - b.start - (a.end - a.start) ||
      a.claimIndex - b.claimIndex,
  );
  const selected: typeof candidates = [];
  let lastEnd = -1;
  for (const candidate of candidates) {
    if (candidate.start < lastEnd) continue;
    selected.push(candidate);
    lastEnd = candidate.end;
    if (selected.length >= MAX_CITATIONS) break;
  }

  const segments: CitationSegment[] = [];
  let cursor = 0;
  for (const match of selected) {
    if (match.start > cursor) {
      segments.push({ text: text.slice(cursor, match.start) });
    }
    segments.push({
      text: text.slice(match.start, match.end),
      claimIndex: match.claimIndex,
      claim: match.claim,
    });
    cursor = match.end;
  }
  if (cursor < text.length) {
    segments.push({ text: text.slice(cursor) });
  }
  return segments;
}
