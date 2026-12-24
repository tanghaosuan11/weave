import { describe, expect, it } from "vitest";
import { stripDuplicateLeadingH1 } from "./card-markdown";

describe("stripDuplicateLeadingH1", () => {
  it("hides a matching first H1 without touching the rest of the body", () => {
    const body = "# Global rate hikes\n\nBody paragraph.\n\n## Detail\n\nMore.";
    expect(stripDuplicateLeadingH1(body, "Global rate hikes")).toBe(
      "\nBody paragraph.\n\n## Detail\n\nMore.",
    );
  });

  it("normalizes inline Markdown and whitespace when comparing", () => {
    expect(
      stripDuplicateLeadingH1("# **Heading**  text\n\nBody", "Heading text"),
    ).toBe("\nBody");
  });

  it("keeps a different H1 and later headings untouched", () => {
    const body = "# Different heading\n\nBody\n\n# Global rate hikes";
    expect(stripDuplicateLeadingH1(body, "Global rate hikes")).toBe(body);
  });

  it("ignores headings inside fenced code blocks", () => {
    const body = "```md\n# Global rate hikes\n```\n\n# Global rate hikes\n\nBody";
    expect(stripDuplicateLeadingH1(body, "Global rate hikes")).toBe(
      "```md\n# Global rate hikes\n```\n\n\nBody",
    );
  });

  it("supports setext H1 headings", () => {
    expect(
      stripDuplicateLeadingH1("Global rate hikes\n===\n\nBody", "Global rate hikes"),
    ).toBe("\nBody");
  });

  it("does nothing when the title is empty", () => {
    const body = "# Heading\n\nBody";
    expect(stripDuplicateLeadingH1(body, "  ")).toBe(body);
  });
});
