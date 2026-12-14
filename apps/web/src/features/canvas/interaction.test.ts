import { describe, expect, it } from "vitest";
import {
  isMacPlatform,
  selectionKeyForPlatform,
  selectionModifierLabel,
} from "./interaction";

describe("canvas interaction platform", () => {
  it("uses Command on macOS", () => {
    const mac = isMacPlatform(
      "MacIntel",
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)",
    );
    expect(mac).toBe(true);
    expect(selectionKeyForPlatform(mac)).toBe("Meta");
    expect(selectionModifierLabel(mac)).toBe("⌘");
  });

  it("uses Control on Windows", () => {
    const mac = isMacPlatform(
      "Win32",
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
    );
    expect(mac).toBe(false);
    expect(selectionKeyForPlatform(mac)).toBe("Control");
    expect(selectionModifierLabel(mac)).toBe("Ctrl");
  });

  it("uses Control on Linux", () => {
    const mac = isMacPlatform(
      "Linux x86_64",
      "Mozilla/5.0 (X11; Linux x86_64)",
    );
    expect(mac).toBe(false);
    expect(selectionKeyForPlatform(mac)).toBe("Control");
    expect(selectionModifierLabel(mac)).toBe("Ctrl");
  });
});
