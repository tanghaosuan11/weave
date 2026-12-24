import { describe, expect, it } from "vitest";
import type { Decision } from "@thinking/core";
import { createServerCommandBus, envelope } from "../app/command-bus.js";
import { ensureDefaultWorkspace } from "../infrastructure/bootstrap.js";
import { openDatabase } from "../infrastructure/db/client.js";
import { createSqliteTransactionRunner } from "../infrastructure/db/transaction-runner.js";
import { createWriteCoordinator } from "../infrastructure/db/write-coordinator.js";
import { createQueries } from "../infrastructure/queries.js";
import { createDataRoutes } from "./data-routes.js";
import { createSqliteAgentRunStore } from "../agent/agent-run-store-sqlite.js";
import { createSqliteAgentSessionOperationStore } from "../agent/agent-session-operations-sqlite.js";
import type { AgentRunRecord } from "../agent/contracts.js";

function createHarness() {
  const { db, sqlite } = openDatabase(":memory:");
  const coordinator = createWriteCoordinator(sqlite);
  const bus = createServerCommandBus(
    createSqliteTransactionRunner(db, sqlite, coordinator),
  );
  const queries = createQueries(db);
  const app = createDataRoutes({ bus, queries, db, coordinator });
  return { db, sqlite, bus, queries, app, coordinator };
}

async function seedOutcome(
  harness: ReturnType<typeof createHarness>,
): Promise<{
  workspaceId: string;
  boardId: string;
  discussionId: string;
  text: string;
}> {
  const boot = await ensureDefaultWorkspace(harness.db);
  const workspaceId = boot.workspace.id;
  const boardId = boot.board.id;
  const discussion = await harness.bus.execute(
    envelope({
      type: "create_discussion",
      boardId,
      title: "Outcome export",
    }),
  );
  expect(discussion.ok).toBe(true);
  if (!discussion.ok) throw new Error("create discussion failed");
  const discussionId = String(
    (discussion.value.result as { discussionId: string }).discussionId,
  );

  const appended = await harness.bus.execute(
    envelope({
      type: "append_user_message",
      discussionId,
      content: "A source message",
      contextSnapshot: {
        boardId,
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
  if (!appended.ok) throw new Error("append message failed");
  const messageId = String(
    (appended.value.result as { messageId: string }).messageId,
  );
  const text = "Short-term speed is not long-term productivity.";

  const kept = await harness.bus.execute(
    envelope({
      type: "keep_discussion_outcome",
      discussionId,
      text,
      sourceMessageIds: [messageId],
      capturedFrom: {
        kind: "summary_claim",
        summaryUpdatedAt: Date.now(),
        coveredThroughMessageId: messageId,
        category: "userAsserted",
      },
    }),
  );
  expect(kept.ok).toBe(true);
  if (!kept.ok) throw new Error("keep outcome failed");

  return { workspaceId, boardId, discussionId, text };
}

describe("data routes: discussion outcome import/export", () => {
  it("round-trips schemaVersion 3 outcomes", async () => {
    const harness = createHarness();
    const { workspaceId, boardId, discussionId, text } =
      await seedOutcome(harness);
    const exported = harness.queries.exportWorkspace(workspaceId);
    expect(exported.schemaVersion).toBe(3);
    expect(exported.data.discussionOutcomes).toHaveLength(1);
    const exportedChanges = harness.queries.listEntityChanges(workspaceId);
    expect(exportedChanges.length).toBeGreaterThan(0);
    expect(exported.data.entityChanges).toEqual(exportedChanges);

    const decision: Decision = {
      id: crypto.randomUUID(),
      workspaceId,
      boardId,
      primaryDiscussionId: discussionId,
      title: "Exported decision",
      frame: {
        questionObjectId: crypto.randomUUID(),
        optionObjectIds: [crypto.randomUUID(), crypto.randomUUID()],
        criterionObjectIds: [crypto.randomUUID()],
        scenarioObjectIds: [],
        evidenceObjectIds: [],
        composition: "alternatives",
        revision: crypto.randomUUID(),
      },
      createdAt: Date.now(),
      updatedAt: Date.now(),
      revision: crypto.randomUUID(),
    };
    exported.data.decisions = [decision];

    const imported = await harness.app.request("/workspace/import", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(exported),
    });
    expect(imported.status).toBe(200);
    const boot = (await imported.json()) as {
      workspace: { id: string };
      board: { id: string };
    };
    expect(boot.workspace.id).toBe(workspaceId);
    expect(harness.queries.listEntityChanges(workspaceId)).toEqual(
      exportedChanges,
    );

    const outcomes = harness.queries.listDiscussionOutcomes(discussionId);
    expect(outcomes).toHaveLength(1);
    expect(outcomes[0]?.text).toBe(text);
    expect(outcomes[0]?.status).toBe("kept");

    const importedDecision = harness.queries.getDecision(decision.id);
    expect(importedDecision?.title).toBe("Exported decision");
    expect(importedDecision?.frame.composition).toBe("alternatives");

    const listed = await harness.app.request(
      `/discussions/${discussionId}/outcomes`,
    );
    expect(listed.status).toBe(200);
    expect(await listed.json()).toHaveLength(1);
  });

  it("imports schemaVersion 1 with an empty outcome set", async () => {
    const harness = createHarness();
    const { workspaceId } = await seedOutcome(harness);
    const exported = harness.queries.exportWorkspace(workspaceId);
    const v1Data = { ...exported.data } as Record<string, unknown>;
    delete v1Data.discussionOutcomes;

    const imported = await harness.app.request("/workspace/import", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        ...exported,
        schemaVersion: 1,
        data: v1Data,
      }),
    });
    expect(imported.status).toBe(200);

    const boot = await ensureDefaultWorkspace(harness.db);
    const discussions = harness.queries.listDiscussions(boot.board.id);
    expect(discussions.length).toBeGreaterThan(0);
    const outcomes = harness.queries.listDiscussionOutcomes(
      discussions[0]!.id,
    );
    expect(outcomes).toHaveLength(0);
  });

  it("returns an object trace by board", async () => {
    const harness = createHarness();
    const boot = await ensureDefaultWorkspace(harness.db);
    const created = await harness.bus.execute(
      envelope({
        type: "create_object_and_place",
        workspaceId: boot.workspace.id,
        boardId: boot.board.id,
        input: {
          type: "note",
          title: "Traceable note",
          body: "Note body",
        },
        rect: { x: 0, y: 0, width: 260, height: 160 },
      }),
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const objectId = String(
      (created.value.result as { objectId: string }).objectId,
    );

    const response = await harness.app.request(
      `/objects/${objectId}/trace?boardId=${boot.board.id}`,
    );
    expect(response.status).toBe(200);
    const trace = (await response.json()) as {
      subject: { id: string; kind: string };
    };
    expect(trace.subject).toMatchObject({ id: objectId, kind: "object" });

    const missing = await harness.app.request(
      "/objects/missing-object/trace",
    );
    expect(missing.status).toBe(404);
  });

  it("rejects public commands that try to forge an AI actor", async () => {
    const harness = createHarness();
    const boot = await ensureDefaultWorkspace(harness.db);
    const response = await harness.app.request("/commands", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        command: {
          type: "create_board",
          workspaceId: boot.workspace.id,
          title: "Forged AI board",
        },
        actor: { type: "ai", provider: "forged" },
      }),
    });
    expect(response.status).toBe(400);
    expect(harness.queries.listBoards(boot.workspace.id)).toHaveLength(1);
  });

  it("returns entity changes by entity and workspace", async () => {
    const harness = createHarness();
    const boot = await ensureDefaultWorkspace(harness.db);
    const created = await harness.bus.execute(
      envelope({
        type: "create_object_and_place",
        workspaceId: boot.workspace.id,
        boardId: boot.board.id,
        input: { type: "claim", title: "Audit target", body: "body" },
        rect: { x: 0, y: 0, width: 260, height: 160 },
      }),
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const objectId = String(
      (created.value.result as { objectId: string }).objectId,
    );
    const object = harness.queries.getObject(objectId)!;
    const updated = await harness.bus.execute(
      envelope({
        type: "update_object",
        objectId,
        expectedRevision: object.revision,
        patch: { title: "Audit target renamed" },
      }),
    );
    expect(updated.ok).toBe(true);

    const byObject = await harness.app.request(
      `/objects/${objectId}/changes?limit=10`,
    );
    expect(byObject.status).toBe(200);
    const objectChanges = (await byObject.json()) as Array<{
      entityId: string;
      focus: string;
      commandType: string;
      changedFields: string[];
    }>;
    expect(objectChanges).toHaveLength(2);
    expect(objectChanges[1]).toMatchObject({
      entityId: objectId,
      commandType: "update_object",
      changedFields: ["title"],
    });

    const invalid = await harness.app.request(
      `/workspace/${boot.workspace.id}/entity-changes?entityTable=bogus`,
    );
    expect(invalid.status).toBe(400);

    const byWorkspace = await harness.app.request(
      `/workspace/${boot.workspace.id}/entity-changes?entityTable=objects&entityId=${objectId}`,
    );
    expect(byWorkspace.status).toBe(200);
    expect(await byWorkspace.json()).toHaveLength(2);
  });

  it("rejects unknown schema versions", async () => {
    const harness = createHarness();
    const response = await harness.app.request("/workspace/import", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ schemaVersion: 4, data: {} }),
    });
    expect(response.status).toBe(400);
  });

  it("rolls back a failed import and preserves existing data", async () => {
    const harness = createHarness();
    const { workspaceId, boardId, discussionId, text } =
      await seedOutcome(harness);
    const exported = harness.queries.exportWorkspace(workspaceId);
    const broken = JSON.parse(JSON.stringify(exported)) as {
      data: { boards: unknown[] };
    };
    // Duplicate a primary key partway through the replace so SQLite throws
    // after the old rows have already been deleted inside the transaction.
    broken.data.boards.push(broken.data.boards[0]);

    const response = await harness.app.request("/workspace/import", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(broken),
    });
    expect(response.status).toBe(500);

    // The previous workspace, board, discussion and outcome must all survive.
    expect(harness.queries.exportWorkspace(workspaceId).data.workspaces).toHaveLength(1);
    expect(harness.queries.getBoardSnapshot(boardId)?.board.id).toBe(boardId);
    expect(
      harness.queries
        .listDiscussions(boardId)
        .some((discussion) => discussion.id === discussionId),
    ).toBe(true);
    expect(
      harness.queries.listDiscussionOutcomes(discussionId)[0]?.text,
    ).toBe(text);
  });

  it("redacts local workspace roots and approvals from export and import", async () => {
    const harness = createHarness();
    const { workspaceId, boardId } = await seedOutcome(harness);
    const store = createSqliteAgentRunStore(harness.db, {
      coordinator: harness.coordinator,
    });
    const now = Date.now();
    const localRoot = "/private/tmp/weave-export-secret-project";
    const run: AgentRunRecord = {
      id: "agent-local-run",
      taskManifest: {
        taskGoal: "Local export audit",
        taskConstraints: [],
        initialScope: { workspaceId, boardId },
        capabilityProfile: { id: "local", allowedTools: [] },
        resourceScopes: [
          { kind: "board", boardId },
          {
            kind: "local_workspace",
            id: "local",
            root: localRoot,
            paths: ["src"],
            approval: {
              kind: "local_workspace_read_only",
              approvedAt: now,
            },
          },
        ],
        toolPolicyVersion: "local-readonly-v1",
      },
      status: "completed",
      currentAttempt: {
        attemptId: "attempt-local",
        runtime: "pi",
        status: "completed",
        startedAt: now,
        finishedAt: now + 1,
      },
      runtimeSessionRefs: [],
      resultRefs: { evidenceRefs: [], proposalIds: [] },
      createdAt: now,
      updatedAt: now + 1,
    };
    await store.saveRun(run);

    const exported = harness.queries.exportWorkspace(workspaceId);
    const exportedText = JSON.stringify(exported);
    expect(exportedText).not.toContain(localRoot);
    const exportedRun = exported.data.agentRuns.find(
      (item) => item.id === run.id,
    )!;
    const exportedManifest = (
      exportedRun as unknown as { taskManifest: AgentRunRecord["taskManifest"] }
    ).taskManifest;
    expect(exportedManifest.resourceScopes).toContainEqual({
      kind: "local_workspace",
      id: "local",
      paths: ["src"],
      approval: { kind: "authorization_required" },
    });

    // Simulate importing an older/untrusted archive that still carries a root
    // and approval; the server must strip both and require re-authorization.
    const legacyArchive = JSON.parse(exportedText) as {
      data: { agentRuns: Array<Record<string, unknown>> };
    };
    const legacyRun = legacyArchive.data.agentRuns.find(
      (item) => item.id === run.id,
    )!;
    (legacyRun as { taskManifest: AgentRunRecord["taskManifest"] }).taskManifest =
      run.taskManifest;
    const second = createHarness();
    const imported = await second.app.request("/workspace/import", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(legacyArchive),
    });
    expect(imported.status).toBe(200);
    const importedStore = createSqliteAgentRunStore(second.db);
    const importedRun = await importedStore.getRun(run.id);
    expect(importedRun).toBeTruthy();
    expect(JSON.stringify(importedRun)).not.toContain(localRoot);
    expect(importedRun?.taskManifest.resourceScopes).toContainEqual({
      kind: "local_workspace",
      id: "local",
      paths: ["src"],
      approval: { kind: "authorization_required" },
    });
  });

  it("exports and imports agent run audit records", async () => {
    const harness = createHarness();
    const { workspaceId, boardId } = await seedOutcome(harness);
    const store = createSqliteAgentRunStore(harness.db, {
      coordinator: harness.coordinator,
    });
    const now = Date.now();
    const run: AgentRunRecord = {
      id: "agent-run-1",
      taskManifest: {
        taskGoal: "Persist across export",
        taskConstraints: [],
        initialScope: {
          workspaceId,
          boardId,
        },
        capabilityProfile: { id: "test", allowedTools: [] },
        resourceScopes: [{ kind: "board", boardId }],
        toolPolicyVersion: "v1",
      },
      status: "completed",
      currentAttempt: {
        attemptId: "attempt-1",
        runtime: "fake",
        status: "completed",
        startedAt: now,
        finishedAt: now + 1,
      },
      runtimeSessionRefs: [],
      resultRefs: {
        evidenceRefs: [],
        proposalIds: [],
        researchResult: {
          schemaVersion: 1,
          summary: "Exported result",
          findings: [],
          limitations: ["No sources in fixture"],
          openQuestions: [],
        },
      },
      createdAt: now,
      updatedAt: now + 1,
    };
    await store.saveRun(run);
    const sessionOperations = createSqliteAgentSessionOperationStore(
      harness.db,
      { coordinator: harness.coordinator },
    );
    await sessionOperations.recordOperation({
      id: "session-op-1",
      sessionRef: "pi:77777777-7777-4777-8777-777777777777",
      operation: "export",
      status: "succeeded",
      createdAt: now,
      result: { bytes: 12, sha256: "abc" },
    });
    await store.recordToolInvocation({
      id: "invocation-1",
      runId: run.id,
      attemptId: "attempt-1",
      toolId: "search_research_context",
      toolVersion: "1",
      sideEffect: "read",
      status: "succeeded",
      workspaceId: run.taskManifest.initialScope.workspaceId,
      boardId,
      argumentsHash: "hash",
      startedAt: now,
      finishedAt: now + 1,
      resultSummary: {
        sourceRefs: [],
        truncated: false,
        trust: {
          authority: "authoritative_record",
          verification: "unverified",
          derivation: "observation",
        },
      },
    });

    const exported = harness.queries.exportWorkspace(workspaceId);
    const second = createHarness();
    const imported = await second.app.request("/workspace/import", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(exported),
    });
    expect(imported.status).toBe(200);
    const secondStore = createSqliteAgentRunStore(second.db);
    // Exported records keep their original workspace id; read by record id.
    expect(await secondStore.getRun(run.id)).toEqual(run);
    expect(await secondStore.listToolInvocations(run.id)).toHaveLength(1);
    const secondSessionOperations =
      createSqliteAgentSessionOperationStore(second.db);
    expect(await secondSessionOperations.listOperations()).toHaveLength(1);
    expect(
      (await secondSessionOperations.listOperations())[0],
    ).toMatchObject({ id: "session-op-1", operation: "export" });
  });
});

describe("data routes: history state", () => {
  it("reports undo and redo targets with expected history ids", async () => {
    const harness = createHarness();
    const boot = await ensureDefaultWorkspace(harness.db);
    const workspaceId = boot.workspace.id;

    const initial = await harness.app.request(
      `/workspace/${workspaceId}/history-state`,
    );
    await expect(initial.json()).resolves.toEqual({
      canUndo: false,
      canRedo: false,
    });

    const created = await harness.bus.execute(
      envelope({
        type: "create_object",
        workspaceId,
        input: { type: "note", title: "History state", body: "" },
      }),
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const historyId = created.value.historyId!;

    const afterCreate = (await (
      await harness.app.request(`/workspace/${workspaceId}/history-state`)
    ).json()) as {
      canUndo: boolean;
      canRedo: boolean;
      undoEntry?: { id: string; commandType: string; changeCounts: { created: number } };
    };
    expect(afterCreate.canUndo).toBe(true);
    expect(afterCreate.canRedo).toBe(false);
    expect(afterCreate.undoEntry).toMatchObject({
      id: historyId,
      commandType: "create_object",
      changeCounts: { created: 1, updated: 0, deleted: 0 },
    });

    const undone = await harness.app.request("/undo", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ workspaceId, historyId }),
    });
    expect(undone.status).toBe(200);
    const afterUndo = (await (
      await harness.app.request(`/workspace/${workspaceId}/history-state`)
    ).json()) as {
      canUndo: boolean;
      canRedo: boolean;
      redoEntry?: { id: string; commandType: string };
    };
    expect(afterUndo).toMatchObject({
      canUndo: false,
      canRedo: true,
      redoEntry: { id: historyId, commandType: "create_object" },
    });
  });
});

describe("data routes: history list", () => {
  it("returns recent history summaries with status, counts, and size stats", async () => {
    const harness = createHarness();
    const boot = await ensureDefaultWorkspace(harness.db);
    const workspaceId = boot.workspace.id;

    const first = await harness.bus.execute(
      envelope({
        type: "create_object",
        workspaceId,
        input: { type: "note", title: "First", body: "" },
      }),
    );
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const firstId = first.value.historyId!;
    const second = await harness.bus.execute(
      envelope({
        type: "create_object",
        workspaceId,
        input: { type: "note", title: "Second", body: "" },
      }),
    );
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    const secondId = second.value.historyId!;
    const undo = await harness.bus.undo(workspaceId);
    expect(undo.ok).toBe(true);

    const response = await harness.app.request(
      `/workspace/${workspaceId}/history?limit=10`,
    );
    expect(response.status).toBe(200);
    const page = (await response.json()) as {
      entries: Array<{
        id: string;
        status: string;
        commandType: string;
        changeCounts: { created: number };
      }>;
      totalEntries: number;
      totalBytes: number;
      limit: number;
    };
    expect(page.limit).toBe(10);
    expect(page.totalEntries).toBe(2);
    expect(page.totalBytes).toBeGreaterThan(0);
    expect(page.entries.map((entry) => entry.id)).toEqual([secondId, firstId]);
    expect(page.entries[0]).toMatchObject({
      id: secondId,
      status: "undone",
      commandType: "create_object",
      changeCounts: { created: 1, updated: 0, deleted: 0 },
    });
    expect(page.entries[1]).toMatchObject({
      id: firstId,
      status: "applied",
    });

    const limited = (await (
      await harness.app.request(
        `/workspace/${workspaceId}/history?limit=1`,
      )
    ).json()) as { entries: unknown[]; totalEntries: number; limit: number };
    expect(limited.limit).toBe(1);
    expect(limited.entries).toHaveLength(1);
    expect(limited.totalEntries).toBe(2);
  });
});

describe("data routes: audit retention", () => {
  it("keeps audit events independent from history pruning and includes them in export", async () => {
    const harness = createHarness();
    const { workspaceId, discussionId } = await seedOutcome(harness);

    let events = harness.queries.listAuditEvents(workspaceId);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      kind: "command",
      commandType: "keep_discussion_outcome",
      workspaceId,
      actor: { type: "user" },
    });
    expect(events[0]?.details).toMatchObject({
      commandId: expect.any(String),
      historyId: expect.any(String),
      result: { outcomeId: expect.any(String) },
    });

    const started = await harness.bus.execute(
      envelope({
        type: "start_assistant_turn",
        discussionId,
        requestId: crypto.randomUUID(),
      }),
    );
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    const messageId = String(
      (started.value.result as { messageId: string }).messageId,
    );
    const failed = await harness.bus.execute(
      envelope({
        type: "fail_assistant_turn",
        messageId,
        status: "cancelled",
        errorCode: "TEST_CANCEL",
      }),
    );
    expect(failed.ok).toBe(true);
    events = harness.queries.listAuditEvents(workspaceId);
    expect(events).toHaveLength(3);
    const failedEvent = events.find(
      (event) => event.commandType === "fail_assistant_turn",
    );
    expect(failedEvent?.details).toMatchObject({
      result: {
        messageId,
        status: "cancelled",
        errorCode: "TEST_CANCEL",
      },
    });

    const undone = await harness.app.request("/undo", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ workspaceId }),
    });
    expect(undone.status).toBe(200);
    events = harness.queries.listAuditEvents(workspaceId);
    expect(events).toHaveLength(4);
    const undoEvent = events.find((event) => event.kind === "undo");
    expect(undoEvent?.details).toMatchObject({
      commandType: "keep_discussion_outcome",
      changedEntityIds: [expect.any(String)],
    });

    // A new undoable command truncates the redo history branch, not audit.
    const placed = await harness.bus.execute(
      envelope({
        type: "create_object",
        workspaceId,
        input: { type: "note", title: "History branch cleared", body: "" },
      }),
    );
    expect(placed.ok).toBe(true);
    events = harness.queries.listAuditEvents(workspaceId);
    expect(events).toHaveLength(4);

    const response = await harness.app.request(
      `/workspace/${workspaceId}/audit?limit=10`,
    );
    expect(response.status).toBe(200);
    const listed = (await response.json()) as Array<{ kind: string }>;
    expect(listed).toHaveLength(4);
    expect(listed.map((event) => event.kind).sort()).toEqual([
      "command",
      "command",
      "command",
      "undo",
    ]);

    const exported = harness.queries.exportWorkspace(workspaceId);
    expect(exported.data.auditEvents).toHaveLength(4);
    expect(
      (exported.data.discussions as Array<{ id: string }>).some(
        (discussion) => discussion.id === discussionId,
      ),
    ).toBe(true);
  });
});
