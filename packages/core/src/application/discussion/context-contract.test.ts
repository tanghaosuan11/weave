import { describe, expect, it } from "vitest";
import type { AIContext } from "../ports/ai.js";
import {
  CONTEXT_CONTRACT_SCHEMA_VERSION,
  isUserExplicitContextRole,
  turnStatusForFinishReason,
  type AuditRunIdentity,
  type ContextIntent,
  type ContextItem,
  type ProviderFinishReason,
  type RequestIdentity,
  type ResolvedContext,
} from "./context-contract.js";

const emptyPayload: AIContext = {
  board: { id: "board-1", title: "Test board", revision: "board-rev-1" },
  selectedObjects: [],
  relatedObjects: [],
  relations: [],
  recentMessages: [],
};

const basePolicy: ContextIntent["policy"] = {
  includeRelated: true,
  allowedRelationTypes: ["supports", "contradicts", "depends_on", "part_of", "causes", "related_to"],
  includeUnreviewedRelations: false,
  preferEndorsedRelations: true,
  crossSectionRelated: "allow_with_reason",
  explicitReferenceBudget: "full_if_fits",
};

function makeResolved(input: {
  intent: ContextIntent;
  items: ContextItem[];
  omissions?: ResolvedContext["omissions"];
}): ResolvedContext {
  return {
    schemaVersion: CONTEXT_CONTRACT_SCHEMA_VERSION,
    resolverVersion: "contract-test-v1",
    contextHash: "ctx-hash-1",
    intent: input.intent,
    items: input.items,
    relations: [],
    omissions: input.omissions ?? [],
    budget: {
      estimatedInputTokens: 100,
      availableInputTokens: 1000,
      reservedOutputTokens: 500,
      safetyMarginTokens: 50,
      estimationMethod: "test-estimate",
    },
    createdAt: 1,
    payload: emptyPayload,
  };
}

describe("discussion context contract (Phase 0)", () => {
  it("maps every provider finish reason without turning non-stop endings into complete", () => {
    const completeReason: ProviderFinishReason = "stop";
    expect(turnStatusForFinishReason(completeReason)).toBe("complete");

    const reasons: ProviderFinishReason[] = [
      "length",
      "timeout",
      "unexpected_eof",
    ];
    for (const reason of reasons) {
      expect(turnStatusForFinishReason(reason)).toBe("incomplete");
    }
    expect(turnStatusForFinishReason("cancelled")).toBe("cancelled");
    expect(turnStatusForFinishReason("content_filter")).toBe("error");
    expect(turnStatusForFinishReason("provider_error")).toBe("error");
  });

  it("distinguishes user-explicit context roles from system-derived material", () => {
    expect(isUserExplicitContextRole("root")).toBe(true);
    expect(isUserExplicitContextRole("pinned")).toBe(true);
    expect(isUserExplicitContextRole("turn_reference")).toBe(true);
    expect(isUserExplicitContextRole("related")).toBe(false);
    expect(isUserExplicitContextRole("search_result")).toBe(false);
    expect(isUserExplicitContextRole("summary")).toBe(false);
    expect(isUserExplicitContextRole("outcome")).toBe(false);
    expect(isUserExplicitContextRole("decision")).toBe(false);
  });

  it("represents branch B as isolated from a stale branch A canvas selection", () => {
    const branchAConclusionId = "object-a-conclusion";
    const branchBRootId = "object-b-root";

    // Regression fixture: even if the canvas still has branch A selected,
    // branch B's intent has no turn reference and its resolution excludes A.
    const intentB: ContextIntent = {
      boardId: "board-1",
      discussionId: "discussion-b",
      prompt: "Continue branch B.",
      scope: { kind: "inquiry", rootObjectIds: [branchBRootId] },
      pinnedObjectIds: [],
      turnReferenceIds: [],
      policy: basePolicy,
    };

    const resolvedB = makeResolved({
      intent: intentB,
      items: [
        {
          key: "root:b",
          kind: "object",
          role: "root",
          source: "user",
          reason: "Discussion scope root",
          sourceId: branchBRootId,
          objectId: branchBRootId,
          revision: "obj-rev-b",
          includedText: "Branch B question",
          originalChars: 17,
          includedChars: 17,
          truncated: false,
        },
      ],
      omissions: [
        {
          kind: "object",
          sourceId: branchAConclusionId,
          reason: "scope_filter",
        },
      ],
    });

    expect(resolvedB.intent.turnReferenceIds).toEqual([]);
    expect(
      resolvedB.items.some((item) => item.objectId === branchAConclusionId),
    ).toBe(false);
    expect(resolvedB.omissions).toContainEqual({
      kind: "object",
      sourceId: branchAConclusionId,
      reason: "scope_filter",
    });
  });

  it("supports full explicit quotes and records explicit omission ranges when budgeted", () => {
    const quoteId = "object-quote";
    const fullText = "q".repeat(30_000);

    const fullItem: ContextItem = {
      key: "turn_ref:quote",
      kind: "object",
      role: "turn_reference",
      source: "user",
      reason: "Explicitly referenced by user",
      sourceId: quoteId,
      objectId: quoteId,
      revision: "obj-rev-quote",
      includedText: fullText,
      originalChars: fullText.length,
      includedChars: fullText.length,
      truncated: false,
    };
    const fullResolved = makeResolved({
      intent: {
        boardId: "board-1",
        discussionId: "discussion-a",
        prompt: "Analyze this quote.",
        scope: { kind: "open" },
        pinnedObjectIds: [],
        turnReferenceIds: [quoteId],
        policy: basePolicy,
      },
      items: [fullItem],
    });

    expect(fullResolved.items[0]?.includedChars).toBe(30_000);
    expect(fullResolved.items[0]?.truncated).toBe(false);
    expect(fullResolved.items[0]?.omittedRanges).toBeUndefined();

    const cutAt = 12_000;
    const truncatedItem: ContextItem = {
      ...fullItem,
      includedText: fullText.slice(0, cutAt),
      includedChars: cutAt,
      truncated: true,
      omittedRanges: [{ start: cutAt, end: fullText.length }],
    };
    const truncatedResolved = makeResolved({
      intent: fullResolved.intent,
      items: [truncatedItem],
      omissions: [
        {
          kind: "object",
          sourceId: quoteId,
          reason: "token_budget",
          originalChars: fullText.length,
          omittedRanges: [{ start: cutAt, end: fullText.length }],
          representedAsDigest: false,
        },
      ],
    });

    expect(truncatedResolved.items[0]?.truncated).toBe(true);
    expect(truncatedResolved.items[0]?.omittedRanges).toEqual([
      { start: cutAt, end: fullText.length },
    ]);
    expect(truncatedResolved.omissions[0]?.reason).toBe("token_budget");
    expect(truncatedResolved.omissions[0]?.representedAsDigest).toBe(false);
  });

  it("keeps five pinned branch cards explicit and records per-item omissions", () => {
    const cards = Array.from({ length: 5 }, (_, index) => {
      const id = `object-branch-${index + 1}`;
      const text = `Branch ${index + 1} conclusion ${"x".repeat(3_999)}`;
      return { id, text };
    });
    const intent: ContextIntent = {
      boardId: "board-1",
      discussionId: "discussion-main",
      prompt: "Synthesize branch conclusions.",
      scope: { kind: "open" },
      pinnedObjectIds: cards.map((card) => card.id),
      turnReferenceIds: [],
      policy: basePolicy,
    };
    const items: ContextItem[] = cards.map((card, index) => {
      const truncated = index === cards.length - 1;
      const includedText = truncated ? card.text.slice(0, 1_200) : card.text;
      return {
        key: `pinned:${card.id}`,
        kind: "object",
        role: "pinned",
        source: "user",
        reason: "Pinned in discussion",
        sourceId: card.id,
        objectId: card.id,
        revision: `rev-${index + 1}`,
        includedText,
        originalChars: card.text.length,
        includedChars: includedText.length,
        truncated,
        ...(truncated
          ? { omittedRanges: [{ start: 1_200, end: card.text.length }] }
          : {}),
      };
    });
    const resolved = makeResolved({
      intent,
      items,
      omissions: [
        {
          kind: "object",
          sourceId: cards[4]!.id,
          reason: "char_limit",
          originalChars: cards[4]!.text.length,
          omittedRanges: [{ start: 1_200, end: cards[4]!.text.length }],
        },
      ],
    });

    expect(resolved.items).toHaveLength(5);
    expect(
      resolved.items.every(
        (item) => item.role === "pinned" && isUserExplicitContextRole(item.role),
      ),
    ).toBe(true);
    expect(resolved.items[4]?.truncated).toBe(true);
    expect(resolved.omissions[0]?.sourceId).toBe(cards[4]!.id);
  });

  it("binds audit identity to the original context and request hashes", () => {
    const resolvedHash = "ctx-hash-1";
    const request: RequestIdentity = {
      contextHash: resolvedHash,
      prompt: "Summarize.",
      systemPromptVersion: "discussion-system-v1",
      mode: "answer",
      provider: "test-provider",
      model: "test-model",
      parameters: { temperature: 0.4 },
      requestHash: "req-hash-1",
    };
    const audit: AuditRunIdentity = {
      auditId: "audit-1",
      answerMessageId: "message-1",
      answerRevision: "message-rev-1",
      contextHash: request.contextHash,
      requestHash: request.requestHash,
      scope: {
        kind: "canonical_context",
        ruleVersion: "audit-rules-v1",
        contextHash: resolvedHash,
        requestHash: request.requestHash,
        includesMessages: true,
        includesRelations: true,
        includesSummary: true,
        includesOutcomes: true,
        includesDecision: true,
      },
      status: "pending",
      layers: {
        contextReceipt: "completed",
        claimAttribution: "not_run",
        evidenceSupport: "not_run",
      },
    };

    expect(audit.contextHash).toBe(resolvedHash);
    expect(audit.requestHash).toBe(request.requestHash);
    expect(audit.scope.contextHash).toBe(resolvedHash);
    expect(audit.layers?.contextReceipt).toBe("completed");
    expect(audit.layers?.claimAttribution).not.toBe("completed");
    expect(audit.layers?.evidenceSupport).not.toBe("completed");
  });
});
