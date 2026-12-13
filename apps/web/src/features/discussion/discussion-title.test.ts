import { describe, expect, it } from "vitest";
import { autoDiscussionTitle } from "./discussion-title";

describe("autoDiscussionTitle", () => {
  it("uses the first non-empty line and collapses whitespace", () => {
    expect(
      autoDiscussionTitle("\n##  Agent   与 SaaS 的边界\n后续内容", "Fallback"),
    ).toBe("Agent 与 SaaS 的边界");
  });

  it("falls back when there is no usable text", () => {
    expect(autoDiscussionTitle("   \n  ", "New discussion")).toBe(
      "New discussion",
    );
  });

  it("truncates long titles", () => {
    const title = autoDiscussionTitle("一".repeat(60), "Fallback", 10);
    expect(title).toBe(`${"一".repeat(10)}…`);
  });
});
