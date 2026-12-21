import { describe, expect, it } from "vitest";
import { createServerCommandBus, envelope } from "../app/command-bus.js";
import { ensureDefaultWorkspace } from "../infrastructure/bootstrap.js";
import { openDatabase } from "../infrastructure/db/client.js";
import { createSqliteTransactionRunner } from "../infrastructure/db/transaction-runner.js";
import { createQueries } from "../infrastructure/queries.js";
import type { AgentRunRecord } from "../agent/contracts.js";
import { createAgentRoutes } from "./agent-route.js";

async function createHarness() {
  const { db, sqlite } = openDatabase(":memory:");
  const bus = createServerCommandBus(
    createSqliteTransactionRunner(db, sqlite),
  );
  const queries = createQueries(db);
  const boot = await ensureDefaultWorkspace(db);
  return { db, sqlite, bus, queries, boot };
}

describe("agent routes", () => {
  it("builds a server-owned manifest and ignores client capability overrides", async () => {
    const harness = await createHarness();
    let capturedManifest: unknown;
    const run: AgentRunRecord = {
      id: "run-1",
      taskManifest: {
        taskGoal: "unused",
        taskConstraints: [],
        initialScope: {
          workspaceId: harness.boot.workspace.id,
          boardId: harness.boot.board.id,
        },
        capabilityProfile: { id: "unused", allowedTools: [] },
        resourceScopes: [],
        toolPolicyVersion: "unused",
      },
      status: "completed",
      currentAttempt: {
        attemptId: "attempt-1",
        runtime: "pi",
        status: "completed",
        startedAt: 1,
        finishedAt: 2,
      },
      runtimeSessionRefs: ["pi:test"],
      resultRefs: { evidenceRefs: [], proposalIds: [] },
      createdAt: 1,
      updatedAt: 2,
    };
    const runs = new Map([[run.id, run]]);
    const app = createAgentRoutes({
      queries: harness.queries,
      runtime: { provider: "weave-provider", model: "weave-model" },
      agentService: {
        async run(manifest) {
          capturedManifest = manifest;
          return { ...run, taskManifest: manifest };
        },
      } as never,
      runStore: {
        async getRun(id) {
          return runs.get(id) ?? null;
        },
        async listToolInvocations() {
          return [];
        },
      },
    });

    const response = await app.request("/runs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        boardId: harness.boot.board.id,
        taskGoal: "Research a repository",
        repositoryScopes: [
          { id: "acme/demo", refs: ["main"], paths: ["src"] },
        ],
        webDomains: ["example.com"],
      }),
    });
    expect(response.status).toBe(200);
    expect(capturedManifest).toMatchObject({
      taskGoal: "Research a repository",
      initialScope: {
        workspaceId: harness.boot.workspace.id,
        boardId: harness.boot.board.id,
      },
      capabilityProfile: {
        id: "research_readonly_v1",
        allowedTools: [
          "search_research_context",
          "github_read_file",
          "fetch_public_web_page",
          "submit_canvas_proposal",
        ],
      },
      resourceScopes: [
        { kind: "board", boardId: harness.boot.board.id },
        {
          kind: "repository",
          id: "acme/demo",
          refs: ["main"],
          paths: ["src"],
        },
        { kind: "web", domain: "example.com" },
      ],
      toolPolicyVersion: "research-readonly-v1",
      runtimeRequirements: {
        runtime: "pi",
        provider: "weave-provider",
        model: "weave-model",
      },
    });

    const override = await app.request("/runs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        boardId: harness.boot.board.id,
        taskGoal: "Try to override tools",
        allowedTools: ["bash"],
      }),
    });
    expect(override.status).toBe(400);

    const fetched = await app.request("/runs/run-1");
    expect(fetched.status).toBe(200);
    expect(await fetched.json()).toMatchObject({ id: "run-1" });
    const invocations = await app.request("/runs/run-1/invocations");
    expect(invocations.status).toBe(200);
    expect(await invocations.json()).toEqual([]);
  });

  it("rejects a discussion that does not belong to the requested board", async () => {
    const harness = await createHarness();
    const created = await harness.bus.execute(
      envelope({
        type: "create_discussion",
        boardId: harness.boot.board.id,
        title: "Scoped discussion",
      }),
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const discussionId = String(
      (created.value.result as { discussionId: string }).discussionId,
    );
    const otherBoard = await harness.bus.execute(
      envelope({
        type: "create_board",
        workspaceId: harness.boot.workspace.id,
        title: "Other board",
      }),
    );
    expect(otherBoard.ok).toBe(true);
    if (!otherBoard.ok) return;
    const otherBoardId = String(
      (otherBoard.value.result as { boardId: string }).boardId,
    );
    const app = createAgentRoutes({
      queries: harness.queries,
      agentService: {
        async run() {
          throw new Error("should not run");
        },
      } as never,
      runStore: {
        async getRun() {
          return null;
        },
        async listToolInvocations() {
          return [];
        },
      },
    });
    const response = await app.request("/runs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        boardId: otherBoardId,
        discussionId,
        taskGoal: "Mismatched scope",
      }),
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "BOARD_MISMATCH",
    });
  });
});
