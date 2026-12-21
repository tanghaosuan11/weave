import { describe, expect, it } from "vitest";
import { createServerCommandBus, envelope } from "../app/command-bus.js";
import { createQueries } from "../infrastructure/queries.js";
import { openDatabase } from "../infrastructure/db/client.js";
import { createSqliteTransactionRunner } from "../infrastructure/db/transaction-runner.js";
import { ensureDefaultWorkspace } from "../infrastructure/bootstrap.js";
import { createAgentService } from "./agent-service.js";
import { createInMemoryAgentRunStore } from "./agent-run-store.js";
import {
  createFakeRuntime,
  type FakeRuntimeContext,
} from "./fake-runtime.js";
import type { AgentRuntimePort, AgentTaskManifest } from "./contracts.js";
import {
  createSearchResearchContextTool,
  type SearchResearchContextItem,
} from "./research-tools.js";
import { createToolGateway } from "./tool-gateway.js";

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
        title: "Governance evidence note",
        body: "Governance policy needs clear review boundaries.",
        details: { kind: "none" },
      },
      rect: { x: 0, y: 0, width: 260, height: 160 },
    }),
  );
  expect(created.ok).toBe(true);
  if (!created.ok) throw new Error("seed failed");
  const objectId = String(
    (created.value.result as { objectId: string }).objectId,
  );
  const boardId = boot.board.id;
  const workspaceId = boot.workspace.id;
  const snapshot = queries.getBoardSnapshot(boardId)!;
  const object = snapshot.placements.find(
    (item) => item.object.id === objectId,
  )!.object;
  return {
    db,
    sqlite,
    queries,
    workspaceId,
    boardId,
    objectId,
    objectRevision: object.revision,
  };
}

function manifest(input: {
  workspaceId: string;
  boardId: string;
  allowedTools?: string[];
  resourceScopes?: AgentTaskManifest["resourceScopes"];
}): AgentTaskManifest {
  return {
    taskGoal: "Research governance evidence on this board",
    taskConstraints: ["Read-only research"],
    initialScope: {
      workspaceId: input.workspaceId,
      boardId: input.boardId,
    },
    capabilityProfile: {
      id: "research_readonly",
      allowedTools: input.allowedTools ?? ["search_research_context"],
    },
    resourceScopes: input.resourceScopes ?? [
      { kind: "board", boardId: input.boardId },
    ],
    toolPolicyVersion: "v1",
    runtimeRequirements: { runtime: "fake" },
  };
}

describe("agent vertical slice (FakeRuntime)", () => {
  it("runs manifest -> tool gateway -> answer and records run audit", async () => {
    const harness = await createHarness();
    const store = createInMemoryAgentRunStore();
    const gateway = createToolGateway({
      definitions: [createSearchResearchContextTool(harness.queries)],
      store,
    });
    let toolResult: { sourceRefs: string[]; items: SearchResearchContextItem[] } | null =
      null;
    const runtime = createFakeRuntime({
      toolGateway: gateway,
      script: async function* (ctx: FakeRuntimeContext) {
        yield { type: "tool_started", toolId: "search_research_context" };
        const result = await ctx.callTool(
          "search_research_context",
          { query: "governance" },
        );
        const data = result.data as { items: SearchResearchContextItem[] };
        toolResult = {
          sourceRefs: result.provenance.sourceRefs,
          items: data.items,
        };
        expect(result.trust).toMatchObject({
          authority: "authoritative_record",
          derivation: "observation",
        });
        yield {
          type: "tool_finished",
          toolId: "search_research_context",
          ok: true,
        };
        yield { type: "text_delta", text: "Found " };
        yield { type: "text_delta", text: String(data.items.length) };
        yield { type: "completed" };
      },
    });
    const service = createAgentService({ runtime, runStore: store });
    const run = await service.run(
      manifest({
        workspaceId: harness.workspaceId,
        boardId: harness.boardId,
      }),
    );

    expect(run.status).toBe("completed");
    expect(run.resultRefs.answerText).toBe("Found 1");
    expect(run.currentAttempt.runtime).toBe("fake");
    expect(run.currentAttempt.status).toBe("completed");
    expect(run.runtimeSessionRefs).toHaveLength(1);
    expect(run.failureSummary).toBeUndefined();
    expect(toolResult).toMatchObject({
      sourceRefs: [
        `object:${harness.objectId}@${harness.objectRevision}`,
      ],
    });
    expect(toolResult!.items[0]).toMatchObject({
      objectId: harness.objectId,
      revision: harness.objectRevision,
    });

    const invocations = await store.listToolInvocations(run.id);
    expect(invocations).toHaveLength(1);
    expect(invocations[0]).toMatchObject({
      toolId: "search_research_context",
      toolVersion: "1",
      sideEffect: "read",
      status: "succeeded",
      workspaceId: harness.workspaceId,
      boardId: harness.boardId,
      resultSummary: {
        sourceRefs: [
          `object:${harness.objectId}@${harness.objectRevision}`,
        ],
        truncated: false,
        trust: {
          authority: "authoritative_record",
          derivation: "observation",
        },
      },
    });
    expect(await store.getRun(run.id)).toEqual(run);
  });

  it("denies a tool when it is outside the Run capability profile", async () => {
    const harness = await createHarness();
    const store = createInMemoryAgentRunStore();
    const gateway = createToolGateway({
      definitions: [createSearchResearchContextTool(harness.queries)],
      store,
    });
    const runtime = createFakeRuntime({
      toolGateway: gateway,
      script: async function* (ctx) {
        await ctx.callTool("search_research_context", { query: "x" });
        yield { type: "completed" };
      },
    });
    const service = createAgentService({ runtime, runStore: store });
    const run = await service.run(
      manifest({
        workspaceId: harness.workspaceId,
        boardId: harness.boardId,
        allowedTools: [],
      }),
    );

    expect(run.status).toBe("failed");
    expect(run.failureSummary).toContain("not allowed");
    const invocations = await store.listToolInvocations(run.id);
    expect(invocations).toHaveLength(1);
    expect(invocations[0]).toMatchObject({
      toolId: "search_research_context",
      status: "denied",
      errorCode: "TOOL_DENIED",
    });
  });

  it("rejects malformed tool input instead of trusting model arguments", async () => {
    const harness = await createHarness();
    const store = createInMemoryAgentRunStore();
    const gateway = createToolGateway({
      definitions: [createSearchResearchContextTool(harness.queries)],
      store,
    });
    const runtime = createFakeRuntime({
      toolGateway: gateway,
      script: async function* (ctx) {
        await ctx.callTool("search_research_context", {
          query: "governance",
          boardId: "another-board",
        });
        yield { type: "completed" };
      },
    });
    const service = createAgentService({ runtime, runStore: store });
    const run = await service.run(
      manifest({
        workspaceId: harness.workspaceId,
        boardId: harness.boardId,
      }),
    );

    expect(run.status).toBe("failed");
    const invocations = await store.listToolInvocations(run.id);
    expect(invocations[0]).toMatchObject({
      status: "failed",
      errorCode: "INVALID_INPUT",
    });
  });

  it("records runtime failures and cancelled runs without fake answers", async () => {
    const harness = await createHarness();
    const store = createInMemoryAgentRunStore();
    const failedRuntime: AgentRuntimePort = {
      async start() {
        return {
          runtimeSessionRef: "fake:failed",
          events: (async function* () {
            yield { type: "failed", message: "model unavailable" };
          })(),
          async cancel() {},
          async dispose() {},
        };
      },
    };
    const failedService = createAgentService({
      runtime: failedRuntime,
      runStore: store,
    });
    const failed = await failedService.run(
      manifest({
        workspaceId: harness.workspaceId,
        boardId: harness.boardId,
      }),
    );
    expect(failed.status).toBe("failed");
    expect(failed.failureSummary).toBe("model unavailable");
    expect(failed.resultRefs.answerText).toBeUndefined();

    const controller = new AbortController();
    controller.abort();
    let started = false;
    const cancelledRuntime: AgentRuntimePort = {
      async start() {
        started = true;
        throw new Error("runtime should not start");
      },
    };
    const cancelledService = createAgentService({
      runtime: cancelledRuntime,
      runStore: store,
    });
    const cancelled = await cancelledService.run(
      manifest({
        workspaceId: harness.workspaceId,
        boardId: harness.boardId,
      }),
      { signal: controller.signal },
    );
    expect(cancelled.status).toBe("cancelled");
    expect(started).toBe(false);
    expect(cancelled.resultRefs.answerText).toBeUndefined();
  });

  it("does not allow a tool handler to access another board", async () => {
    const harness = await createHarness();
    const store = createInMemoryAgentRunStore();
    const tool = createSearchResearchContextTool(harness.queries);
    const gateway = createToolGateway({
      definitions: [tool],
      store,
    });
    const runtime = createFakeRuntime({
      toolGateway: gateway,
      script: async function* (ctx) {
        await ctx.callTool("search_research_context", { query: "governance" });
        yield { type: "completed" };
      },
    });
    const service = createAgentService({ runtime, runStore: store });
    const run = await service.run(
      manifest({
        workspaceId: harness.workspaceId,
        boardId: harness.boardId,
        resourceScopes: [],
      }),
    );

    expect(run.status).toBe("failed");
    const invocations = await store.listToolInvocations(run.id);
    expect(invocations[0]).toMatchObject({
      status: "denied",
      errorCode: "TOOL_DENIED",
    });
  });
});
