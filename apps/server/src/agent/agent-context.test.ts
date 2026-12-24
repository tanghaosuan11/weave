import { describe, expect, it } from "vitest";
import { createServerCommandBus, envelope } from "../app/command-bus.js";
import { ensureDefaultWorkspace } from "../infrastructure/bootstrap.js";
import { openDatabase } from "../infrastructure/db/client.js";
import { createSqliteTransactionRunner } from "../infrastructure/db/transaction-runner.js";
import { createQueries } from "../infrastructure/queries.js";
import {
  createContextService,
  createSqliteContextResolutionStore,
} from "../ai/context-service.js";
import {
  attachAgentInitialContextSnapshot,
  createReadResearchContextTool,
} from "./agent-context.js";
import type {
  AgentResearchResultV1,
  AgentTaskManifest,
} from "./contracts.js";
import { projectAgentResearchResultForPriorRun } from "./research-result.js";
import { createAgentToolContext } from "./tool-context.js";

async function createHarness() {
  const { db, sqlite } = openDatabase(":memory:");
  const bus = createServerCommandBus(
    createSqliteTransactionRunner(db, sqlite),
  );
  const queries = createQueries(db);
  const boot = await ensureDefaultWorkspace(db);
  const created = await bus.execute(
    envelope({
      type: "create_object_and_place",
      workspaceId: boot.workspace.id,
      boardId: boot.board.id,
      input: {
        type: "note",
        title: "Governance boundary note",
        body: "Governance decisions need explicit review boundaries.",
        details: { kind: "none" },
      },
      rect: { x: 0, y: 0, width: 260, height: 160 },
    }),
  );
  if (!created.ok) throw new Error("seed failed");
  const objectId = String(
    (created.value.result as { objectId: string }).objectId,
  );
  const discussion = await bus.execute(
    envelope({
      type: "create_discussion",
      boardId: boot.board.id,
      title: "Research discussion",
      pinnedObjectIds: [objectId],
    }),
  );
  if (!discussion.ok) throw new Error("discussion setup failed");
  const discussionId = String(
    (discussion.value.result as { discussionId: string }).discussionId,
  );
  const contextService = createContextService({
    queries,
    store: createSqliteContextResolutionStore(db),
    providerId: "weave-test",
    model: "model-x",
  });
  return {
    db,
    bus,
    queries,
    contextService,
    workspaceId: boot.workspace.id,
    boardId: boot.board.id,
    objectId,
    objectRevision: queries.getObject(objectId)!.revision,
    discussionId,
  };
}

function manifest(input: {
  workspaceId: string;
  boardId: string;
  discussionId: string;
}): AgentTaskManifest {
  return {
    taskGoal: "Research governance boundaries",
    taskConstraints: ["Read-only research"],
    initialScope: {
      workspaceId: input.workspaceId,
      boardId: input.boardId,
      discussionId: input.discussionId,
    },
    capabilityProfile: {
      id: "research_readonly",
      allowedTools: ["search_research_context", "read_research_context"],
    },
    resourceScopes: [{ kind: "board", boardId: input.boardId }],
    toolPolicyVersion: "v1",
  };
}

describe("agent initial context snapshot", () => {
  it("creates a ContextService snapshot reference and reads summary/full context", async () => {
    const harness = await createHarness();
    const baseManifest = manifest({
      workspaceId: harness.workspaceId,
      boardId: harness.boardId,
      discussionId: harness.discussionId,
    });
    const enriched = await attachAgentInitialContextSnapshot(
      baseManifest,
      harness.contextService,
    );
    const snapshotRef = enriched.contextSnapshotRef;
    expect(snapshotRef).toMatch(/^[a-f0-9]{64}$/);
    expect(baseManifest.contextSnapshotRef).toBeUndefined();

    const stored = harness.contextService.getStoredResolution(snapshotRef!);
    expect(stored).not.toBeNull();
    expect(stored!.boardId).toBe(harness.boardId);
    expect(stored!.discussionId).toBe(harness.discussionId);
    expect(stored!.snapshot.pinnedObjectIds).toEqual([harness.objectId]);
    expect(
      stored!.context.selectedObjects.find(
        (object) => object.id === harness.objectId,
      ),
    ).toMatchObject({
      id: harness.objectId,
      includedAs: "pinned",
    });

    const tool = createReadResearchContextTool(harness.contextService);
    const context = createAgentToolContext({
      runId: "run-context",
      attemptId: "attempt-context",
      manifest: enriched,
    });
    const summary = await tool.execute({}, context);
    expect(summary.data).toMatchObject({
      contextHash: stored!.contextHash,
      requestHash: stored!.requestHash,
      board: { id: harness.boardId },
      counts: { objects: expect.any(Number) },
    });
    expect(
      (summary.data as { objects: Array<{ objectId: string }> }).objects.some(
        (object) => object.objectId === harness.objectId,
      ),
    ).toBe(true);
    expect(summary.data).not.toHaveProperty("context");
    expect(summary.provenance).toMatchObject({
      sourceType: "weave",
      revision: stored!.context.board.revision,
    });
    expect(summary.provenance.sourceRefs).toContain(
      `context-snapshot:${snapshotRef}`,
    );
    expect(summary.provenance.sourceRefs).toContain(
      `object:${harness.objectId}@${harness.objectRevision}`,
    );
    expect(summary.trust).toMatchObject({
      authority: "authoritative_record",
      derivation: "observation",
    });

    const full = await tool.execute({ detail: "full" }, context);
    expect(full.data).toHaveProperty("context");
    expect(
      (full.data as { context: { selectedObjects: Array<{ id: string }> } })
        .context.selectedObjects.some(
          (object) => object.id === harness.objectId,
        ),
    ).toBe(true);
  });

  it("includes explicitly selected context objects and preserves their launch revisions", async () => {
    const harness = await createHarness();
    const selected = await harness.bus.execute(
      envelope({
        type: "create_object_and_place",
        workspaceId: harness.workspaceId,
        boardId: harness.boardId,
        input: {
          type: "note",
          title: "Selected context card",
          body: "This card was explicitly selected for the Run.",
          details: { kind: "none" },
        },
        rect: { x: 300, y: 0, width: 260, height: 160 },
      }),
    );
    expect(selected.ok).toBe(true);
    if (!selected.ok) return;
    const selectedId = String(
      (selected.value.result as { objectId: string }).objectId,
    );
    const selectedRevision = harness.queries.getObject(selectedId)!.revision;
    const baseManifest = manifest({
      workspaceId: harness.workspaceId,
      boardId: harness.boardId,
      discussionId: harness.discussionId,
    });
    const enriched = await attachAgentInitialContextSnapshot(
      {
        ...baseManifest,
        initialScope: {
          ...baseManifest.initialScope,
          objectIds: [selectedId],
        },
      },
      harness.contextService,
    );
    const stored = harness.contextService.getStoredResolution(
      enriched.contextSnapshotRef!,
    );
    expect(stored).not.toBeNull();
    const included = stored!.context.selectedObjects.find(
      (object) => object.id === selectedId,
    );
    expect(included).toMatchObject({
      id: selectedId,
      revision: selectedRevision,
      title: "Selected context card",
      includedAs: "turn_reference",
    });

    // Mutating the card after Run launch must not rewrite the stored input snapshot.
    const edited = await harness.bus.execute(
      envelope({
        type: "update_object",
        objectId: selectedId,
        expectedRevision: selectedRevision,
        patch: { title: "Edited after launch" },
      }),
    );
    expect(edited.ok).toBe(true);
    const reloaded = harness.contextService.getStoredResolution(
      enriched.contextSnapshotRef!,
    );
    expect(
      reloaded!.context.selectedObjects.find(
        (object) => object.id === selectedId,
      ),
    ).toMatchObject({
      title: "Selected context card",
      revision: selectedRevision,
    });
  });

  it("captures user feedback in the immutable snapshot alongside a prior result reference", async () => {
    const harness = await createHarness();
    const feedback = "User feedback: challenge the prior assumption with counter-evidence.";
    const appended = await harness.bus.execute(
      envelope({
        type: "append_user_message",
        discussionId: harness.discussionId,
        content: feedback,
        contextSnapshot: {
          boardId: harness.boardId,
          selectedObjectIds: [],
          objects: [],
          relations: [],
          recentMessages: [],
          boardRevision: 0,
          createdAt: Date.now(),
        },
      }),
    );
    expect(appended.ok).toBe(true);
    const priorResult: AgentResearchResultV1 = {
      schemaVersion: 1,
      summary: "Earlier result summary",
      findings: [
        {
          id: "f1",
          statement: "Earlier finding statement",
          basis: "source_reported",
          evidenceLinks: [
            {
              ref: `object:${harness.objectId}@${harness.objectRevision}`,
              relation: "supports",
            },
          ],
          evidenceSufficiency: "partial",
        },
      ],
      limitations: ["Earlier limitation"],
      openQuestions: ["Earlier open question"],
    };
    const baseManifest = manifest({
      workspaceId: harness.workspaceId,
      boardId: harness.boardId,
      discussionId: harness.discussionId,
    });
    const manifestWithPrior: AgentTaskManifest = {
      ...baseManifest,
      priorResearchResults: [
        {
          runId: "11111111-1111-4111-8111-111111111111",
          schemaVersion: 1,
          resultHash: "a".repeat(64),
          projection: projectAgentResearchResultForPriorRun(priorResult),
        },
      ],
    };
    const enriched = await attachAgentInitialContextSnapshot(
      manifestWithPrior,
      harness.contextService,
    );
    const stored = harness.contextService.getStoredResolution(
      enriched.contextSnapshotRef!,
    );
    expect(stored).not.toBeNull();
    expect(
      stored!.context.recentMessages.map((message) => message.content),
    ).toContain(feedback);
    expect(enriched.priorResearchResults?.[0]).toMatchObject({
      runId: "11111111-1111-4111-8111-111111111111",
      projection: {
        summary: "Earlier result summary",
        openQuestions: ["Earlier open question"],
      },
    });

    const laterFeedback = "Later feedback must not rewrite the stored snapshot.";
    const later = await harness.bus.execute(
      envelope({
        type: "append_user_message",
        discussionId: harness.discussionId,
        content: laterFeedback,
        contextSnapshot: {
          boardId: harness.boardId,
          selectedObjectIds: [],
          objects: [],
          relations: [],
          recentMessages: [],
          boardRevision: 0,
          createdAt: Date.now(),
        },
      }),
    );
    expect(later.ok).toBe(true);
    const reloaded = harness.contextService.getStoredResolution(
      enriched.contextSnapshotRef!,
    );
    expect(
      reloaded!.context.recentMessages.map((message) => message.content),
    ).toContain(feedback);
    expect(
      reloaded!.context.recentMessages.map((message) => message.content),
    ).not.toContain(laterFeedback);
  });

  it("rejects missing snapshots and out-of-scope snapshot reads", async () => {
    const harness = await createHarness();
    const baseManifest = manifest({
      workspaceId: harness.workspaceId,
      boardId: harness.boardId,
      discussionId: harness.discussionId,
    });
    const tool = createReadResearchContextTool(harness.contextService);
    await expect(
      tool.execute(
        {},
        createAgentToolContext({
          runId: "run-no-snapshot",
          attemptId: "attempt",
          manifest: baseManifest,
        }),
      ),
    ).rejects.toThrow(/no initial context snapshot/);

    const enriched = await attachAgentInitialContextSnapshot(
      baseManifest,
      harness.contextService,
    );
    const wrongScope = createAgentToolContext({
      runId: "run-scope",
      attemptId: "attempt",
      manifest: {
        ...enriched,
        initialScope: {
          ...enriched.initialScope,
          boardId: "another-board",
        },
      },
    });
    await expect(tool.execute({}, wrongScope)).rejects.toThrow(
      /outside the current Run scope/,
    );
  });

  it("includes decision and relation refs in snapshot provenance", async () => {
    const resolution = {
      contextHash: "context-hash",
      requestHash: "request-hash",
      resolverVersion: "resolver-v1",
      provider: "weave-test",
      model: "model-x",
      mode: "answer",
      systemPromptVersion: "prompt-v1",
      prompt: "Research",
      boardId: "board-1",
      discussionId: "discussion-1",
      context: {
        board: { id: "board-1", title: "Board", revision: "board-rev" },
        decision: {
          id: "decision-1",
          frameRevision: "frame-rev",
          composition: "alternatives",
        },
        selectedObjects: [],
        relatedObjects: [],
        relations: [
          {
            id: "relation-1",
            revision: "relation-rev",
            sourceObjectId: "object-a",
            targetObjectId: "object-b",
            type: "supports",
            reviewStatus: "unreviewed",
            origin: { type: "user" },
          },
        ],
        recentMessages: [],
      },
      snapshot: {},
      budget: {
        maxObjects: 36,
        maxMessages: 8,
        contextCharLimit: 12_000,
        truncatedObjectIds: [],
        truncatedMessageIds: [],
        maxFocusObjects: 24,
        maxRelatedObjects: 12,
        maxContextChars: 84_800,
        maxObjectChars: 8_000,
      },
      createdAt: 123,
    };
    const tool = createReadResearchContextTool({
      getStoredResolution: () => resolution as never,
    });
    const manifest: AgentTaskManifest = {
      taskGoal: "Research",
      taskConstraints: [],
      initialScope: {
        workspaceId: "ws",
        boardId: "board-1",
        discussionId: "discussion-1",
      },
      contextSnapshotRef: "request-hash",
      capabilityProfile: { id: "research", allowedTools: [] },
      resourceScopes: [],
      toolPolicyVersion: "v1",
    };
    const result = await tool.execute(
      {},
      createAgentToolContext({
        runId: "run-refs",
        attemptId: "attempt-refs",
        manifest,
      }),
    );
    expect(result.provenance.sourceRefs).toEqual(
      expect.arrayContaining([
        "context-snapshot:request-hash",
        "decision:decision-1@frame-rev",
        "relation:relation-1@relation-rev",
      ]),
    );
  });

  it("leaves manifests without a discussion unchanged", async () => {
    const harness = await createHarness();
    const baseManifest: AgentTaskManifest = {
      ...manifest({
        workspaceId: harness.workspaceId,
        boardId: harness.boardId,
        discussionId: harness.discussionId,
      }),
      initialScope: {
        workspaceId: harness.workspaceId,
        boardId: harness.boardId,
      },
    };
    expect(
      await attachAgentInitialContextSnapshot(
        baseManifest,
        harness.contextService,
      ),
    ).toEqual(baseManifest);
  });
});
