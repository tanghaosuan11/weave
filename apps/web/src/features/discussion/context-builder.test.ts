import { describe, expect, it } from "vitest";
import type { KnowledgeObjectType } from "@thinking/core";
import { selectRelatedIds } from "./context-builder";

function types(
  entries: Record<string, KnowledgeObjectType>,
): Map<string, KnowledgeObjectType> {
  return new Map(Object.entries(entries));
}

describe("selectRelatedIds", () => {
  it("adds one evidence hop behind inquiry claims", () => {
    const result = selectRelatedIds({
      relations: [
        { sourceObjectId: "root", targetObjectId: "h1", type: "related_to" },
        { sourceObjectId: "root", targetObjectId: "h2", type: "related_to" },
        { sourceObjectId: "e1", targetObjectId: "h1", type: "supports" },
        { sourceObjectId: "e2", targetObjectId: "h2", type: "contradicts" },
      ],
      focusIdSet: new Set(["root"]),
      directOrder: ["h1", "h2"],
      objectTypeById: types({
        root: "question",
        h1: "hypothesis",
        h2: "hypothesis",
        e1: "evidence",
        e2: "evidence",
      }),
      scopeKind: "inquiry",
    });

    expect(result.relatedIds).toEqual(["h1", "h2", "e1", "e2"]);
    expect(result.omittedEvidenceObjectIds).toEqual([]);
  });

  it("does not walk a second hop along related_to", () => {
    const result = selectRelatedIds({
      relations: [
        { sourceObjectId: "root", targetObjectId: "h1", type: "related_to" },
        { sourceObjectId: "h1", targetObjectId: "note", type: "related_to" },
      ],
      focusIdSet: new Set(["root"]),
      directOrder: ["h1"],
      objectTypeById: types({
        root: "question",
        h1: "hypothesis",
        note: "note",
      }),
      scopeKind: "inquiry",
    });

    expect(result.relatedIds).toEqual(["h1"]);
  });

  it("caps the second hop and reports omitted evidence", () => {
    const evidence = Array.from({ length: 15 }, (_, index) => `e${index}`);
    const result = selectRelatedIds({
      relations: [
        { sourceObjectId: "root", targetObjectId: "h1", type: "related_to" },
        ...evidence.map((id) => ({
          sourceObjectId: id,
          targetObjectId: "h1",
          type: "supports" as const,
        })),
      ],
      focusIdSet: new Set(["root"]),
      directOrder: ["h1"],
      objectTypeById: types({
        root: "question",
        h1: "hypothesis",
        ...Object.fromEntries(evidence.map((id) => [id, "evidence" as const])),
      }),
      scopeKind: "inquiry",
    });

    expect(result.relatedIds).toHaveLength(12);
    expect(result.relatedIds[0]).toBe("h1");
    expect(result.relatedIds.slice(1)).toEqual(evidence.slice(0, 11));
    expect(result.omittedEvidenceObjectIds).toEqual(evidence.slice(11));
    expect(result.truncatedIds).toEqual(evidence.slice(11));
  });

  it("keeps selection scope to a single direct hop", () => {
    const result = selectRelatedIds({
      relations: [
        { sourceObjectId: "h1", targetObjectId: "e1", type: "supports" },
        { sourceObjectId: "e1", targetObjectId: "other", type: "supports" },
      ],
      focusIdSet: new Set(["h1"]),
      directOrder: ["e1"],
      objectTypeById: types({
        h1: "hypothesis",
        e1: "evidence",
        other: "hypothesis",
      }),
      scopeKind: "selection",
    });

    expect(result.relatedIds).toEqual(["e1"]);
  });
});
