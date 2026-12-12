import { thinkingReviewSchema, type ThinkingReview } from "@thinking/core";

export interface ReviewHistoryEntry {
  id: string;
  boardId: string;
  createdAt: number;
  review: ThinkingReview;
}

const STORAGE_KEY = "weave.thinkingReview.history.v1";
const MAX_ENTRIES = 50;

export function listReviewHistory(boardId: string): ReviewHistoryEntry[] {
  return readAll()
    .filter((entry) => entry.boardId === boardId)
    .sort((a, b) => b.createdAt - a.createdAt);
}

export function saveReviewHistory(
  boardId: string,
  review: ThinkingReview,
): ReviewHistoryEntry {
  const entry: ReviewHistoryEntry = {
    id: crypto.randomUUID(),
    boardId,
    createdAt: Date.now(),
    review,
  };
  const next = [entry, ...readAll()].slice(0, MAX_ENTRIES);
  writeAll(next);
  return entry;
}

export function deleteReviewHistory(id: string): void {
  writeAll(readAll().filter((entry) => entry.id !== id));
}

export function clearReviewHistory(boardId?: string): void {
  if (boardId === undefined) {
    writeAll([]);
    return;
  }
  writeAll(readAll().filter((entry) => entry.boardId !== boardId));
}

function readAll(): ReviewHistoryEntry[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const entries: ReviewHistoryEntry[] = [];
    for (const value of parsed) {
      if (!value || typeof value !== "object") continue;
      const candidate = value as Partial<ReviewHistoryEntry>;
      if (
        typeof candidate.id !== "string" ||
        typeof candidate.boardId !== "string" ||
        typeof candidate.createdAt !== "number"
      ) {
        continue;
      }
      const review = thinkingReviewSchema.safeParse(candidate.review);
      if (!review.success) continue;
      entries.push({
        id: candidate.id,
        boardId: candidate.boardId,
        createdAt: candidate.createdAt,
        review: review.data,
      });
    }
    return entries;
  } catch {
    return [];
  }
}

function writeAll(entries: ReviewHistoryEntry[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // History is best-effort; localStorage may be unavailable or full.
  }
}
