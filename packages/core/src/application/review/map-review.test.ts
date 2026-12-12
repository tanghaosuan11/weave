import { describe, expect, it } from "vitest";
import type {
  ReviewContext,
  ThinkingReviewDraft,
} from "../../contracts/schemas/review.js";
import { mapReviewDraftToThinkingReview } from "./map-review.js";

const context: ReviewContext = {
  board: { id: "board-1", title: "Board", revision: "board-rev" },
  scope: { kind: "inquiry", rootObjectIds: ["obj-1"] },
  objects: [
    {
      alias: "O1",
      objectId: "obj-1",
      revision: "rev-1",
      type: "question",
      title: "Question",
      bodyExcerpt: "",
      details: { kind: "question", status: "open" },
      origin: { type: "user" },
    },
    {
      alias: "O2",
      objectId: "obj-2",
      revision: "rev-2",
      type: "claim",
      title: "Claim",
      bodyExcerpt: "",
      details: { kind: "none" },
      origin: { type: "user" },
    },
    {
      alias: "O3",
      objectId: "obj-3",
      revision: "rev-3",
      type: "evidence",
      title: "Evidence",
      bodyExcerpt: "",
      details: { kind: "evidence", evidence: { sourceKind: "other" } },
      origin: { type: "ai" },
    },
  ],
  relations: [
    {
      alias: "R1",
      relationId: "rel-1",
      revision: "rel-rev-1",
      sourceAlias: "O1",
      targetAlias: "O2",
      type: "supports",
      reviewStatus: "unreviewed",
      origin: { type: "ai" },
    },
  ],
};

describe("mapReviewDraftToThinkingReview", () => {
  it("maps aliases to ids, revisions, titles, and relation endpoints", () => {
    const draft: ThinkingReviewDraft = {
      summary: "One gap",
      findings: [
        {
          kind: "missing_evidence",
          targets: [{ kind: "object", alias: "O2" }],
          explanation: "The claim has no evidence.",
          suggestedAction: "Add evidence.",
        },
        {
          kind: "weak_relation",
          targets: [{ kind: "relation", alias: "R1" }],
          explanation: "The relation has not been reviewed.",
        },
      ],
    };
    const review = mapReviewDraftToThinkingReview(draft, context);
    expect(review.scope).toEqual(context.scope);
    expect(review.reviewed.objects).toHaveLength(3);
    expect(review.reviewed.relations).toHaveLength(1);
    expect(review.findings).toHaveLength(2);
    expect(review.findings[0]?.targets[0]).toMatchObject({
      kind: "object",
      objectId: "obj-2",
      revision: "rev-2",
      title: "Claim",
    });
    expect(review.findings[1]?.targets[0]).toMatchObject({
      kind: "relation",
      relationId: "rel-1",
      revision: "rel-rev-1",
      sourceTitle: "Question",
      targetTitle: "Claim",
    });
  });

  it("drops unknown aliases instead of inventing ids", () => {
    const review = mapReviewDraftToThinkingReview(
      {
        summary: "",
        findings: [
          {
            kind: "missing_evidence",
            targets: [{ kind: "object", alias: "O9" }],
            explanation: "Unknown.",
          },
        ],
      },
      context,
    );
    expect(review.findings).toEqual([]);
  });

  it("drops kind/target mismatches", () => {
    const review = mapReviewDraftToThinkingReview(
      {
        summary: "",
        findings: [
          {
            kind: "weak_relation",
            targets: [{ kind: "object", alias: "O1" }],
            explanation: "Wrong target kind.",
          },
          {
            kind: "unsupported_claim",
            targets: [{ kind: "relation", alias: "R1" }],
            explanation: "Wrong target kind.",
          },
        ],
      },
      context,
    );
    expect(review.findings).toEqual([]);
  });

  it("caps at three findings and deduplicates stable keys", () => {
    const finding = {
      kind: "missing_evidence" as const,
      targets: [{ kind: "object" as const, alias: "O2" }],
      explanation: "No evidence.",
    };
    const review = mapReviewDraftToThinkingReview(
      {
        summary: "",
        findings: [finding, finding, finding, finding],
      },
      context,
    );
    expect(review.findings).toHaveLength(1);

    const distinct = mapReviewDraftToThinkingReview(
      {
        summary: "",
        findings: [
          finding,
          { ...finding, targets: [{ kind: "object", alias: "O1" }] },
          { ...finding, targets: [{ kind: "object", alias: "O3" }] },
          {
            kind: "open_question",
            targets: [{ kind: "object", alias: "O1" }],
            explanation: "Still open.",
          },
        ],
      },
      context,
    );
    expect(distinct.findings).toHaveLength(3);
  });
});
