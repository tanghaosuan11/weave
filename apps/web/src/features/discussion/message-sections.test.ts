import { describe, expect, it } from "vitest";
import { splitAssistantMessageContent } from "./message-sections";

describe("splitAssistantMessageContent", () => {
  it("uses a conclusion heading as summary and folds remaining sections", () => {
    const result = splitAssistantMessageContent(
      "## 结论\n尾部风险，20–35%。\n\n## 机制\n支持机制。\n\n## 停止线\n连续两季无升级。",
    );
    expect(result.summary).toBe("尾部风险，20–35%。");
    expect(result.sections.map((section) => section.title)).toEqual([
      "机制",
      "停止线",
    ]);
  });

  it("keeps preamble as summary and supports standalone bold headings", () => {
    const result = splitAssistantMessageContent(
      "结论先行：仅作尾部风险。\n\n**支持机制**\n机制说明。\n\n**证伪条件**\n证据不足。",
    );
    expect(result.summary).toBe("结论先行：仅作尾部风险。");
    expect(result.sections.map((section) => section.title)).toEqual([
      "支持机制",
      "证伪条件",
    ]);
  });

  it("splits plain numbered section headings", () => {
    const result = splitAssistantMessageContent(
      "结论先行：尾部风险。\n\n1) 支持机制与条件\n机制说明。\n\n2) 证伪条件\n证据不足。",
    );
    expect(result.summary).toBe("结论先行：尾部风险。");
    expect(result.sections.map((section) => section.title)).toEqual([
      "1) 支持机制与条件",
      "2) 证伪条件",
    ]);
  });

  it("splits plain multi-paragraph answers into summary plus body", () => {
    const result = splitAssistantMessageContent(
      "第一段结论。\n\n第二段细节。\n\n第三段细节。",
    );
    expect(result.summary).toBe("第一段结论。");
    expect(result.sections).toHaveLength(1);
    expect(result.sections[0]?.content).toContain("第二段细节");
  });

  it("returns a single summary for short plain answers", () => {
    const result = splitAssistantMessageContent("简短结论。");
    expect(result).toEqual({ summary: "简短结论。", sections: [] });
  });
});
