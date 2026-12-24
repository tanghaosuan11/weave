import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { afterEach, describe, expect, it } from "vitest";
import type { AIProposalDraft, DiscussionOutcome } from "@thinking/core";
import { resolveDiscussionContext } from "@thinking/core";
import {
  MIGRATED_TABLES,
  listUserTables,
  openDatabase,
} from "./client.js";
import { createSqliteTransactionRunner } from "./transaction-runner.js";
import { createWriteCoordinator } from "./write-coordinator.js";
import { createServerCommandBus, envelope } from "../../app/command-bus.js";
import {
  ensureDefaultWorkspace,
  normalizeLegacyObjectDetails,
} from "../bootstrap.js";
import { createQueries } from "../queries.js";
import * as tables from "./schema.js";

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

function tempDbPath(name: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "weave-sqlite-"));
  tempDirs.push(dir);
  return path.join(dir, name);
}

describe("SQLite migrate smoke", () => {
  it("creates every expected table on a fresh database", () => {
    const { sqlite } = openDatabase(":memory:");
    const tables = listUserTables(sqlite);
    expect(tables).toEqual([...MIGRATED_TABLES].sort());
    sqlite.close();
  });

  it("is idempotent when migrate runs again on reopen", () => {
    const file = tempDbPath("weave.sqlite");
    const first = openDatabase(file);
    first.sqlite
      .prepare(
        `INSERT INTO workspaces (id, updated_at, payload) VALUES (?, ?, ?)`,
      )
      .run("ws-1", Date.now(), JSON.stringify({ id: "ws-1" }));
    first.sqlite.close();

    const second = openDatabase(file);
    expect(listUserTables(second.sqlite)).toEqual([...MIGRATED_TABLES].sort());
    const row = second.sqlite
      .prepare(`SELECT id FROM workspaces WHERE id = ?`)
      .get("ws-1") as { id: string } | undefined;
    expect(row?.id).toBe("ws-1");
    second.sqlite.close();
  });

  it("repairs legacy kind=none typed object details idempotently", () => {
    const { db, sqlite } = openDatabase(":memory:");
    const now = Date.now();
    const legacyQuestion = {
      id: "obj-question",
      workspaceId: "ws-1",
      type: "question",
      title: "Legacy question",
      body: { format: "markdown", text: "" },
      details: { kind: "none" },
      tags: [],
      origin: { type: "user" },
      createdAt: now,
      updatedAt: now,
      revision: "rev-1",
    };
    sqlite
      .prepare(
        `INSERT INTO objects (id, workspace_id, type, updated_at, payload)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(
        legacyQuestion.id,
        legacyQuestion.workspaceId,
        legacyQuestion.type,
        legacyQuestion.updatedAt,
        JSON.stringify(legacyQuestion),
      );

    expect(normalizeLegacyObjectDetails(db)).toBe(1);
    const row = sqlite
      .prepare(`SELECT payload FROM objects WHERE id = ?`)
      .get(legacyQuestion.id) as { payload: string };
    expect(JSON.parse(row.payload).details).toEqual({
      kind: "question",
      status: "open",
    });
    // Idempotent: a second pass has nothing to repair.
    expect(normalizeLegacyObjectDetails(db)).toBe(0);
    sqlite.close();
  });
});

describe("SQLite object trace", () => {
  it("aggregates content origins, generation, support, and modifications", async () => {
    const { sqlite, db } = openDatabase(":memory:");
    const runner = createSqliteTransactionRunner(db, sqlite);
    const bus = createServerCommandBus(runner);
    const queries = createQueries(db);
    const boot = await ensureDefaultWorkspace(db);
    const workspaceId = boot.workspace.id;
    const boardId = boot.board.id;

    const discussionResult = await bus.execute(
      envelope({
        type: "create_discussion",
        boardId,
        title: "Trace discussion",
      }),
    );
    expect(discussionResult.ok).toBe(true);
    if (!discussionResult.ok) return;
    const discussionId = String(
      (discussionResult.value.result as { discussionId: string })
        .discussionId,
    );
    const appended = await bus.execute(
      envelope({
        type: "append_user_message",
        discussionId,
        content: "This claim comes from the trace discussion.",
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
    if (!appended.ok) return;
    const userMessageId = String(
      (appended.value.result as { messageId: string }).messageId,
    );
    const started = await bus.execute(
      envelope({
        type: "start_assistant_turn",
        discussionId,
        requestId: crypto.randomUUID(),
      }),
    );
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    const assistantMessageId = String(
      (started.value.result as { messageId: string }).messageId,
    );
    const source = {
      kind: "discussion_message" as const,
      discussionId,
      messageId: userMessageId,
    };
    const completed = await bus.execute(
      envelope({
        type: "complete_assistant_turn",
        messageId: assistantMessageId,
        content: "Trace reply.",
        proposal: {
          boardId,
          draft: {
            schemaVersion: 1,
            summary: "Trace proposal",
            response: "",
            operations: [
              {
                opId: "create_1",
                type: "create_object",
                ref: "item_1",
                object: {
                  type: "claim",
                  title: "Traced claim",
                  body: "From the trace discussion.",
                },
              },
              {
                opId: "place_1",
                type: "place_object",
                object: { kind: "new", ref: "item_1" },
              },
            ],
          },
          operationSources: { create_1: [source] },
          observedBoardRevision: boot.board.revision,
          baseObjectRevisions: [],
          inputDependencies: [
            {
              kind: "evidence",
              ref: "github:acme/demo@abc:README.md#sha256:123",
              sourceType: "external",
              revision: "abc",
              observedAt: 123,
            },
          ],
        },
      }),
    );
    expect(completed.ok).toBe(true);
    if (!completed.ok) return;
    const proposalId = String(
      (completed.value.result as { proposalId: string }).proposalId,
    );
    const applied = await bus.execute(
      envelope({
        type: "apply_proposal",
        proposalId,
        operationIds: ["create_1", "place_1"],
      }),
    );
    expect(applied.ok).toBe(true);
    const proposal = queries.getProposal(proposalId);
    const objectId = proposal?.operationStates.find(
      (state) => state.opId === "create_1",
    )?.resolvedEntityId;
    expect(objectId).toBeDefined();

    const evidence = await bus.execute(
      envelope({
        type: "create_object_and_place",
        workspaceId,
        boardId,
        input: {
          type: "evidence",
          title: "Supporting evidence",
          body: "Evidence body",
        },
        rect: { x: 0, y: 0, width: 260, height: 160 },
      }),
    );
    expect(evidence.ok).toBe(true);
    if (!evidence.ok) return;
    const evidenceId = String(
      (evidence.value.result as { objectId: string }).objectId,
    );
    const relation = await bus.execute(
      envelope({
        type: "create_relation",
        workspaceId,
        sourceObjectId: evidenceId,
        targetObjectId: objectId!,
        relationType: "supports",
        statement: "The evidence supports the claim.",
      }),
    );
    expect(relation.ok).toBe(true);
    if (!relation.ok) return;
    const relationId = String(
      (relation.value.result as { relationId: string }).relationId,
    );
    const relationTrace = queries.getRelationTrace(relationId);
    expect(relationTrace?.subject).toMatchObject({
      kind: "relation",
      relationType: "supports",
      sourceObject: { id: evidenceId },
      targetObject: { id: objectId },
    });
    expect(relationTrace?.contentOrigins).toEqual([]);

    const annotationDraft = await bus.execute(
      envelope({
        type: "create_discussion_proposal",
        discussionId,
        draft: {
          schemaVersion: 1,
          summary: "Annotate traced object",
          response: "",
          operations: [
            {
              opId: "annotation_1",
              type: "append_object_annotation",
              target: { kind: "existing", objectId: objectId! },
              text: "Annotated from the trace discussion.",
            },
          ],
        },
        operationSources: { annotation_1: [source] },
        observedBoardRevision: boot.board.revision,
        baseObjectRevisions: [
          {
            objectId: objectId!,
            revision: queries.getObject(objectId!)!.revision,
          },
        ],
      }),
    );
    expect(annotationDraft.ok).toBe(true);
    if (!annotationDraft.ok) return;
    const annotationProposalId = String(
      (annotationDraft.value.result as { proposalId: string }).proposalId,
    );
    const annotationApplied = await bus.execute(
      envelope({
        type: "apply_proposal",
        proposalId: annotationProposalId,
        operationIds: ["annotation_1"],
      }),
    );
    expect(annotationApplied.ok).toBe(true);
    const annotated = queries.getObject(objectId!);
    const annotationId = annotated?.annotations?.[0]?.id;
    expect(annotationId).toBeDefined();
    let annotationTrace = queries.getAnnotationTrace(
      objectId!,
      annotationId!,
    );
    expect(annotationTrace?.contentOrigins).toHaveLength(1);
    expect(annotationTrace?.generation[0]?.source).toMatchObject({
      proposalId: annotationProposalId,
      operationId: "annotation_1",
    });
    expect(annotationTrace?.modifications).toEqual([]);

    const annotationObject = queries.getObject(objectId!);
    const annotationUpdated = await bus.execute(
      envelope({
        type: "update_object_annotation",
        objectId: objectId!,
        annotationId: annotationId!,
        expectedRevision: annotationObject!.revision,
        text: "Edited annotation text.",
      }),
    );
    expect(annotationUpdated.ok).toBe(true);
    annotationTrace = queries.getAnnotationTrace(objectId!, annotationId!);
    expect(annotationTrace?.modifications[0]?.source).toMatchObject({
      change: "edited",
      excerpt: "Edited annotation text.",
    });

    const trace = queries.getObjectTrace(objectId!, boardId);
    expect(trace).not.toBeNull();
    if (!trace) return;
    expect(trace.contentOrigins).toHaveLength(1);
    expect(trace.contentOrigins[0]?.source).toMatchObject({
      discussionId,
      discussionTitle: "Trace discussion",
      messageId: userMessageId,
      messageRole: "user",
    });
    expect(trace.generation[0]?.source).toMatchObject({
      proposalId,
      operationId: "create_1",
      messageId: assistantMessageId,
      discussionId,
      inputDependencies: [
        {
          kind: "evidence",
          ref: "github:acme/demo@abc:README.md#sha256:123",
          sourceType: "external",
          revision: "abc",
          observedAt: 123,
        },
      ],
    });
    expect(trace.support).toHaveLength(1);
    expect(trace.support[0]?.source).toMatchObject({
      direction: "incoming",
      objectId: evidenceId,
      relationType: "supports",
    });
    expect(trace.modifications).toHaveLength(1);
    expect(trace.modifications[0]?.source).toMatchObject({
      kind: "annotation",
      change: "edited",
    });

    const object = queries.getObject(objectId!);
    if (!object) return;
    const updated = await bus.execute(
      envelope({
        type: "update_object",
        objectId: object.id,
        expectedRevision: object.revision,
        patch: { title: "Updated traced claim" },
      }),
    );
    expect(updated.ok).toBe(true);
    const afterUpdate = queries.getObjectTrace(objectId!, boardId);
    expect(afterUpdate?.notices).toContainEqual({
      code: "object_modified",
    });
  });
});

describe("SQLite discussion outcomes", () => {
  it("persists outcomes with a unique capture key and exports them", async () => {
    const { sqlite, db } = openDatabase(":memory:");
    const runner = createSqliteTransactionRunner(db, sqlite);
    const bus = createServerCommandBus(runner);
    const queries = createQueries(db);

    const boot = await ensureDefaultWorkspace(db);
    const created = await bus.execute(
      envelope({
        type: "create_discussion",
        boardId: boot.board.id,
        title: "Outcome discussion",
      }),
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const discussionId = String(
      (created.value.result as { discussionId: string }).discussionId,
    );
    const now = Date.now();
    const outcome: DiscussionOutcome = {
      id: "outcome-1",
      workspaceId: boot.workspace.id,
      discussionId,
      kind: "finding",
      text: "Short-term speed is not long-term productivity.",
      status: "kept",
      origin: { type: "ai" },
      keptBy: { type: "user" },
      sourceMessageIds: ["message-1"],
      capturedFrom: {
        kind: "summary_claim",
        summaryUpdatedAt: now,
        coveredThroughMessageId: "message-1",
        category: "userAsserted",
      },
      captureKey: "capture-1",
      keptAt: now,
      createdAt: now,
      updatedAt: now,
      revision: "rev-1",
    };

    await runner.run(["discussionOutcomes"], async (tx) => {
      await tx.add("discussionOutcomes", outcome);
    });

    expect(queries.listDiscussionOutcomes(discussionId)).toHaveLength(1);
    expect(
      queries.listDiscussionOutcomes(discussionId)[0]?.text,
    ).toBe(outcome.text);

    await expect(
      runner.run(["discussionOutcomes"], async (tx) => {
        await tx.add("discussionOutcomes", {
          ...outcome,
          id: "outcome-2",
          revision: "rev-2",
        });
      }),
    ).rejects.toThrow();

    const exported = queries.exportWorkspace(boot.workspace.id);
    expect(exported.schemaVersion).toBe(3);
    expect(exported.data.discussionOutcomes).toHaveLength(1);
    expect(exported.data.decisions).toEqual([]);
    sqlite.close();
  });

  it("runs the outcome command lifecycle through the real runner", async () => {
    const { sqlite, db } = openDatabase(":memory:");
    const runner = createSqliteTransactionRunner(db, sqlite);
    const bus = createServerCommandBus(runner);
    const queries = createQueries(db);
    const boot = await ensureDefaultWorkspace(db);
    const snapshot = () => ({
      boardId: boot.board.id,
      selectedObjectIds: [],
      objects: [],
      relations: [],
      recentMessages: [],
      boardRevision: 0,
      createdAt: Date.now(),
    });

    const discussion = await bus.execute(
      envelope({
        type: "create_discussion",
        boardId: boot.board.id,
        title: "Outcome commands",
      }),
    );
    expect(discussion.ok).toBe(true);
    if (!discussion.ok) return;
    const discussionId = String(
      (discussion.value.result as { discussionId: string }).discussionId,
    );

    const appended = await bus.execute(
      envelope(
        {
          type: "append_user_message",
          discussionId,
          content: "A source message",
          contextSnapshot: snapshot(),
        },
        { type: "user" },
        {
          commandId: crypto.randomUUID(),
          issuedAt: Date.now(),
        },
      ),
    );
    expect(appended.ok).toBe(true);
    if (!appended.ok) return;
    const messageId = String(
      (appended.value.result as { messageId: string }).messageId,
    );

    const kept = await bus.execute(
      envelope(
        {
          type: "keep_discussion_outcome",
          discussionId,
          text: "Short-term speed is not long-term productivity.",
          sourceMessageIds: [messageId],
          capturedFrom: {
            kind: "summary_claim",
            summaryUpdatedAt: Date.now(),
            coveredThroughMessageId: messageId,
            category: "userAsserted",
          },
        },
        { type: "user" },
        { commandId: crypto.randomUUID(), issuedAt: Date.now() },
      ),
    );
    expect(kept.ok).toBe(true);
    if (!kept.ok) return;
    const outcomeId = String(
      (kept.value.result as { outcomeId: string }).outcomeId,
    );
    const keptRevision = String(
      (kept.value.result as { revision: string }).revision,
    );

    const outcomes = queries.listDiscussionOutcomes(discussionId);
    expect(outcomes).toHaveLength(1);
    expect(outcomes[0]).toMatchObject({
      id: outcomeId,
      status: "kept",
      origin: { type: "ai" },
      keptBy: { type: "user" },
    });

    const updated = await bus.execute(
      envelope({
        type: "update_discussion_outcome",
        outcomeId,
        expectedRevision: keptRevision,
        patch: { text: "Edited outcome", kind: "decision" },
      }),
    );
    expect(updated.ok).toBe(true);
    if (!updated.ok) return;
    const updatedRevision = String(
      (updated.value.result as { revision: string }).revision,
    );

    const dismissed = await bus.execute(
      envelope({
        type: "dismiss_discussion_outcome",
        outcomeId,
        expectedRevision: updatedRevision,
      }),
    );
    expect(dismissed.ok).toBe(true);
    if (!dismissed.ok) return;
    const dismissedRevision = String(
      (dismissed.value.result as { revision: string }).revision,
    );

    const restored = await bus.execute(
      envelope({
        type: "restore_discussion_outcome",
        outcomeId,
        expectedRevision: dismissedRevision,
      }),
    );
    expect(restored.ok).toBe(true);
    expect(queries.listDiscussionOutcomes(discussionId)[0]).toMatchObject({
      text: "Edited outcome",
      kind: "decision",
      status: "kept",
    });
    sqlite.close();
  });

  it("rolls back a promotion when placement fails", async () => {
    const { sqlite, db } = openDatabase(":memory:");
    const runner = createSqliteTransactionRunner(db, sqlite);
    const bus = createServerCommandBus(runner);
    const queries = createQueries(db);
    const boot = await ensureDefaultWorkspace(db);
    const boardRevision =
      queries.getBoardSnapshot(boot.board.id)!.board.revision;

    const discussion = await bus.execute(
      envelope({
        type: "create_discussion",
        boardId: boot.board.id,
        title: "Promotion rollback",
      }),
    );
    expect(discussion.ok).toBe(true);
    if (!discussion.ok) return;
    const discussionId = String(
      (discussion.value.result as { discussionId: string }).discussionId,
    );
    const appended = await bus.execute(
      envelope({
        type: "append_user_message",
        discussionId,
        content: "A source message",
        contextSnapshot: {
          boardId: boot.board.id,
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
    if (!appended.ok) return;
    const messageId = String(
      (appended.value.result as { messageId: string }).messageId,
    );
    const kept = await bus.execute(
      envelope({
        type: "keep_discussion_outcome",
        discussionId,
        text: "A kept outcome that will fail placement.",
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
    if (!kept.ok) return;
    const outcomeId = String(
      (kept.value.result as { outcomeId: string }).outcomeId,
    );
    const outcomeRevision = String(
      (kept.value.result as { revision: string }).revision,
    );

    const createOpId = "promotion_create";
    const placeOpId = "promotion_place";
    const draft: AIProposalDraft = {
      schemaVersion: 1,
      summary: "Promote into a missing section.",
      response: "",
      operations: [
        {
          opId: createOpId,
          type: "create_object",
          ref: "promotion_object",
          object: {
            type: "claim",
            title: "Rollback claim",
            body: "This object must be rolled back.",
          },
        },
        {
          opId: placeOpId,
          type: "place_object",
          object: { kind: "new", ref: "promotion_object" },
          section: {
            kind: "existing",
            sectionId: crypto.randomUUID(),
          },
        },
      ],
    };
    const proposal = await bus.execute(
      envelope({
        type: "create_discussion_proposal",
        discussionId,
        draft,
        observedBoardRevision: boardRevision,
        baseObjectRevisions: [],
        promotionSource: {
          outcomeId,
          outcomeRevision,
          createObjectOpId: createOpId,
          placeObjectOpId: placeOpId,
        },
      }),
    );
    expect(proposal.ok).toBe(true);
    if (!proposal.ok) return;
    const proposalId = String(
      (proposal.value.result as { proposalId: string }).proposalId,
    );

    const applied = await bus.execute(
      envelope({
        type: "apply_proposal",
        proposalId,
        operationIds: [createOpId, placeOpId],
      }),
    );
    expect(applied.ok).toBe(false);

    const outcomes = queries.listDiscussionOutcomes(discussionId);
    expect(outcomes).toHaveLength(1);
    expect(outcomes[0]?.status).toBe("kept");
    expect(
      queries.getBoardSnapshot(boot.board.id)?.placements,
    ).toHaveLength(0);
    const objectCount = sqlite
      .prepare("SELECT COUNT(*) AS n FROM objects")
      .get() as { n: number };
    expect(objectCount.n).toBe(0);
    sqlite.close();
  });
});

describe("SQLite command bus integration", () => {
  it("persists create / move / assign / relation / undo through the real runner", async () => {
    const { sqlite, db } = openDatabase(":memory:");
    const runner = createSqliteTransactionRunner(db, sqlite);
    const bus = createServerCommandBus(runner);
    const queries = createQueries(db);

    const boot = await ensureDefaultWorkspace(db);
    const workspaceId = boot.workspace.id;
    const boardId = boot.board.id;

    const sectionCreated = await bus.execute(
      envelope({
        type: "create_section",
        boardId,
        title: "Cluster",
        rect: { x: 0, y: 0, width: 500, height: 400 },
        color: "#7a8f6a",
      }),
    );
    expect(sectionCreated.ok).toBe(true);
    if (!sectionCreated.ok) return;
    const sectionId = String(
      (sectionCreated.value.result as { sectionId: string }).sectionId,
    );

    const placed = await bus.execute(
      envelope({
        type: "create_object_and_place",
        workspaceId,
        boardId,
        input: { type: "claim", title: "A", body: "alpha" },
        rect: { x: 40, y: 40, width: 200, height: 120 },
      }),
    );
    expect(placed.ok).toBe(true);
    if (!placed.ok) return;

    const placementId = String(
      (placed.value.result as { placementId: string }).placementId,
    );
    const objectId = String(
      (placed.value.result as { objectId: string }).objectId,
    );

    let snapshot = queries.getBoardSnapshot(boardId);
    expect(snapshot?.placements).toHaveLength(1);
    expect(snapshot?.sections).toHaveLength(1);
    const placementRev = snapshot!.placements[0]!.placement.revision;

    const moved = await bus.execute(
      envelope({
        type: "move_placement",
        placementId,
        expectedRevision: placementRev,
        position: { x: 80, y: 90 },
      }),
    );
    expect(moved.ok).toBe(true);
    if (!moved.ok) return;
    const moveRevision = String(
      (moved.value.result as { revision: string }).revision,
    );

    const assigned = await bus.execute(
      envelope({
        type: "assign_placement_to_section",
        placementId,
        expectedRevision: moveRevision,
        sectionId,
      }),
    );
    expect(assigned.ok).toBe(true);

    const other = await bus.execute(
      envelope({
        type: "create_object_and_place",
        workspaceId,
        boardId,
        input: { type: "evidence", title: "B", body: "beta", details: {
          kind: "evidence",
          evidence: { sourceKind: "other" },
        } },
        rect: { x: 320, y: 40, width: 200, height: 120 },
      }),
    );
    expect(other.ok).toBe(true);
    if (!other.ok) return;
    const targetObjectId = String(
      (other.value.result as { objectId: string }).objectId,
    );

    const related = await bus.execute(
      envelope({
        type: "create_relation",
        workspaceId,
        sourceObjectId: objectId,
        targetObjectId,
        relationType: "supports",
        statement: "B supports A",
      }),
    );
    expect(related.ok).toBe(true);

    snapshot = queries.getBoardSnapshot(boardId);
    expect(snapshot?.placements).toHaveLength(2);
    expect(snapshot?.relations).toHaveLength(1);
    expect(
      snapshot?.placements.find((p) => p.placement.id === placementId)?.placement
        .sectionId,
    ).toBe(sectionId);
    expect(
      snapshot?.placements.find((p) => p.placement.id === placementId)?.placement
        .x,
    ).toBe(80);

    const undone = await bus.undo(workspaceId);
    expect(undone.ok).toBe(true);
    snapshot = queries.getBoardSnapshot(boardId);
    expect(snapshot?.relations).toHaveLength(0);

    sqlite.close();
  });

  it("rejects stale placement revisions", async () => {
    const { sqlite, db } = openDatabase(":memory:");
    const runner = createSqliteTransactionRunner(db, sqlite);
    const bus = createServerCommandBus(runner);
    const boot = await ensureDefaultWorkspace(db);

    const placed = await bus.execute(
      envelope({
        type: "create_object_and_place",
        workspaceId: boot.workspace.id,
        boardId: boot.board.id,
        input: { type: "note", title: "N", body: "" },
        rect: { x: 10, y: 10, width: 200, height: 120 },
      }),
    );
    expect(placed.ok).toBe(true);
    if (!placed.ok) return;
    const placementId = String(
      (placed.value.result as { placementId: string }).placementId,
    );

    const conflict = await bus.execute(
      envelope({
        type: "move_placement",
        placementId,
        expectedRevision: "stale-revision",
        position: { x: 1, y: 1 },
      }),
    );
    expect(conflict.ok).toBe(false);
    if (conflict.ok) return;
    expect(conflict.error.code).toBe("REVISION_CONFLICT");
    sqlite.close();
  });
});


describe("SQLite transaction safety and history migration", () => {
  it("migrates legacy history rows to ordered sequence and status columns", async () => {
    const file = tempDbPath("legacy-history.sqlite");
    const raw = new Database(file);
    raw.exec(`
      CREATE TABLE history (
        id TEXT PRIMARY KEY NOT NULL,
        workspace_id TEXT NOT NULL,
        board_id TEXT,
        created_at INTEGER NOT NULL,
        group_id TEXT,
        payload TEXT NOT NULL
      );
    `);
    const insert = raw.prepare(
      `INSERT INTO history (id, workspace_id, board_id, created_at, group_id, payload)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );
    insert.run(
      "h1",
      "ws-legacy",
      null,
      100,
      null,
      JSON.stringify({ id: "h1", workspaceId: "ws-legacy", status: "applied" }),
    );
    insert.run(
      "h2",
      "ws-legacy",
      null,
      200,
      null,
      JSON.stringify({ id: "h2", workspaceId: "ws-legacy", status: "undone" }),
    );
    raw.close();

    const { sqlite, db, readSqlite } = openDatabase(file);
    const runner = createSqliteTransactionRunner(db, sqlite);
    const meta = await runner.run(["history"], (tx) =>
      tx.listHistoryMeta("ws-legacy"),
    );
    expect(meta.map((entry) => entry.id)).toEqual(["h1", "h2"]);
    expect(meta.map((entry) => entry.sequence)).toEqual([1, 2]);
    expect(meta.map((entry) => entry.status)).toEqual(["applied", "undone"]);
    const entries = await runner.run(["history"], (tx) =>
      tx.listHistory("ws-legacy"),
    );
    expect(entries.find((entry) => entry.id === "h1")?.sequence).toBe(1);
    expect(entries.find((entry) => entry.id === "h2")?.status).toBe("undone");
    sqlite.close();
    readSqlite.close();
  });

  it("rolls back failed transactions and recovers the write queue", async () => {
    const { sqlite, db } = openDatabase(":memory:");
    const coordinator = createWriteCoordinator(sqlite);
    const runner = createSqliteTransactionRunner(db, sqlite, coordinator);
    const id = crypto.randomUUID();

    await expect(
      runner.run(["objects"], async (tx) => {
        await tx.add("objects", {
          id,
          workspaceId: "ws",
          type: "note",
          title: "Will roll back",
          body: { format: "markdown", text: "" },
          details: { kind: "none" },
          tags: [],
          origin: { type: "user" },
          createdAt: 1,
          updatedAt: 1,
          revision: "r1",
        } as never);
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    expect(
      await runner.run(["objects"], (tx) => tx.get("objects", id)),
    ).toBeUndefined();

    await runner.run(["objects"], async (tx) => {
      await tx.add("objects", {
        id,
        workspaceId: "ws",
        type: "note",
        title: "After rollback",
        body: { format: "markdown", text: "" },
        details: { kind: "none" },
        tags: [],
        origin: { type: "user" },
        createdAt: 1,
        updatedAt: 1,
        revision: "r2",
      } as never);
    });
    expect(
      (await runner.run(["objects"], (tx) => tx.get("objects", id)))?.title,
    ).toBe("After rollback");
    sqlite.close();
  });

  it("serializes concurrent transactions and isolates readers from uncommitted state", async () => {
    const file = tempDbPath("concurrency.sqlite");
    const { sqlite, db, readDb, readSqlite } = openDatabase(file);
    const coordinator = createWriteCoordinator(sqlite);
    const runner = createSqliteTransactionRunner(db, sqlite, coordinator);
    const queries = createQueries(readDb);
    const id = crypto.randomUUID();
    let entered!: () => void;
    let release!: () => void;
    const enteredPromise = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let secondFinished = false;

    const first = runner.run(["objects"], async (tx) => {
      await tx.add("objects", {
        id,
        workspaceId: "ws",
        type: "note",
        title: "Uncommitted",
        body: { format: "markdown", text: "" },
        details: { kind: "none" },
        tags: [],
        origin: { type: "user" },
        createdAt: 1,
        updatedAt: 1,
        revision: "r1",
      } as never);
      entered();
      await gate;
    });
    await enteredPromise;
    expect(queries.getObject(id)).toBeNull();

    const second = runner
      .run(["objects"], async (tx) => {
        const current = await tx.get("objects", id);
        expect(current?.title).toBe("Uncommitted");
      })
      .then(() => {
        secondFinished = true;
      });
    await Promise.resolve();
    expect(secondFinished).toBe(false);
    release();
    await Promise.all([first, second]);
    expect(secondFinished).toBe(true);
    expect(queries.getObject(id)?.title).toBe("Uncommitted");

    const direct = coordinator.runExclusive(() => {
      db.insert(tables.boardViewStates)
        .values({
          boardId: "board-direct",
          updatedAt: 1,
          payload: JSON.stringify({ boardId: "board-direct" }),
        })
        .run();
    });
    await direct;
    const row = readSqlite
      .prepare("SELECT board_id FROM board_view_states WHERE board_id = ?")
      .get("board-direct") as { board_id: string } | undefined;
    expect(row?.board_id).toBe("board-direct");

    await expect(
      coordinator.runExclusive(() =>
        coordinator.runExclusive(() => "nested"),
      ),
    ).rejects.toThrow(/Nested database write/);
    await expect(coordinator.runExclusive(() => "still works")).resolves.toBe(
      "still works",
    );
    sqlite.close();
    readSqlite.close();
  });

  it("serializes concurrent CommandBus writes", async () => {
    const { sqlite, db } = openDatabase(":memory:");
    const coordinator = createWriteCoordinator(sqlite);
    const runner = createSqliteTransactionRunner(db, sqlite, coordinator);
    const bus = createServerCommandBus(runner);
    const boot = await ensureDefaultWorkspace(db);
    const results = await Promise.all(
      Array.from({ length: 8 }, (_, index) =>
        bus.execute(
          envelope({
            type: "create_object",
            workspaceId: boot.workspace.id,
            input: {
              type: "note",
              title: `Concurrent ${index}`,
              body: "",
            },
          }),
        ),
      ),
    );
    expect(results.every((result) => result.ok)).toBe(true);
    const history = await runner.run(["history"], (tx) =>
      tx.listHistoryMeta(boot.workspace.id),
    );
    expect(history).toHaveLength(8);
    expect(history.map((entry) => entry.sequence).sort((a, b) => a - b)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8,
    ]);
    sqlite.close();
  });
});

describe("Decision analysis run separation", () => {
  it("migrates embedded analysis runs into the independent table and queries reattach them", async () => {
    const file = tempDbPath("legacy-decision.sqlite");
    const first = openDatabase(file);
    const now = Date.now();
    const run = {
      id: "run-1",
      decisionId: "decision-1",
      frameRevision: "frame-rev",
      inputHash: "hash",
      inputSnapshot: {
        frameRevision: "frame-rev",
        members: [],
        sourceUserMessageIds: [],
      },
      generatedAnalysis: {
        summary: "generated",
        evaluations: [],
        scenarioRankings: [],
        rules: [],
        missingEvidence: [],
        assumptions: [],
      },
      acceptedAnalysis: {
        summary: "accepted",
        evaluations: [],
        scenarioRankings: [],
        rules: [],
        missingEvidence: [],
        assumptions: [],
      },
      model: { providerId: "test", modelId: "test" },
      sourceUserMessageIds: [],
      createdAt: now,
      savedAt: now,
      savedBy: { type: "user" },
    };
    const legacyDecision = {
      id: "decision-1",
      workspaceId: "ws-1",
      boardId: "board-1",
      primaryDiscussionId: "discussion-1",
      title: "Legacy decision",
      frame: {
        questionObjectId: "q",
        optionObjectIds: ["a", "b"],
        criterionObjectIds: ["c"],
        scenarioObjectIds: [],
        evidenceObjectIds: [],
        composition: "alternatives",
        revision: "frame-rev",
      },
      analysisRuns: [run],
      createdAt: now,
      updatedAt: now,
      revision: "decision-rev",
    };
    first.sqlite
      .prepare(
        `INSERT INTO decisions
           (id, workspace_id, board_id, primary_discussion_id, updated_at, payload)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        legacyDecision.id,
        legacyDecision.workspaceId,
        legacyDecision.boardId,
        legacyDecision.primaryDiscussionId,
        now,
        JSON.stringify(legacyDecision),
      );
    first.sqlite.close();
    first.readSqlite.close();

    const second = openDatabase(file);
    const queries = createQueries(second.readDb);
    const decision = queries.getDecision("decision-1");
    expect(decision?.analysisRuns).toHaveLength(1);
    expect(decision?.analysisRuns?.[0]).toMatchObject({ id: "run-1" });

    const storedDecision = second.sqlite
      .prepare(`SELECT payload FROM decisions WHERE id = ?`)
      .get("decision-1") as { payload: string };
    expect(JSON.parse(storedDecision.payload).analysisRuns).toBeUndefined();
    const storedRun = second.sqlite
      .prepare(`SELECT decision_id FROM decision_analysis_runs WHERE id = ?`)
      .get("run-1") as { decision_id: string } | undefined;
    expect(storedRun?.decision_id).toBe("decision-1");

    const exported = queries.exportWorkspace("ws-1");
    const exportedDecision = exported.data.decisions.find(
      (item) => item.id === "decision-1",
    );
    expect(exportedDecision?.analysisRuns).toHaveLength(1);
    second.sqlite.close();
    second.readSqlite.close();
  });
});

describe("SQLite cross-board knowledge relations", () => {
  it("keeps render edges board-local while knowledge context and trace see cross-board relations", async () => {
    const { sqlite, db } = openDatabase(":memory:");
    const bus = createServerCommandBus(
      createSqliteTransactionRunner(db, sqlite),
    );
    const queries = createQueries(db);
    const boot = await ensureDefaultWorkspace(db);
    const workspaceId = boot.workspace.id;
    const board1 = boot.board.id;

    const secondBoardResult = await bus.execute(
      envelope({
        type: "create_board",
        workspaceId,
        title: "Route Board",
      }),
    );
    expect(secondBoardResult.ok).toBe(true);
    if (!secondBoardResult.ok) return;
    const board2 = String(
      (secondBoardResult.value.result as { boardId: string }).boardId,
    );

    const worldObjectResult = await bus.execute(
      envelope({
        type: "create_object_and_place",
        workspaceId,
        boardId: board1,
        input: {
          type: "note",
          title: "World theme",
          body: "Shared theme on the World Bible board.",
        },
        rect: { x: 0, y: 0, width: 260, height: 160 },
      }),
    );
    expect(worldObjectResult.ok).toBe(true);
    if (!worldObjectResult.ok) return;
    const worldObjectId = String(
      (worldObjectResult.value.result as { objectId: string }).objectId,
    );

    const sceneResult = await bus.execute(
      envelope({
        type: "create_object_and_place",
        workspaceId,
        boardId: board2,
        input: {
          type: "claim",
          title: "Route scene",
          body: "Route scene references the shared theme.",
        },
        rect: { x: 0, y: 0, width: 260, height: 160 },
      }),
    );
    expect(sceneResult.ok).toBe(true);
    if (!sceneResult.ok) return;
    const sceneId = String(
      (sceneResult.value.result as { objectId: string }).objectId,
    );

    const relationResult = await bus.execute(
      envelope({
        type: "create_relation",
        workspaceId,
        sourceObjectId: sceneId,
        targetObjectId: worldObjectId,
        relationType: "supports",
        statement: "The route scene explicitly supports the theme.",
      }),
    );
    expect(relationResult.ok).toBe(true);
    if (!relationResult.ok) return;
    const relationId = String(
      (relationResult.value.result as { relationId: string }).relationId,
    );

    const worldSnapshot = queries.getBoardSnapshot(board1)!;
    const routeSnapshot = queries.getBoardSnapshot(board2)!;
    expect(worldSnapshot.relations).toHaveLength(0);
    expect(routeSnapshot.relations).toHaveLength(0);
    expect(worldSnapshot.knowledgeRelations?.map((rel) => rel.id)).toContain(
      relationId,
    );
    expect(routeSnapshot.knowledgeRelations?.map((rel) => rel.id)).toContain(
      relationId,
    );

    const trace = queries.getObjectTrace(sceneId, board2)!;
    expect(trace.support).toHaveLength(1);
    expect(trace.support[0]?.source).toMatchObject({
      kind: "relation",
      relationId,
      objectId: worldObjectId,
      objectTitle: "World theme",
      direction: "outgoing",
    });

    const resolved = await resolveDiscussionContext(
      {
        boardId: board2,
        discussionId: "cross-board-context-test",
        userPrompt: "What supports this route scene?",
        selectedObjectIds: [sceneId],
        turnReferenceIds: [sceneId],
        pinnedObjectIds: [],
        scope: { kind: "selection", objectIds: [sceneId] },
      },
      {
        snapshot: routeSnapshot,
        messages: [],
        outcomes: [],
        loadObject: (id) => queries.getObject(id),
      },
    );
    expect(
      resolved.context.relatedObjects.map((object) => object.id),
    ).toContain(worldObjectId);
    expect(resolved.context.relations.map((rel) => rel.id)).toContain(
      relationId,
    );
    expect(
      resolved.snapshot.includedObjects.map((item) => item.objectId),
    ).toContain(worldObjectId);
    expect(
      resolved.snapshot.relations.map((relation) => relation.relationId),
    ).toContain(relationId);
    expect(
      routeSnapshot.knowledgeObjects?.map((object) => object.id),
    ).toContain(worldObjectId);
  });
});

describe("SQLite entity change audit", () => {
  it("records Proposal and direct command modifications in trace and keeps them after undo/branch truncation", async () => {
    const { sqlite, db } = openDatabase(":memory:");
    const bus = createServerCommandBus(
      createSqliteTransactionRunner(db, sqlite),
    );
    const queries = createQueries(db);
    const boot = await ensureDefaultWorkspace(db);
    const workspaceId = boot.workspace.id;
    const boardId = boot.board.id;

    const discussionResult = await bus.execute(
      envelope({
        type: "create_discussion",
        boardId,
        title: "Entity audit discussion",
      }),
    );
    expect(discussionResult.ok).toBe(true);
    if (!discussionResult.ok) return;
    const discussionId = String(
      (discussionResult.value.result as { discussionId: string })
        .discussionId,
    );

    const created = await bus.execute(
      envelope({
        type: "create_object_and_place",
        workspaceId,
        boardId,
        input: { type: "claim", title: "Audited card", body: "Body" },
        rect: { x: 0, y: 0, width: 260, height: 160 },
      }),
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const objectId = String(
      (created.value.result as { objectId: string }).objectId,
    );
    const beforeProposal = queries.getObject(objectId)!;

    const proposalDraft: AIProposalDraft = {
      schemaVersion: 1,
      summary: "Update tags and annotate audited card",
      response: "",
      operations: [
        {
          opId: "update_tags",
          type: "update_object",
          target: { kind: "existing", objectId },
          patch: { tags: ["proposal-tag"] },
        },
        {
          opId: "annotate_card",
          type: "append_object_annotation",
          target: { kind: "existing", objectId },
          text: "Proposal annotation",
        },
      ],
    };
    const proposal = await bus.execute(
      envelope({
        type: "create_discussion_proposal",
        discussionId,
        draft: proposalDraft,
        observedBoardRevision: "stale-board-revision",
        baseObjectRevisions: [
          { objectId, revision: beforeProposal.revision },
        ],
      }),
    );
    expect(proposal.ok).toBe(true);
    if (!proposal.ok) return;
    const proposalId = String(
      (proposal.value.result as { proposalId: string }).proposalId,
    );
    const applied = await bus.execute(
      envelope({
        type: "apply_proposal",
        proposalId,
        operationIds: ["update_tags", "annotate_card"],
      }),
    );
    expect(applied.ok).toBe(true);

    let changes = queries.listEntityChanges(workspaceId, {
      entityTable: "objects",
      entityId: objectId,
    });
    const proposalChange = changes.find(
      (change) =>
        change.changeType === "updated" &&
        change.proposalId === proposalId,
    );
    expect(proposalChange).toMatchObject({
      commandType: "apply_proposal",
      proposalId,
      actor: { type: "user" },
    });
    expect(proposalChange?.operationIds).toEqual([
      "update_tags",
      "annotate_card",
    ]);
    expect(proposalChange?.changedFields).toEqual(
      expect.arrayContaining(["annotations", "tags"]),
    );

    let trace = queries.getObjectTrace(objectId, boardId)!;
    const proposalModification = trace.modifications.find(
      (item) => item.source.kind === "entity_change",
    );
    expect(proposalModification?.source).toMatchObject({
      kind: "entity_change",
      proposalId,
      operationIds: ["update_tags", "annotate_card"],
      changedFields: ["tags"],
      action: "updated",
    });
    expect(
      trace.modifications.some(
        (item) =>
          item.source.kind === "annotation" &&
          item.source.change === "created",
      ),
    ).toBe(true);

    const current = queries.getObject(objectId)!;
    const updated = await bus.execute(
      envelope({
        type: "update_object",
        objectId,
        expectedRevision: current.revision,
        patch: { title: "Audited card renamed" },
      }),
    );
    expect(updated.ok).toBe(true);
    changes = queries.listEntityChanges(workspaceId, {
      entityTable: "objects",
      entityId: objectId,
    });
    expect(changes.at(-1)).toMatchObject({
      commandType: "update_object",
      changedFields: ["title"],
      changeType: "updated",
    });
    trace = queries.getObjectTrace(objectId, boardId)!;
    expect(
      trace.modifications.some(
        (item) =>
          item.source.kind === "entity_change" &&
          item.source.commandType === "update_object" &&
          item.source.changedFields?.[0] === "title",
      ),
    ).toBe(true);

    // Undo the title edit, then create a new undoable command to truncate the
    // redo branch. Entity-change audit facts must survive both lifecycle events.
    const undone = await bus.undo(workspaceId);
    expect(undone.ok).toBe(true);
    const branchCommand = await bus.execute(
      envelope({
        type: "create_object",
        workspaceId,
        input: { type: "note", title: "Branch reset", body: "" },
      }),
    );
    expect(branchCommand.ok).toBe(true);
    changes = queries.listEntityChanges(workspaceId, {
      entityTable: "objects",
      entityId: objectId,
    });
    expect(
      changes.some(
        (change) =>
          change.commandType === "update_object" &&
          change.changedFields.includes("title"),
      ),
    ).toBe(true);
    const exported = queries.exportWorkspace(workspaceId);
    expect(exported.data.entityChanges).toEqual(
      queries.listEntityChanges(workspaceId, { limit: 500 }),
    );
  });
});
