import { describe, expect, it } from "vitest";
import { aiContextSchema, resolvedAiTurnHttpRequestSchema } from "./ai.js";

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
      tags: ["root-question"],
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

  it("keeps user tags as object metadata", () => {
    const parsed = aiContextSchema.parse(context);
    expect(parsed.selectedObjects[0]?.tags).toEqual(["root-question"]);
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

  it("accepts a long explicit reference excerpt", () => {
    const base = context.selectedObjects[0]!;
    const parsed = aiContextSchema.parse({
      ...context,
      selectedObjects: [
        { ...base, bodyExcerpt: "x".repeat(100_000) },
      ],
    });
    expect(parsed.selectedObjects[0]?.bodyExcerpt.length).toBe(100_000);
  });

  it("rejects direct context on HTTP turn requests", () => {
    expect(() =>
      resolvedAiTurnHttpRequestSchema.parse({
        requestId: "request-1",
        mode: "answer",
        prompt: "Hi",
        boardId: "11111111-1111-4111-8111-111111111111",
        discussionId: "22222222-2222-4222-8222-222222222222",
        context,
      }),
    ).toThrow();
  });

  it("requires a server-owned assistant message on resolved turn requests", () => {
    const base = {
      requestId: "request-1",
      mode: "answer",
      prompt: "Hi",
      boardId: "11111111-1111-4111-8111-111111111111",
      discussionId: "22222222-2222-4222-8222-222222222222",
      contextHash: "a".repeat(64),
      requestHash: "b".repeat(64),
    };
    expect(() => resolvedAiTurnHttpRequestSchema.parse(base)).toThrow();
    expect(
      resolvedAiTurnHttpRequestSchema.parse({
        ...base,
        assistantMessageId: "33333333-3333-4333-8333-333333333333",
      }).assistantMessageId,
    ).toBe("33333333-3333-4333-8333-333333333333");
  });

  it("accepts user-kept outcomes as working memory", () => {
    const sourceMessageId = "55555555-5555-4555-8555-555555555555";
    const parsed = aiContextSchema.parse({
      ...context,
      keptOutcomes: [
        {
          id: "66666666-6666-4666-8666-666666666666",
          revision: "rev-1",
          kind: "finding",
          text: "Short-term speed is not long-term productivity.",
          origin: { type: "ai" },
          keptBy: { type: "user" },
          keptAt: 1,
          sourceMessageIds: [sourceMessageId],
          capturedFrom: {
            kind: "summary_claim",
            summaryUpdatedAt: 1,
            coveredThroughMessageId: sourceMessageId,
            category: "userAsserted",
          },
        },
      ],
    });
    expect(parsed.keptOutcomes?.[0]?.kind).toBe("finding");
  });
});
