import { describe, expect, it } from "vitest";
import { answerAuditHttpRequestSchema } from "./answer-audit.js";

const request = {
  requestId: "request-1",
  boardId: "11111111-1111-4111-8111-111111111111",
  answer: "The verification plan measures completion time.",
  objects: [
    {
      alias: "O1",
      objectId: "22222222-2222-4222-8222-222222222222",
      revision: "rev-1",
      type: "hypothesis" as const,
      title: "Short-term slowdown",
      bodyExcerpt: "AI may slow down familiar tasks.",
      details: {
        kind: "hypothesis" as const,
        status: "untested" as const,
        verificationPlan: {
          measures: ["Net task completion time"],
        },
      },
      annotations: [
        {
          text: "Approved note.",
          origin: { type: "user" as const },
          createdAt: 1,
        },
      ],
    },
  ],
};

describe("answerAuditHttpRequestSchema", () => {
  it("accepts the object details and annotations shown to the answering model", () => {
    const parsed = answerAuditHttpRequestSchema.parse(request);
    expect(parsed.objects[0]?.details?.kind).toBe("hypothesis");
    expect(parsed.objects[0]?.annotations?.[0]?.text).toBe("Approved note.");
  });

  it("still accepts legacy audit objects without details or annotations", () => {
    const { details: _details, annotations: _annotations, ...legacy } =
      request.objects[0]!;
    const parsed = answerAuditHttpRequestSchema.parse({
      ...request,
      objects: [legacy],
    });
    expect(parsed.objects[0]?.details).toBeUndefined();
  });
});
