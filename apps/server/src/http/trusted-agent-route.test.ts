import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { createServerCommandBus, envelope } from "../app/command-bus.js";
import { ensureDefaultWorkspace } from "../infrastructure/bootstrap.js";
import { openDatabase } from "../infrastructure/db/client.js";
import { createSqliteTransactionRunner } from "../infrastructure/db/transaction-runner.js";
import { createQueries } from "../infrastructure/queries.js";
import { createTrustedAgentCommandRoutes } from "./trusted-agent-route.js";

async function createHarness() {
  const { db, sqlite } = openDatabase(":memory:");
  const bus = createServerCommandBus(
    createSqliteTransactionRunner(db, sqlite),
  );
  const queries = createQueries(db);
  const boot = await ensureDefaultWorkspace(db);
  const app = new Hono();
  app.route(
    "/trusted",
    createTrustedAgentCommandRoutes({
      bus,
      token: "test-secret",
      actor: { type: "ai", provider: "trusted-test", model: "model-1" },
    }),
  );
  return { db, sqlite, bus, queries, boot, app };
}

describe("trusted agent command route", () => {
  it("requires the configured token and injects the server-derived AI actor", async () => {
    const harness = await createHarness();

    const denied = await harness.app.request("/trusted/commands", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        command: {
          type: "create_board",
          workspaceId: harness.boot.workspace.id,
          title: "Denied board",
        },
      }),
    });
    expect(denied.status).toBe(401);
    expect(
      harness.queries.listBoards(harness.boot.workspace.id),
    ).toHaveLength(1);

    const wrong = await harness.app.request("/trusted/commands", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer wrong-secret",
      },
      body: JSON.stringify({
        command: {
          type: "create_board",
          workspaceId: harness.boot.workspace.id,
          title: "Wrong token board",
        },
      }),
    });
    expect(wrong.status).toBe(401);

    const created = await harness.app.request("/trusted/commands", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer test-secret",
      },
      body: JSON.stringify({
        command: {
          type: "create_discussion",
          boardId: harness.boot.board.id,
          title: "Trusted agent discussion",
        },
      }),
    });
    expect(created.status).toBe(200);
    const createdBody = (await created.json()) as {
      commandId: string;
      result: { discussionId: string; workspaceId: string };
    };
    expect(createdBody.result.workspaceId).toBe(harness.boot.workspace.id);
    const changes = harness.queries.listEntityChanges(
      harness.boot.workspace.id,
      {
        entityTable: "discussions",
        entityId: createdBody.result.discussionId,
      },
    );
    expect(changes).toHaveLength(1);
    expect(changes[0]?.actor).toEqual({
      type: "ai",
      provider: "trusted-test",
      model: "model-1",
    });

    const proposal = await harness.app.request("/trusted/commands", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-weave-agent-token": "test-secret",
      },
      body: JSON.stringify({
        command: {
          type: "create_discussion_proposal",
          discussionId: createdBody.result.discussionId,
          draft: {
            schemaVersion: 1,
            summary: "Trusted agent proposal",
            response: "",
            operations: [],
          },
          observedBoardRevision: harness.boot.board.revision,
          baseObjectRevisions: [],
        },
      }),
    });
    expect(proposal.status).toBe(200);
    const audit = harness.queries
      .listAuditEvents(harness.boot.workspace.id)
      .find((event) => event.commandType === "create_discussion_proposal");
    expect(audit?.actor).toEqual({
      type: "ai",
      provider: "trusted-test",
      model: "model-1",
    });
  });

  it("rejects client-supplied actor fields and malformed bodies", async () => {
    const harness = await createHarness();
    const forged = await harness.app.request("/trusted/commands", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer test-secret",
      },
      body: JSON.stringify({
        command: {
          type: "create_board",
          workspaceId: harness.boot.workspace.id,
          title: "Forged actor",
        },
        actor: { type: "user" },
      }),
    });
    expect(forged.status).toBe(400);
    expect(
      harness.queries.listBoards(harness.boot.workspace.id),
    ).toHaveLength(1);

    const badJson = await harness.app.request("/trusted/commands", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer test-secret",
      },
      body: "{",
    });
    expect(badJson.status).toBe(400);
  });

  it("keeps public user commands and trusted agent commands attributed separately", async () => {
    const harness = await createHarness();
    const discussion = await harness.bus.execute(
      envelope({
        type: "create_discussion",
        boardId: harness.boot.board.id,
        title: "Actor separation",
      }),
    );
    expect(discussion.ok).toBe(true);
    if (!discussion.ok) return;
    const discussionId = String(
      (discussion.value.result as { discussionId: string }).discussionId,
    );

    const publicResponse = await harness.bus.execute(
      envelope(
        {
          type: "create_discussion_proposal",
          discussionId,
          draft: {
            schemaVersion: 1,
            summary: "Public proposal",
            response: "",
            operations: [],
          },
          observedBoardRevision: harness.boot.board.revision,
          baseObjectRevisions: [],
        },
        { type: "user" },
      ),
    );
    expect(publicResponse.ok).toBe(true);
    const trusted = await harness.app.request("/trusted/commands", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer test-secret",
      },
      body: JSON.stringify({
        command: {
          type: "create_discussion_proposal",
          discussionId,
          draft: {
            schemaVersion: 1,
            summary: "Agent proposal",
            response: "",
            operations: [],
          },
          observedBoardRevision: harness.boot.board.revision,
          baseObjectRevisions: [],
        },
      }),
    });
    expect(trusted.status).toBe(200);
    const actors = harness.queries
      .listAuditEvents(harness.boot.workspace.id)
      .filter((event) => event.commandType === "create_discussion_proposal")
      .map((event) => event.actor);
    expect(actors).toContainEqual({ type: "user" });
    expect(actors).toContainEqual({
      type: "ai",
      provider: "trusted-test",
      model: "model-1",
    });
  });
});
