import { describe, expect, it } from "vitest";
import type { KnowledgeObject } from "./types.js";
import {
  activeObjectAnnotations,
  assertObjectDetailsMatchType,
  defaultDetailsForType,
  normalizeObjectDetails,
  repairLegacyObjectDetails,
  resolveObjectAnnotations,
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

  it("repairs legacy typed objects without inventing non-default state", () => {    const base = {
      id: "o1",
      workspaceId: "w1",
      createdAt: 1,
      updatedAt: 1,
      revision: "r1",
      title: "Legacy question",
      body: { format: "markdown" as const, text: "" },
      tags: [],
      origin: { type: "user" as const },
    };
    const legacyQuestion = {
      ...base,
      type: "question",
      details: { kind: "none" },
    } as unknown as KnowledgeObject;
    const repaired = repairLegacyObjectDetails(legacyQuestion);
    expect(repaired.changed).toBe(true);
    expect(repaired.object.details).toEqual({
      kind: "question",
      status: "open",
    });

    const legacyNote = {
      ...base,
      type: "note",
      details: { kind: "none" },
    } as unknown as KnowledgeObject;
    expect(repairLegacyObjectDetails(legacyNote).changed).toBe(false);

    const validHypothesis = {
      ...base,
      type: "hypothesis",
      details: { kind: "hypothesis", status: "supported" },
    } as unknown as KnowledgeObject;
    const unchanged = repairLegacyObjectDetails(validHypothesis);
    expect(unchanged.changed).toBe(false);
    expect(unchanged.object.details).toEqual({
      kind: "hypothesis",
      status: "supported",
    });
  });

  it("treats missing annotations as an empty legacy list", () => {
    expect(
      resolveObjectAnnotations({
        annotations: undefined,
      } as unknown as KnowledgeObject),
    ).toEqual([]);
  });

  it("filters tombstoned annotations from the active list", () => {
    const object = {
      annotations: [
        {
          id: "a1",
          text: "Active",
          origin: { type: "ai" as const },
          createdAt: 1,
        },
        {
          id: "a2",
          text: "Removed",
          origin: { type: "ai" as const },
          createdAt: 2,
          removedAt: 3,
          removedBy: { type: "user" as const },
        },
      ],
    } as unknown as KnowledgeObject;
    expect(resolveObjectAnnotations(object)).toHaveLength(2);
    expect(activeObjectAnnotations(object).map((item) => item.id)).toEqual([
      "a1",
    ]);
  });
});
