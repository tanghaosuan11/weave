import { describe, expect, it } from "vitest";
import {
  assertObjectDetailsMatchType,
  defaultDetailsForType,
  normalizeObjectDetails,
  resolveObjectDetails,
} from "./types.js";

describe("knowledge object details", () => {
  it("defaults typed details for create", () => {
    expect(defaultDetailsForType("question")).toEqual({
      kind: "question",
      status: "open",
    });
    expect(defaultDetailsForType("hypothesis").kind).toBe("hypothesis");
    expect(defaultDetailsForType("counterargument")).toEqual({
      kind: "counterargument",
    });
  });

  it("coerces legacy none details for typed objects", () => {
    expect(normalizeObjectDetails("question", { kind: "none" })).toEqual({
      kind: "question",
      status: "open",
    });
    expect(resolveObjectDetails("conclusion", { kind: "none" }).kind).toBe(
      "conclusion",
    );
  });

  it("rejects mismatched details kinds", () => {
    expect(() =>
      assertObjectDetailsMatchType("claim", {
        kind: "question",
        status: "open",
      }),
    ).toThrow(/details.kind/);
  });
});
