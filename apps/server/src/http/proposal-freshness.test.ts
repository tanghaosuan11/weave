import { describe, expect, it } from "vitest";
import { createServerCommandBus, envelope } from "../app/command-bus.js";
import { ensureDefaultWorkspace } from "../infrastructure/bootstrap.js";
import { openDatabase } from "../infrastructure/db/client.js";
import { createSqliteTransactionRunner } from "../infrastructure/db/transaction-runner.js";
import { createWriteCoordinator } from "../infrastructure/db/write-coordinator.js";
import { createQueries } from "../infrastructure/queries.js";
import { createDataRoutes } from "./data-routes.js";

async function createHarness() {
  const { db, sqlite } = openDatabase(":memory:");
  const coordinator = createWriteCoordinator(sqlite);
  const bus = createServerCommandBus(
    createSqliteTransactionRunner(db, sqlite, coordinator),
  );
  const queries = createQueries(db);
  const app = createDataRoutes({ bus, queries, db, coordinator });
  const boot = await ensureDefaultWorkspace(db);
  return { db, sqlite, coordinator, bus, queries, app, boot };
}

async function createObject(
  bus: ReturnType<typeof createServerCommandBus>,
  workspaceId: string,
  title: string,
) {
  const result = await bus.execute(
    envelope({
      type: "create_object",
      workspaceId,
      input: { type: "claim", title, body: "body" },
    }),
  );
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error("create object failed");
  const objectId = String(
    (result.value.result as { objectId: string }).objectId,
  );
  return objectId;
}

describe("proposal freshness route", () => {
  it("reports fresh dependencies and flips to stale only when a recorded input changes", async () => {
    const harness = await createHarness();
    const workspaceId = harness.boot.workspace.id;
    const boardId = harness.boot.board.id;
    const objectId = await createObject(harness.bus, workspaceId, "Input");
    const unrelatedId = await createObject(
      harness.bus,
      workspaceId,
      "Unrelated",
    );
    const object = harness.queries.getObject(objectId)!;
    const unrelated = harness.queries.getObject(unrelatedId)!;
    const discussion = await harness.bus.execute(
      envelope({
        type: "create_discussion",
        boardId,
        title: "Freshness discussion",
      }),
    );
    expect(discussion.ok).toBe(true);
    if (!discussion.ok) return;
    const discussionId = String(
      (discussion.value.result as { discussionId: string }).discussionId,
    );
    const boardRevision =
      harness.queries.getBoardSnapshot(boardId)!.board.revision;
    const objectRef = `object:${objectId}@${object.revision}`;
    const evidenceRef = "github:acme/demo@abc:README.md#sha256:123";
    const created = await harness.bus.execute(
      envelope({
        type: "create_discussion_proposal",
        discussionId,
        draft: {
          schemaVersion: 1,
          summary: "Freshness proposal",
          response: "",
          operations: [
            {
              opId: "create",
              type: "create_object",
              ref: "new_1",
              object: { type: "claim", title: "New", body: "body" },
            },
          ],
        },
        observedBoardRevision: boardRevision,
        baseObjectRevisions: [],
        inputDependencies: [
          {
            kind: "object_revision",
            ref: objectRef,
            objectId,
            revision: object.revision,
          },
          {
            kind: "evidence",
            ref: evidenceRef,
            sourceType: "external",
            revision: "abc",
            observedAt: 123,
          },
        ],
      }),
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const proposalId = String(
      (created.value.result as { proposalId: string }).proposalId,
    );

    const freshResponse = await harness.app.request(
      `/proposals/${proposalId}/freshness`,
    );
    expect(freshResponse.status).toBe(200);
    expect(await freshResponse.json()).toEqual({
      proposalId,
      fresh: true,
      dependencies: [
        { kind: "object_revision", ref: objectRef, status: "fresh" },
        { kind: "evidence", ref: evidenceRef, status: "fresh" },
      ],
    });

    // Updating an unrelated object does not make the proposal stale.
    const unrelatedEdit = await harness.bus.execute(
      envelope({
        type: "update_object",
        objectId: unrelatedId,
        expectedRevision: unrelated.revision,
        patch: { title: "Unrelated changed" },
      }),
    );
    expect(unrelatedEdit.ok).toBe(true);
    const stillFresh = await harness.app.request(
      `/proposals/${proposalId}/freshness`,
    );
    expect(await stillFresh.json()).toMatchObject({ fresh: true });

    const inputEdit = await harness.bus.execute(
      envelope({
        type: "update_object",
        objectId,
        expectedRevision: object.revision,
        patch: { title: "Input changed" },
      }),
    );
    expect(inputEdit.ok).toBe(true);
    const staleResponse = await harness.app.request(
      `/proposals/${proposalId}/freshness`,
    );
    expect(staleResponse.status).toBe(200);
    expect(await staleResponse.json()).toEqual({
      proposalId,
      fresh: false,
      dependencies: [
        {
          kind: "object_revision",
          ref: objectRef,
          status: "stale",
          reason: "changed",
        },
        { kind: "evidence", ref: evidenceRef, status: "fresh" },
      ],
    });

    const missing = await harness.app.request(
      "/proposals/44444444-4444-4444-8444-444444444444/freshness",
    );
    expect(missing.status).toBe(404);
  });
});
