import { describe, expect, it } from "vitest";
import { parseMarkdownMessage } from "./markdown-tables";

describe("parseMarkdownMessage", () => {
  it("keeps ordinary text and extracts a table", () => {
    const blocks = parseMarkdownMessage(
      [
        "先限定：这张矩阵只列可比性边界。",
        "",
        "| 证据 | 任务类型 | 验证成本 |",
        "| --- | --- | --- |",
        "| METR | 真实维护任务 | 高 |",
        "| Copilot | greenfield | 低 |",
        "",
        "不能把结果直接相减。",
      ].join("\n"),
    );

    expect(blocks).toEqual([
      {
        type: "text",
        text: "先限定：这张矩阵只列可比性边界。\n",
      },
      {
        type: "table",
        header: ["证据", "任务类型", "验证成本"],
        rows: [
          ["METR", "真实维护任务", "高"],
          ["Copilot", "greenfield", "低"],
        ],
      },
      { type: "text", text: "\n不能把结果直接相减。" },
    ]);
  });

  it("handles escaped pipes inside cells", () => {
    const blocks = parseMarkdownMessage(
      [
        "| 证据 | 说明 |",
        "| --- | --- |",
        "| A | a \\| b |",
      ].join("\n"),
    );

    expect(blocks[0]).toEqual({
      type: "table",
      header: ["证据", "说明"],
      rows: [["A", "a | b"]],
    });
  });

  it("leaves text without tables alone", () => {
    const blocks = parseMarkdownMessage("普通段落\n\n第二段");
    expect(blocks).toEqual([
      { type: "text", text: "普通段落\n\n第二段" },
    ]);
  });

  it("does not treat a lone pipe row as a table", () => {
    const blocks = parseMarkdownMessage("| not a table |\nnext line");
    expect(blocks).toEqual([
      { type: "text", text: "| not a table |\nnext line" },
    ]);
  });
});
