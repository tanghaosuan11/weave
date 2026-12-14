import { describe, expect, it } from "vitest";
import type {
  BoardSnapshot,
  KnowledgeObject,
  KnowledgeObjectType,
} from "@thinking/core";
import { buildContextManifest, selectRelatedIds } from "./context-builder";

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

const manifestBoardId = "board-manifest";
const manifestWorkspaceId = "workspace-manifest";

function manifestObject(
  id: string,
  type: KnowledgeObjectType = "note",
  tags: string[] = [],
): KnowledgeObject {
  return {
    id,
    workspaceId: manifestWorkspaceId,
    type,
    title: `Object ${id}`,
    body: { format: "markdown", text: "" },
    details:
      type === "evidence"
        ? { kind: "evidence", evidence: { sourceKind: "other" } }
        : type === "hypothesis"
          ? { kind: "hypothesis", status: "untested" }
          : type === "question"
            ? { kind: "question", status: "open" }
            : { kind: "none" },
    tags,
    origin: { type: "user" },
    createdAt: 1,
    updatedAt: 1,
    revision: `rev-${id}`,
  } as KnowledgeObject;
}

function manifestSnapshot(
  objects: KnowledgeObject[],
  relations: BoardSnapshot["relations"] = [],
): BoardSnapshot {
  return {
    board: {
      id: manifestBoardId,
      workspaceId: manifestWorkspaceId,
      title: "Manifest board",
      createdAt: 1,
      updatedAt: 1,
      revision: "board-rev",
    },
    viewState: null,
    sections: [],
    placements: objects.map((object, index) => ({
      placement: {
        id: `placement-${object.id}`,
        workspaceId: manifestWorkspaceId,
        boardId: manifestBoardId,
        objectId: object.id,
        x: index * 200,
        y: 0,
        width: 180,
        height: 120,
        sectionId: null,
        collapsed: false,
        zIndex: 1,
        createdAt: 1,
        updatedAt: 1,
        revision: `rev-placement-${object.id}`,
      },
      object,
    })),
    relations,
  };
}

describe("buildContextManifest", () => {
  it("reports focus, related objects, and tag hints", () => {
    const snapshot = manifestSnapshot(
      [
        manifestObject("a", "note", ["option"]),
        manifestObject("b", "note", ["option"]),
        manifestObject("c", "evidence", ["evidence"]),
      ],
      [
        {
          id: "relation-1",
          workspaceId: manifestWorkspaceId,
          sourceObjectId: "a",
          targetObjectId: "c",
          type: "supports",
          reviewStatus: "unreviewed",
          origin: { type: "user" },
          createdAt: 1,
          updatedAt: 1,
          revision: "rev-relation-1",
        },
      ],
    );

    const manifest = buildContextManifest(snapshot, {
      userPrompt: "",
      selectedObjectIds: ["a", "b"],
      scope: { kind: "selection", objectIds: ["a", "b"] },
    });

    expect(manifest.focusCount).toBe(2);
    expect(manifest.relatedCount).toBe(1);
    expect(manifest.truncatedCount).toBe(0);
    expect(manifest.omittedEvidenceCount).toBe(0);
    expect(manifest.unresolvedCount).toBe(0);
    expect(manifest.roles).toContainEqual({ role: "related", count: 1 });
    expect(manifest.tagHints).toEqual([
      { tag: "option", count: 2 },
      { tag: "evidence", count: 1 },
    ]);
  });

  it("reports truncated focus objects before sending", () => {
    const objects = Array.from({ length: 25 }, (_, index) =>
      manifestObject(`obj-${index}`, "note", ["option"]),
    );
    const snapshot = manifestSnapshot(objects);
    const selected = objects.map((object) => object.id);

    const manifest = buildContextManifest(snapshot, {
      userPrompt: "",
      selectedObjectIds: selected,
      scope: { kind: "selection", objectIds: selected },
    });

    expect(manifest.focusCount).toBe(24);
    expect(manifest.truncatedCount).toBe(1);
  });

  it("reports objects that will load at send time", () => {
    const snapshot = manifestSnapshot([manifestObject("a")]);
    const manifest = buildContextManifest(snapshot, {
      userPrompt: "",
      selectedObjectIds: ["a", "missing"],
      scope: { kind: "selection", objectIds: ["a", "missing"] },
    });

    expect(manifest.focusCount).toBe(1);
    expect(manifest.unresolvedCount).toBe(1);
  });

  it("includes a decision frame and reports its completeness", () => {
    const question = manifestObject("q", "question");
    const optionA = manifestObject("o1", "note", ["option"]);
    const optionB = manifestObject("o2", "note", ["option"]);
    const criterion = manifestObject("c1", "note", ["criterion"]);
    const scenario = manifestObject("s1", "note", ["scenario"]);
    const evidence = manifestObject("e1", "evidence", ["evidence"]);
    const snapshot = manifestSnapshot([
      question,
      optionA,
      optionB,
      criterion,
      scenario,
      evidence,
    ]);

    const manifest = buildContextManifest(snapshot, {
      userPrompt: "",
      selectedObjectIds: [],
      decision: {
        id: "decision-1",
        frame: {
          questionObjectId: "q",
          optionObjectIds: ["o1", "o2"],
          criterionObjectIds: ["c1"],
          scenarioObjectIds: ["s1"],
          evidenceObjectIds: ["e1"],
          composition: "alternatives",
          revision: "frame-rev",
        },
      },
    });

    expect(manifest.focusCount).toBe(6);
    expect(manifest.decision).toMatchObject({
      id: "decision-1",
      composition: "alternatives",
      optionCount: 2,
      criterionCount: 1,
      scenarioCount: 1,
      evidenceCount: 1,
      total: 6,
      included: 6,
    });
    expect(manifest.roles).toContainEqual({ role: "root", count: 1 });
    expect(manifest.roles).toContainEqual({ role: "pinned", count: 5 });
  });
});
