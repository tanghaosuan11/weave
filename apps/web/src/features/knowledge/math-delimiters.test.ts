import { describe, expect, it } from "vitest";
import { normalizeMathDelimiters } from "./math-delimiters";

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
});
