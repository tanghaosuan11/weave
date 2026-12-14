import { describe, expect, it } from "vitest";
import type {
  ComparisonDraft,
  ComparisonHttpRequest,
} from "../../contracts/schemas/comparison.js";
import { mapComparisonDraft } from "./map-comparison.js";

const request: ComparisonHttpRequest = {
  requestId: "request-1",
  boardId: "board-1",
  objects: [
    {
      alias: "O1",
      objectId: "object-1",
      revision: "rev-1",
      type: "evidence",
      title: "Study A",
      bodyExcerpt: "Study A excerpt",
    },
    {
      alias: "O2",
      objectId: "object-2",
      revision: "rev-2",
      type: "evidence",
      title: "Study B",
      bodyExcerpt: "Study B excerpt",
    },
  ],
};

const draft: ComparisonDraft = {
  summary: "Two studies differ in context.",
  dimensions: [
    { key: "context", label: "Context" },
    { key: "limit", label: "Limitation" },
  ],
  rows: [
    {
      alias: "O1",
      cells: [
        {
          dimensionKey: "context",
          text: "Real maintenance tasks",
          kind: "object",
          sourceAliases: ["O1"],
        },
        {
          dimensionKey: "limit",
          text: "Small sample",
          kind: "inference",
          sourceAliases: ["O1"],
        },
      ],
    },
    {
      alias: "O2",
      cells: [
        {
          dimensionKey: "context",
          text: "Standardized tasks",
          kind: "object",
          sourceAliases: ["O2"],
        },
      ],
    },
  ],
};

describe("mapComparisonDraft", () => {
  it("maps aliases to real objects and fills missing dimensions as unknown", () => {
    const result = mapComparisonDraft(draft, request);

    expect(result.dimensions.map((dimension) => dimension.key)).toEqual([
      "context",
      "limit",
    ]);
    expect(result.rows[0]?.cells[0]?.sources).toEqual([
      {
        objectId: "object-1",
        revision: "rev-1",
        title: "Study A",
      },
    ]);
    expect(result.rows[1]?.cells[1]).toEqual({
      dimensionKey: "limit",
      text: "Unknown",
      kind: "unknown",
      sources: [],
    });
  });

  it("drops unknown rows and degrades unsupported object cells to unknown", () => {
    const result = mapComparisonDraft(
      {
        ...draft,
        rows: [
          {
            alias: "O1",
            cells: [
              {
                dimensionKey: "context",
                text: "Unsupported",
                kind: "object",
                sourceAliases: ["O9"],
              },
            ],
          },
          { alias: "O9", cells: [] },
        ],
      },
      request,
    );

    expect(result.rows).toHaveLength(2);
    expect(result.rows[0]?.objectId).toBe("object-1");
    expect(result.rows[0]?.cells[0]).toMatchObject({
      text: "Unsupported",
      kind: "unknown",
      sources: [],
    });
    expect(result.rows[1]).toMatchObject({
      objectId: "object-2",
      cells: [
        { dimensionKey: "context", kind: "unknown" },
        { dimensionKey: "limit", kind: "unknown" },
      ],
    });
  });
});
