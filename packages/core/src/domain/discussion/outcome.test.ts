import { describe, expect, it } from "vitest";
import {
  buildDiscussionOutcomeCaptureKey,
  normalizeOutcomeCaptureText,
} from "./outcome.js";

const base = {
  discussionId: "discussion-1",
  category: "userAsserted" as const,
  text: "Short-term speed does not equal long-term productivity.",
  sourceMessageIds: ["message-b", "message-a"],
};

describe("buildDiscussionOutcomeCaptureKey", () => {
  it("normalizes whitespace and case", () => {
    expect(
      normalizeOutcomeCaptureText(
        "  Short-term   speed\n does NOT equal long-term productivity. ",
      ),
    ).toBe("short-term speed does not equal long-term productivity.");
  });

  it("is stable across source order and text formatting", () => {
    const first = buildDiscussionOutcomeCaptureKey(base);
    const second = buildDiscussionOutcomeCaptureKey({
      ...base,
      text: "  short-term speed does   not equal long-term productivity. ",
      sourceMessageIds: ["message-a", "message-b", "message-a"],
    });

    expect(first).toBe(second);
  });

  it("changes when the discussion, category, text, or sources change", () => {
    const first = buildDiscussionOutcomeCaptureKey(base);

    expect(
      buildDiscussionOutcomeCaptureKey({
        ...base,
        discussionId: "discussion-2",
      }),
    ).not.toBe(first);
    expect(
      buildDiscussionOutcomeCaptureKey({
        ...base,
        category: "aiSuggested",
      }),
    ).not.toBe(first);
    expect(
      buildDiscussionOutcomeCaptureKey({
        ...base,
        text: "A different claim.",
      }),
    ).not.toBe(first);
    expect(
      buildDiscussionOutcomeCaptureKey({
        ...base,
        sourceMessageIds: ["message-a"],
      }),
    ).not.toBe(first);
  });
});
