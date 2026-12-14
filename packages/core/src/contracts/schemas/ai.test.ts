import { describe, expect, it } from "vitest";
import { aiContextSchema } from "./ai.js";

const context = {
  board: {
    id: "11111111-1111-4111-8111-111111111111",
    title: "Board",
    revision: "22222222-2222-4222-8222-222222222222",
  },
  scopeKind: "inquiry" as const,
  selectedObjects: [
    {
      id: "33333333-3333-4333-8333-333333333333",
      revision: "44444444-4444-4444-8444-444444444444",
      includedAs: "root" as const,
      type: "question" as const,
      title: "What should we test?",
      bodyExcerpt: "The framing question.",
      details: { kind: "question" as const, status: "open" as const },
      origin: { type: "user" as const },
    },
  ],
  relatedObjects: [],
  relations: [],
  recentMessages: [],
};

describe("aiContextSchema", () => {
  it("keeps inclusion roles in the model context", () => {
    const parsed = aiContextSchema.parse(context);
    expect(parsed.selectedObjects[0]?.includedAs).toBe("root");
  });

  it("rejects unknown inclusion roles", () => {
    expect(() =>
      aiContextSchema.parse({
        ...context,
        selectedObjects: [
          { ...context.selectedObjects[0], includedAs: "unknown" },
        ],
      }),
    ).toThrow();
  });
});
