import type { OutcomeId } from "../../domain/common/types.js";
import type { DiscussionOutcome } from "../../domain/discussion/outcome.js";

export const MAX_OUTCOMES = 12;
export const MAX_OUTCOME_CHARS = 800;
export const MAX_OUTCOME_BUDGET = 4000;

export interface OutcomeContextItem {
  outcome: DiscussionOutcome;
  text: string;
  truncated: boolean;
}

export interface OutcomeContextSelection {
  included: OutcomeContextItem[];
  truncatedOutcomeIds: OutcomeId[];
  usedChars: number;
}

interface OutcomeContextBudget {
  maxOutcomes?: number;
  maxOutcomeChars?: number;
  maxOutcomeBudget?: number;
}

function truncateAt(
  text: string,
  maxChars: number,
): { text: string; truncated: boolean } {
  const trimmed = text.trim();
  if (trimmed.length <= maxChars) {
    return { text: trimmed, truncated: false };
  }
  const marker = "…[truncated]";
  if (maxChars <= marker.length) {
    return { text: trimmed.slice(0, Math.max(0, maxChars)), truncated: true };
  }
  return {
    text: `${trimmed.slice(0, maxChars - marker.length)}${marker}`,
    truncated: true,
  };
}

/**
 * Select the user-kept outcomes actually sent to the model.
 *
 * Newest outcomes win the cap and the character budget, but the returned list
 * is chronological so the prompt reads like a working memory history.
 */
export function selectOutcomesForContext(
  outcomes: DiscussionOutcome[],
  budget: OutcomeContextBudget = {},
): OutcomeContextSelection {
  const maxOutcomes = budget.maxOutcomes ?? MAX_OUTCOMES;
  const maxOutcomeChars = budget.maxOutcomeChars ?? MAX_OUTCOME_CHARS;
  const maxOutcomeBudget = budget.maxOutcomeBudget ?? MAX_OUTCOME_BUDGET;
  const kept = outcomes
    .filter((outcome) => outcome.status === "kept")
    .sort((a, b) => a.keptAt - b.keptAt);

  const cap = Math.max(0, maxOutcomes);
  const overflow = kept.slice(0, Math.max(0, kept.length - cap));
  const recent = kept.slice(-cap);
  const truncatedOutcomeIds = new Set<OutcomeId>(
    overflow.map((outcome) => outcome.id),
  );
  const includedNewestFirst: OutcomeContextItem[] = [];
  let remaining = Math.max(0, maxOutcomeBudget);

  for (let index = recent.length - 1; index >= 0; index -= 1) {
    const outcome = recent[index]!;
    if (remaining <= 0) {
      truncatedOutcomeIds.add(outcome.id);
      continue;
    }
    const { text, truncated } = truncateAt(
      outcome.text,
      Math.min(maxOutcomeChars, remaining),
    );
    if (!text) {
      truncatedOutcomeIds.add(outcome.id);
      continue;
    }
    if (truncated) {
      truncatedOutcomeIds.add(outcome.id);
    }
    includedNewestFirst.push({ outcome, text, truncated });
    remaining -= text.length;
  }

  includedNewestFirst.reverse();
  return {
    included: includedNewestFirst,
    truncatedOutcomeIds: [...truncatedOutcomeIds],
    usedChars: Math.max(0, maxOutcomeBudget - remaining),
  };
}
