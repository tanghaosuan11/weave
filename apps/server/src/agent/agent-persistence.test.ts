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
        sourceType: "weave",
        observedAt: invocations[0]?.finishedAt,
        evidenceRefs: ["github:org/repo@abc:file.ts#sha256:123"],
        proposalIds: ["proposal-1"],
      },
    });
    expect(invocations[0]?.finishedAt).toBeTypeOf("number");
    expect(run.resultRefs.evidenceRecords).toEqual([
      {
        ref: "github:org/repo@abc:file.ts#sha256:123",
        sourceType: "weave",
        observedAt: invocations[0]!.finishedAt,
        invocationId: invocations[0]!.id,
        toolId: "test_proposal",
        attemptId: run.currentAttempt.attemptId,
        truncated: false,
        trust: {
          authority: "model_inference",
          verification: "unverified",
          derivation: "analysis",
        },
      },
    ]);
    expect(
      reloaded
        .listRunsByWorkspace(harness.boot.workspace.id)
        .map((item) => item.id),
    ).toEqual([run.id]);
  });

  it("links cited evidence to the observation invocation and keeps uncited results out", async () => {
    const harness = await createHarness();
    const observedRef =
      "github:acme/demo@abcdef1234567890:src/file.ts#sha256:123";
    const uncitedRef = "github-search:acme/demo?q=file";
    const definitions: AgentToolDefinition[] = [
      {
        id: "search_source",
        version: "1",
        description: "Uncited discovery result",
        sideEffect: "read",
        inputSchema: z.strictObject({}),
        resourceScopeKinds: [],
        async execute() {
          return {
            data: { hint: true },
            provenance: {
              sourceType: "external",
              sourceRefs: [uncitedRef],
            },
            trust: {
              authority: "external_unverified",
              verification: "unverified",
              derivation: "observation",
            },
            truncated: false,
            observedAt: 100,
            discoveryOnly: true,
          };
        },
      },
      {
        id: "read_source",
        version: "1",
        description: "Observation result",
        sideEffect: "read",
        inputSchema: z.strictObject({}),
        resourceScopeKinds: [],
        async execute() {
          return {
            data: { content: "observed" },
            provenance: {
              sourceType: "external",
              sourceRefs: [observedRef],
              revision: "abcdef1234567890",
            },
            trust: {
              authority: "external_unverified",
              verification: "unverified",
              derivation: "observation",
            },
            truncated: true,
            observedAt: 222,
            sourceExcerpts: {
              [observedRef]: "observed excerpt",
            },
          };
        },
      },
      {
        id: "draft_proposal",
        version: "1",
        description: "Citation result",
        sideEffect: "propose",
        inputSchema: z.strictObject({}),
        resourceScopeKinds: [],
        async execute() {
          return {
            data: { proposalId: "proposal-1" },
            provenance: {
              sourceType: "weave",
              sourceRefs: ["proposal:proposal-1", observedRef],
              revision: "board-rev",
            },
            trust: {
              authority: "model_inference",
              verification: "unverified",
              derivation: "analysis",
            },
            truncated: false,
            resultRefs: {
              evidenceRefs: [observedRef],
              proposalIds: ["proposal-1"],
            },
          };
        },
      },
    ];
    const gateway = createToolGateway({
      definitions,
      store: harness.store,
      now: (() => {
        let time = 1000;
        return () => {
          time += 10;
          return time;
        };
      })(),
    });
    const runtime = createFakeRuntime({
      toolGateway: gateway,
      script: async function* (ctx) {
        await ctx.callTool("search_source", {});
        await ctx.callTool("read_source", {});
        await ctx.callTool("draft_proposal", {});
        yield { type: "completed" };
      },
    });
    const service = createAgentService({
      runtime,
      runStore: harness.store,
    });
    const run = await service.run({
      ...manifest({
        workspaceId: harness.boot.workspace.id,
        boardId: harness.boot.board.id,
      }),
      capabilityProfile: {
        id: "test",
        allowedTools: ["search_source", "read_source", "draft_proposal"],
      },
    });

    expect(run.resultRefs.evidenceRefs).toEqual([observedRef]);
    expect(run.resultRefs.proposalIds).toEqual(["proposal-1"]);
    const invocations = await harness.store.listToolInvocations(run.id);
    expect(invocations.map((item) => item.toolId)).toEqual([
      "search_source",
      "read_source",
      "draft_proposal",
    ]);
    const readInvocation = invocations.find(
      (item) => item.toolId === "read_source",
    )!;
    expect(readInvocation.resultSummary).toMatchObject({
      sourceType: "external",
      sourceRefs: [observedRef],
      revision: "abcdef1234567890",
      observedAt: 222,
      truncated: true,
      trust: {
        authority: "external_unverified",
        verification: "unverified",
        derivation: "observation",
      },
    });
    expect(readInvocation.resultSummary?.evidenceRefs).toBeUndefined();
    const searchInvocation = invocations.find(
      (item) => item.toolId === "search_source",
    )!;
    expect(searchInvocation.resultSummary).toMatchObject({
      discoveryOnly: true,
      observedAt: 100,
    });
    expect(searchInvocation.resultSummary?.evidenceRefs).toBeUndefined();

    expect(run.resultRefs.evidenceRecords).toEqual([
      {
        ref: observedRef,
        sourceType: "external",
        revision: "abcdef1234567890",
        observedAt: 222,
        invocationId: readInvocation.id,
        toolId: "read_source",
        attemptId: run.currentAttempt.attemptId,
        truncated: true,
        trust: {
          authority: "external_unverified",
          verification: "unverified",
          derivation: "observation",
        },
        excerpt: "observed excerpt",
        excerptTruncated: false,
      },
    ]);
    expect(JSON.stringify(run.resultRefs.evidenceRecords)).not.toContain(
      uncitedRef,
    );
    expect(readInvocation.resultSummary?.sourceExcerpts).toBeUndefined();

    const reloaded = createSqliteAgentRunStore(harness.db, {
      readDb: harness.readDb,
      coordinator: harness.coordinator,
    });
    expect(await reloaded.getRun(run.id)).toEqual(run);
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
