import { describe, expect, it } from "vitest";
import type {
  BoardSnapshot,
  KnowledgeObject,
  KnowledgeObjectType,
} from "@thinking/core";
import {
  allocateFocusBodyBudgets,
  buildContextManifest,
  selectRelatedIds,
  selectRelatedIdsForFocus,
} from "./context-builder";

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

function manifestRelation(input: {
  id: string;
  source: string;
  target: string;
  type: BoardSnapshot["relations"][number]["type"];
  reviewStatus?: BoardSnapshot["relations"][number]["reviewStatus"];
  origin?: BoardSnapshot["relations"][number]["origin"];
}): BoardSnapshot["relations"][number] {
  return {
    id: input.id,
    workspaceId: manifestWorkspaceId,
    sourceObjectId: input.source,
    targetObjectId: input.target,
    type: input.type,
    reviewStatus: input.reviewStatus ?? "unreviewed",
    origin: input.origin ?? { type: "user" },
    createdAt: 1,
    updatedAt: 1,
    revision: `rev-${input.id}`,
  };
}

describe("selectRelatedIdsForFocus", () => {
  it("does not traverse part_of into parent or sibling scope", () => {
    const snapshot = manifestSnapshot(
      [
        manifestObject("q-branch", "question"),
        manifestObject("q-parent", "question"),
        manifestObject("q-sibling", "question"),
      ],
      [
        manifestRelation({
          id: "r-branch-parent",
          source: "q-branch",
          target: "q-parent",
          type: "part_of",
        }),
        manifestRelation({
          id: "r-sibling-parent",
          source: "q-sibling",
          target: "q-parent",
          type: "part_of",
        }),
      ],
    );

    const result = selectRelatedIdsForFocus(
      snapshot,
      new Set(["q-branch"]),
      "inquiry",
    );

    expect(result.relatedIds).toEqual([]);
    expect(result.omittedEvidenceObjectIds).toEqual([]);
  });

  it("prefers semantically stronger and endorsed relations over unreviewed related_to", () => {
    const snapshot = manifestSnapshot(
      [
        manifestObject("q-root", "question"),
        manifestObject("e-support", "evidence"),
        manifestObject("n-related", "note"),
        manifestObject("n-challenged", "note"),
      ],
      [
        manifestRelation({
          id: "r-unreviewed-related",
          source: "q-root",
          target: "n-related",
          type: "related_to",
          reviewStatus: "unreviewed",
        }),
        manifestRelation({
          id: "r-endorsed-support",
          source: "e-support",
          target: "q-root",
          type: "supports",
          reviewStatus: "endorsed",
        }),
        manifestRelation({
          id: "r-challenged-related",
          source: "q-root",
          target: "n-challenged",
          type: "related_to",
          reviewStatus: "challenged",
        }),
      ],
    );

    const result = selectRelatedIdsForFocus(
      snapshot,
      new Set(["q-root"]),
      "inquiry",
    );

    expect(result.relatedIds).toEqual([
      "e-support",
      "n-related",
      "n-challenged",
    ]);
  });
});

describe("allocateFocusBodyBudgets", () => {
  it("keeps a 30k explicit reference and five pinned branch cards fully readable", () => {
    const quote: KnowledgeObject = {
      ...manifestObject("quote", "evidence"),
      body: { format: "markdown", text: "q".repeat(30_000) },
    };
    const pinned: KnowledgeObject[] = Array.from({ length: 5 }, (_, index) => ({
      ...manifestObject(`branch-${index}`, "claim"),
      body: { format: "markdown", text: "p".repeat(4_000) },
    }));
    const root: KnowledgeObject = {
      ...manifestObject("root", "question"),
      body: { format: "markdown", text: "Root question" },
    };
    const budgets = allocateFocusBodyBudgets([
      { object: quote, includedAs: "turn_reference" },
      ...pinned.map((object) => ({ object, includedAs: "pinned" as const })),
      { object: root, includedAs: "root" as const },
    ]);

    expect(budgets.get("quote")).toBe(30_000);
    for (const object of pinned) {
      expect(budgets.get(object.id)).toBe(4_000);
    }
    expect(budgets.get("root")).toBe("Root question".length);
  });

  it("keeps a 60k explicit reference intact within the default budget", () => {
    const quote: KnowledgeObject = {
      ...manifestObject("long-quote", "note"),
      body: { format: "markdown", text: "q".repeat(60_000) },
    };

    const budgets = allocateFocusBodyBudgets([
      { object: quote, includedAs: "turn_reference" },
    ]);

    expect(budgets.get("long-quote")).toBe(60_000);
  });

  it("caps a very long explicit reference at the per-item turn-reference limit", () => {
    const quote: KnowledgeObject = {
      ...manifestObject("huge-quote", "note"),
      body: { format: "markdown", text: "q".repeat(100_000) },
    };

    const budgets = allocateFocusBodyBudgets([
      { object: quote, includedAs: "turn_reference" },
    ]);

    expect(budgets.get("huge-quote")).toBe(80_000);
  });

  it("accepts role budget caps for token-aware re-resolution", () => {
    const quote: KnowledgeObject = {
      ...manifestObject("huge-quote", "note"),
      body: { format: "markdown", text: "q".repeat(100_000) },
    };

    const budgets = allocateFocusBodyBudgets(
      [{ object: quote, includedAs: "turn_reference" }],
      40_000,
      { turn_reference: 40_000 },
    );

    expect(budgets.get("huge-quote")).toBe(40_000);
  });
});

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

  it("reports body truncation before sending", () => {
    const long: KnowledgeObject = {
      ...manifestObject("long", "note"),
      body: { format: "markdown", text: "x".repeat(9_000) },
    };
    const snapshot = manifestSnapshot([long]);

    const manifest = buildContextManifest(snapshot, {
      userPrompt: "",
      selectedObjectIds: [],
      scope: { kind: "inquiry", rootObjectIds: ["long"] },
    });

    expect(manifest.focusCount).toBe(1);
    expect(manifest.truncatedBodyCount).toBe(1);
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

  it("does not treat a canvas selection as a turn reference when explicit turn refs are empty", () => {
    const snapshot = manifestSnapshot([
      manifestObject("canvas-selected", "note"),
      manifestObject("branch-root", "question"),
    ]);

    const manifest = buildContextManifest(snapshot, {
      userPrompt: "",
      selectedObjectIds: ["canvas-selected"],
      turnReferenceIds: [],
      scope: { kind: "inquiry", rootObjectIds: ["branch-root"] },
    });

    expect(manifest.focusCount).toBe(1);
    expect(manifest.relatedCount).toBe(0);
    expect(manifest.roles).toEqual([{ role: "root", count: 1 }]);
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
