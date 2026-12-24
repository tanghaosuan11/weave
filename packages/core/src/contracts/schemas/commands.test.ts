import { describe, expect, it } from "vitest";
import { AppCommandSchema, CommandRequestSchema } from "./commands.js";

describe("AppCommandSchema", () => {
  it("accepts create_object_and_place", () => {
    const parsed = AppCommandSchema.parse({
      type: "create_object_and_place",
      workspaceId: "11111111-1111-4111-8111-111111111111",
      boardId: "22222222-2222-4222-8222-222222222222",
      input: { type: "note", title: "Hello", body: "world" },
      rect: { x: 10, y: 20, width: 260, height: 160 },
    });
    expect(parsed.type).toBe("create_object_and_place");
  });

  it("accepts create_decision with a frame", () => {
    const parsed = AppCommandSchema.parse({
      type: "create_decision",
      boardId: "22222222-2222-4222-8222-222222222222",
      primaryDiscussionId: "33333333-3333-4333-8333-333333333333",
      frame: {
        questionObjectId: "44444444-4444-4444-8444-444444444444",
        optionObjectIds: [
          "55555555-5555-4555-8555-555555555555",
          "66666666-6666-4666-8666-666666666666",
        ],
        criterionObjectIds: ["77777777-7777-4777-8777-777777777777"],
        scenarioObjectIds: [],
        evidenceObjectIds: [],
        composition: "alternatives",
      },
    });
    expect(parsed.type).toBe("create_decision");
  });

  it("rejects unknown command type", () => {
    const result = AppCommandSchema.safeParse({
      type: "drop_database",
      workspaceId: "11111111-1111-4111-8111-111111111111",
    });
    expect(result.success).toBe(false);
  });

  it("rejects empty update patch", () => {
    const result = AppCommandSchema.safeParse({
      type: "update_object",
      objectId: "11111111-1111-4111-8111-111111111111",
      expectedRevision: "rev",
      patch: {},
    });
    expect(result.success).toBe(false);
  });

  it("accepts a hypothesis verification plan", () => {
    const parsed = AppCommandSchema.parse({
      type: "update_object",
      objectId: "11111111-1111-4111-8111-111111111111",
      expectedRevision: "rev-1",
      patch: {
        details: {
          kind: "hypothesis",
          status: "testing",
          verificationPlan: {
            question: "Does AI slow experienced developers?",
            method: "Task-level RCT",
            measures: ["completion time", "rework time"],
            supportCriteria: "AI group is slower.",
            refuteCriteria: "AI group is not slower.",
          },
        },
      },
    });
    expect(parsed.type).toBe("update_object");
    if (parsed.type !== "update_object") return;
    expect(parsed.patch.details).toMatchObject({
      kind: "hypothesis",
      verificationPlan: {
        measures: ["completion time", "rework time"],
      },
    });
  });

  it("accepts reclassify_object with a target type", () => {
    const parsed = AppCommandSchema.parse({
      type: "reclassify_object",
      objectId: "11111111-1111-4111-8111-111111111111",
      expectedRevision: "rev-1",
      targetType: "hypothesis",
    });
    expect(parsed.type).toBe("reclassify_object");
    if (parsed.type !== "reclassify_object") return;
    expect(parsed.targetType).toBe("hypothesis");
  });

  it("accepts annotation edit and remove commands", () => {
    const parsed = AppCommandSchema.parse({
      type: "update_object_annotation",
      objectId: "11111111-1111-4111-8111-111111111111",
      annotationId: "22222222-2222-4222-8222-222222222222",
      expectedRevision: "rev-1",
      text: "Edited addition.",
    });
    expect(parsed.type).toBe("update_object_annotation");

    const removed = AppCommandSchema.parse({
      type: "remove_object_annotation",
      objectId: "11111111-1111-4111-8111-111111111111",
      annotationId: "22222222-2222-4222-8222-222222222222",
      expectedRevision: "rev-2",
    });
    expect(removed.type).toBe("remove_object_annotation");
  });

  it("accepts update_discussion with a title patch", () => {
    const parsed = AppCommandSchema.parse({
      type: "update_discussion",
      discussionId: "11111111-1111-4111-8111-111111111111",
      expectedRevision: "rev-1",
      patch: { title: "Agent vs SaaS", titleSource: "user" },
    });
    expect(parsed.type).toBe("update_discussion");
    if (parsed.type !== "update_discussion") return;
    expect(parsed.patch.title).toBe("Agent vs SaaS");
  });

  it("accepts discussion scope and pinned object ids", () => {
    const parsed = AppCommandSchema.parse({
      type: "update_discussion",
      discussionId: "11111111-1111-4111-8111-111111111111",
      expectedRevision: "rev-1",
      patch: {
        scope: {
          kind: "inquiry",
          rootObjectIds: ["22222222-2222-4222-8222-222222222222"],
        },
        pinnedObjectIds: ["33333333-3333-4333-8333-333333333333"],
      },
    });
    expect(parsed.type).toBe("update_discussion");
    if (parsed.type !== "update_discussion") return;
    expect(parsed.patch.scope?.kind).toBe("inquiry");
  });

  it("accepts update_discussion_summary with coverage", () => {
    const parsed = AppCommandSchema.parse({
      type: "update_discussion_summary",
      discussionId: "11111111-1111-4111-8111-111111111111",
      expectedRevision: "rev-1",
      summary: {
        overview: "User wants to discuss Agent vs SaaS.",
        userAsserted: [
          {
            text: "Agent may replace some SaaS",
            sourceMessageIds: [
              "22222222-2222-4222-8222-222222222222",
            ],
          },
        ],
        aiSuggested: [],
        unresolved: [
          {
            text: "Which SaaS categories?",
            sourceMessageIds: [
              "22222222-2222-4222-8222-222222222222",
            ],
          },
        ],
        coveredThroughMessageId:
          "22222222-2222-4222-8222-222222222222",
      },
    });
    expect(parsed.type).toBe("update_discussion_summary");
    if (parsed.type !== "update_discussion_summary") return;
    expect(parsed.summary?.coveredThroughMessageId).toBe(
      "22222222-2222-4222-8222-222222222222",
    );
  });

  it("accepts create_discussion_proposal with operation sources", () => {
    const parsed = AppCommandSchema.parse({
      type: "create_discussion_proposal",
      proposalId: "33333333-3333-4333-8333-333333333333",
      discussionId: "11111111-1111-4111-8111-111111111111",
      draft: {
        schemaVersion: 1,
        summary: "Synthesis",
        response: "",
        operations: [],
      },
      operationSources: {
        op1: [
          {
            kind: "discussion_message",
            discussionId: "11111111-1111-4111-8111-111111111111",
            messageId: "22222222-2222-4222-8222-222222222222",
          },
        ],
      },
      observedBoardRevision: "rev-1",
      baseObjectRevisions: [],
    });
    expect(parsed.type).toBe("create_discussion_proposal");
    if (parsed.type !== "create_discussion_proposal") return;
    expect(parsed.proposalId).toBe("33333333-3333-4333-8333-333333333333");
    expect(parsed.operationSources?.op1).toHaveLength(1);
  });

  it("accepts proposal input dependencies and rejects invalid evidence metadata", () => {
    const parsed = AppCommandSchema.parse({
      type: "create_discussion_proposal",
      discussionId: "11111111-1111-4111-8111-111111111111",
      draft: {
        schemaVersion: 1,
        summary: "Dependencies",
        response: "",
        operations: [],
      },
      observedBoardRevision: "board-rev",
      baseObjectRevisions: [],
      inputDependencies: [
        {
          kind: "object_revision",
          ref: "object:22222222-2222-4222-8222-222222222222@obj-rev",
          objectId: "22222222-2222-4222-8222-222222222222",
          revision: "obj-rev",
        },
        {
          kind: "relation_revision",
          ref: "relation:33333333-3333-4333-8333-333333333333@rel-rev",
          relationId: "33333333-3333-4333-8333-333333333333",
          revision: "rel-rev",
        },
        {
          kind: "decision_revision",
          ref: "decision:44444444-4444-4444-8444-444444444444@frame-rev",
          decisionId: "44444444-4444-4444-8444-444444444444",
          frameRevision: "frame-rev",
        },
        {
          kind: "evidence",
          ref: "github:acme/demo@abc:README.md#sha256:123",
          sourceType: "external",
          revision: "abc",
          observedAt: 123,
          excerpt: "pinned evidence excerpt",
          excerptTruncated: false,
          sourceRunId: "55555555-5555-4555-8555-555555555555",
          sourceFindingId: "f1",
        },
      ],
    });
    expect(parsed.type).toBe("create_discussion_proposal");
    if (parsed.type !== "create_discussion_proposal") return;
    expect(parsed.inputDependencies).toHaveLength(4);
    expect(parsed.inputDependencies?.[3]).toMatchObject({
      kind: "evidence",
      sourceType: "external",
      observedAt: 123,
      excerpt: "pinned evidence excerpt",
      excerptTruncated: false,
      sourceRunId: "55555555-5555-4555-8555-555555555555",
      sourceFindingId: "f1",
    });

    const invalid = AppCommandSchema.safeParse({
      type: "create_discussion_proposal",
      discussionId: "11111111-1111-4111-8111-111111111111",
      draft: {
        schemaVersion: 1,
        summary: "Dependencies",
        response: "",
        operations: [],
      },
      observedBoardRevision: "board-rev",
      baseObjectRevisions: [],
      inputDependencies: [
        {
          kind: "evidence",
          ref: "web:https://example.com#sha256:123",
          observedAt: -1,
        },
      ],
    });
    expect(invalid.success).toBe(false);

    const invalidOrigin = AppCommandSchema.safeParse({
      type: "create_discussion_proposal",
      discussionId: "11111111-1111-4111-8111-111111111111",
      draft: {
        schemaVersion: 1,
        summary: "Dependencies",
        response: "",
        operations: [],
      },
      observedBoardRevision: "board-rev",
      baseObjectRevisions: [],
      inputDependencies: [
        {
          kind: "evidence",
          ref: "web:https://example.com#sha256:123",
          sourceRunId: "not-a-uuid",
          sourceFindingId: "bad finding id",
        },
      ],
    });
    expect(invalidOrigin.success).toBe(false);
  });

  it("accepts append_user_message with the full context budget", () => {
    const parsed = AppCommandSchema.parse({
      type: "append_user_message",
      discussionId: "11111111-1111-4111-8111-111111111111",
      content: "test",
      contextSnapshot: {
        boardId: "22222222-2222-4222-8222-222222222222",
        selectedObjectIds: [],
        scope: { kind: "open" },
        pinnedObjectIds: [],
        turnReferenceIds: [],
        includedObjects: [],
        objects: [],
        relations: [],
        recentMessages: [],
        budget: {
          maxObjects: 36,
          maxMessages: 8,
          contextCharLimit: 12_000,
          truncatedObjectIds: [],
          truncatedMessageIds: [],
          maxFocusObjects: 24,
          maxRelatedObjects: 12,
          maxBodyChars: 12_000,
          maxRelatedBodyChars: 1200,
          maxAnnotationChars: 12_000,
          maxMessageChars: 8_000,
          usedBodyChars: 0,
          usedAnnotationChars: 0,
          usedMessageChars: 0,
          truncatedFields: [],
          omittedEvidenceObjectIds: [
            "33333333-3333-4333-8333-333333333333",
          ],
        },
        boardRevision: 1,
        createdAt: 1,
      },
    });
    expect(parsed.type).toBe("append_user_message");
    if (parsed.type !== "append_user_message") return;
    expect(parsed.contextSnapshot.budget?.maxFocusObjects).toBe(24);
    expect(parsed.contextSnapshot.budget?.omittedEvidenceObjectIds).toEqual([
      "33333333-3333-4333-8333-333333333333",
    ]);
  });

  it("accepts a completed answer audit command", () => {
    const parsed = AppCommandSchema.parse({
      type: "record_answer_audit",
      messageId: "11111111-1111-4111-8111-111111111111",
      expectedRevision: "22222222-2222-4222-8222-222222222222",
      audit: {
        schemaVersion: 1,
        auditedAt: 1,
        claims: [
          {
            text: "METR found a 19% slowdown.",
            provenance: {
              kind: "board",
              objects: [
                {
                  objectId: "33333333-3333-4333-8333-333333333333",
                  revision: "44444444-4444-4444-8444-444444444444",
                  title: "METR 2025",
                },
              ],
            },
          },
          {
            text: "This is an inference.",
            provenance: {
              kind: "inference",
              basedOn: [
                {
                  objectId: "33333333-3333-4333-8333-333333333333",
                  revision: "44444444-4444-4444-8444-444444444444",
                  title: "METR 2025",
                },
              ],
            },
          },
          { text: "Outside fact.", provenance: { kind: "external" } },
          { text: "Unclear.", provenance: { kind: "unverified" } },
        ],
      },
    });
    expect(parsed.type).toBe("record_answer_audit");
    if (parsed.type !== "record_answer_audit") return;
    expect(parsed.audit.claims).toHaveLength(4);
  });

  it("accepts an answer claim correction", () => {
    const parsed = AppCommandSchema.parse({
      type: "correct_answer_claim",
      messageId: "11111111-1111-4111-8111-111111111111",
      expectedRevision: "22222222-2222-4222-8222-222222222222",
      claimIndex: 2,
      provenance: {
        kind: "board",
        objectIds: ["33333333-3333-4333-8333-333333333333"],
      },
    });
    expect(parsed.type).toBe("correct_answer_claim");
    if (parsed.type !== "correct_answer_claim") return;
    expect(parsed.provenance).toMatchObject({ kind: "board" });
  });

  it("accepts an answer claim restore", () => {
    const parsed = AppCommandSchema.parse({
      type: "restore_answer_claim",
      messageId: "11111111-1111-4111-8111-111111111111",
      expectedRevision: "22222222-2222-4222-8222-222222222222",
      claimIndex: 2,
    });
    expect(parsed.type).toBe("restore_answer_claim");
  });

  it("accepts command request envelope", () => {
    const parsed = CommandRequestSchema.parse({
      command: {
        type: "create_board",
        workspaceId: "11111111-1111-4111-8111-111111111111",
        title: "Board",
      },
    });
    expect(parsed.command.type).toBe("create_board");
  });

  it("does not allow public HTTP clients to forge an AI or import actor", () => {
    const command = {
      type: "create_board",
      workspaceId: "11111111-1111-4111-8111-111111111111",
      title: "Board",
    };
    expect(
      CommandRequestSchema.safeParse({
        command,
        actor: { type: "ai", provider: "forged" },
      }).success,
    ).toBe(false);
    expect(
      CommandRequestSchema.safeParse({
        command,
        actor: { type: "import", source: "forged" },
      }).success,
    ).toBe(false);
    expect(
      CommandRequestSchema.safeParse({
        command,
        actor: { type: "user" },
      }).success,
    ).toBe(true);
  });

  it("accepts resize_placement with rect and heightMode", () => {
    const parsed = AppCommandSchema.parse({
      type: "resize_placement",
      placementId: "11111111-1111-4111-8111-111111111111",
      expectedRevision: "rev-1",
      rect: { x: 12, y: 34, width: 320, height: 240 },
      heightMode: "fixed",
    });
    expect(parsed.type).toBe("resize_placement");
    if (parsed.type !== "resize_placement") return;
    expect(parsed.heightMode).toBe("fixed");
    expect(parsed.rect.width).toBe(320);
  });

  it("rejects resize_placement with legacy size field", () => {
    const result = AppCommandSchema.safeParse({
      type: "resize_placement",
      placementId: "11111111-1111-4111-8111-111111111111",
      expectedRevision: "rev-1",
      size: { width: 320, height: 240 },
    });
    expect(result.success).toBe(false);
  });

  it("rejects resize_placement above max card size", () => {
    const result = AppCommandSchema.safeParse({
      type: "resize_placement",
      placementId: "11111111-1111-4111-8111-111111111111",
      expectedRevision: "rev-1",
      rect: { x: 0, y: 0, width: 1300, height: 240 },
      heightMode: "auto",
    });
    expect(result.success).toBe(false);
  });

  it("accepts discussion outcome commands", () => {
    const sourceMessageId = "11111111-1111-4111-8111-111111111111";
    const kept = AppCommandSchema.parse({
      type: "keep_discussion_outcome",
      discussionId: "22222222-2222-4222-8222-222222222222",
      text: "Short-term speed is not long-term productivity.",
      sourceMessageIds: [sourceMessageId],
      capturedFrom: {
        kind: "summary_claim",
        summaryUpdatedAt: 1,
        coveredThroughMessageId: sourceMessageId,
        category: "userAsserted",
      },
    });
    expect(kept.type).toBe("keep_discussion_outcome");

    const updated = AppCommandSchema.parse({
      type: "update_discussion_outcome",
      outcomeId: "33333333-3333-4333-8333-333333333333",
      expectedRevision: "rev-1",
      patch: { text: "Edited outcome", kind: "decision" },
    });
    expect(updated.type).toBe("update_discussion_outcome");

    const dismissed = AppCommandSchema.parse({
      type: "dismiss_discussion_outcome",
      outcomeId: "33333333-3333-4333-8333-333333333333",
      expectedRevision: "rev-2",
    });
    expect(dismissed.type).toBe("dismiss_discussion_outcome");

    const restored = AppCommandSchema.parse({
      type: "restore_discussion_outcome",
      outcomeId: "33333333-3333-4333-8333-333333333333",
      expectedRevision: "rev-3",
    });
    expect(restored.type).toBe("restore_discussion_outcome");
  });

  it("accepts a discussion outcome promotion proposal", () => {
    const parsed = AppCommandSchema.parse({
      type: "create_discussion_proposal",
      discussionId: "22222222-2222-4222-8222-222222222222",
      draft: {
        schemaVersion: 1,
        summary: "Promote a kept outcome.",
        response: "",
        operations: [
          {
            opId: "promotion_create",
            type: "create_object",
            ref: "promotion_object",
            object: {
              type: "claim",
              title: "Promoted claim",
              body: "Promoted from a kept outcome.",
            },
          },
          {
            opId: "promotion_place",
            type: "place_object",
            object: { kind: "new", ref: "promotion_object" },
          },
        ],
      },
      observedBoardRevision: "board-rev",
      baseObjectRevisions: [],
      promotionSource: {
        outcomeId: "33333333-3333-4333-8333-333333333333",
        outcomeRevision: "outcome-rev",
        createObjectOpId: "promotion_create",
        placeObjectOpId: "promotion_place",
      },
    });
    expect(parsed.type).toBe("create_discussion_proposal");
  });

  it("accepts an outcome snapshot in append_user_message", () => {
    const sourceMessageId = "11111111-1111-4111-8111-111111111111";
    const parsed = AppCommandSchema.parse({
      type: "append_user_message",
      discussionId: "22222222-2222-4222-8222-222222222222",
      content: "Continue from the kept outcome.",
      contextSnapshot: {
        boardId: "33333333-3333-4333-8333-333333333333",
        selectedObjectIds: [],
        objects: [],
        relations: [],
        recentMessages: [],
        outcomes: [
          {
            outcomeId: "44444444-4444-4444-8444-444444444444",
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
        boardRevision: 0,
        createdAt: 1,
      },
    });
    expect(parsed.type).toBe("append_user_message");
    if (parsed.type !== "append_user_message") return;
    expect(parsed.contextSnapshot.outcomes?.[0]?.kind).toBe("finding");
  });


  it("accepts create_discussion with a branch anchor and parent discussion", () => {
    const parsed = AppCommandSchema.parse({
      type: "create_discussion",
      boardId: "11111111-1111-4111-8111-111111111111",
      title: "F1 Allies",
      anchorObjectId: "22222222-2222-4222-8222-222222222222",
      parentDiscussionId: "33333333-3333-4333-8333-333333333333",
    });
    expect(parsed.type).toBe("create_discussion");
    if (parsed.type !== "create_discussion") return;
    expect(parsed.anchorObjectId).toBe(
      "22222222-2222-4222-8222-222222222222",
    );
    expect(parsed.parentDiscussionId).toBe(
      "33333333-3333-4333-8333-333333333333",
    );
  });

  it("accepts update_discussion_branch and requires a backtrack reason", () => {
    const parsed = AppCommandSchema.parse({
      type: "update_discussion_branch",
      discussionId: "11111111-1111-4111-8111-111111111111",
      expectedRevision: "rev-1",
      patch: {
        status: "backtracked",
        backtrackReason: "Allies are hedging, not withdrawing.",
      },
    });
    expect(parsed.type).toBe("update_discussion_branch");
    if (parsed.type !== "update_discussion_branch") return;
    expect(parsed.patch.status).toBe("backtracked");

    const missingReason = AppCommandSchema.safeParse({
      type: "update_discussion_branch",
      discussionId: "11111111-1111-4111-8111-111111111111",
      expectedRevision: "rev-1",
      patch: { status: "backtracked" },
    });
    expect(missingReason.success).toBe(false);

    const concluded = AppCommandSchema.parse({
      type: "update_discussion_branch",
      discussionId: "11111111-1111-4111-8111-111111111111",
      expectedRevision: "rev-1",
      patch: {
        status: "concluded",
        conclusionSummary: "Programmatic confrontation is the base case.",
      },
    });
    expect(concluded.type).toBe("update_discussion_branch");
    if (concluded.type !== "update_discussion_branch") return;
    expect(concluded.patch.conclusionSummary).toBe(
      "Programmatic confrontation is the base case.",
    );
  });

  it("rejects an outcome without sources and an empty outcome patch", () => {
    const sourceMessageId = "11111111-1111-4111-8111-111111111111";
    const noSources = AppCommandSchema.safeParse({
      type: "keep_discussion_outcome",
      discussionId: "22222222-2222-4222-8222-222222222222",
      text: "A claim",
      sourceMessageIds: [],
      capturedFrom: {
        kind: "summary_claim",
        summaryUpdatedAt: 1,
        coveredThroughMessageId: sourceMessageId,
        category: "userAsserted",
      },
    });
    expect(noSources.success).toBe(false);

    const emptyPatch = AppCommandSchema.safeParse({
      type: "update_discussion_outcome",
      outcomeId: "33333333-3333-4333-8333-333333333333",
      expectedRevision: "rev-1",
      patch: {},
    });
    expect(emptyPatch.success).toBe(false);
  });

  it("accepts append_assistant_answer and rejects blank content", () => {
    const parsed = AppCommandSchema.parse({
      type: "append_assistant_answer",
      discussionId: "11111111-1111-4111-8111-111111111111",
      requestId: "agent-run:22222222-2222-4222-8222-222222222222",
      content: "  Research answer  ",
      provider: "pi",
      model: "weave-model",
      proposalId: "33333333-3333-4333-8333-333333333333",
    });
    expect(parsed.type).toBe("append_assistant_answer");
    if (parsed.type !== "append_assistant_answer") return;
    expect(parsed.content).toBe("Research answer");
    expect(parsed.requestId).toBe(
      "agent-run:22222222-2222-4222-8222-222222222222",
    );
    expect(parsed.proposalId).toBe(
      "33333333-3333-4333-8333-333333333333",
    );

    const blank = AppCommandSchema.safeParse({
      type: "append_assistant_answer",
      discussionId: "11111111-1111-4111-8111-111111111111",
      requestId: "agent-run:22222222-2222-4222-8222-222222222222",
      content: "   ",
    });
    expect(blank.success).toBe(false);
  });
});
