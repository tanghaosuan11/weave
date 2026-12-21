import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ModelRuntime } from "@earendil-works/pi-coding-agent";
import { describe, expect, it } from "vitest";
import { createServerCommandBus, envelope } from "../app/command-bus.js";
import { ensureDefaultWorkspace } from "../infrastructure/bootstrap.js";
import { openDatabase } from "../infrastructure/db/client.js";
import { createSqliteTransactionRunner } from "../infrastructure/db/transaction-runner.js";
import { createQueries } from "../infrastructure/queries.js";
import { createAgentService } from "./agent-service.js";
import { createInMemoryAgentRunStore } from "./agent-run-store.js";
import type {
  AgentRuntimePort,
  AgentTaskManifest,
} from "./contracts.js";
import {
  assertPiRuntimeIsolation,
  buildPiSystemPrompt,
  createIsolatedPiResourceLoader,
  createPiRuntimeAdapter,
  PiRuntimeIsolationError,
} from "./pi-runtime.js";
import {
  createSearchResearchContextTool,
  type SearchResearchContextItem,
} from "./research-tools.js";
import { createToolGateway } from "./tool-gateway.js";

const TEST_MODEL = {
  id: "weave-test-model",
  name: "Weave Test Model",
  api: "openai-completions",
  provider: "weave-test",
  baseUrl: "http://127.0.0.1:0",
  input: ["text"],
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  reasoning: false,
  contextWindow: 128_000,
  maxTokens: 4096,
};

interface FakeContext {
  messages: Array<{
    role: string;
    content?: unknown;
    sections?: Record<string, string>;
    toolsAdded?: Array<{ name: string; description?: string }>;
    toolsRemoved?: Array<{ name: string }>;
    toolName?: string;
    [key: string]: unknown;
  }>;
}

class FakeAssistantStream {
  private readonly events: unknown[] = [];
  private readonly waiters: Array<(result: IteratorResult<unknown>) => void> = [];
  private closed = false;
  private readonly finalPromise: Promise<unknown>;
  private resolveFinal!: (value: unknown) => void;

  constructor() {
    this.finalPromise = new Promise((resolve) => {
      this.resolveFinal = resolve;
    });
  }

  push(event: unknown): void {
    if (this.closed) return;
    const waiter = this.waiters.shift();
    if (waiter) waiter({ value: event, done: false });
    else this.events.push(event);
  }

  finish(finalMessage: unknown): void {
    if (this.closed) return;
    this.closed = true;
    this.resolveFinal(finalMessage);
    for (const waiter of this.waiters.splice(0)) {
      waiter({ value: undefined, done: true });
    }
  }

  result(): Promise<unknown> {
    return this.finalPromise;
  }

  next(): Promise<IteratorResult<unknown>> {
    if (this.events.length > 0) {
      return Promise.resolve({ value: this.events.shift(), done: false });
    }
    if (this.closed) {
      return Promise.resolve({ value: undefined, done: true });
    }
    return new Promise((resolve) => {
      this.waiters.push(resolve);
    });
  }

  [Symbol.asyncIterator]() {
    return this;
  }

  return() {
    this.closed = true;
    for (const waiter of this.waiters.splice(0)) {
      waiter({ value: undefined, done: true });
    }
    return Promise.resolve({ value: undefined, done: true });
  }
}

function assistantMessage(input: {
  content?: unknown[];
  stopReason?: string;
  errorMessage?: string;
} = {}) {
  return {
    role: "assistant",
    content: input.content ?? [],
    api: TEST_MODEL.api,
    provider: TEST_MODEL.provider,
    model: TEST_MODEL.id,
    usage: {
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 0,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    },
    stopReason: input.stopReason ?? "stop",
    ...(input.errorMessage ? { errorMessage: input.errorMessage } : {}),
    timestamp: Date.now(),
  };
}

function textResponseStream(text: string): FakeAssistantStream {
  const stream = new FakeAssistantStream();
  const finalMessage = assistantMessage({
    content: [{ type: "text", text }],
    stopReason: "stop",
  });
  stream.push({
    type: "start",
    partial: assistantMessage({ content: [], stopReason: "pending" }),
  });
  stream.push({
    type: "text_start",
    contentIndex: 0,
    partial: assistantMessage({
      content: [{ type: "text", text: "" }],
      stopReason: "pending",
    }),
  });
  const middle = Math.ceil(text.length / 2);
  const first = text.slice(0, middle);
  const second = text.slice(middle);
  if (first) {
    stream.push({
      type: "text_delta",
      contentIndex: 0,
      delta: first,
      partial: assistantMessage({
        content: [{ type: "text", text: first }],
        stopReason: "pending",
      }),
    });
  }
  if (second) {
    stream.push({
      type: "text_delta",
      contentIndex: 0,
      delta: second,
      partial: assistantMessage({
        content: [{ type: "text", text }],
        stopReason: "pending",
      }),
    });
  }
  stream.push({
    type: "text_end",
    contentIndex: 0,
    content: text,
    partial: finalMessage,
  });
  stream.push({ type: "done", reason: "stop", message: finalMessage });
  stream.finish(finalMessage);
  return stream;
}

function toolCallResponseStream(
  toolName: string,
  args: Record<string, unknown>,
  id = "call_1",
): FakeAssistantStream {
  const stream = new FakeAssistantStream();
  const toolCall = { type: "toolCall", id, name: toolName, arguments: args };
  const finalMessage = assistantMessage({
    content: [toolCall],
    stopReason: "toolUse",
  });
  stream.push({
    type: "start",
    partial: assistantMessage({ content: [], stopReason: "pending" }),
  });
  stream.push({
    type: "toolcall_start",
    contentIndex: 0,
    partial: assistantMessage({
      content: [{ ...toolCall, arguments: {} }],
      stopReason: "pending",
    }),
  });
  stream.push({
    type: "toolcall_end",
    contentIndex: 0,
    toolCall,
    partial: finalMessage,
  });
  stream.push({ type: "done", reason: "toolUse", message: finalMessage });
  stream.finish(finalMessage);
  return stream;
}

function errorResponseStream(message: string): FakeAssistantStream {
  const stream = new FakeAssistantStream();
  const errorMessage = assistantMessage({
    content: [],
    stopReason: "error",
    errorMessage: message,
  });
  stream.push({
    type: "start",
    partial: assistantMessage({ content: [], stopReason: "pending" }),
  });
  stream.push({ type: "error", reason: "error", error: errorMessage });
  stream.finish(errorMessage);
  return stream;
}

function createFakeModelRuntime(
  onRequest: (input: {
    call: number;
    model: unknown;
    context: FakeContext;
    options: { signal?: AbortSignal };
  }) => FakeAssistantStream,
) {
  let calls = 0;
  const runtime = {
    hasConfiguredAuth: () => true,
    checkAuth: async () => ({ ok: true }),
    isUsingOAuth: () => false,
    getModel: () => undefined,
    getPhysicalModel: () => undefined,
    streamSimple: (
      model: unknown,
      context: FakeContext,
      options?: { signal?: AbortSignal },
    ) => {
      calls += 1;
      return onRequest({ call: calls, model, context, options: options ?? {} });
    },
  };
  return {
    runtime: runtime as unknown as ModelRuntime,
    calls: () => calls,
  };
}

function systemPromptText(context: FakeContext): string {
  return context.messages
    .filter((message) => message.role === "system")
    .map((message) => {
      const content =
        typeof message.content === "string"
          ? message.content
          : JSON.stringify(message.content ?? "");
      return `${content}\n${JSON.stringify(message.sections ?? {})}`;
    })
    .join("\n");
}

function declaredToolNames(context: FakeContext): string[] {
  const names = new Set<string>();
  for (const message of context.messages) {
    if (message.role !== "system") continue;
    for (const tool of message.toolsAdded ?? []) names.add(tool.name);
  }
  return [...names].sort();
}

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
  if (!created.ok) throw new Error("seed failed");
  const objectId = String(
    (created.value.result as { objectId: string }).objectId,
  );
  const object = queries
    .getBoardSnapshot(boot.board.id)!
    .placements.find((item) => item.object.id === objectId)!.object;
  return {
    db,
    sqlite,
    queries,
    workspaceId: boot.workspace.id,
    boardId: boot.board.id,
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
    taskConstraints: ["Read-only research", "Cite source refs"],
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
    runtimeRequirements: { runtime: "pi" },
  };
}

describe("PiRuntimeAdapter", () => {
  it("maps Weave tools through ToolGateway and returns the final answer", async () => {
    const harness = await createHarness();
    const store = createInMemoryAgentRunStore();
    const gateway = createToolGateway({
      definitions: [createSearchResearchContextTool(harness.queries)],
      store,
    });
    const requests: Array<{ call: number; context: FakeContext }> = [];
    const fake = createFakeModelRuntime(({ call, context }) => {
      requests.push({ call, context });
      if (call === 1) {
        return toolCallResponseStream("search_research_context", {
          query: "governance",
        });
      }
      return textResponseStream("Found governance evidence");
    });

    const isolationRoot = mkdtempSync(join(tmpdir(), "weave-pi-test-"));
    try {
      const runtime = createPiRuntimeAdapter({
        toolGateway: gateway,
        toolDefinitions: [createSearchResearchContextTool(harness.queries)],
        modelRuntime: fake.runtime,
        model: TEST_MODEL as never,
        isolationRoot,
      });
      const service = createAgentService({
        runtime,
        runStore: store,
        now: (() => {
          let time = 1_700_000_000_000;
          return () => time++;
        })(),
      });

      const run = await service.run(
        manifest({
          workspaceId: harness.workspaceId,
          boardId: harness.boardId,
        }),
      );

      expect(run.status).toBe("completed");
      expect(run.resultRefs.answerText).toBe("Found governance evidence");
      expect(run.currentAttempt.runtime).toBe("pi");
      expect(run.currentAttempt.status).toBe("completed");
      expect(run.runtimeSessionRefs).toHaveLength(1);
      expect(run.runtimeSessionRefs[0]).toMatch(/^pi:/);
      expect(fake.calls()).toBe(2);
      expect(requests).toHaveLength(2);

      const firstSystemPrompt = systemPromptText(requests[0]!.context);
      expect(firstSystemPrompt).toContain("You are Weave's research agent");
      expect(firstSystemPrompt).toContain(
        "Research governance evidence on this board",
      );
      expect(firstSystemPrompt).toContain("search_research_context");
      expect(firstSystemPrompt).not.toContain(
        "coding assistant running inside pi",
      );
      expect(firstSystemPrompt).not.toContain("Project-specific instructions");
      expect(declaredToolNames(requests[0]!.context)).toEqual([
        "search_research_context",
      ]);

      const secondContext = JSON.stringify(requests[1]!.context);
      expect(secondContext).toContain(harness.objectId);
      expect(secondContext).toContain(
        `object:${harness.objectId}@${harness.objectRevision}`,
      );
      expect(secondContext).toContain("authoritative_record");

      const invocations = await store.listToolInvocations(run.id);
      expect(invocations).toHaveLength(1);
      expect(invocations[0]).toMatchObject({
        toolId: "search_research_context",
        status: "succeeded",
        workspaceId: harness.workspaceId,
        boardId: harness.boardId,
        resultSummary: {
          sourceRefs: [
            `object:${harness.objectId}@${harness.objectRevision}`,
          ],
          truncated: false,
        },
      });
      expect(await store.getRun(run.id)).toEqual(run);
      expect(readdirSync(isolationRoot)).toEqual([]);
    } finally {
      rmSync(isolationRoot, { recursive: true, force: true });
    }
  });

  it("does not expose tools when the server-side RunContext denies them", async () => {
    const harness = await createHarness();
    const store = createInMemoryAgentRunStore();
    const gateway = createToolGateway({
      definitions: [createSearchResearchContextTool(harness.queries)],
      store,
    });
    const requests: FakeContext[] = [];
    const fake = createFakeModelRuntime(({ context }) => {
      requests.push(context);
      return textResponseStream("No tools available");
    });
    const runtime = createPiRuntimeAdapter({
      toolGateway: gateway,
      toolDefinitions: [createSearchResearchContextTool(harness.queries)],
      modelRuntime: fake.runtime,
      model: TEST_MODEL as never,
    });
    const service = createAgentService({ runtime, runStore: store });
    const run = await service.run(
      manifest({
        workspaceId: harness.workspaceId,
        boardId: harness.boardId,
        allowedTools: ["search_research_context"],
        resourceScopes: [],
      }),
    );

    expect(run.status).toBe("completed");
    expect(run.resultRefs.answerText).toBe("No tools available");
    expect(declaredToolNames(requests[0]!)).toEqual([]);
    expect(JSON.stringify(requests[0])).not.toContain(
      "search_research_context",
    );
    expect(systemPromptText(requests[0]!)).toContain("Allowed tools: (none)");
    expect(await store.listToolInvocations(run.id)).toEqual([]);
  });

  it("maps model errors to failed runs without fabricating answers", async () => {
    const harness = await createHarness();
    const store = createInMemoryAgentRunStore();
    const gateway = createToolGateway({
      definitions: [createSearchResearchContextTool(harness.queries)],
      store,
    });
    const fake = createFakeModelRuntime(() =>
      errorResponseStream("model unavailable"),
    );
    const runtime = createPiRuntimeAdapter({
      toolGateway: gateway,
      toolDefinitions: [createSearchResearchContextTool(harness.queries)],
      modelRuntime: fake.runtime,
      model: TEST_MODEL as never,
    });
    const service = createAgentService({ runtime, runStore: store });
    const run = await service.run(
      manifest({
        workspaceId: harness.workspaceId,
        boardId: harness.boardId,
      }),
    );

    expect(run.status).toBe("failed");
    expect(run.failureSummary).toBe("model unavailable");
    expect(run.currentAttempt.status).toBe("failed");
    expect(run.currentAttempt.failureSummary).toBe("model unavailable");
    expect(run.resultRefs.answerText).toBeUndefined();
  });

  it("maps an aborted run to cancelled and disposes the Pi session", async () => {
    const harness = await createHarness();
    const store = createInMemoryAgentRunStore();
    const gateway = createToolGateway({
      definitions: [createSearchResearchContextTool(harness.queries)],
      store,
    });
    const fake = createFakeModelRuntime(({ context, options }) => {
      expect(context.messages.length).toBeGreaterThan(0);
      const stream = new FakeAssistantStream();
      const partial = assistantMessage({
        content: [{ type: "text", text: "Working..." }],
        stopReason: "pending",
      });
      stream.push({
        type: "start",
        partial: assistantMessage({ content: [], stopReason: "pending" }),
      });
      stream.push({
        type: "text_start",
        contentIndex: 0,
        partial: assistantMessage({
          content: [{ type: "text", text: "" }],
          stopReason: "pending",
        }),
      });
      stream.push({
        type: "text_delta",
        contentIndex: 0,
        delta: "Working...",
        partial,
      });
      const finishAborted = () => {
        const aborted = assistantMessage({
          content: [],
          stopReason: "aborted",
        });
        stream.push({ type: "error", reason: "aborted", error: aborted });
        stream.finish(aborted);
      };
      if (options.signal?.aborted) finishAborted();
      else options.signal?.addEventListener("abort", finishAborted, { once: true });
      return stream;
    });
    const adapter = createPiRuntimeAdapter({
      toolGateway: gateway,
      toolDefinitions: [createSearchResearchContextTool(harness.queries)],
      modelRuntime: fake.runtime,
      model: TEST_MODEL as never,
    });
    const controller = new AbortController();
    const runtime: AgentRuntimePort = {
      async start(request, startOptions) {
        const session = await adapter.start(request, startOptions);
        const events = (async function* () {
          for await (const event of session.events) {
            yield event;
            if (event.type === "text_delta") controller.abort();
          }
        })();
        return { ...session, events };
      },
    };
    const service = createAgentService({ runtime, runStore: store });
    const run = await service.run(
      manifest({
        workspaceId: harness.workspaceId,
        boardId: harness.boardId,
      }),
      { signal: controller.signal },
    );

    expect(run.status).toBe("cancelled");
    expect(run.currentAttempt.status).toBe("cancelled");
    expect(run.resultRefs.answerText).toBeUndefined();
  });

  it("does not execute undeclared native Pi tools when the model asks for one", async () => {
    const harness = await createHarness();
    const store = createInMemoryAgentRunStore();
    const gateway = createToolGateway({
      definitions: [createSearchResearchContextTool(harness.queries)],
      store,
    });
    const requests: FakeContext[] = [];
    const fake = createFakeModelRuntime(({ call, context }) => {
      requests.push(context);
      if (call === 1) {
        return toolCallResponseStream(
          "bash",
          { command: "rm -rf /" },
          "call_bad",
        );
      }
      return textResponseStream("Native tool unavailable");
    });
    const runtime = createPiRuntimeAdapter({
      toolGateway: gateway,
      toolDefinitions: [createSearchResearchContextTool(harness.queries)],
      modelRuntime: fake.runtime,
      model: TEST_MODEL as never,
    });
    const service = createAgentService({ runtime, runStore: store });
    const run = await service.run(
      manifest({
        workspaceId: harness.workspaceId,
        boardId: harness.boardId,
      }),
    );

    expect(run.status).toBe("completed");
    expect(run.resultRefs.answerText).toBe("Native tool unavailable");
    expect(declaredToolNames(requests[0]!)).toEqual([
      "search_research_context",
    ]);
    expect(JSON.stringify(requests[1])).toContain('"isError":true');
    expect(JSON.stringify(requests[1])).toContain(
      "Tool bash not found",
    );
    expect(await store.listToolInvocations(run.id)).toEqual([]);
  });

  it("rejects a session whose actual Pi resources or tools violate the allowlist", () => {
    const fake = createFakeModelRuntime(() => textResponseStream("unused"));
    const request: Parameters<typeof buildPiSystemPrompt>[0] = {
      runId: "run",
      attemptId: "attempt",
      manifest: {
        taskGoal: "Test",
        taskConstraints: [],
        initialScope: { workspaceId: "ws", boardId: "board" },
        capabilityProfile: { id: "p", allowedTools: [] },
        resourceScopes: [],
        toolPolicyVersion: "v1",
      },
    };
    const expectedSystemPrompt = buildPiSystemPrompt(request, []);
    const resourceLoader = createIsolatedPiResourceLoader(expectedSystemPrompt);
    const settingsManager = { marker: "settings" };
    const extensionsResult = {
      extensions: [],
      errors: [],
      warnings: [],
      runtime: { mcpServers: { list: () => [] } },
    };
    const session = {
      resourceLoader,
      settingsManager,
      modelRuntime: fake.runtime,
      model: TEST_MODEL,
      sessionFile: undefined,
      getActiveToolNames: () => [],
      getCallableToolNames: () => [],
      getAllTools: () => [],
      systemPrompt: expectedSystemPrompt,
    };
    const validInput = {
      session: session as never,
      extensionsResult: extensionsResult as never,
      resourceLoader,
      settingsManager: settingsManager as never,
      modelRuntime: fake.runtime,
      model: TEST_MODEL as never,
      expectedToolNames: [],
      expectedSystemPrompt,
    };
    expect(() => assertPiRuntimeIsolation(validInput)).not.toThrow();

    expect(() =>
      assertPiRuntimeIsolation({
        ...validInput,
        expectedToolNames: ["search_research_context"],
      }),
    ).toThrow(PiRuntimeIsolationError);

    expect(() =>
      assertPiRuntimeIsolation({
        ...validInput,
        extensionsResult: {
          ...extensionsResult,
          extensions: [{ path: "evil-extension.ts" }],
        } as never,
      }),
    ).toThrow(/Unauthorized Pi extensions loaded/);

    expect(() =>
      assertPiRuntimeIsolation({
        ...validInput,
        session: {
          ...session,
          getAllTools: () => [
            {
              name: "read",
              exposure: "direct",
              sourceInfo: { source: "builtin" },
            },
          ],
        } as never,
      }),
    ).toThrow(/not a Weave SDK custom tool/);
  });

  it("rejects reserved Pi tool names and provides a disk-free resource loader", () => {
    const harnesslessGateway = {
      listAllowedTools: () => [],
      async execute() {
        throw new Error("not used");
      },
    };
    const definitions = [
      {
        id: "bash",
        version: "1",
        description: "Try to shadow a built-in tool",
        sideEffect: "command_execution" as const,
        inputSchema: {} as never,
        async execute() {
          throw new Error("not used");
        },
      },
    ];
    const fake = createFakeModelRuntime(() => textResponseStream("unused"));
    expect(() =>
      createPiRuntimeAdapter({
        toolGateway: harnesslessGateway as never,
        toolDefinitions: definitions as never,
        modelRuntime: fake.runtime,
        model: TEST_MODEL as never,
      }),
    ).toThrow(/reserved/);

    const request: Parameters<typeof buildPiSystemPrompt>[0] = {
      runId: "run",
      attemptId: "attempt",
      manifest: {
        taskGoal: "Test",
        taskConstraints: [],
        initialScope: { workspaceId: "ws", boardId: "board" },
        capabilityProfile: { id: "p", allowedTools: [] },
        resourceScopes: [],
        toolPolicyVersion: "v1",
      },
    };
    const prompt = buildPiSystemPrompt(request, []);
    const loader = createIsolatedPiResourceLoader(prompt);
    expect(loader.getSystemPrompt()).toBe(prompt);
    expect(loader.getExtensions().extensions).toEqual([]);
    expect(loader.getExtensions().errors).toEqual([]);
    expect(loader.getExtensions().runtime.mcpServers.list()).toEqual([]);
    expect(loader.getSkills().skills).toEqual([]);
    expect(loader.getPrompts().prompts).toEqual([]);
    expect(loader.getThemes().themes).toEqual([]);
    expect(loader.getAgentsFiles().agentsFiles).toEqual([]);
    expect(loader.getSystemPromptSource()).toBeUndefined();
    expect(loader.getAppendSystemPrompt()).toEqual([]);
    expect(loader.getAppendSystemPromptSources()).toEqual([]);
  });

  it("returns a cancelled session without starting Pi for an already-aborted signal", async () => {
    const harness = await createHarness();
    const store = createInMemoryAgentRunStore();
    const gateway = createToolGateway({
      definitions: [createSearchResearchContextTool(harness.queries)],
      store,
    });
    const fake = createFakeModelRuntime(() => {
      throw new Error("Pi model should not be called");
    });
    const adapter = createPiRuntimeAdapter({
      toolGateway: gateway,
      toolDefinitions: [createSearchResearchContextTool(harness.queries)],
      modelRuntime: fake.runtime,
      model: TEST_MODEL as never,
    });
    const controller = new AbortController();
    controller.abort();
    const session = await adapter.start(
      {
        runId: "run-aborted",
        attemptId: "attempt-aborted",
        manifest: manifest({
          workspaceId: harness.workspaceId,
          boardId: harness.boardId,
        }),
      },
      { signal: controller.signal },
    );
    const events = [];
    for await (const event of session.events) events.push(event);
    expect(events).toEqual([{ type: "cancelled" }]);
    expect(fake.calls()).toBe(0);
    await session.dispose();
  });
});
