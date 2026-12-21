import { describe, expect, it } from "vitest";
import { flushPendingEditors, registerEditorFlusher } from "./editor-flush";

describe("editor flush registry", () => {
  it("runs registered flushers in order and reports failure", async () => {
    const calls: string[] = [];
    const unregisterA = registerEditorFlusher(async () => {
      calls.push("a");
      return true;
    });
    const unregisterB = registerEditorFlusher(async () => {
      calls.push("b");
      return false;
    });
    try {
      await expect(flushPendingEditors()).resolves.toBe(false);
      expect(calls).toEqual(["a", "b"]);
    } finally {
      unregisterA();
      unregisterB();
    }
    await expect(flushPendingEditors()).resolves.toBe(true);
  });
});
