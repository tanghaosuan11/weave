import { describe, expect, it } from "vitest";
import type { DecisionAnalysis } from "@thinking/core";
import {
  editedEvaluationKeys,
  evaluationEquals,
  evaluationKey,
  replaceEvaluation,
  resetEvaluation,
  type DecisionAnalysisEvaluation,
} from "./decision-analysis-edit";

function evaluation(
  optionId: string,
  overrides: Partial<DecisionAnalysisEvaluation> = {},
): DecisionAnalysisEvaluation {
  return {
    optionId,
    criterionId: "c1",
    assessment: "mixed",
    basis: "inference",
    rationale: "Original rationale.",
    sourceRefs: [
      { objectId: "e1", revision: "e-1", title: "Evidence 1" },
    ],
    ...overrides,
  };
}

function analysis(): DecisionAnalysis {
  return {
    summary: "Summary",
    evaluations: [evaluation("o1"), evaluation("o2")],
    scenarioRankings: [],
    rules: [],
    missingEvidence: [],
    assumptions: [],
  };
}

describe("decision analysis editing", () => {
  it("keys cells by option and criterion", () => {
    expect(evaluationKey(evaluation("o1"))).toBe("o1\u001fc1");
  });

  it("compares source refs without depending on order", () => {
    const left = evaluation("o1", {
      sourceRefs: [
        { objectId: "e1", revision: "e-1", title: "Evidence 1" },
        { objectId: "e2", revision: "e-2", title: "Evidence 2" },
      ],
    });
    const right = evaluation("o1", {
      sourceRefs: [
        { objectId: "e2", revision: "e-2", title: "Evidence 2" },
        { objectId: "e1", revision: "e-1", title: "Evidence 1" },
      ],
    });
    expect(evaluationEquals(left, right)).toBe(true);
  });

  it("tracks only changed cells", () => {
    const generated = analysis();
    const accepted = replaceEvaluation(
      generated,
      evaluation("o2", {
        assessment: "favorable",
        rationale: "Edited rationale.",
      }),
    );

    expect([...editedEvaluationKeys(generated, accepted)]).toEqual([
      "o2\u001fc1",
    ]);
  });

  it("replaces and restores one cell", () => {
    const generated = analysis();
    const edited = replaceEvaluation(
      generated,
      evaluation("o1", { rationale: "Edited." }),
    );
    expect(edited.evaluations[0]?.rationale).toBe("Edited.");

    const restored = resetEvaluation(edited, generated, "o1\u001fc1");
    expect(restored.evaluations[0]?.rationale).toBe(
      "Original rationale.",
    );
    expect([...editedEvaluationKeys(generated, restored)]).toEqual([]);
  });
});
