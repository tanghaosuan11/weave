import { describe, expect, it } from "vitest";
import { z } from "zod";
import { createAgentService } from "./agent-service.js";
import { createInMemoryAgentRunStore } from "./agent-run-store.js";
import type {
  AgentRuntimePort,
  AgentTaskManifest,
  AgentToolDefinition,
} from "./contracts.js";
import { createAgentToolContext } from "./tool-context.js";
import { createToolGateway } from "./tool-gateway.js";

function manifest(input: {
  maxToolCalls?: number;
  maxDurationMs?: number;
  runtime?: string;
} = {}): AgentTaskManifest {
  return {
    taskGoal: "Budget test",
    taskConstraints: [],
    initialScope: { workspaceId: "ws-1", boardId: "board-1" },
    capabilityProfile: { id: "test", allowedTools: ["budget_tool"] },
    resourceScopes: [],
    toolPolicyVersion: "v1",
    budget: {
      ...(input.maxToolCalls !== undefined
        ? { maxToolCalls: input.maxToolCalls }
        : {}),
      ...(input.maxDurationMs !== undefined
        ? { maxDurationMs: input.maxDurationMs }
        : {}),
    },
    runtimeRequirements: { runtime: input.runtime ?? "fake" },
  };
}

const budgetTool: AgentToolDefinition<{ value: string }, { value: string }> = {
  id: "budget_tool",
  version: "1",
  description: "Budget test tool",
  sideEffect: "read",
  inputSchema: z.strictObject({ value: z.string() }),
  async execute(input) {
    return {
      data: { value: input.value },
      provenance: { sourceType: "weave", sourceRefs: [] },
      trust: {
        authority: "authoritative_record",
        verification: "unverified",
        derivation: "observation",
      },
      truncated: false,
    };
  },
};

describe("run budgets", () => {
  it("denies tool calls after maxToolCalls is reached", async () => {
    const store = createInMemoryAgentRunStore();
    let time = 1;
    const gateway = createToolGateway({
      definitions: [budgetTool],
      store,
      now: () => time++,
    });
    const context = createAgentToolContext({
      runId: "run-1",
      attemptId: "attempt-1",
      manifest: manifest({ maxToolCalls: 1 }),
    });
    await gateway.execute("budget_tool", { value: "one" }, context);
    await expect(
      gateway.execute("budget_tool", { value: "two" }, context),
    ).rejects.toMatchObject({ code: "BUDGET_EXCEEDED" });
    const invocations = await store.listToolInvocations("run-1");
    expect(
      invocations.map((item) => [item.status, item.errorCode]),
    ).toEqual([
      ["succeeded", undefined],
      ["denied", "BUDGET_EXCEEDED"],
    ]);
  });

  it("fails a run when maxDurationMs expires but keeps manual cancel as cancelled", async () => {
    const store = createInMemoryAgentRunStore();
    let cancelCalls = 0;
    const runtime: AgentRuntimePort = {
      async start(_request, options) {
        return {
          runtimeSessionRef: "blocking:session",
          events: (async function* () {
            await new Promise<void>((resolve) => {
              if (options?.signal?.aborted) resolve();
              else {
                options?.signal?.addEventListener("abort", () => resolve(), {
                  once: true,
                });
              }
            });
            yield { type: "cancelled" };
          })(),
          async cancel() {
            cancelCalls += 1;
          },
          async dispose() {},
        };
      },
    };
    const service = createAgentService({ runtime, runStore: store });
    const timedOut = await service.run(
      manifest({ maxDurationMs: 20 }),
    );
    expect(timedOut.status).toBe("failed");
    expect(timedOut.failureSummary).toContain("time budget");
    expect(cancelCalls).toBeGreaterThanOrEqual(1);

    const started = await service.start(
      manifest({ maxDurationMs: 1_000 }),
    );
    expect(await service.cancel(started.run.id)).toBe(true);
    const cancelled = await started.completion;
    expect(cancelled.status).toBe("cancelled");
    expect(cancelled.failureSummary).toBeUndefined();
  });
});
