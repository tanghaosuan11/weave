import { describe, expect, it } from "vitest";
import type {
  Decision,
  DecisionAnalysis,
  DecisionAnalysisRun,
} from "../../index.js";
import {
  inspectDecisionAnalysisRun,
  type DecisionAnalysisCurrentObject,
} from "./inspect-run.js";

const evidenceRef = {
  objectId: "e1",
  revision: "e-1",
  title: "Evidence",
};

const analysis: DecisionAnalysis = {
  summary: "Route B is more robust when resources are limited.",
  evaluations: [
    {
      optionId: "o1",
      criterionId: "k1",
      assessment: "mixed",
      basis: "inference",
      rationale: "Route A has some learning value.",
      sourceRefs: [evidenceRef],
    },
    {
      optionId: "o2",
      criterionId: "k1",
      assessment: "unknown",
      basis: "unknown",
      rationale: "No local evidence.",
      sourceRefs: [],
    },
  ],
  scenarioRankings: [
    {
      scenarioId: "s1",
      applicable: true,
      orderedOptionIds: ["o2", "o1"],
      rationale: "Route B fits constrained resources.",
      uncertainties: ["Teacher capacity is unknown."],
      sourceRefs: [evidenceRef],
    },
  ],
  rules: [
    {
      id: "R1",
      when: {
        scenarioIds: ["s1"],
        conditionText: "Resources are limited.",
      },
      then: { optionIds: ["o2"], mode: "single" },
      uncertainties: [],
      sourceRefs: [evidenceRef],
    },
  ],
  missingEvidence: [
    {
      optionId: "o2",
      criterionId: "k1",
      reason: "No local evidence.",
    },
  ],
  assumptions: ["The evidence card is current."],
};

const decision: Decision = {
  id: "decision-1",
  workspaceId: "workspace-1",
  boardId: "board-1",
  primaryDiscussionId: "discussion-1",
  title: "Which route?",
  frame: {
    questionObjectId: "q",
    optionObjectIds: ["o1", "o2"],
    criterionObjectIds: ["k1"],
    scenarioObjectIds: ["s1"],
    evidenceObjectIds: ["e1"],
    composition: "alternatives",
    revision: "frame-1",
  },
  createdAt: 1,
  updatedAt: 1,
  revision: "decision-1",
};

const run: DecisionAnalysisRun = {
  id: "run-1",
  decisionId: decision.id,
  frameRevision: "frame-1",
  inputHash: "hash-1",
  inputSnapshot: {
    frameRevision: "frame-1",
    members: [
      {
        objectId: "q",
        role: "question",
        revision: "q-1",
        title: "Which route?",
        excerpt: "",
        tags: [],
      },
      {
        objectId: "o1",
        role: "option",
        revision: "o-1",
        title: "Route A",
        excerpt: "",
        tags: [],
      },
      {
        objectId: "o2",
        role: "option",
        revision: "o-2",
        title: "Route B",
        excerpt: "",
        tags: [],
      },
      {
        objectId: "k1",
        role: "criterion",
        revision: "k-1",
        title: "Learning",
        excerpt: "",
        tags: [],
      },
      {
        objectId: "s1",
        role: "scenario",
        revision: "s-1",
        title: "Resource-poor",
        excerpt: "",
        tags: [],
      },
      {
        objectId: "e1",
        role: "evidence",
        revision: "e-1",
        title: "Evidence",
        excerpt: "",
        tags: [],
      },
    ],
    sourceUserMessageIds: ["message-1"],
  },
  generatedAnalysis: analysis,
  acceptedAnalysis: analysis,
  model: { providerId: "fake", modelId: "fake" },
  sourceUserMessageIds: ["message-1"],
  createdAt: 1,
  savedAt: 2,
  savedBy: { type: "user" },
};

function currentObjects(): Map<string, DecisionAnalysisCurrentObject> {
  return new Map(
    run.inputSnapshot.members.map((member) => [
      member.objectId,
      {
        objectId: member.objectId,
        revision: member.revision,
        title: member.title,
      },
    ]),
  );
}

describe("inspectDecisionAnalysisRun", () => {
  it("reports a fresh run and review coverage", () => {
    const inspection = inspectDecisionAnalysisRun(
      decision,
      run,
      currentObjects(),
    );

    expect(inspection.stale).toBe(false);
    expect(inspection.frameChanged).toBe(false);
    expect(inspection.changedMembers).toEqual([]);
    expect(inspection.impact.evaluations).toEqual([]);
    expect(inspection.review).toMatchObject({
      optionCount: 2,
      criterionCount: 1,
      scenarioCount: 1,
      evidenceCount: 1,
      expectedEvaluationCount: 2,
      evaluationCount: 2,
      unknownEvaluationCount: 1,
      sourcedEvaluationCount: 1,
      usedEvidenceCount: 1,
      scenarioRankingCount: 1,
      ruleCount: 1,
      evidenceGapCount: 1,
      assumptionCount: 1,
      uncertaintyCount: 1,
    });
  });

  it("marks changed evidence and the evaluations and rules that cite it", () => {
    const objects = currentObjects();
    objects.set("e1", {
      objectId: "e1",
      revision: "e-2",
      title: "Evidence updated",
    });

    const inspection = inspectDecisionAnalysisRun(decision, run, objects);

    expect(inspection.stale).toBe(true);
    expect(inspection.changedMembers).toEqual([
      {
        objectId: "e1",
        role: "evidence",
        title: "Evidence updated",
        previousRevision: "e-1",
        currentRevision: "e-2",
        kind: "changed",
      },
    ]);
    expect(inspection.impact.evaluations).toEqual([
      { optionId: "o1", criterionId: "k1" },
    ]);
    expect(inspection.impact.scenarioIds).toEqual(["s1"]);
    expect(inspection.impact.ruleIds).toEqual(["R1"]);
  });

  it("marks an object that is no longer on the board as missing", () => {
    const objects = currentObjects();
    objects.delete("e1");

    const inspection = inspectDecisionAnalysisRun(decision, run, objects);

    expect(inspection.stale).toBe(true);
    expect(inspection.changedMembers).toEqual([
      expect.objectContaining({
        objectId: "e1",
        kind: "missing",
        title: "Evidence",
      }),
    ]);
  });

  it("marks a frame revision change as stale even when objects match", () => {
    const inspection = inspectDecisionAnalysisRun(
      {
        ...decision,
        frame: { ...decision.frame, revision: "frame-2" },
      },
      run,
      currentObjects(),
    );

    expect(inspection.frameChanged).toBe(true);
    expect(inspection.stale).toBe(true);
    expect(inspection.changedMembers).toEqual([]);
    expect(inspection.impact.ruleIds).toEqual([]);
  });
});
