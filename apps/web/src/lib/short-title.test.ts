import { describe, expect, it } from "vitest";
import { deriveShortTitle } from "./short-title";

describe("deriveShortTitle", () => {
  it("uses the first non-empty line and collapses whitespace", () => {
    expect(deriveShortTitle("\n##  Agent   与 SaaS 的边界\n后续内容", "Fallback")).toBe(
      "Agent 与 SaaS 的边界",
    );
  });

  it("falls back when there is no usable text", () => {
    expect(deriveShortTitle("   \n  ", "Untitled")).toBe("Untitled");
  });

  it("prefers a clause boundary near the limit", () => {
    expect(
      deriveShortTitle(
        "A long finding, with more detail than fits",
        "Untitled",
        28,
      ),
    ).toBe("A long finding, with more…");
  });

  it("keeps a readable Chinese clause", () => {
    expect(
      deriveShortTitle(
        "这是一个很长的研究结论，后面还有更多解释",
        "未命名",
        15,
      ),
    ).toBe("这是一个很长的研究结论…");
  });

  it("does not cut at a Latin token inside Chinese text", () => {
    expect(
      deriveShortTitle(
        "METR 可支持：在资深开发者熟悉且标准较高的开源仓库中，2025 年 AI 辅助使真实任务完成时间平均增加约 19%",
        "未命名",
        48,
      ),
    ).toBe("METR 可支持：在资深开发者熟悉且标准较高的开源仓库中…");
  });

  it("hard-truncates when there is no useful boundary", () => {
    expect(deriveShortTitle("一".repeat(60), "Fallback", 10)).toBe(
      `${"一".repeat(10)}…`,
    );
  });
});
