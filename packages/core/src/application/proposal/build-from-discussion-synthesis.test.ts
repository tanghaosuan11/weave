import { describe, expect, it } from "vitest";
import { buildProposalFromDiscussionSynthesis } from "./build-from-discussion-synthesis.js";

const messages = [
  { messageId: "m1" },
  { messageId: "m2" },
  { messageId: "m3" },
];

describe("buildProposalFromDiscussionSynthesis", () => {
  it("maps message indices to persistent sources", () => {
    const result = buildProposalFromDiscussionSynthesis({
      discussionId: "d1",
      messages,
      existingObjects: [{ objectId: "existing-1" }],
      summary: "Synthesized discussion",
      extraction: {
        items: [
          {
            type: "claim",
            title: "Agent changes SaaS",
            body: "It changes the interaction model.",
            sourceMessageIndexes: [0, 1],
          },
          {
            type: "evidence",
            title: "Cost pressure",
            body: "Operational cost matters.",
            sourceMessageIndexes: [2],
          },
        ],
        relations: [
          {
            source: { kind: "extracted", index: 1 },
            target: { kind: "extracted", index: 0 },
            type: "supports",
            sourceMessageIndexes: [2],
          },
          {
            source: { kind: "extracted", index: 0 },
            target: { kind: "existing", index: 0 },
            type: "related_to",
            sourceMessageIndexes: [1],
          },
        ],
        openQuestions: [
          {
            text: "Which SaaS categories are most exposed?",
            sourceMessageIndexes: [2],
          },
        ],
      },
    });

    expect(result.draft.operations.map((op) => op.type)).toEqual([
      "create_object",
      "place_object",
      "create_object",
      "place_object",
      "create_relation",
      "create_relation",
      "create_object",
      "place_object",
    ]);
    expect(result.operationSources["create_1"]).toEqual([
      { kind: "discussion_message", discussionId: "d1", messageId: "m1" },
      { kind: "discussion_message", discussionId: "d1", messageId: "m2" },
    ]);
    expect(result.operationSources["relation_2"]).toEqual([
      { kind: "discussion_message", discussionId: "d1", messageId: "m2" },
    ]);
    expect(result.operationSources["question_create_1"]).toEqual([
      { kind: "discussion_message", discussionId: "d1", messageId: "m3" },
    ]);
    expect(
      result.draft.operations.find(
        (operation) => operation.opId === "question_create_1",
      ),
    ).toMatchObject({
      object: { body: "Which SaaS categories are most exposed?" },
    });
  });

  it("reuses an existing object instead of creating a duplicate", () => {
    const result = buildProposalFromDiscussionSynthesis({
      discussionId: "d1",
      messages,
      existingObjects: [
        {
          objectId: "root-1",
          type: "question",
          title: "AI 时代，判断力会变得更稀缺吗？",
        },
      ],
      summary: "Synthesized discussion",
      extraction: {
        items: [
          {
            type: "question",
            title: "AI 时代，判断力会变得更稀缺吗？",
            body: "重复的根问题",
            sourceMessageIndexes: [0],
          },
          {
            type: "hypothesis",
            title: "判断力分层",
            body: "及格线被拉平，尾部判断更贵。",
            sourceMessageIndexes: [1],
          },
        ],
        relations: [
          {
            source: { kind: "extracted", index: 1 },
            target: { kind: "extracted", index: 0 },
            type: "related_to",
            sourceMessageIndexes: [1],
          },
        ],
        openQuestions: [
          {
            text: "AI 时代，判断力会变得更稀缺吗？",
            sourceMessageIndexes: [2],
          },
        ],
      },
    });

    const creates = result.draft.operations.filter(
      (op) => op.type === "create_object",
    );
    expect(creates).toHaveLength(1);
    expect(creates[0]).toMatchObject({
      object: { title: "判断力分层" },
    });
    const relation = result.draft.operations.find(
      (op) => op.type === "create_relation",
    );
    expect(relation).toMatchObject({
      target: { kind: "existing", objectId: "root-1" },
    });
  });

  it("supplements an existing object instead of dropping new content", () => {
    const result = buildProposalFromDiscussionSynthesis({
      discussionId: "d1",
      messages,
      existingObjects: [
        {
          objectId: "existing-1",
          type: "claim",
          title: "Agent changes SaaS",
          body: "It changes the interaction model.",
          annotationTexts: [],
        },
      ],
      summary: "Synthesized discussion",
      extraction: {
        items: [
          {
            type: "claim",
            title: "Agent changes SaaS",
            body: "It changes the interaction model, especially for fixed workflows.",
            sourceMessageIndexes: [1],
          },
        ],
        relations: [],
        openQuestions: [],
      },
    });

    expect(result.draft.operations).toHaveLength(1);
    expect(result.draft.operations[0]).toMatchObject({
      type: "append_object_annotation",
      target: { kind: "existing", objectId: "existing-1" },
      text: "It changes the interaction model, especially for fixed workflows.",
    });
    expect(result.operationSources.supplement_1).toEqual([
      { kind: "discussion_message", discussionId: "d1", messageId: "m2" },
    ]);
  });

  it("skips duplicate content already in the object or its annotations", () => {
    const result = buildProposalFromDiscussionSynthesis({
      discussionId: "d1",
      messages,
      existingObjects: [
        {
          objectId: "existing-1",
          type: "claim",
          title: "Agent changes SaaS",
          body: "It changes the interaction model.",
          annotationTexts: ["Fixed workflows are most exposed."],
        },
      ],
      summary: "Synthesized discussion",
      extraction: {
        items: [
          {
            type: "claim",
            title: "Agent changes SaaS",
            body: "It changes the interaction model.",
            sourceMessageIndexes: [0],
          },
          {
            type: "claim",
            title: "Agent changes SaaS",
            body: "Fixed workflows are most exposed.",
            sourceMessageIndexes: [1],
          },
          {
            type: "claim",
            title: "A distinct new claim",
            body: "This content is genuinely new.",
            sourceMessageIndexes: [2],
          },
        ],
        relations: [],
        openQuestions: [],
      },
    });

    expect(
      result.draft.operations.filter(
        (operation) => operation.type === "append_object_annotation",
      ),
    ).toHaveLength(0);
    expect(
      result.draft.operations.filter(
        (operation) => operation.type === "create_object",
      ),
    ).toHaveLength(1);
  });

  it("attaches revisit metadata to a created object", () => {
    const result = buildProposalFromDiscussionSynthesis({
      discussionId: "d1",
      messages,
      revisitsByIndex: {
        0: {
          assumptions: ["Verification stays human"],
          when: "Automated verification becomes cheap",
          rationale: "Worth keeping for later review.",
        },
      },
      summary: "Synthesized discussion",
      extraction: {
        items: [
          {
            type: "hypothesis",
            title: "Verification stays expensive",
            body: "Generation gets cheaper; verification does not.",
            sourceMessageIndexes: [0],
          },
        ],
        relations: [],
        openQuestions: [],
      },
    });

    const create = result.draft.operations.find(
      (operation) => operation.type === "create_object",
    );
    expect(create).toMatchObject({
      object: {
        revisit: {
          assumptions: ["Verification stays human"],
          when: "Automated verification becomes cheap",
          rationale: "Worth keeping for later review.",
        },
      },
    });
  });

  it("drops items without valid sources and relations that depend on them", () => {
    const result = buildProposalFromDiscussionSynthesis({
      discussionId: "d1",
      messages,
      summary: "Synthesized discussion",
      extraction: {
        items: [
          {
            type: "claim",
            title: "Unsupported item",
            body: "No real source.",
            sourceMessageIndexes: [99],
          },
          {
            type: "claim",
            title: "Supported item",
            body: "Has a source.",
            sourceMessageIndexes: [0],
          },
        ],
        relations: [
          {
            source: { kind: "extracted", index: 0 },
            target: { kind: "extracted", index: 1 },
            type: "related_to",
            sourceMessageIndexes: [0],
          },
        ],
        openQuestions: [],
      },
    });

    const creates = result.draft.operations.filter(
      (op) => op.type === "create_object",
    );
    expect(creates).toHaveLength(1);
    expect(creates[0]).toMatchObject({
      object: { title: "Supported item" },
    });
    expect(
      result.draft.operations.filter((op) => op.type === "create_relation"),
    ).toHaveLength(0);
  });

  it("deduplicates open questions against items and each other", () => {
    const result = buildProposalFromDiscussionSynthesis({
      discussionId: "d1",
      messages,
      summary: "Synthesized discussion",
      extraction: {
        items: [
          {
            type: "question",
            title: "Which SaaS categories?",
            body: "",
            sourceMessageIndexes: [0],
          },
        ],
        relations: [],
        openQuestions: [
          {
            text: "Which SaaS categories?",
            sourceMessageIndexes: [1],
          },
          {
            text: "Which SaaS categories?",
            sourceMessageIndexes: [2],
          },
        ],
      },
    });
    expect(
      result.draft.operations.filter((op) => op.type === "create_object"),
    ).toHaveLength(1);
  });

  it("keeps open questions out of card operations when disabled", () => {
    const result = buildProposalFromDiscussionSynthesis({
      discussionId: "d1",
      messages,
      summary: "Synthesized discussion",
      includeOpenQuestionCards: false,
      extraction: {
        items: [
          {
            type: "claim",
            title: "A retained claim",
            body: "Body",
            sourceMessageIndexes: [0],
          },
        ],
        relations: [],
        openQuestions: [
          {
            text: "What remains unverified?",
            sourceMessageIndexes: [1],
          },
        ],
      },
    });

    expect(
      result.draft.operations.some((op) =>
        op.opId.startsWith("question_create_"),
      ),
    ).toBe(false);
    expect(result.draft.openQuestions).toEqual([
      "What remains unverified?",
    ]);
  });

  it("rejects an empty synthesis", () => {
    expect(() =>
      buildProposalFromDiscussionSynthesis({
        discussionId: "d1",
        messages,
        summary: "Nothing",
        extraction: { items: [], relations: [], openQuestions: [] },
      }),
    ).toThrow(/no usable knowledge/);
  });
});
