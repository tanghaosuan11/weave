import { describe, expect, it } from "vitest";
import type { BoardSnapshot, Discussion } from "@thinking/core";
import {
  branchDiscussionSnippet,
  buildBranchTreeMarkdown,
  buildDiscussionTreeRows,
  buildOptionCardsForParent,
  resolveBranchDiscussionNeighbors,
  resolveBranchSubtreeObjectIds,
} from "./branch-tree";

function discussion(
  id: string,
  overrides: Partial<Discussion> & { anchor?: string; parentId?: string } = {},
): Discussion {
  const { anchor, parentId, ...rest } = overrides;
  return {
    id,
    workspaceId: "ws",
    boardId: "board",
    title: id,
    createdAt: 1,
    updatedAt: 1,
    revision: "rev",
    ...(anchor
      ? {
          branch: {
            anchorObjectId: anchor,
            status: "active" as const,
            ...(parentId ? { parentDiscussionId: parentId } : {}),
          },
        }
      : {}),
    ...rest,
  };
}

describe("branch-tree helpers", () => {
  it("orders discussions as a tree with parent-child depth", () => {
    const rows = buildDiscussionTreeRows([
      discussion("root", { updatedAt: 10 }),
      discussion("child-a", { anchor: "a", parentId: "root", updatedAt: 30 }),
      discussion("child-b", { anchor: "b", parentId: "root", updatedAt: 20 }),
      discussion("grandchild", {
        anchor: "a1",
        parentId: "child-a",
        updatedAt: 40,
      }),
      discussion("plain", { updatedAt: 5 }),
    ]);
    expect(rows.map((row) => [row.discussion.id, row.depth])).toEqual([
      ["root", 0],
      ["child-a", 1],
      ["grandchild", 2],
      ["child-b", 1],
      ["plain", 0],
    ]);
    expect(rows[0]?.childCount).toBe(2);
  });

  it("keeps cyclic discussions selectable", () => {
    const rows = buildDiscussionTreeRows([
      discussion("a", { anchor: "a", parentId: "b" }),
      discussion("b", { anchor: "b", parentId: "a" }),
    ]);
    expect(rows.map((row) => row.discussion.id).sort()).toEqual(["a", "b"]);
  });

  it("builds option cards under a parent node including undiscussed cards", () => {
    const snapshot = {
      id: "board",
      placements: [
        {
          placement: { id: "p-root", objectId: "root" },
          object: { id: "root", title: "Root", type: "question" },
        },
        {
          placement: { id: "p-a", objectId: "a" },
          object: { id: "a", title: "Option A", type: "hypothesis" },
        },
        {
          placement: { id: "p-b", objectId: "b" },
          object: { id: "b", title: "Option B", type: "question" },
        },
      ],
      relations: [
        { sourceObjectId: "a", targetObjectId: "root", type: "part_of" },
        { sourceObjectId: "b", targetObjectId: "root", type: "part_of" },
      ],
    } as unknown as BoardSnapshot;
    const cards = buildOptionCardsForParent({
      snapshot,
      discussions: [discussion("d-a", { anchor: "a" })],
      parentObjectId: "root",
    });
    expect(cards.map((card) => card.objectId)).toEqual(["a", "b"]);
    expect(cards[0]?.discussions.map((item) => item.id)).toEqual(["d-a"]);
    expect(cards[1]?.discussions).toEqual([]);
  });

  it("prefers backtrack reason then summary overview for snippets", () => {
    const summary = {
      overview: "Allies are hedging.",
      userAsserted: [],
      aiSuggested: [],
      unresolved: [],
      coveredThroughMessageId: "m1",
      updatedAt: 2,
    };
    expect(
      branchDiscussionSnippet(
        discussion("d", {
          summary,
          branch: {
            anchorObjectId: "a",
            status: "backtracked",
            backtrackReason: "Evidence is too weak.",
          },
        }),
      ),
    ).toBe("Evidence is too weak.");
    expect(branchDiscussionSnippet(discussion("d2", { summary }))).toBe(
      "Allies are hedging.",
    );
    expect(
      branchDiscussionSnippet(
        discussion("d3", {
          summary,
          branch: {
            anchorObjectId: "a",
            status: "concluded",
            conclusionSummary: "Programmatic confrontation is the base case.",
          },
        }),
      ),
    ).toBe("Programmatic confrontation is the base case.");
  });

  it("exports the card tree with branch conclusions and reasons as Markdown", () => {
    const snapshot = {
      board: { id: "board", title: "Politics tree" },
      placements: [
        {
          placement: { id: "p-root", objectId: "root", x: 0, y: 0 },
          object: {
            id: "root",
            title: "Root question",
            type: "question",
            body: { text: "Root body" },
          },
        },
        {
          placement: { id: "p-a", objectId: "a", x: 300, y: 0 },
          object: {
            id: "a",
            title: "Option A",
            type: "hypothesis",
            body: { text: "" },
          },
        },
        {
          placement: { id: "p-b", objectId: "b", x: 300, y: 200 },
          object: {
            id: "b",
            title: "Option B",
            type: "question",
            body: { text: "" },
          },
        },
      ],
      relations: [
        { sourceObjectId: "a", targetObjectId: "root", type: "part_of" },
        { sourceObjectId: "b", targetObjectId: "root", type: "part_of" },
      ],
    } as unknown as BoardSnapshot;
    const markdown = buildBranchTreeMarkdown({
      snapshot,
      discussions: [
        discussion("d-a", {
          title: "Option A branch",
          anchor: "a",
          branch: {
            anchorObjectId: "a",
            status: "concluded",
            conclusionSummary: "Conclusion A.",
          },
        }),
        discussion("d-b", {
          title: "Option B branch",
          anchor: "b",
          branch: {
            anchorObjectId: "b",
            status: "backtracked",
            backtrackReason: "Evidence is too weak.",
          },
        }),
      ],
      labels: {
        heading: "Branch tree",
        active: "active",
        backtracked: "backtracked",
        concluded: "concluded",
        conclusion: "conclusion",
        backtrackReason: "reason",
        summary: "summary",
        body: "body",
        discussion: "discussion",
        discussionId: "discussion id",
        otherDiscussions: "other",
        evidenceHeading: "Evidence",
        supports: "supports",
        contradicts: "contradicts",
      },
    });
    expect(markdown).toContain("# Politics tree");
    expect(markdown).toContain("> active: 0 · backtracked: 1 · concluded: 1");
    expect(markdown).toContain("- **Root question** · question");
    expect(markdown).toContain("  - **Option A** · hypothesis");
    expect(markdown).toContain("conclusion: Conclusion A.");
    expect(markdown).toContain("reason: Evidence is too weak.");
    expect(markdown).toContain("discussion id: `d-a`");
  });

  it("keeps evidence cards in a trailing section instead of before the root tree", () => {
    const snapshot = {
      board: { id: "board", title: "Minerals" },
      placements: [
        {
          placement: { id: "p-root", objectId: "root", x: 0, y: 500 },
          object: {
            id: "root",
            title: "Root question",
            type: "question",
            body: { text: "" },
          },
        },
        {
          placement: { id: "p-child", objectId: "child", x: 300, y: 500 },
          object: {
            id: "child",
            title: "Child option",
            type: "hypothesis",
            body: { text: "" },
          },
        },
        {
          placement: { id: "p-ev", objectId: "ev", x: 900, y: 0 },
          object: {
            id: "ev",
            title: "Evidence card",
            type: "evidence",
            body: { text: "Evidence body" },
          },
        },
      ],
      relations: [
        { sourceObjectId: "child", targetObjectId: "root", type: "part_of" },
        { sourceObjectId: "ev", targetObjectId: "child", type: "supports" },
      ],
    } as unknown as BoardSnapshot;
    const markdown = buildBranchTreeMarkdown({
      snapshot,
      discussions: [],
      labels: {
        heading: "Branch tree",
        active: "active",
        backtracked: "backtracked",
        concluded: "concluded",
        conclusion: "conclusion",
        backtrackReason: "reason",
        summary: "summary",
        body: "body",
        discussion: "discussion",
        discussionId: "discussion id",
        otherDiscussions: "other",
        evidenceHeading: "Evidence",
        supports: "supports",
        contradicts: "contradicts",
      },
    });
    const rootLine = markdown.indexOf("- **Root question**");
    const evidenceHeading = markdown.indexOf("## Evidence");
    expect(rootLine).toBeGreaterThanOrEqual(0);
    expect(evidenceHeading).toBeGreaterThan(rootLine);
    expect(markdown.indexOf("- **Evidence card**")).toBeGreaterThan(
      evidenceHeading,
    );
    expect(markdown).toContain("supports: Child option");
  });

  it("resolves parent and child discussion neighbors", () => {
    const parent = discussion("parent", { anchor: "p" });
    const current = discussion("current", {
      anchor: "a",
      parentId: "parent",
    });
    const child = discussion("child", { anchor: "a1", parentId: "current" });
    const result = resolveBranchDiscussionNeighbors({
      discussions: [parent, current, child],
      activeDiscussion: current,
      parentObjectId: "p",
      childObjectIds: ["a1"],
    });
    expect(result.parentDiscussion?.id).toBe("parent");
    expect(result.childDiscussions.map((item) => item.id)).toEqual(["child"]);
  });
});


describe("branch-tree export and subtree helpers", () => {
  const snapshot = {
    board: { id: "board", title: "Tree board" },
    placements: [
      {
        placement: { id: "p-root", objectId: "root", x: 0, y: 500 },
        object: {
          id: "root",
          title: "Root question｜long suffix",
          type: "question",
          body: { text: "Root body" },
          details: { kind: "question", status: "open" },
        },
      },
      {
        placement: { id: "p-a", objectId: "a", x: 300, y: 400 },
        object: {
          id: "a",
          title: "A branch｜branch suffix",
          type: "question",
          body: { text: "A body" },
          details: { kind: "question", status: "open" },
        },
      },
      {
        placement: { id: "p-a1", objectId: "a1", x: 600, y: 400 },
        object: {
          id: "a1",
          title: "A1 option｜option suffix",
          type: "hypothesis",
          body: {
            text: "I：机制。\n条件概率：20–35%。\n领先指标：指标X。\n证伪/停止线：停止线Y。",
          },
          details: { kind: "hypothesis", status: "untested" },
        },
      },
      {
        placement: { id: "p-b", objectId: "b", x: 300, y: 800 },
        object: {
          id: "b",
          title: "B branch",
          type: "question",
          body: { text: "B body" },
          details: { kind: "question", status: "open" },
        },
      },
      {
        placement: { id: "p-ev", objectId: "ev", x: 900, y: 0 },
        object: {
          id: "ev",
          title: "E1 Evidence",
          type: "evidence",
          body: { text: "Evidence body" },
          details: { kind: "evidence", evidence: { sourceKind: "other" } },
        },
      },
    ],
    relations: [
      { sourceObjectId: "a", targetObjectId: "root", type: "part_of" },
      { sourceObjectId: "a1", targetObjectId: "a", type: "part_of" },
      { sourceObjectId: "b", targetObjectId: "root", type: "part_of" },
      { sourceObjectId: "ev", targetObjectId: "a1", type: "supports" },
    ],
  } as unknown as BoardSnapshot;
  const labels = {
    heading: "Branch tree",
    active: "active",
    backtracked: "backtracked",
    concluded: "concluded",
    conclusion: "conclusion",
    backtrackReason: "reason",
    summary: "summary",
    body: "body",
    discussion: "discussion",
    discussionId: "discussion id",
    otherDiscussions: "other",
    evidenceHeading: "Evidence",
    supports: "supports",
    contradicts: "contradicts",
    probability: "probability",
    indicators: "indicators",
    stopLine: "stopLine",
    sources: "sources",
    sourceMessages: "sourceMessages",
  };

  it("collects recursive part_of descendants", () => {
    expect(
      resolveBranchSubtreeObjectIds({ snapshot, rootObjectId: "root" }),
    ).toEqual(["root", "a", "a1", "b"]);
    expect(
      resolveBranchSubtreeObjectIds({ snapshot, rootObjectId: "a" }),
    ).toEqual(["a", "a1"]);
  });

  it("exports a brief scoped report without bodies or discussion ids", () => {
    const markdown = buildBranchTreeMarkdown({
      snapshot,
      discussions: [
        discussion("d-a1", {
          title: "A1 discussion long title",
          anchor: "a1",
          branch: {
            anchorObjectId: "a1",
            status: "concluded",
            conclusionSummary: "A1 conclusion.",
            conclusionSourceObjectIds: ["ev"],
            conclusionSourceMessageIds: ["m1"],
          },
        }),
      ],
      labels,
      mode: "brief",
      scopeRootObjectId: "a",
    });
    expect(markdown).toContain("- **A branch**");
    expect(markdown).toContain("- **A1 option**");
    expect(markdown).not.toContain("B branch");
    expect(markdown).not.toContain("Root body");
    expect(markdown).not.toContain("A body");
    expect(markdown).toContain("conclusion: A1 conclusion.");
    expect(markdown).toContain("sources: E1 Evidence");
    expect(markdown).not.toContain("sourceMessages");
    expect(markdown).toContain("probability: 20–35%");
    expect(markdown).toContain("indicators: 指标X");
    expect(markdown).toContain("stopLine: 停止线Y");
    expect(markdown).not.toContain("discussion id");
    expect(markdown).toContain("supports: A1 option");
    expect(markdown).toContain("## Evidence");
  });

  it("extracts comparison hints from option cards", () => {
    const cards = buildOptionCardsForParent({
      snapshot,
      discussions: [],
      parentObjectId: "a",
    });
    expect(cards[0]?.shortLabel).toBe("A1 option");
    expect(cards[0]?.probabilityHint).toBe("20–35%");
    expect(cards[0]?.indicatorHint).toBe("指标X");
    expect(cards[0]?.stopLineHint).toBe("停止线Y");
  });
});
