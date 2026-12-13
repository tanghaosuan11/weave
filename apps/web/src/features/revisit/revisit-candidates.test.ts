import { describe, expect, it } from "vitest";
import type {
  Board,
  BoardPlacement,
  BoardSnapshot,
  KnowledgeObject,
  Relation,
} from "@thinking/core";
import { findRevisitCandidates } from "./revisit-candidates";

const BOARD_ID = "board-1";
const base = {
  workspaceId: "ws-1",
  createdAt: 1,
  updatedAt: 1,
  revision: "r1",
};

function object(
  id: string,
  type: KnowledgeObject["type"],
  title: string,
  updatedAt: number,
): KnowledgeObject {
  const details =
    type === "conclusion"
      ? ({ kind: "conclusion", status: "tentative" } as const)
      : type === "hypothesis"
        ? ({ kind: "hypothesis", status: "testing" } as const)
        : type === "evidence"
          ? ({ kind: "evidence", evidence: { sourceKind: "other" } } as const)
          : ({ kind: "none" } as const);
  return {
    id,
    workspaceId: "ws-1",
    type,
    title,
    body: { format: "markdown", text: "" },
    details,
    tags: [],
    origin: { type: "user" },
    createdAt: 1,
    updatedAt,
    revision: `${id}-rev`,
  } as KnowledgeObject;
}

function placement(objectId: string): BoardPlacement {
  return {
    id: `p-${objectId}`,
    boardId: BOARD_ID,
    objectId,
    x: 0,
    y: 0,
    width: 280,
    height: 168,
    sectionId: null,
    collapsed: false,
    zIndex: 1,
    ...base,
  };
}

function relation(
  id: string,
  sourceObjectId: string,
  targetObjectId: string,
  type: Relation["type"],
  updatedAt: number,
  reviewStatus: Relation["reviewStatus"] = "unreviewed",
): Relation {
  return {
    id,
    workspaceId: "ws-1",
    sourceObjectId,
    targetObjectId,
    type,
    reviewStatus,
    origin: { type: "user" },
    createdAt: 1,
    updatedAt,
    revision: `${id}-rev`,
  };
}

function snapshot(
  objects: KnowledgeObject[],
  relations: Relation[],
): BoardSnapshot {
  const board: Board = {
    id: BOARD_ID,
    workspaceId: "ws-1",
    title: "Board",
    createdAt: 1,
    updatedAt: 1,
    revision: "board-rev",
  };
  return {
    board,
    viewState: null,
    sections: [],
    placements: objects.map((item) => ({
      placement: placement(item.id),
      object: item,
    })),
    relations,
  };
}

describe("findRevisitCandidates", () => {
  it("finds newer evidence within two hops of a conclusion", () => {
    const conclusion = object("c1", "conclusion", "Ship it", 100);
    const claim = object("claim1", "claim", "Supporting claim", 50);
    const evidence = object("e1", "evidence", "New interview", 200);
    const result = findRevisitCandidates(
      snapshot(
        [conclusion, claim, evidence],
        [
          relation("r1", "claim1", "c1", "supports", 50),
          relation("r2", "e1", "claim1", "supports", 60),
        ],
      ),
    );
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      kind: "new_evidence",
      targetObjectId: "c1",
      evidenceCount: 1,
    });
    expect(result[0]?.triggers[0]).toMatchObject({
      kind: "object",
      objectId: "e1",
    });
  });

  it("finds a premise that changed after the conclusion", () => {
    const conclusion = object("c1", "conclusion", "Ship it", 100);
    const hypothesis = object("h1", "hypothesis", "Users will return", 200);
    const result = findRevisitCandidates(
      snapshot(
        [conclusion, hypothesis],
        [relation("r1", "c1", "h1", "depends_on", 50)],
      ),
    );
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      kind: "changed_premise",
      targetObjectId: "c1",
      premiseCount: 1,
    });
  });

  it("finds a newer challenge relation", () => {
    const conclusion = object("c1", "conclusion", "Ship it", 100);
    const claim = object("claim1", "claim", "Objection", 50);
    const result = findRevisitCandidates(
      snapshot(
        [conclusion, claim],
        [relation("r1", "claim1", "c1", "contradicts", 200)],
      ),
    );
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      kind: "new_challenge",
      targetObjectId: "c1",
      challengeCount: 1,
    });
    expect(result[0]?.triggers[0]).toMatchObject({
      kind: "relation",
      relationId: "r1",
    });
  });

  it("surfaces a stored revisit condition", () => {
    const hypothesis = object(
      "h1",
      "hypothesis",
      "Judgment stays scarce",
      100,
    );
    hypothesis.revisit = {
      assumptions: ["Verification stays human"],
      when: "When automated verification becomes cheap",
    };
    const result = findRevisitCandidates(snapshot([hypothesis], []));
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      kind: "revisit_condition",
      targetObjectId: "h1",
      revisitWhen: "When automated verification becomes cheap",
      assumptions: ["Verification stays human"],
    });
  });

  it("returns nothing when nothing newer is connected", () => {
    const conclusion = object("c1", "conclusion", "Ship it", 100);
    const evidence = object("e1", "evidence", "Old evidence", 50);
    const result = findRevisitCandidates(
      snapshot(
        [conclusion, evidence],
        [relation("r1", "e1", "c1", "supports", 50)],
      ),
    );
    expect(result).toEqual([]);
  });
});
