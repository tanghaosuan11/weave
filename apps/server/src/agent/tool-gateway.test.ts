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
});
