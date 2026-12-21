import { describe, expect, it } from "vitest";
import { softNewlinesToHardBreaks } from "./markdown-soft-breaks";

describe("softNewlinesToHardBreaks", () => {
  it("turns single Enter into a Markdown hard break", () => {
    expect(softNewlinesToHardBreaks("a\nb\nc")).toBe("a  \nb  \nc");
  });

  it("keeps blank lines as paragraph separators", () => {
    expect(softNewlinesToHardBreaks("a\n\nb")).toBe("a\n\nb");
  });

  it("does not alter fenced code newlines", () => {
    const src = "before\n```\nline1\nline2\n```\nafter\nx";
    expect(softNewlinesToHardBreaks(src)).toBe(
      "before  \n```\nline1\nline2\n```  \nafter  \nx",
    );
  });

  it("does not add hard breaks inside display math blocks", () => {
    const src = "before\n$$\na = b + c\n$$\nafter";
    expect(softNewlinesToHardBreaks(src)).toBe(
      "before  \n$$\na = b + c\n$$\nafter",
    );
  });
});
