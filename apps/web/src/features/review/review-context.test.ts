import { describe, expect, it } from "vitest";
import type {
  Board,
  BoardPlacement,
  BoardSnapshot,
  KnowledgeObject,
  Relation,
} from "@thinking/core";
import { buildReviewContext } from "./review-context";

const now = 1;
const board: Board = {
  id: "board-1",
  workspaceId: "ws-1",
  title: "Board",
  createdAt: now,
  updatedAt: now,
  revision: "board-rev",
};

function object(
  id: string,
  type: KnowledgeObject["type"],
  title: string,
): KnowledgeObject {
  return {
    id,
    workspaceId: "ws-1",
    type,
    title,
    body: { format: "markdown", text: `${title} body` },
    details:
      type === "question"
        ? { kind: "question", status: "open" }
        : type === "claim"
          ? { kind: "none" }
          : { kind: "none" },
    tags: [],
    origin: { type: "user" },
    createdAt: now,
    updatedAt: now,
    revision: `${id}-rev`,
  } as KnowledgeObject;
}

function placement(objectId: string): BoardPlacement {
  return {
    id: `p-${objectId}`,
    workspaceId: "ws-1",
    boardId: board.id,
    objectId,
    x: 0,
    y: 0,
    width: 280,
    height: 168,
    sectionId: null,
    collapsed: false,
    zIndex: 1,
    createdAt: now,
    updatedAt: now,
    revision: `p-${objectId}-rev`,
  };
}

const objects = [
  object("q1", "question", "Root question"),
  object("c1", "claim", "Claim"),
  object("e1", "evidence", "Evidence"),
  object("x1", "note", "Two-hop note"),
];
const snapshot: BoardSnapshot = {
  board,
  viewState: null,
  sections: [],
  placements: objects.map((item) => ({
    placement: placement(item.id),
    object: item,
  })),
  relations: [
    {
      id: "rel-1",
      workspaceId: "ws-1",
      sourceObjectId: "q1",
      targetObjectId: "c1",
      type: "related_to",
      reviewStatus: "unreviewed",
      origin: { type: "user" },
      createdAt: now,
      updatedAt: now,
      revision: "rel-1-rev",
    },
    {
      id: "rel-2",
      workspaceId: "ws-1",
      sourceObjectId: "e1",
      targetObjectId: "c1",
      type: "supports",
      reviewStatus: "endorsed",
      origin: { type: "user" },
      createdAt: now,
      updatedAt: now,
      revision: "rel-2-rev",
    },
    {
      id: "rel-3",
      workspaceId: "ws-1",
      sourceObjectId: "c1",
      targetObjectId: "x1",
      type: "depends_on",
      reviewStatus: "unreviewed",
      origin: { type: "user" },
      createdAt: now,
      updatedAt: now,
      revision: "rel-3-rev",
    },
  ],
};

describe("buildReviewContext", () => {
  it("turns selected roots and their neighborhood into aliases", () => {
    const context = buildReviewContext(snapshot, ["q1"], "selection");
    expect(context).not.toBeNull();
    expect(context?.scope).toEqual({
      kind: "selection",
      objectIds: ["q1"],
    });
    expect(context?.objects.map((item) => item.alias)).toEqual(["O1", "O2"]);
    expect(context?.objects[0]).toMatchObject({
      objectId: "q1",
      revision: "q1-rev",
      title: "Root question",
    });
    expect(context?.relations).toHaveLength(1);
    expect(context?.relations[0]).toMatchObject({
      alias: "R1",
      sourceAlias: "O1",
      targetAlias: "O2",
    });
  });

  it("expands inquiry to two hops and prioritizes semantic relations", () => {
    const context = buildReviewContext(snapshot, ["q1"], "inquiry");
    expect(context?.scope).toEqual({
      kind: "inquiry",
      rootObjectIds: ["q1"],
    });
    expect(context?.objects).toHaveLength(4);
    expect(context?.objects.map((item) => item.objectId)).toEqual([
      "q1",
      "c1",
      "e1",
      "x1",
    ]);
    expect(context?.relations[0]?.type).toBe("supports");
  });

  it("includes AI annotations in the reviewed object context", () => {
    const annotated = {
      ...object("a1", "claim", "Annotated claim"),
      annotations: [
        {
          id: "ann-1",
          text: "AI note kept separate from the body.",
          origin: { type: "ai" as const },
          proposalId: "proposal-1",
          createdAt: now,
        },
      ],
    } as KnowledgeObject;
    const annotatedSnapshot: BoardSnapshot = {
      ...snapshot,
      placements: [
        ...snapshot.placements,
        { placement: placement("a1"), object: annotated },
      ],
    };
    const context = buildReviewContext(annotatedSnapshot, ["a1"], "selection");
    expect(context?.objects[0]?.annotations).toEqual([
      {
        text: "AI note kept separate from the body.",
        origin: { type: "ai" },
        createdAt: now,
      },
    ]);
  });

  it("includes cross-board related objects through knowledgeRelations/knowledgeObjects", () => {
    const remote = object("remote", "evidence", "Remote evidence");
    const relation = {
      id: "rel-remote",
      workspaceId: "ws-1",
      sourceObjectId: "remote",
      targetObjectId: "q1",
      type: "supports" as const,
      reviewStatus: "endorsed" as const,
      origin: { type: "user" as const },
      createdAt: now,
      updatedAt: now,
      revision: "rel-remote-rev",
    };
    const crossBoardSnapshot: BoardSnapshot = {
      ...snapshot,
      knowledgeRelations: [...snapshot.relations, relation],
      knowledgeObjects: [...objects, remote],
    };
    const context = buildReviewContext(
      crossBoardSnapshot,
      ["q1"],
      "selection",
    );
    expect(context?.objects.map((item) => item.objectId)).toContain("remote");
    expect(
      context?.relations.some(
        (item) => item.relationId === relation.id && item.type === "supports",
      ),
    ).toBe(true);
  });

  it("returns null when no selected root exists on the board", () => {
    expect(buildReviewContext(snapshot, ["missing"], "selection")).toBeNull();
  });
});
