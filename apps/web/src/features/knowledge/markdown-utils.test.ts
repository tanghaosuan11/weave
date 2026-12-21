import { describe, expect, it } from "vitest";
import {
  extractLatexFromMarkdown,
  markdownToPlainText,
} from "./markdown-utils";

describe("markdown utils", () => {
  it("extracts inline and display LaTeX but not currency", () => {
    const source = [
      "Cost $5,000 to $10,000; inline $x^2$ and \\(y+1\\).",
      "",
      "$$",
      "\\int_0^1 x\\,dx = \\frac{1}{2}",
      "$$",
      "",
      "```ts",
      "const a = '$notMath$';",
      "```",
    ].join("\n");
    expect(extractLatexFromMarkdown(source)).toEqual([
      "x^2",
      "y+1",
      "\\int_0^1 x\\,dx = \\frac{1}{2}",
    ]);
  });

  it("strips markdown syntax for plain copy", () => {
    expect(
      markdownToPlainText(
        "# Title\n\n**bold** and [link](https://example.com)\n\n- item\n- [x] done\n\n> [!NOTE]\n> note text",
      ),
    ).toBe("Title\n\nbold and link\n\nitem\ndone\n\nnote text");
  });
});
