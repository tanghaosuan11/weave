import type { BoardSnapshot } from "../ports/repositories.js";
import type { KnowledgeObject } from "../../domain/knowledge/types.js";

const MAX_SEARCH_RESULTS = 6;

function tokensFor(text: string): string[] {
  const normalized = text.toLowerCase();
  const tokens = new Set<string>();
  try {
    const segmenter = new Intl.Segmenter("zh", { granularity: "word" });
    for (const part of segmenter.segment(normalized)) {
      if (!part.isWordLike) continue;
      const token = part.segment.trim();
      if (token.length >= 2) tokens.add(token);
    }
  } catch {
    // Older runtimes: fall back to whitespace/punctuation tokens.
  }
  for (const token of normalized.match(/[a-z0-9][a-z0-9._-]*/g) ?? []) {
    if (token.length >= 2) tokens.add(token);
  }
  return [...tokens];
}

function scoreObject(object: KnowledgeObject, tokens: string[]): number {
  const title = object.title.toLowerCase();
  const body = object.body.text.toLowerCase();
  const tags = object.tags.map((tag) => tag.toLowerCase());
  let score = 0;
  for (const token of tokens) {
    if (title.includes(token)) score += 5;
    if (tags.some((tag) => tag.includes(token))) score += 4;
    if (body.includes(token)) score += 1;
  }
  return score;
}

/**
 * Lightweight board retrieval for open discussions. This is deliberately
 * deterministic and local — no embeddings or external retrieval.
 */
export function searchBoardObjects(
  snapshot: BoardSnapshot,
  query: string,
  limit = MAX_SEARCH_RESULTS,
): KnowledgeObject[] {
  const tokens = tokensFor(query);
  if (tokens.length === 0) return [];
  return snapshot.placements
    .map(({ object }) => ({ object, score: scoreObject(object, tokens) }))
    .filter((item) => item.score > 0)
    .sort(
      (a, b) =>
        b.score - a.score || b.object.updatedAt - a.object.updatedAt,
    )
    .slice(0, limit)
    .map((item) => item.object);
}
