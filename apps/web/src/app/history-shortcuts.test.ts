import { describe, expect, it } from "vitest";
import {
  isHistoryShortcutIgnoredTarget,
  resolveHistoryShortcut,
} from "./history-shortcuts";

function key(
  value: string,
  overrides: Partial<{
    metaKey: boolean;
    ctrlKey: boolean;
    shiftKey: boolean;
    altKey: boolean;
  }> = {},
) {
  return {
    key: value,
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    ...overrides,
  };
}

describe("history shortcuts", () => {
  it("maps undo and redo combinations on macOS and other platforms", () => {
    expect(resolveHistoryShortcut(key("z", { metaKey: true }))).toBe("undo");
    expect(resolveHistoryShortcut(key("z", { metaKey: true, shiftKey: true }))).toBe(
      "redo",
    );
    expect(resolveHistoryShortcut(key("z", { ctrlKey: true }))).toBe("undo");
    expect(
      resolveHistoryShortcut(key("Z", { ctrlKey: true, shiftKey: true })),
    ).toBe("redo");
    expect(resolveHistoryShortcut(key("y", { ctrlKey: true }))).toBe("redo");
  });

  it("ignores non-history and modified combinations", () => {
    expect(resolveHistoryShortcut(key("z"))).toBeNull();
    expect(resolveHistoryShortcut(key("x", { metaKey: true }))).toBeNull();
    expect(resolveHistoryShortcut(key("y", { ctrlKey: true, shiftKey: true }))).toBeNull();
    expect(
      resolveHistoryShortcut(
        key("z", { metaKey: true, altKey: true }),
      ),
    ).toBeNull();
  });

  it("does not treat non-element targets as editable", () => {
    expect(isHistoryShortcutIgnoredTarget(null)).toBe(false);
  });
});
