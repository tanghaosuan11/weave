import { describe, expect, it } from "vitest";
import {
  findInlineMathRanges,
  normalizeMathDelimiters,
} from "./math-delimiters";

describe("normalizeMathDelimiters", () => {
  it("converts latex paren and bracket delimiters outside code", () => {
    expect(normalizeMathDelimiters(String.raw`x \(a+b\) and \[c^2\]`)).toBe(
      "x $a+b$ and $$c^2$$",
    );
  });

  it("leaves fenced and inline code untouched", () => {
    const source = [
      "before \\(a\\)",
      "```",
      "keep \\(code\\)",
      "```",
      "inline `\\(code\\)` after \\(b\\)",
    ].join("\n");
    expect(normalizeMathDelimiters(source)).toBe(
      [
        "before $a$",
        "```",
        "keep \\(code\\)",
        "```",
        "inline `\\(code\\)` after $b$",
      ].join("\n"),
    );
  });

  it("escapes currency dollars instead of treating them as math", () => {
    expect(
      normalizeMathDelimiters(
        "Budget $5,000 to $10,000; formula $x^2 + y^2$ and $2+2=4$.",
      ),
    ).toBe(
      "Budget \\$5,000 to \\$10,000; formula $x^2 + y^2$ and $2+2=4$.",
    );
  });

  it("keeps multi-line display math intact", () => {
    const source = ["\\[", "a^2 + b^2", "\\]"].join("\n");
    expect(normalizeMathDelimiters(source)).toBe(
      ["$$", "a^2 + b^2", "$$"].join("\n"),
    );
  });

  it("finds ranges for the CodeMirror math preview", () => {
    const ranges = findInlineMathRanges("value $a+b$ and \\(c\\) $5,000 to $10,000");
    expect(ranges.map((range) => range.latex)).toEqual(["a+b", "c"]);
  });
});
