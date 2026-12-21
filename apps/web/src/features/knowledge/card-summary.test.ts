import { describe, expect, it } from "vitest";
import {
  extractIndicatorHint,
  extractProbabilityHint,
  extractStopLineHint,
  plainTextPreview,
  shortLabel,
} from "./card-summary";

describe("card-summary helpers", () => {
  it("derives stable short labels before the title separator", () => {
    expect(
      shortLabel(
        "A1 台海地缘风险｜封锁/演习、供应链多元化、台湾产能保护与美日台协调",
      ),
    ).toBe("A1 台海地缘风险");
    expect(shortLabel("Root question: a very long title", 16)).toBe(
      "Root question",
    );
    expect(shortLabel("A very long title without separator", 12)).toBe(
      "A very long…",
    );
  });

  it("strips markdown for compact card previews", () => {
    expect(
      plainTextPreview("## Heading\n\n**Bold** and [link](https://x) text", 100),
    ).toBe("Heading Bold and link text");
  });

  it("extracts probability, indicators, and stop lines from option bodies", () => {
    const body =
      "I：机制。\n条件概率（2027 前成为主路径）：20–35%。\n领先指标：演习/航运/保险。\n证伪/停止线：连续两季无升级→下调。";
    expect(extractProbabilityHint(body)).toBe("20–35%");
    expect(extractIndicatorHint(body)).toBe("演习/航运/保险");
    expect(extractStopLineHint(body)).toBe("连续两季无升级→下调");
  });
});
