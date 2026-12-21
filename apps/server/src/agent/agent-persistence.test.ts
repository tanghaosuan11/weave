import { describe, expect, it } from "vitest";
import { z } from "zod";
import { openDatabase } from "../infrastructure/db/client.js";
import { createSqliteTransactionRunner } from "../infrastructure/db/transaction-runner.js";
import { createWriteCoordinator } from "../infrastructure/db/write-coordinator.js";
import { createServerCommandBus, envelope } from "../app/command-bus.js";
import { ensureDefaultWorkspace } from "../infrastructure/bootstrap.js";
import { createQueries } from "../infrastructure/queries.js";
import { createAgentService } from "./agent-service.js";
import { createSqliteAgentRunStore } from "./agent-run-store-sqlite.js";
import type {
  AgentRunStore,
  AgentToolDefinition,
  AgentTaskManifest,
} from "./contracts.js";
import { createFakeRuntime } from "./fake-runtime.js";
import { createToolGateway } from "./tool-gateway.js";

async function createHarness() {
  const { db, sqlite, readDb } = openDatabase(":memory:");
  const coordinator = createWriteCoordinator(sqlite);
  const bus = createServerCommandBus(
    createSqliteTransactionRunner(db, sqlite, coordinator),
  );
  const queries = createQueries(db);
  const boot = await ensureDefaultWorkspace(db);
  const store = createSqliteAgentRunStore(db, {
    readDb,
    coordinator,
  });
  return { db, sqlite, readDb, queries, coordinator, store, boot };
}

function proposalTool(input: {
  store: AgentRunStore;
}): AgentToolDefinition<{ text: string }, { proposalId: string }> {
  return {
    id: "test_proposal",
    version: "1",
    description: "Test proposal with explicit result refs",
    sideEffect: "propose",
    inputSchema: z.strictObject({ text: z.string().min(1) }),
    requiredResourceScopeKinds: undefined,
    resourceScopeKinds: [],
    async execute(args, context) {
      const during = await input.store.listToolInvocations(context.runId);
      expect(during).toHaveLength(1);
      expect(during[0]).toMatchObject({
        toolId: "test_proposal",
        status: "executing",
        sideEffect: "propose",
      });
      expect(during[0]?.finishedAt).toBeUndefined();
      return {
        data: { proposalId: "proposal-1", echoed: args.text },
        provenance: {
          sourceType: "weave",
          sourceRefs: [`tool-result:${context.runId}`],
        },
        trust: {
          authority: "model_inference",
          verification: "unverified",
          derivation: "analysis",
        },
        truncated: false,
        resultRefs: {
          evidenceRefs: ["github:org/repo@abc:file.ts#sha256:123", "github:org/repo@abc:file.ts#sha256:123"],
          proposalIds: ["proposal-1"],
        },
      };
    },
  };
}

function manifest(input: {
  workspaceId: string;
  boardId: string;
}): AgentTaskManifest {
  return {
    taskGoal: "Persist audit",
    taskConstraints: [],
    initialScope: {
      workspaceId: input.workspaceId,
      boardId: input.boardId,
    },
    capabilityProfile: {
      id: "test",
      allowedTools: ["test_proposal"],
    },
    resourceScopes: [{ kind: "board", boardId: input.boardId }],
    toolPolicyVersion: "v1",
    runtimeRequirements: { runtime: "fake" },
  };
}

describe("persistent agent run audit", () => {
  it("persists run, invocation intent/outcome, and result refs in SQLite", async () => {
    const harness = await createHarness();
    const tool = proposalTool({ store: harness.store });
    const gateway = createToolGateway({
      definitions: [tool],
      store: harness.store,
    });
    const runtime = createFakeRuntime({
      toolGateway: gateway,
      script: async function* (ctx) {
        await ctx.callTool("test_proposal", { text: "draft" });
        yield { type: "text_delta", text: "Drafted" };
        yield { type: "completed" };
      },
    });
    const service = createAgentService({
      runtime,
      runStore: harness.store,
    });
    const run = await service.run(
      manifest({
        workspaceId: harness.boot.workspace.id,
        boardId: harness.boot.board.id,
      }),
    );

    expect(run.status).toBe("completed");
    expect(run.resultRefs.answerText).toBe("Drafted");
    expect(run.resultRefs.evidenceRefs).toEqual([
      "github:org/repo@abc:file.ts#sha256:123",
    ]);
    expect(run.resultRefs.proposalIds).toEqual(["proposal-1"]);

    const reloaded = createSqliteAgentRunStore(harness.db, {
      readDb: harness.readDb,
      coordinator: harness.coordinator,
    });
    expect(await reloaded.getRun(run.id)).toEqual(run);
    const invocations = await reloaded.listToolInvocations(run.id);
    expect(invocations).toHaveLength(1);
    expect(invocations[0]).toMatchObject({
      toolId: "test_proposal",
      status: "succeeded",
      sideEffect: "propose",
      resultSummary: {
        evidenceRefs: ["github:org/repo@abc:file.ts#sha256:123"],
        proposalIds: ["proposal-1"],
      },
    });
    expect(invocations[0]?.finishedAt).toBeTypeOf("number");
    expect(
      reloaded
        .listRunsByWorkspace(harness.boot.workspace.id)
        .map((item) => item.id),
    ).toEqual([run.id]);
  });

  it("keeps successful proposal refs when a later run is cancelled", async () => {
    const harness = await createHarness();
    const tool = proposalTool({ store: harness.store });
    const gateway = createToolGateway({
      definitions: [tool],
      store: harness.store,
    });
    const runtime = createFakeRuntime({
      toolGateway: gateway,
      script: async function* (ctx) {
        await ctx.callTool("test_proposal", { text: "draft before cancel" });
        yield { type: "cancelled" };
      },
    });
    const service = createAgentService({
      runtime,
      runStore: harness.store,
    });
    const run = await service.run(
      manifest({
        workspaceId: harness.boot.workspace.id,
        boardId: harness.boot.board.id,
      }),
    );

    expect(run.status).toBe("cancelled");
    expect(run.resultRefs.answerText).toBeUndefined();
    expect(run.resultRefs.proposalIds).toEqual(["proposal-1"]);
    expect(run.resultRefs.evidenceRefs).toEqual([
      "github:org/repo@abc:file.ts#sha256:123",
    ]);
    const invocations = await harness.store.listToolInvocations(run.id);
    expect(invocations[0]).toMatchObject({
      status: "succeeded",
      sideEffect: "propose",
    });
  });
});
