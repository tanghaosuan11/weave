import { describe, expect, it } from "vitest";
import { z } from "zod";
import type { AgentTaskManifest, AgentToolDefinition } from "./contracts.js";
import { createInMemoryAgentRunStore } from "./agent-run-store.js";
import { createAgentToolContext } from "./tool-context.js";
import {
  createToolGateway,
  hashAgentToolArguments,
} from "./tool-gateway.js";

function manifest(): AgentTaskManifest {
  return {
    taskGoal: "Tool gateway test",
    taskConstraints: [],
    initialScope: { workspaceId: "ws-1", boardId: "board-1" },
    capabilityProfile: {
      id: "test",
      allowedTools: ["read_tool", "propose_tool"],
    },
    resourceScopes: [],
    toolPolicyVersion: "policy-v1",
  };
}

function context() {
  return createAgentToolContext({
    runId: "run-1",
    attemptId: "attempt-1",
    manifest: manifest(),
  });
}

describe("ToolGateway invocation intent", () => {
  it("uses canonical argument hashing independent of object key order", async () => {
    const store = createInMemoryAgentRunStore();
    const tool: AgentToolDefinition<{
      a: number;
      b: { c: number; d: number };
    }> = {
      id: "read_tool",
      version: "1",
      description: "Read canonical args",
      sideEffect: "read",
      inputSchema: z.strictObject({
        a: z.number(),
        b: z.strictObject({ c: z.number(), d: z.number() }),
      }),
      async execute() {
        return {
          data: {},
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
    const gateway = createToolGateway({ definitions: [tool], store });
    const toolContext = context();

    await gateway.execute(
      "read_tool",
      { a: 1, b: { c: 2, d: 3 } },
      toolContext,
    );
    await gateway.execute(
      "read_tool",
      { b: { d: 3, c: 2 }, a: 1 },
      toolContext,
    );

    const invocations = await store.listToolInvocations("run-1");
    expect(invocations).toHaveLength(2);
    expect(invocations[0]?.argumentsHash).toBe(
      hashAgentToolArguments({ a: 1, b: { c: 2, d: 3 } }),
    );
    expect(invocations[1]?.argumentsHash).toBe(
      invocations[0]?.argumentsHash,
    );
    expect(invocations[1]?.argumentsHash).not.toBe(
      hashAgentToolArguments({ a: 1, b: { c: 3, d: 2 } }),
    );
  });

  it("persists server-derived intent before non-read execution and retains it", async () => {
    const store = createInMemoryAgentRunStore();
    let observedBeforeExecute: unknown;
    let clock = 100;
    const tool: AgentToolDefinition<{ target: string }> = {
      id: "propose_tool",
      version: "2",
      description: "Propose with intent",
      sideEffect: "propose",
      inputSchema: z.strictObject({ target: z.string() }),
      describeIntent(input, toolContext) {
        return {
          idempotencyKey: `proposal:${input.target}`,
          target: input.target,
          resourceRefs: [`board:${toolContext.boardId}`, input.target],
          approvalRef: "approval:1",
        };
      },
      async execute(_input, toolContext) {
        observedBeforeExecute = (
          await store.listToolInvocations(toolContext.runId)
        )[0];
        return {
          data: { ok: true },
          provenance: { sourceType: "weave", sourceRefs: [] },
          trust: {
            authority: "model_inference",
            verification: "unverified",
            derivation: "analysis",
          },
          truncated: false,
        };
      },
    };
    const gateway = createToolGateway({
      definitions: [tool],
      store,
      now: () => {
        clock += 1;
        return clock;
      },
    });

    await gateway.execute(
      "propose_tool",
      { target: "proposal:abc" },
      context(),
    );

    expect(observedBeforeExecute).toMatchObject({
      toolId: "propose_tool",
      status: "executing",
      intent: {
        toolPolicyVersion: "policy-v1",
        recordedAt: expect.any(Number),
        idempotencyKey: "proposal:proposal:abc",
        target: "proposal:abc",
        resourceRefs: ["board:board-1", "proposal:abc"],
        approvalRef: "approval:1",
      },
    });
    const executed = (await store.listToolInvocations("run-1"))[0];
    expect(executed).toMatchObject({
      status: "succeeded",
      argumentsHash: hashAgentToolArguments({ target: "proposal:abc" }),
      intent: {
        toolPolicyVersion: "policy-v1",
        idempotencyKey: "proposal:proposal:abc",
        target: "proposal:abc",
        resourceRefs: ["board:board-1", "proposal:abc"],
        approvalRef: "approval:1",
      },
    });
  });

  it("records a failed invocation when intent derivation fails before execution", async () => {
    const store = createInMemoryAgentRunStore();
    let executed = false;
    const tool: AgentToolDefinition<Record<string, never>> = {
      id: "propose_tool",
      version: "1",
      description: "Invalid intent",
      sideEffect: "propose",
      inputSchema: z.strictObject({}),
      describeIntent() {
        throw new Error("intent derivation failed");
      },
      async execute() {
        executed = true;
        throw new Error("should not execute");
      },
    };
    const gateway = createToolGateway({ definitions: [tool], store });
    await expect(
      gateway.execute("propose_tool", {}, context()),
    ).rejects.toMatchObject({ code: "EXECUTION_FAILED" });
    expect(executed).toBe(false);
    const invocation = (await store.listToolInvocations("run-1"))[0];
    expect(invocation).toMatchObject({
      status: "failed",
      errorCode: "INTENT_FAILED",
      errorMessage: "intent derivation failed",
    });
  });

  it("cancels an in-flight read invocation when its signal aborts", async () => {
    const store = createInMemoryAgentRunStore();
    const controller = new AbortController();
    let markStarted!: () => void;
    const started = new Promise<void>((resolve) => {
      markStarted = resolve;
    });
    const tool: AgentToolDefinition<Record<string, never>> = {
      id: "read_tool",
      version: "1",
      description: "Slow read",
      sideEffect: "read",
      inputSchema: z.strictObject({}),
      async execute(_input, _context, executionOptions) {
        markStarted();
        await new Promise<void>((resolve, reject) => {
          const signal = executionOptions?.signal;
          const abort = () =>
            reject(Object.assign(new Error("cancelled"), { name: "AbortError" }));
          if (signal?.aborted) {
            abort();
            return;
          }
          signal?.addEventListener("abort", abort, { once: true });
        });
      },
    };
    const gateway = createToolGateway({ definitions: [tool], store });
    const pending = gateway.execute("read_tool", {}, context(), {
      signal: controller.signal,
    });
    await started;
    controller.abort();
    await expect(pending).rejects.toMatchObject({ code: "ABORTED" });
    expect((await store.listToolInvocations("run-1"))[0]).toMatchObject({
      status: "cancelled",
      errorCode: "ABORTED",
      errorMessage: "Tool invocation was cancelled",
    });
  });

  it("rejects pre-aborted invocations before intent derivation or execution", async () => {
    const store = createInMemoryAgentRunStore();
    const controller = new AbortController();
    controller.abort();
    let described = 0;
    let executed = 0;
    const tool: AgentToolDefinition<Record<string, never>> = {
      id: "propose_tool",
      version: "1",
      description: "Pre-aborted propose",
      sideEffect: "propose",
      inputSchema: z.strictObject({}),
      describeIntent() {
        described += 1;
        return {};
      },
      async execute() {
        executed += 1;
        throw new Error("should not execute");
      },
    };
    const gateway = createToolGateway({ definitions: [tool], store });
    await expect(
      gateway.execute("propose_tool", {}, context(), {
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ code: "ABORTED" });
    expect(described).toBe(0);
    expect(executed).toBe(0);
    expect((await store.listToolInvocations("run-1"))[0]).toMatchObject({
      status: "cancelled",
      errorCode: "ABORTED",
      errorMessage: "Tool invocation was cancelled before execution",
    });
  });

  it("records outcome_unknown for aborted non-read execution with intent", async () => {
    const store = createInMemoryAgentRunStore();
    const controller = new AbortController();
    let markStarted!: () => void;
    const started = new Promise<void>((resolve) => {
      markStarted = resolve;
    });
    const tool: AgentToolDefinition<Record<string, never>> = {
      id: "propose_tool",
      version: "1",
      description: "Slow propose",
      sideEffect: "propose",
      inputSchema: z.strictObject({}),
      describeIntent() {
        return {
          idempotencyKey: "proposal:slow",
          target: "proposal:slow",
        };
      },
      async execute(_input, _context, executionOptions) {
        markStarted();
        await new Promise<void>((resolve, reject) => {
          const signal = executionOptions?.signal;
          const abort = () =>
            reject(Object.assign(new Error("cancelled"), { name: "AbortError" }));
          if (signal?.aborted) {
            abort();
            return;
          }
          signal?.addEventListener("abort", abort, { once: true });
        });
      },
    };
    const gateway = createToolGateway({ definitions: [tool], store });
    const pending = gateway.execute("propose_tool", {}, context(), {
      signal: controller.signal,
    });
    await started;
    controller.abort();
    await expect(pending).rejects.toMatchObject({ code: "ABORTED" });
    expect((await store.listToolInvocations("run-1"))[0]).toMatchObject({
      status: "outcome_unknown",
      errorCode: "ABORTED_OUTCOME_UNKNOWN",
      intent: {
        idempotencyKey: "proposal:slow",
        target: "proposal:slow",
      },
    });
  });

  it("bounds source excerpts and persists them only for observed source refs", async () => {
    const store = createInMemoryAgentRunStore();
    const longExcerpt = `start-${"x".repeat(900)}`;
    const tool: AgentToolDefinition<Record<string, never>> = {
      id: "read_tool",
      version: "1",
      description: "Read with excerpt",
      sideEffect: "read",
      inputSchema: z.strictObject({}),
      async execute() {
        return {
          data: { content: longExcerpt },
          provenance: { sourceType: "environment", sourceRefs: ["local:ref-1"] },
          trust: {
            authority: "observed_data",
            verification: "unverified",
            derivation: "observation",
          },
          truncated: false,
          sourceExcerpts: {
            "local:ref-1": longExcerpt,
            "local:not-observed": "must be dropped",
          },
        };
      },
    };
    const gateway = createToolGateway({ definitions: [tool], store });
    await gateway.execute("read_tool", {}, context());
    const summary = (await store.listToolInvocations("run-1"))[0]
      ?.resultSummary;
    expect(summary?.sourceExcerpts?.["local:ref-1"]).toEqual({
      text: `${longExcerpt.slice(0, 600)}…`,
      truncated: true,
    });
    expect(summary?.sourceExcerpts?.["local:not-observed"]).toBeUndefined();
  });

  it("denies external network tools when local workspace scope is present", async () => {
    const store = createInMemoryAgentRunStore();
    const externalTool: AgentToolDefinition<Record<string, never>> = {
      id: "fetch_public_web_page",
      version: "1",
      description: "Fetch web",
      sideEffect: "read",
      resourceScopeKinds: ["web"],
      inputSchema: z.strictObject({}),
      async execute() {
        throw new Error("must not execute");
      },
    };
    const gateway = createToolGateway({
      definitions: [externalTool],
      store,
    });
    const base = manifest();
    const mixedContext = createAgentToolContext({
      runId: "run-mixed",
      attemptId: "attempt-mixed",
      manifest: {
        ...base,
        capabilityProfile: {
          id: "mixed",
          allowedTools: ["fetch_public_web_page"],
        },
        resourceScopes: [
          {
            kind: "local_workspace",
            id: "local",
            root: "/private/tmp/local-project",
            approval: { kind: "local_workspace_read_only", approvedAt: 1 },
          },
          { kind: "web", domain: "example.com" },
        ],
      },
    });
    expect(gateway.listAllowedTools(mixedContext)).toEqual([]);
    await expect(
      gateway.execute("fetch_public_web_page", {}, mixedContext),
    ).rejects.toMatchObject({ code: "TOOL_DENIED" });
    expect((await store.listToolInvocations("run-mixed"))[0]).toMatchObject({
      status: "denied",
      errorMessage: expect.stringContaining("cannot be combined"),
    });
  });

  it("denies mutating side effects by default until execution approval exists", async () => {
    const store = createInMemoryAgentRunStore();
    let executed = 0;
    const tools: AgentToolDefinition<Record<string, never>>[] = [
      {
        id: "write_env",
        version: "1",
        description: "Environment write",
        sideEffect: "environment_write",
        inputSchema: z.strictObject({}),
        async execute() {
          executed += 1;
          throw new Error("must not execute");
        },
      },
      {
        id: "run_command",
        version: "1",
        description: "Command execution",
        sideEffect: "command_execution",
        inputSchema: z.strictObject({}),
        async execute() {
          executed += 1;
          throw new Error("must not execute");
        },
      },
    ];
    const gateway = createToolGateway({ definitions: tools, store });
    const base = manifest();
    const contextForWrites = createAgentToolContext({
      runId: "run-writes",
      attemptId: "attempt-writes",
      manifest: {
        ...base,
        capabilityProfile: {
          id: "write-test",
          allowedTools: ["write_env", "run_command"],
        },
      },
    });
    expect(gateway.listAllowedTools(contextForWrites)).toEqual([]);
    await expect(
      gateway.execute("write_env", {}, contextForWrites),
    ).rejects.toMatchObject({ code: "APPROVAL_REQUIRED" });
    await expect(
      gateway.execute("run_command", {}, contextForWrites),
    ).rejects.toMatchObject({ code: "APPROVAL_REQUIRED" });
    expect(executed).toBe(0);
    const invocations = await store.listToolInvocations("run-writes");
    expect(invocations).toHaveLength(2);
    expect(
      invocations.map((invocation) => [
        invocation.status,
        invocation.errorCode,
      ]),
    ).toEqual([
      ["denied", "APPROVAL_REQUIRED"],
      ["denied", "APPROVAL_REQUIRED"],
    ]);
  });
});
