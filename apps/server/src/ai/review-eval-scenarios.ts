import type {
  ReviewContext,
  ReviewFindingKind,
  ReviewObjectContext,
  ReviewRelationContext,
} from "@thinking/core";

export interface ReviewEvalScenario {
  id: string;
  title: string;
  context: ReviewContext;
  expectedKinds: ReviewFindingKind[];
  expectNoFindings?: boolean;
}

const BOARD_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ROOT_ID = "11111111-1111-4111-8111-111111111111";
const CLAIM_B_ID = "22222222-2222-4222-8222-222222222222";
const HYPOTHESIS_ID = "33333333-3333-4333-8333-333333333333";
const EVIDENCE_ID = "44444444-4444-4444-8444-444444444444";
const QUESTION_ID = "55555555-5555-4555-8555-555555555555";

function object(
  alias: string,
  objectId: string,
  type: ReviewObjectContext["type"],
  title: string,
  bodyExcerpt: string,
): ReviewObjectContext {
  const details =
    type === "question"
      ? ({ kind: "question", status: "open" } as const)
      : type === "hypothesis"
        ? ({ kind: "hypothesis", status: "untested" } as const)
        : type === "conclusion"
          ? ({ kind: "conclusion", status: "tentative" } as const)
          : type === "evidence"
            ? ({
                kind: "evidence",
                evidence: { sourceKind: "other" },
              } as const)
            : ({ kind: "none" } as const);
  return {
    alias,
    objectId,
    revision: `${objectId}-rev`,
    type,
    title,
    bodyExcerpt,
    details,
    origin: { type: "user" },
  };
}

function relation(
  alias: string,
  relationId: string,
  sourceAlias: string,
  targetAlias: string,
  type: ReviewRelationContext["type"],
  reviewStatus: ReviewRelationContext["reviewStatus"],
): ReviewRelationContext {
  return {
    alias,
    relationId,
    revision: `${relationId}-rev`,
    sourceAlias,
    targetAlias,
    type,
    reviewStatus,
    origin: { type: "ai" },
  };
}

function context(
  scope: ReviewContext["scope"],
  objects: ReviewObjectContext[],
  relations: ReviewRelationContext[],
): ReviewContext {
  return {
    board: {
      id: BOARD_ID,
      title: "Evaluation board",
      revision: "board-eval-rev",
    },
    scope,
    objects,
    relations,
  };
}

const claimRoot = object(
  "O1",
  ROOT_ID,
  "claim",
  "The feature improves thinking quality",
  "Assumes the feature helps users notice gaps.",
);

const claimB = object(
  "O2",
  CLAIM_B_ID,
  "claim",
  "The feature adds too much noise",
  "Assumes extra AI suggestions increase cognitive load.",
);

const hypothesis = object(
  "O2",
  HYPOTHESIS_ID,
  "hypothesis",
  "Users will review AI findings regularly",
  "No user study supports this assumption.",
);

const conclusion = object(
  "O1",
  ROOT_ID,
  "conclusion",
  "Ship the review feature",
  "Depends on regular user review.",
);

const evidence = object(
  "O2",
  EVIDENCE_ID,
  "evidence",
  "Interview notes",
  "A few participants mentioned review fatigue.",
);

const question = object(
  "O1",
  QUESTION_ID,
  "question",
  "Can the review feature reduce missed assumptions?",
  "Core product question.",
);

const linkedClaim = object(
  "O2",
  ROOT_ID,
  "claim",
  "The review feature can surface unsupported claims",
  "Depends on structural relations.",
);

const linkedEvidence = object(
  "O3",
  EVIDENCE_ID,
  "evidence",
  "Prototype feedback",
  "Users found two unsupported claims.",
);

export const REVIEW_EVAL_SCENARIOS: ReviewEvalScenario[] = [
  {
    id: "unsupported-claim",
    title: "Claim with no support relations",
    expectedKinds: ["unsupported_claim", "missing_evidence"],
    context: context(
      { kind: "inquiry", rootObjectIds: [ROOT_ID] },
      [claimRoot],
      [],
    ),
  },
  {
    id: "contradicting-claims",
    title: "Two claims with a contradiction relation",
    expectedKinds: ["contradiction"],
    context: context(
      { kind: "inquiry", rootObjectIds: [ROOT_ID] },
      [claimRoot, claimB],
      [
        relation(
          "R1",
          "66666666-6666-4666-8666-666666666666",
          "O1",
          "O2",
          "contradicts",
          "unreviewed",
        ),
      ],
    ),
  },
  {
    id: "hidden-assumption",
    title: "Conclusion depends on an untested hypothesis",
    expectedKinds: ["hidden_assumption", "open_question"],
    context: context(
      { kind: "inquiry", rootObjectIds: [ROOT_ID] },
      [conclusion, hypothesis],
      [
        relation(
          "R1",
          "77777777-7777-4777-8777-777777777777",
          "O1",
          "O2",
          "depends_on",
          "unreviewed",
        ),
      ],
    ),
  },
  {
    id: "orphan-evidence",
    title: "Evidence is not connected to a claim",
    expectedKinds: ["missing_evidence", "unsupported_claim"],
    context: context(
      { kind: "inquiry", rootObjectIds: [ROOT_ID] },
      [claimRoot, evidence],
      [],
    ),
  },
  {
    id: "coherent-chain",
    title: "Question, claim, and evidence are linked coherently",
    expectNoFindings: true,
    expectedKinds: [],
    context: context(
      { kind: "inquiry", rootObjectIds: [QUESTION_ID] },
      [question, linkedClaim, linkedEvidence],
      [
        relation(
          "R1",
          "88888888-8888-4888-8888-888888888888",
          "O2",
          "O1",
          "part_of",
          "endorsed",
        ),
        relation(
          "R2",
          "99999999-9999-4999-8999-999999999999",
          "O3",
          "O2",
          "supports",
          "endorsed",
        ),
      ],
    ),
  },
];
