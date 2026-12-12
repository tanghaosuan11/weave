import { describe, expect, it } from "vitest";
import { reviewContextSchema } from "@thinking/core";
import { REVIEW_EVAL_SCENARIOS } from "./review-eval-scenarios.js";

describe("review eval scenarios", () => {
  it.each(REVIEW_EVAL_SCENARIOS.map((scenario) => [scenario.id, scenario]))(
    "keeps %s valid against the review context schema",
    (_id, scenario) => {
      const parsed = reviewContextSchema.safeParse(scenario.context);
      expect(parsed.success).toBe(true);
      if (!parsed.success) return;

      const objectIds = new Set(
        scenario.context.objects.map((object) => object.objectId),
      );
      const aliases = new Set(
        scenario.context.objects.map((object) => object.alias),
      );
      for (const relation of scenario.context.relations) {
        expect(aliases.has(relation.sourceAlias)).toBe(true);
        expect(aliases.has(relation.targetAlias)).toBe(true);
      }
      for (const objectId of rootIds(scenario.context.scope)) {
        expect(objectIds.has(objectId)).toBe(true);
      }
      if (scenario.expectNoFindings) {
        expect(scenario.expectedKinds).toEqual([]);
      }
    },
  );
});

function rootIds(
  scope: (typeof REVIEW_EVAL_SCENARIOS)[number]["context"]["scope"],
): string[] {
  return scope.kind === "inquiry" ? scope.rootObjectIds : scope.objectIds;
}
