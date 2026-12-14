import { describe, expect, it } from "vitest";
import type {
  DiscussionOutcome,
  DiscussionOutcomeStatus,
} from "@thinking/core";
import { selectOutcomesForContext } from "./outcome-context";

function outcome(
  id: string,
  keptAt: number,
  text: string,
  status: DiscussionOutcomeStatus = "kept",
): DiscussionOutcome {
  return {
    id,
    workspaceId: "workspace-1",
    discussionId: "discussion-1",
    kind: "finding",
    text,
    status,
    origin: { type: "ai" },
    keptBy: { type: "user" },
    sourceMessageIds: [`source-${id}`],
    capturedFrom: {
      kind: "summary_claim",
      summaryUpdatedAt: keptAt,
      coveredThroughMessageId: `source-${id}`,
      category: "userAsserted",
    },
    captureKey: `key-${id}`,
    keptAt,
    createdAt: keptAt,
    updatedAt: keptAt,
    revision: `rev-${id}`,
  };
}

describe("selectOutcomesForContext", () => {
  it("only includes kept outcomes", () => {
    const selection = selectOutcomesForContext([
      outcome("kept", 1, "Kept"),
      outcome("dismissed", 2, "Dismissed", "dismissed"),
      outcome("promoted", 3, "Promoted", "promoted"),
    ]);

    expect(selection.included.map((item) => item.outcome.id)).toEqual([
      "kept",
    ]);
  });

  it("keeps the newest outcomes when the cap is exceeded", () => {
    const selection = selectOutcomesForContext(
      [
        outcome("old", 1, "Old"),
        outcome("middle", 2, "Middle"),
        outcome("new", 3, "New"),
      ],
      { maxOutcomes: 2 },
    );

    expect(selection.included.map((item) => item.outcome.id)).toEqual([
      "middle",
      "new",
    ]);
    expect(selection.truncatedOutcomeIds).toEqual(["old"]);
  });

  it("returns chronological order while budgeting newest first", () => {
    const selection = selectOutcomesForContext(
      [
        outcome("old", 1, "x".repeat(20)),
        outcome("new", 2, "y".repeat(20)),
      ],
      { maxOutcomeChars: 20, maxOutcomeBudget: 20 },
    );

    expect(selection.included.map((item) => item.outcome.id)).toEqual([
      "new",
    ]);
    expect(selection.truncatedOutcomeIds).toEqual(["old"]);
    expect(selection.usedChars).toBeLessThanOrEqual(20);
  });

  it("marks truncated text and records the outcome id", () => {
    const selection = selectOutcomesForContext(
      [outcome("long", 1, "z".repeat(100))],
      { maxOutcomeChars: 20, maxOutcomeBudget: 100 },
    );

    expect(selection.included).toHaveLength(1);
    expect(selection.included[0]?.truncated).toBe(true);
    expect(selection.included[0]?.text).toContain("…[truncated]");
    expect(selection.truncatedOutcomeIds).toEqual(["long"]);
  });
});
