import { describe, expect, it } from "vitest";
import type {
  Board,
  BoardPlacement,
  BoardSnapshot,
  KnowledgeObject,
} from "@thinking/core";
import { searchBoardObjects } from "./board-search";

const now = 1;
const board: Board = {
  id: "board-1",
  workspaceId: "ws-1",
  title: "Board",
  createdAt: now,
  updatedAt: now,
  revision: "board-rev",
};

function object(id: string, title: string, body: string): KnowledgeObject {
  return {
    id,
    workspaceId: "ws-1",
    type: "claim",
    title,
    body: { format: "markdown", text: body },
    details: { kind: "none" },
    tags: [],
    origin: { type: "user" },
    createdAt: now,
    updatedAt: now,
    revision: `${id}-rev`,
  } as KnowledgeObject;
}

function placement(object: KnowledgeObject): BoardPlacement {
  return {
    id: `p-${object.id}`,
    workspaceId: "ws-1",
    boardId: board.id,
    objectId: object.id,
    x: 0,
    y: 0,
    width: 280,
    height: 168,
    sectionId: null,
    collapsed: false,
    zIndex: 1,
    createdAt: now,
    updatedAt: now,
    revision: `p-${object.id}-rev`,
  };
}

const snapshot: BoardSnapshot = {
  board,
  viewState: null,
  sections: [],
  placements: [
    object("a", "工具治理需要结构", "工具数量和职责边界都要考虑。"),
    object("b", "Agent 与 SaaS 的边界", "Agent 会改变软件交互方式。"),
    object("c", "无关卡片", "天气和旅行。"),
  ].map((item) => ({ placement: placement(item), object: item })),
  relations: [],
};

describe("searchBoardObjects", () => {
  it("matches Chinese terms with word segmentation", () => {
    expect(
      searchBoardObjects(snapshot, "工具太多会增加选择成本").map(
        (item) => item.id,
      ),
    ).toEqual(["a"]);
  });

  it("matches Latin terms and ranks title hits first", () => {
    expect(
      searchBoardObjects(snapshot, "Agent 会不会取代 SaaS").map(
        (item) => item.id,
      ),
    ).toEqual(["b"]);
  });

  it("returns nothing for unrelated or empty queries", () => {
    expect(searchBoardObjects(snapshot, "量子计算")).toEqual([]);
    expect(searchBoardObjects(snapshot, "   ")).toEqual([]);
  });
});
