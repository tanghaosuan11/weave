import { describe, expect, it } from "vitest";
import { describeCommandError } from "./command-result";

describe("describeCommandError", () => {
  it("localizes known codes instead of leaking the English handler message", () => {
    const text = describeCommandError({
      code: "INVALID_REFERENCE",
      message: "Claim source is not on this board",
    });
    expect(text).not.toContain("Claim source");
    expect(text).toContain("引用");
  });

  it("localizes history state changes", () => {
    const text = describeCommandError({
      code: "HISTORY_STATE_CHANGED",
      message: "History state changed before undo",
    });
    expect(text).toContain("历史状态");
  });

  it("localizes validation failures", () => {
    const text = describeCommandError({
      code: "VALIDATION_FAILED",
      message: "Claim has no correction to restore",
    });
    expect(text).not.toContain("Claim has no correction");
    expect(text).toContain("输入无效");
  });
});
