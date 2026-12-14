import { describe, expect, it } from "vitest";
import { normalizeDiscussionSummary } from "./types.js";

describe("normalizeDiscussionSummary", () => {
  it("converts legacy string claims to unsourced claims", () => {
    const summary = normalizeDiscussionSummary({
      overview: "Legacy summary",
      userAsserted: ["User position"],
      aiSuggested: [],
      unresolved: ["Open question"],
      coveredThroughMessageId: "m1",
      updatedAt: 1,
    });
    expect(summary?.userAsserted).toEqual([
      { text: "User position", sourceMessageIds: [] },
    ]);
    expect(summary?.unresolved).toEqual([
      { text: "Open question", sourceMessageIds: [] },
    ]);
  });

  it("preserves per-claim sources", () => {
    const summary = normalizeDiscussionSummary({
      overview: "Sourced summary",
      userAsserted: [
        { text: "User position", sourceMessageIds: ["m1", "m2"] },
      ],
      aiSuggested: [{ text: "AI suggestion", sourceMessageIds: ["m2"] }],
      unresolved: [],
      coveredThroughMessageId: "m2",
      summaryVersion: 2,
      updatedAt: 2,
    });
    expect(summary?.userAsserted[0]?.sourceMessageIds).toEqual(["m1", "m2"]);
    expect(summary?.summaryVersion).toBe(2);
  });
});
