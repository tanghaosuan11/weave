import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { RichMarkdown } from "./RichMarkdown";

describe("RichMarkdown", () => {
  it("renders math, callouts, tables, highlighted code, mermaid shell and footnotes", () => {
    const source = [
      "# Heading",
      "",
      "> [!NOTE]",
      "> A useful note.",
      "",
      "| A | B |",
      "| --- | ---: |",
      "| 1 | 2 |",
      "",
      "```ts",
      "const answer: number = 42;",
      "```",
      "",
      "```mermaid",
      "graph LR",
      "  A --> B",
      "```",
      "",
      "Inline $E=mc^2$ and currency $5,000 to $10,000.",
      "",
      "$$",
      "\\frac{a}{b}",
      "$$",
      "",
      "Footnote[^1].",
      "",
      "[^1]: Note text.",
    ].join("\n");
    const html = renderToStaticMarkup(
      createElement(RichMarkdown, { markdown: source }),
    );
    expect(html).toContain("weave-callout-note");
    expect(html).toContain("weave-table-wrap");
    expect(html).toContain("weave-code-block");
    expect(html).toContain("hljs-keyword");
    expect(html).toContain("weave-math-inline");
    expect(html).toContain("weave-math-block");
    expect(html).toContain("katex");
    expect(html).toContain("$5,000");
    expect(html).toContain("Footnote");
  });
});
