import { describe, expect, it } from "vitest";
import type {
  AIReviewHttpRequest,
  AITurnHttpRequest,
  AnswerAuditHttpRequest,
  ComparisonHttpRequest,
  DiscussionCrystallizationHttpRequest,
  DiscussionSummaryHttpRequest,
  DiscussionSynthesisHttpRequest,
  DecisionAnalysisHttpRequest,
  ObjectExtractionHttpRequest,
  ObjectUpdateExtractionHttpRequest,
  ReviewContext,
} from "@thinking/core";
import { createAIOrchestrator } from "./orchestration.js";
import type { LLMProvider } from "./provider/openai-compatible.js";

const context: ReviewContext = {
  board: { id: "board-1", title: "Board", revision: "board-rev" },
  scope: { kind: "inquiry", rootObjectIds: ["obj-1"] },
  objects: [
    {
      alias: "O1",
      objectId: "obj-1",
      revision: "rev-1",
      type: "claim",
      title: "Claim",
      bodyExcerpt: "",
      details: { kind: "none" },
      origin: { type: "user" },
    },
  ],
  relations: [],
};

const request: AIReviewHttpRequest = {
  requestId: "request-1",
  boardId: "board-1",
  context,
};

describe("AI review orchestration", () => {
  it("maps structured findings through the review context", async () => {
    const provider: LLMProvider = {
      providerId: "fake",
      async *generate() {
        yield {
          type: "structured_output" as const,
          value: {
            summary: "One gap",
            findings: [
              {
                kind: "unsupported_claim",
                targets: [{ kind: "object", alias: "O1" }],
                explanation: "No support.",
              },
            ],
          },
        };
      },
    };
    const orchestrator = createAIOrchestrator(provider);
    const review = await orchestrator.review(request);
    expect(review.findings).toHaveLength(1);
    expect(review.findings[0]?.targets[0]).toMatchObject({
      kind: "object",
      objectId: "obj-1",
      revision: "rev-1",
    });
  });

  it("sends alias-only context to the provider", async () => {
    let captured: unknown = null;
    const provider: LLMProvider = {
      providerId: "fake",
      async *generate(input) {
        captured = input.context;
        yield {
          type: "structured_output" as const,
          value: { summary: "", findings: [] },
        };
      },
    };
    const orchestrator = createAIOrchestrator(provider);
    await orchestrator.review(request);
    const serialized = JSON.stringify(captured);
    expect(serialized).toContain("O1");
    expect(serialized).not.toContain("objectId");
    expect(serialized).not.toContain("revision");
  });

  it("audits answers against alias-only context and drops invented quotes", async () => {
    let captured: unknown = null;
    const provider: LLMProvider = {
      providerId: "fake",
      async *generate(input) {
        captured = input.context;
        yield {
          type: "structured_output" as const,
          value: {
            claims: [
              {
                text: "METR found a 19% slowdown",
                provenance: { kind: "board", objectAliases: ["O1"] },
              },
              {
                text: "METR proved AI is always slower",
                provenance: { kind: "board", objectAliases: ["O9"] },
              },
              {
                text: "This combines two cards",
                provenance: { kind: "inference", basedOnAliases: ["O1"] },
              },
            ],
          },
        };
      },
    };
    const request: AnswerAuditHttpRequest = {
      requestId: "audit-1",
      boardId: "board-1",
      answer:
        "METR found a 19% slowdown. This combines two cards.",
      objects: [
        {
          alias: "O1",
          objectId: "obj-1",
          revision: "rev-1",
          type: "hypothesis",
          title: "METR 2025",
          bodyExcerpt: "19% slowdown",
          details: {
            kind: "hypothesis",
            status: "untested",
            verificationPlan: {
              measures: ["Net task completion time", "Review and rework time"],
            },
          },
          annotations: [
            {
              text: "Approved annotation shown to the answering model.",
              origin: { type: "user" },
              createdAt: 1,
            },
          ],
        },
      ],
    };
    const orchestrator = createAIOrchestrator(provider);
    const audit = await orchestrator.auditAnswer(request);
    const serialized = JSON.stringify(captured);
    expect(serialized).toContain("O1");
    expect(serialized).toContain("Net task completion time");
    expect(serialized).toContain("Approved annotation shown to the answering model.");
    expect(serialized).not.toContain("objectId");
    expect(serialized).not.toContain("revision");
    expect(audit.claims).toHaveLength(2);
    expect(audit.claims[0]?.provenance).toMatchObject({
      kind: "board",
      objects: [{ objectId: "obj-1", revision: "rev-1" }],
    });
    expect(audit.claims[1]?.provenance).toMatchObject({
      kind: "inference",
      basedOn: [{ objectId: "obj-1" }],
    });
  });

  it("normalizes inference claims citing more than three aliases", async () => {
    const provider: LLMProvider = {
      providerId: "fake",
      async *generate() {
        yield {
          type: "structured_output" as const,
          value: {
            claims: [
              {
                text: "Combined claim",
                provenance: {
                  kind: "inference",
                  basedOnAliases: ["O1", "O2", "O3", "O4", "O5"],
                },
              },
            ],
          },
        };
      },
    };
    const auditRequest: AnswerAuditHttpRequest = {
      requestId: "audit-many-aliases",
      boardId: "board-1",
      answer: "Combined claim",
      objects: ["O1", "O2", "O3", "O4", "O5"].map((alias, index) => ({
        alias,
        objectId: `obj-${index + 1}`,
        revision: `rev-${index + 1}`,
        type: "evidence" as const,
        title: `Evidence ${index + 1}`,
        bodyExcerpt: "Body",
        details: {
          kind: "evidence" as const,
          evidence: { sourceKind: "other" as const },
        },
      })),
    };
    const orchestrator = createAIOrchestrator(provider);
    const audit = await orchestrator.auditAnswer(auditRequest);
    expect(audit.claims).toHaveLength(1);
    expect(audit.claims[0]?.provenance).toMatchObject({
      kind: "inference",
      basedOn: [
        { objectId: "obj-1" },
        { objectId: "obj-2" },
        { objectId: "obj-3" },
        { objectId: "obj-4" },
        { objectId: "obj-5" },
      ],
    });
  });

  it("extracts flat objects and repairs one invalid output", async () => {
    let calls = 0;
    const provider: LLMProvider = {
      providerId: "fake",
      async *generate() {
        calls += 1;
        if (calls === 1) {
          yield {
            type: "structured_output" as const,
            value: { items: [{ type: "claim" }] },
          };
          return;
        }
        yield {
          type: "structured_output" as const,
          value: {
            items: [
              {
                type: "claim",
                title: "Tool cost",
                body: "More tools can increase choice cost.",
              },
            ],
          },
        };
      },
    };
    const extractionRequest: ObjectExtractionHttpRequest = {
      requestId: "extract-1",
      boardId: "board-1",
      sourceText: "More tools can increase choice cost.",
    };
    const orchestrator = createAIOrchestrator(provider);
    const result = await orchestrator.extractObjects(extractionRequest);
    expect(calls).toBe(2);
    expect(result.items).toHaveLength(1);
    expect(result.items[0]?.title).toBe("Tool cost");
  });

  it("does not send existing object ids to extraction", async () => {
    let captured: unknown = null;
    const provider: LLMProvider = {
      providerId: "fake",
      async *generate(input) {
        captured = input.context;
        yield {
          type: "structured_output" as const,
          value: {
            items: [{ type: "note", title: "New note", body: "Body" }],
          },
        };
      },
    };
    const orchestrator = createAIOrchestrator(provider);
    await orchestrator.extractObjects({
      requestId: "extract-2",
      boardId: "board-1",
      sourceText: "A thought",
      existingObjects: [
        {
          objectId: "obj-1",
          type: "claim",
          title: "Existing claim",
        },
      ],
    });
    const serialized = JSON.stringify(captured);
    expect(serialized).toContain("Existing claim");
    expect(serialized).not.toContain("obj-1");
  });

  it("extracts relations by item index and repairs one invalid output", async () => {
    let calls = 0;
    let captured: unknown = null;
    const provider: LLMProvider = {
      providerId: "fake",
      async *generate(input) {
        calls += 1;
        captured = input.context;
        if (calls === 1) {
          yield {
            type: "structured_output" as const,
            value: {
              relations: [
                {
                  source: { kind: "extracted", index: 0 },
                  target: { kind: "extracted", index: 9 },
                  type: "supports",
                },
              ],
            },
          };
          return;
        }
        yield {
          type: "structured_output" as const,
          value: {
            relations: [
              {
                source: { kind: "extracted", index: 0 },
                target: { kind: "extracted", index: 1 },
                type: "supports",
                statement: "The evidence supports the claim.",
              },
            ],
          },
        };
      },
    };
    const orchestrator = createAIOrchestrator(provider);
    const result = await orchestrator.extractRelations({
      requestId: "relations-1",
      boardId: "board-1",
      sourceText: "A claim with evidence.",
      items: [
        { type: "claim", title: "Claim", body: "The claim." },
        { type: "evidence", title: "Evidence", body: "The evidence." },
      ],
    });

    expect(calls).toBe(2);
    expect(result.relations).toHaveLength(1);
    expect(result.relations[0]).toMatchObject({
      source: { kind: "extracted", index: 0 },
      target: { kind: "extracted", index: 1 },
      type: "supports",
    });
    const serialized = JSON.stringify(captured);
    expect(serialized).toContain('"index":0');
    expect(serialized).toContain("The evidence.");
    expect(serialized).not.toContain("objectId");
  });

  it("accepts an empty relation extraction", async () => {
    const provider: LLMProvider = {
      providerId: "fake",
      async *generate() {
        yield {
          type: "structured_output" as const,
          value: { relations: [] },
        };
      },
    };
    const orchestrator = createAIOrchestrator(provider);
    const result = await orchestrator.extractRelations({
      requestId: "relations-2",
      boardId: "board-1",
      items: [{ type: "note", title: "Loose note", body: "No clear link." }],
    });
    expect(result.relations).toEqual([]);
  });

  it("lets relations target existing objects without exposing ids", async () => {
    let captured: unknown = null;
    const provider: LLMProvider = {
      providerId: "fake",
      async *generate(input) {
        captured = input.context;
        yield {
          type: "structured_output" as const,
          value: {
            relations: [
              {
                source: { kind: "extracted", index: 0 },
                target: { kind: "existing", index: 0 },
                type: "supports",
              },
            ],
          },
        };
      },
    };
    const orchestrator = createAIOrchestrator(provider);
    const result = await orchestrator.extractRelations({
      requestId: "relations-3",
      boardId: "board-1",
      sourceText: "New evidence.",
      items: [
        { type: "evidence", title: "New evidence", body: "Observed today." },
      ],
      existingObjects: [
        {
          objectId: "object-1",
          type: "claim",
          title: "Existing claim",
          bodyExcerpt: "Existing body.",
        },
      ],
    });

    expect(result.relations[0]).toMatchObject({
      source: { kind: "extracted", index: 0 },
      target: { kind: "existing", index: 0 },
    });
    const serialized = JSON.stringify(captured);
    expect(serialized).toContain("Existing claim");
    expect(serialized).toContain("Existing body.");
    expect(serialized).not.toContain("object-1");
    expect(serialized).not.toContain("objectId");
  });

  it("extracts additive annotations and repairs one invalid output", async () => {
    let calls = 0;
    let captured: unknown = null;
    const provider: LLMProvider = {
      providerId: "fake",
      async *generate(input) {
        calls += 1;
        captured = input.context;
        if (calls === 1) {
          yield {
            type: "structured_output" as const,
            value: {
              updates: [{ objectIndex: 12, annotation: "Out of range." }],
            },
          };
          return;
        }
        yield {
          type: "structured_output" as const,
          value: {
            updates: [
              {
                objectIndex: 0,
                annotation: "The new observation adds a caveat.",
                reason: "Nuance for the claim.",
              },
            ],
          },
        };
      },
    };
    const updateRequest: ObjectUpdateExtractionHttpRequest = {
      requestId: "updates-1",
      boardId: "board-1",
      sourceText: "A new observation adds a caveat.",
      objects: [
        {
          objectId: "object-1",
          type: "claim",
          title: "Existing claim",
          bodyExcerpt: "The existing body.",
          annotations: ["A prior AI addition."],
        },
      ],
    };
    const orchestrator = createAIOrchestrator(provider);
    const result = await orchestrator.extractUpdates(updateRequest);

    expect(calls).toBe(2);
    expect(result.updates).toHaveLength(1);
    expect(result.updates[0]).toMatchObject({
      objectIndex: 0,
      annotation: "The new observation adds a caveat.",
      reason: "Nuance for the claim.",
    });
    const serialized = JSON.stringify(captured);
    expect(serialized).toContain("Existing claim");
    expect(serialized).toContain("A prior AI addition.");
    expect(serialized).not.toContain("object-1");
    expect(serialized).not.toContain("objectId");
  });

  it("accepts an empty update extraction", async () => {
    const provider: LLMProvider = {
      providerId: "fake",
      async *generate() {
        yield {
          type: "structured_output" as const,
          value: { updates: [] },
        };
      },
    };
    const orchestrator = createAIOrchestrator(provider);
    const result = await orchestrator.extractUpdates({
      requestId: "updates-2",
      boardId: "board-1",
      sourceText: "Nothing new for existing cards.",
      objects: [
        {
          objectId: "object-1",
          type: "note",
          title: "Existing note",
          bodyExcerpt: "Body.",
        },
      ],
    });
    expect(result.updates).toEqual([]);
  });

  it("summarizes a discussion and repairs one invalid output", async () => {
    let calls = 0;
    const provider: LLMProvider = {
      providerId: "fake",
      async *generate() {
        calls += 1;
        if (calls === 1) {
          yield {
            type: "structured_output" as const,
            value: { overview: "Missing arrays" },
          };
          return;
        }
        yield {
          type: "structured_output" as const,
          value: {
            overview: "The user is testing whether Agent replaces SaaS.",
            userAsserted: [
              {
                text: "Agent may replace some SaaS",
                sourceMessageIndexes: [0],
              },
            ],
            aiSuggested: [
              {
                text: "SaaS value may shift to data and workflow control",
                sourceMessageIndexes: [1],
              },
            ],
            unresolved: [
              {
                text: "Which SaaS categories are most exposed?",
                sourceMessageIndexes: [1],
              },
            ],
          },
        };
      },
    };
    const request: DiscussionSummaryHttpRequest = {
      requestId: "summary-1",
      boardId: "board-1",
      messages: [
        {
          messageId: "m1",
          role: "user",
          content: "I think Agent may replace some SaaS.",
        },
        {
          messageId: "m2",
          role: "assistant",
          content: "That depends on where the product's value lives.",
        },
      ],
    };
    const orchestrator = createAIOrchestrator(provider);
    const result = await orchestrator.summarizeDiscussion(request);
    expect(calls).toBe(2);
    expect(result.overview).toContain("Agent replaces SaaS");
    expect(result.userAsserted).toHaveLength(1);
    expect(result.userAsserted[0]?.sourceMessageIds).toEqual(["m1"]);
    expect(result.aiSuggested).toHaveLength(1);
    expect(result.unresolved).toHaveLength(1);
  });

  it("analyzes a decision frame and repairs one invalid output", async () => {
    let calls = 0;
    const provider: LLMProvider = {
      providerId: "fake",
      async *generate() {
        calls += 1;
        if (calls === 1) {
          yield {
            type: "structured_output" as const,
            value: { summary: "Missing arrays" },
          };
          return;
        }
        yield {
          type: "structured_output" as const,
          value: {
            summary: "Route B fits the resource-poor scenario.",
            evaluations: [
              {
                optionAlias: "O1",
                criterionAlias: "K1",
                assessment: "mixed",
                basis: "direct",
                rationale: "A has some learning value.",
                sourceAliases: ["E1"],
              },
              {
                optionAlias: "O2",
                criterionAlias: "K1",
                assessment: "favorable",
                basis: "inference",
                rationale: "B fits the evidence better.",
                sourceAliases: ["E1"],
              },
            ],
            scenarioRankings: [
              {
                scenarioAlias: "S1",
                applicable: true,
                orderedOptionAliases: ["O2", "O1"],
                rationale: "B is more robust with limited resources.",
                uncertainties: ["Teacher capacity is unknown."],
                sourceAliases: ["E1"],
              },
            ],
            rules: [
              {
                id: "R1",
                when: {
                  scenarioAliases: ["S1"],
                  conditionText: "Resources are limited.",
                },
                then: { optionAliases: ["O2"], mode: "single" },
                uncertainties: ["Sampling accuracy is unknown."],
                sourceAliases: ["E1"],
              },
            ],
            missingEvidence: [],
            assumptions: ["The evidence card is current."],
          },
        };
      },
    };
    const request: DecisionAnalysisHttpRequest = {
      requestId: "decision-analysis-1",
      decisionId: "decision-1",
      frameRevision: "frame-rev-1",
      title: "Which route?",
      question: {
        type: "question",
        title: "Which route?",
        bodyExcerpt: "",
        tags: [],
      },
      options: [
        {
          alias: "O1",
          type: "note",
          title: "Route A",
          bodyExcerpt: "",
          tags: ["option"],
        },
        {
          alias: "O2",
          type: "note",
          title: "Route B",
          bodyExcerpt: "",
          tags: ["option"],
        },
      ],
      criteria: [
        {
          alias: "K1",
          type: "note",
          title: "Learning",
          bodyExcerpt: "",
          tags: ["criterion"],
        },
      ],
      scenarios: [
        {
          alias: "S1",
          type: "note",
          title: "Resource-poor",
          bodyExcerpt: "",
          tags: ["scenario"],
        },
      ],
      evidence: [
        {
          alias: "E1",
          type: "evidence",
          title: "Evidence",
          bodyExcerpt: "",
          tags: ["evidence"],
        },
      ],
      composition: "alternatives",
    };
    const orchestrator = createAIOrchestrator(provider);
    const analysis = await orchestrator.analyzeDecision(request);
    expect(calls).toBe(2);
    expect(analysis.evaluations).toHaveLength(2);
    expect(analysis.scenarioRankings[0]?.orderedOptionAliases).toEqual([
      "O2",
      "O1",
    ]);
    expect(analysis.rules[0]?.then.optionAliases).toEqual(["O2"]);
  });

  it("tells the summary model to keep instructions out of user assertions", async () => {
    let systemPrompt = "";
    const provider: LLMProvider = {
      providerId: "fake",
      async *generate(input) {
        systemPrompt = input.systemPrompt;
        yield {
          type: "structured_output" as const,
          value: {
            overview: "The user asked for a three-point answer.",
            userAsserted: [],
            aiSuggested: [],
            unresolved: [],
          },
        };
      },
    };
    const orchestrator = createAIOrchestrator(provider);
    const summary = await orchestrator.summarizeDiscussion({
      requestId: "summary-instructions",
      boardId: "board-1",
      messages: [
        {
          messageId: "m1",
          role: "user",
          content: "Compare these three sources in three points.",
        },
      ],
    });

    expect(summary.userAsserted).toEqual([]);
    expect(systemPrompt).toContain(
      "Do NOT put instructions to the assistant in userAsserted",
    );
    expect(systemPrompt).toContain(
      "does the user assert something about the world",
    );
  });

  it("synthesizes a discussion and repairs one invalid output", async () => {
    let calls = 0;
    const provider: LLMProvider = {
      providerId: "fake",
      async *generate() {
        calls += 1;
        if (calls === 1) {
          yield {
            type: "structured_output" as const,
            value: { items: [] },
          };
          return;
        }
        yield {
          type: "structured_output" as const,
          value: {
            items: [
              {
                type: "claim",
                title: "Agent changes SaaS",
                body: "It changes the interaction model.",
                sourceMessageIndexes: [0],
              },
            ],
            relations: [],
            openQuestions: [
              {
                text: "Which SaaS categories are exposed?",
                sourceMessageIndexes: [1],
              },
            ],
          },
        };
      },
    };
    const request: DiscussionSynthesisHttpRequest = {
      requestId: "synthesis-1",
      boardId: "board-1",
      discussionId: "discussion-1",
      messages: [
        { messageId: "m1", role: "user", content: "Agent may change SaaS." },
        { messageId: "m2", role: "assistant", content: "Which categories?" },
      ],
    };
    const orchestrator = createAIOrchestrator(provider);
    const result = await orchestrator.synthesizeDiscussion(request);
    expect(calls).toBe(2);
    expect(result.items).toHaveLength(1);
    expect(result.openQuestions).toHaveLength(1);
  });

  it("crystallizes a selected passage and repairs one invalid output", async () => {
    let calls = 0;
    const provider: LLMProvider = {
      providerId: "fake",
      async *generate() {
        calls += 1;
        if (calls === 1) {
          yield {
            type: "structured_output" as const,
            value: { items: [] },
          };
          return;
        }
        yield {
          type: "structured_output" as const,
          value: {
            items: [
              {
                type: "conclusion",
                title: "判断力比提问能力更难被替代",
                body: "提问可以被大规模生成再筛选，判断的最后一步必须有人承担。",
                sourceMessageIndexes: [1],
                rationale: "这段讨论已经收敛出一个明确判断。",
                assumptions: ["责任不能被完全外部化"],
                revisitWhen: "当验证与担责被完全自动化时",
              },
            ],
          },
        };
      },
    };
    const request: DiscussionCrystallizationHttpRequest = {
      requestId: "crystallize-1",
      boardId: "board-1",
      discussionId: "discussion-1",
      selectedText: "判断力比提问能力更难被替代",
      messages: [
        { messageId: "m1", role: "user", content: "判断力和提问能力哪个更难替代？" },
        { messageId: "m2", role: "assistant", content: "判断力更难替代。" },
      ],
    };
    const orchestrator = createAIOrchestrator(provider);
    const result = await orchestrator.crystallizeDiscussion(request);
    expect(calls).toBe(2);
    expect(result.items).toHaveLength(1);
    expect(result.items[0]?.rationale).toBe(
      "这段讨论已经收敛出一个明确判断。",
    );
  });

  it("compares alias-only objects and maps cited sources", async () => {
    let captured: unknown = null;
    const provider: LLMProvider = {
      providerId: "fake",
      async *generate(input) {
        captured = input.context;
        yield {
          type: "structured_output" as const,
          value: {
            summary: "The studies differ in task context.",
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
                    text: "Real tasks",
                    kind: "object",
                    sourceAliases: ["O1"],
                  },
                ],
              },
              {
                alias: "O2",
                cells: [
                  {
                    dimensionKey: "context",
                    text: "Standard tasks",
                    kind: "object",
                    sourceAliases: ["O2"],
                  },
                  {
                    dimensionKey: "limit",
                    text: "External validity",
                    kind: "inference",
                    sourceAliases: ["O2"],
                  },
                ],
              },
            ],
          },
        };
      },
    };
    const comparisonRequest: ComparisonHttpRequest = {
      requestId: "compare-1",
      boardId: "board-1",
      objects: [
        {
          alias: "O1",
          objectId: "object-1",
          revision: "rev-1",
          type: "evidence",
          title: "Study A",
          bodyExcerpt: "A",
        },
        {
          alias: "O2",
          objectId: "object-2",
          revision: "rev-2",
          type: "evidence",
          title: "Study B",
          bodyExcerpt: "B",
        },
      ],
    };
    const orchestrator = createAIOrchestrator(provider);
    const result = await orchestrator.compare(comparisonRequest);
    const serialized = JSON.stringify(captured);
    expect(serialized).toContain("O1");
    expect(serialized).not.toContain("objectId");
    expect(serialized).not.toContain("revision");
    expect(result.rows[0]?.cells[1]).toMatchObject({
      kind: "unknown",
      sources: [],
    });
    expect(result.rows[0]?.cells[0]?.sources[0]).toMatchObject({
      objectId: "object-1",
      revision: "rev-1",
    });
  });

  it("rejects a review whose board does not match its context", async () => {
    const provider: LLMProvider = {
      providerId: "fake",
      async *generate() {
        yield {
          type: "structured_output" as const,
          value: { summary: "", findings: [] },
        };
      },
    };
    const orchestrator = createAIOrchestrator(provider);
    await expect(
      orchestrator.review({ ...request, boardId: "other-board" }),
    ).rejects.toThrow(/does not match/);
  });
});

describe("AI turn finish protocol", () => {
  const turnRequest = {
    requestId: "request-1",
    mode: "answer" as const,
    prompt: "Answer this.",
    boardId: "board-1",
    discussionId: "discussion-1",
    context: {
      board: { id: "board-1", title: "Board", revision: "board-rev" },
      selectedObjects: [],
      relatedObjects: [],
      relations: [],
      recentMessages: [],
    },
  } satisfies AITurnHttpRequest;

  async function collectTurn(
    events: Array<
      | { type: "text_delta"; text: string }
      | { type: "finish"; reason: "stop" | "length" | "unexpected_eof" }
    >,
  ) {
    const provider: LLMProvider = {
      providerId: "fake",
      async *generate() {
        for (const event of events) {
          yield event;
        }
      },
    };
    const orchestrator = createAIOrchestrator(provider);
    const received: unknown[] = [];
    for await (const event of orchestrator.runTurn(turnRequest)) {
      received.push(event);
    }
    return received;
  }

  it("emits done after a normal stop finish", async () => {
    await expect(
      collectTurn([
        { type: "text_delta", text: "完整回答" },
        { type: "finish", reason: "stop" },
      ]),
    ).resolves.toEqual([
      { type: "delta", text: "完整回答" },
      { type: "done" },
    ]);
  });

  it("emits INCOMPLETE and no done for finish_reason=length", async () => {
    const events = await collectTurn([
      { type: "text_delta", text: "半句" },
      { type: "finish", reason: "length" },
    ]);
    expect(events).toHaveLength(2);
    expect(events[0]).toEqual({ type: "delta", text: "半句" });
    expect(events[1]).toMatchObject({ type: "error", code: "INCOMPLETE" });
    expect(events).not.toContainEqual({ type: "done" });
  });

  it("emits INCOMPLETE when the provider ends without a finish event", async () => {
    const events = await collectTurn([
      { type: "text_delta", text: "半句" },
    ]);
    expect(events[0]).toEqual({ type: "delta", text: "半句" });
    expect(events[1]).toMatchObject({ type: "error", code: "INCOMPLETE" });
  });
});
