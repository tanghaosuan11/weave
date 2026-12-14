import { describe, expect, it } from "vitest";
import { discussionOutcomeSchema } from "./discussion-outcome.js";

const valid = {
  id: "11111111-1111-4111-8111-111111111111",
  workspaceId: "22222222-2222-4222-8222-222222222222",
  discussionId: "33333333-3333-4333-8333-333333333333",
  createdAt: 1,
  updatedAt: 2,
  revision: "rev-1",
  kind: "finding" as const,
  text: "Short-term speed is not long-term productivity.",
  status: "kept" as const,
  origin: { type: "ai" as const },
  keptBy: { type: "user" as const },
  sourceMessageIds: ["44444444-4444-4444-8444-444444444444"],
  capturedFrom: {
    kind: "summary_claim" as const,
    summaryUpdatedAt: 3,
    coveredThroughMessageId: "44444444-4444-4444-8444-444444444444",
    category: "userAsserted" as const,
  },
  captureKey: "key-1",
  keptAt: 4,
};

describe("discussionOutcomeSchema", () => {
  it("accepts a valid outcome", () => {
    const parsed = discussionOutcomeSchema.safeParse(valid);
    expect(parsed.success).toBe(true);
  });

  it("rejects an outcome without source messages", () => {
    const parsed = discussionOutcomeSchema.safeParse({
      ...valid,
      sourceMessageIds: [],
    });
    expect(parsed.success).toBe(false);
  });

  it("rejects unknown fields", () => {
    const parsed = discussionOutcomeSchema.safeParse({
      ...valid,
      relatedObjectIds: ["44444444-4444-4444-8444-444444444444"],
    });
    expect(parsed.success).toBe(false);
  });

  it("rejects an unknown capture category", () => {
    const parsed = discussionOutcomeSchema.safeParse({
      ...valid,
      capturedFrom: { ...valid.capturedFrom, category: "summary" },
    });
    expect(parsed.success).toBe(false);
  });

  it("accepts decision analysis provenance", () => {
    const parsed = discussionOutcomeSchema.safeParse({
      ...valid,
      kind: "decision",
      capturedFrom: {
        kind: "decision_analysis",
        decisionId: "55555555-5555-4555-8555-555555555555",
        analysisRunId: "66666666-6666-4666-8666-666666666666",
        ruleId: "R1",
      },
    });
    expect(parsed.success).toBe(true);
  });
});
