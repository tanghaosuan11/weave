import { describe, expect, it } from "vitest";
import {
  computeDecisionAnalysisInputHash,
  type Decision,
  type DecisionAnalysisExtraction,
  type KnowledgeObject,
  type KnowledgeObjectType,
  type Message,
} from "@thinking/core";
import {
  DecisionAnalysisError,
  buildDecisionAnalysisRequest,
  createDecisionAnalysisService,
  mapDecisionAnalysisExtraction,
  normalizeDecisionAnalysis,
  validateDecisionAnalysis,
} from "./decision-analysis.js";

const workspaceId = "workspace-1";
const boardId = "board-1";
const questionId = "question-1";
const optionA = "option-a";
const optionB = "option-b";
const criterionId = "criterion-1";
const scenarioId = "scenario-1";
const evidenceId = "evidence-1";

function object(
  id: string,
  type: KnowledgeObjectType,
  title: string,
  revision = `rev-${id}`,
): KnowledgeObject {
  return {
    id,
    workspaceId,
    type,
    title,
    body: { format: "markdown", text: `${title} body` },
    details:
      type === "question"
        ? { kind: "question", status: "open" }
        : type === "evidence"
          ? { kind: "evidence", evidence: { sourceKind: "other" } }
          : { kind: "none" },
    tags: [],
    origin: { type: "user" },
    createdAt: 1,
    updatedAt: 1,
    revision,
  } as KnowledgeObject;
}

function makeDecision(): Decision {
  return {
    id: "decision-1",
    workspaceId,
    boardId,
    primaryDiscussionId: "discussion-1",
    title: "Which route?",
    frame: {
      questionObjectId: questionId,
      optionObjectIds: [optionA, optionB],
      criterionObjectIds: [criterionId],
      scenarioObjectIds: [scenarioId],
      evidenceObjectIds: [evidenceId],
      composition: "alternatives",
      revision: "frame-rev-1",
    },
    createdAt: 1,
    updatedAt: 1,
    revision: "decision-rev-1",
  };
}

function makeObjects(): Map<string, KnowledgeObject> {
  return new Map(
    [
      object(questionId, "question", "Which route?"),
      object(optionA, "note", "Route A"),
      object(optionB, "note", "Route B"),
      object(criterionId, "note", "Learning"),
      object(scenarioId, "note", "Resource-poor"),
      object(evidenceId, "evidence", "Evidence"),
    ].map((item) => [item.id, item]),
  );
}

function makeMessages(): Message[] {
  return [
    {
      id: "message-1",
      workspaceId,
      discussionId: "discussion-1",
      role: "user",
      content: "Which route should we use?",
      contextSnapshot: {} as never,
      status: "complete",
      createdAt: 1,
      updatedAt: 1,
      revision: "message-rev-1",
    },
  ];
}

function makeExtraction(): DecisionAnalysisExtraction {
  return {
    summary: "Route B is more robust under the stated scenario.",
    evaluations: [
      {
        optionAlias: "O1",
        criterionAlias: "K1",
        assessment: "mixed",
        basis: "direct",
        rationale: "The card supports some learning benefit.",
        sourceAliases: ["E1"],
      },
      {
        optionAlias: "O2",
        criterionAlias: "K1",
        assessment: "favorable",
        basis: "inference",
        rationale: "The evidence suggests a stronger fit.",
        sourceAliases: ["E1"],
      },
    ],
    scenarioRankings: [
      {
        scenarioAlias: "S1",
        applicable: true,
        orderedOptionAliases: ["O2", "O1"],
        rationale: "B fits the resource-poor scenario better.",
        uncertainties: ["Teacher capacity is unknown."],
        sourceAliases: ["E1"],
      },
    ],
    rules: [
      {
        id: "R1",
        when: {
          scenarioAliases: ["S1"],
          conditionText: "The school has limited resources.",
        },
        then: { optionAliases: ["O2"], mode: "single" },
        uncertainties: ["Sampling accuracy is unknown."],
        sourceAliases: ["E1"],
      },
    ],
    missingEvidence: [],
    assumptions: ["The evidence card is current."],
  };
}

function expectAnalysisInvalid(fn: () => void) {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(DecisionAnalysisError);
    expect((error as DecisionAnalysisError).code).toBe(
      "ANALYSIS_INVALID",
    );
    return;
  }
  throw new Error("Expected an ANALYSIS_INVALID decision error");
}

describe("decision analysis mapping and validation", () => {
  it("builds alias-only requests and maps them back", () => {
    const decision = makeDecision();
    const objects = makeObjects();
    const { request, aliasMap } = buildDecisionAnalysisRequest(
      decision,
      { getObject: (id) => objects.get(id) ?? null },
    );

    expect(request.options.map((item) => item.alias)).toEqual(["O1", "O2"]);
    expect(request.criteria[0]?.alias).toBe("K1");
    expect(request.scenarios[0]?.alias).toBe("S1");
    expect(request.evidence[0]?.alias).toBe("E1");
    expect(aliasMap.get("O1")?.objectId).toBe(optionA);

    const analysis = mapDecisionAnalysisExtraction(
      makeExtraction(),
      aliasMap,
    );
    expect(analysis.evaluations).toHaveLength(2);
    expect(analysis.evaluations[0]).toMatchObject({
      optionId: optionA,
      criterionId,
      assessment: "mixed",
      sourceRefs: [{ objectId: evidenceId, revision: `rev-${evidenceId}` }],
    });
    expect(analysis.rules[0]?.then.optionIds).toEqual([optionB]);
    expect(() => validateDecisionAnalysis(decision, analysis)).not.toThrow();
    expect(validateDecisionAnalysis(decision, analysis)).toEqual([]);
  });

  it("rejects a missing option-criterion cell", () => {
    const decision = makeDecision();
    const objects = makeObjects();
    const { aliasMap } = buildDecisionAnalysisRequest(decision, {
      getObject: (id) => objects.get(id) ?? null,
    });
    const extraction = makeExtraction();
    extraction.evaluations = extraction.evaluations.slice(0, 1);
    const analysis = mapDecisionAnalysisExtraction(extraction, aliasMap);

    expectAnalysisInvalid(() =>
      validateDecisionAnalysis(decision, analysis),
    );
  });

  it("rejects an unknown alias", () => {
    const decision = makeDecision();
    const objects = makeObjects();
    const { aliasMap } = buildDecisionAnalysisRequest(decision, {
      getObject: (id) => objects.get(id) ?? null,
    });
    const extraction = makeExtraction();
    extraction.evaluations[0]!.optionAlias = "O9";

    expectAnalysisInvalid(() =>
      mapDecisionAnalysisExtraction(extraction, aliasMap),
    );
  });

  it("downgrades an unsourced direct evaluation to unknown", () => {
    const decision = makeDecision();
    const objects = makeObjects();
    const { aliasMap } = buildDecisionAnalysisRequest(decision, {
      getObject: (id) => objects.get(id) ?? null,
    });
    const extraction = makeExtraction();
    extraction.evaluations[0]!.sourceAliases = [];
    const analysis = mapDecisionAnalysisExtraction(extraction, aliasMap);
    const normalized = normalizeDecisionAnalysis(analysis);

    expect(normalized.analysis.evaluations[0]).toMatchObject({
      assessment: "unknown",
      basis: "unknown",
    });
    expect(normalized.warnings).toHaveLength(1);
    expect(() =>
      validateDecisionAnalysis(decision, normalized.analysis),
    ).not.toThrow();
  });

  it("rejects an incomplete scenario ranking", () => {
    const decision = makeDecision();
    const objects = makeObjects();
    const { aliasMap } = buildDecisionAnalysisRequest(decision, {
      getObject: (id) => objects.get(id) ?? null,
    });
    const extraction = makeExtraction();
    extraction.scenarioRankings[0]!.orderedOptionAliases = ["O1"];
    const analysis = mapDecisionAnalysisExtraction(extraction, aliasMap);

    expectAnalysisInvalid(() =>
      validateDecisionAnalysis(decision, analysis),
    );
  });

  it("changes inputHash when a frame object revision changes", async () => {
    const decision = makeDecision();
    const objects = makeObjects();
    const first = buildDecisionAnalysisRequest(decision, {
      getObject: (id) => objects.get(id) ?? null,
    });
    const firstHash = await computeDecisionAnalysisInputHash({
      decisionId: decision.id,
      frameRevision: decision.frame.revision,
      composition: decision.frame.composition,
      members: first.members,
      sourceMessageIds: ["message-1"],
    });

    const changedObjects = new Map(objects);
    changedObjects.set(
      evidenceId,
      object(evidenceId, "evidence", "Evidence", "rev-evidence-changed"),
    );
    const second = buildDecisionAnalysisRequest(decision, {
      getObject: (id) => changedObjects.get(id) ?? null,
    });
    const secondHash = await computeDecisionAnalysisInputHash({
      decisionId: decision.id,
      frameRevision: decision.frame.revision,
      composition: decision.frame.composition,
      members: second.members,
      sourceMessageIds: ["message-1"],
    });

    expect(firstHash).not.toBe(secondHash);
  });

  it("rejects a stale frame before calling the model", async () => {
    const decision = makeDecision();
    const objects = makeObjects();
    let called = false;
    const analyze = createDecisionAnalysisService({
      getDecision: () => decision,
      getObject: (id) => objects.get(id) ?? null,
      listMessages: () => makeMessages(),
      analyze: async () => {
        called = true;
        return makeExtraction();
      },
    });

    await expect(
      analyze({
        requestId: "req-1",
        decisionId: decision.id,
        expectedFrameRevision: "stale-frame",
      }),
    ).rejects.toMatchObject({ code: "STALE_FRAME" });
    expect(called).toBe(false);
  });

  it("returns a mapped draft", async () => {
    const decision = makeDecision();
    const objects = makeObjects();
    const analyze = createDecisionAnalysisService({
      getDecision: () => decision,
      getObject: (id) => objects.get(id) ?? null,
      listMessages: () => makeMessages(),
      analyze: async () => makeExtraction(),
    });

    const draft = await analyze({
      requestId: "req-1",
      decisionId: decision.id,
      expectedFrameRevision: decision.frame.revision,
    });

    expect(draft.decisionId).toBe(decision.id);
    expect(draft.frameRevision).toBe(decision.frame.revision);
    expect(draft.inputHash).toHaveLength(64);
    expect(draft.inputSnapshot.sourceUserMessageIds).toEqual(["message-1"]);
    expect(draft.inputSnapshot.members).toHaveLength(6);
    expect(draft.analysis.evaluations).toHaveLength(2);
    expect(draft.warnings).toEqual([]);
  });
});
