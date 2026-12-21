import { describe, expect, it } from "vitest";
import type { AgentTaskManifest } from "./contracts.js";
import type {
  LocalCodeReadOnlyResourceAdapter,
  LocalCodeReadFileInput,
  LocalCodeListInput,
  LocalCodeSearchInput,
} from "./local-code-resource-adapter.js";
import {
  createLocalWorkspaceListTool,
  createLocalWorkspaceReadFileTool,
  createLocalWorkspaceSearchTool,
} from "./local-code-tools.js";
import { createAgentToolContext } from "./tool-context.js";

const ROOT = "/private/tmp/weave-secret-project";
const CONTENT_HASH = "c".repeat(64);

function manifest(input: {
  paths?: string[];
  approved?: boolean;
  duplicateScope?: boolean;
} = {}): AgentTaskManifest {
  return {
    taskGoal: "Review local code",
    taskConstraints: [],
    initialScope: { workspaceId: "ws-1", boardId: "board-1" },
    capabilityProfile: {
      id: "research_readonly_v3",
      allowedTools: [
        "list_local_workspace_files",
        "search_local_workspace_files",
        "read_local_workspace_file",
      ],
    },
    resourceScopes: [
      {
        kind: "local_workspace",
        id: "local",
        root: ROOT,
        ...(input.paths ? { paths: input.paths } : {}),
        approval: input.approved === false
          ? ({ kind: "missing" } as never)
          : { kind: "local_workspace_read_only", approvedAt: 10 },
      },
      ...(input.duplicateScope
        ? [
            {
              kind: "local_workspace" as const,
              id: "second",
              root: "/private/tmp/other-project",
              approval: {
                kind: "local_workspace_read_only" as const,
                approvedAt: 10,
              },
            },
          ]
        : []),
    ],
    toolPolicyVersion: "research-readonly-v3",
  };
}

function stubAdapter(calls: {
  list?: LocalCodeListInput[];
  read?: LocalCodeReadFileInput[];
  search?: LocalCodeSearchInput[];
}): LocalCodeReadOnlyResourceAdapter {
  return {
    async list(input) {
      calls.list ??= [];
      calls.list.push(input);
      return {
        entries: [{ path: "src/app.ts", type: "blob", size: 12 }],
        offset: input.offset ?? 0,
        limit: input.maxEntries ?? 100,
        totalEntries: 1,
        truncated: false,
        fetchedAt: 777,
      };
    },
    async readFile(input) {
      calls.read ??= [];
      calls.read.push(input);
      return {
        path: input.path,
        sizeBytes: 12,
        content: "const a = 1;",
        truncated: false,
        contentSha256: CONTENT_HASH,
        startLine: input.startLine ?? 1,
        endLine: input.endLine ?? 1,
        totalLines: 4,
        fetchedAt: 888,
      };
    },
    async search(input) {
      calls.search ??= [];
      calls.search.push(input);
      return {
        matches: [
          {
            path: "src/app.ts",
            line: 1,
            column: 1,
            excerpt: "const a = 1;",
          },
        ],
        scannedFiles: 1,
        scannedBytes: 12,
        truncated: false,
        skippedLargeFiles: 0,
        skippedBinaryFiles: 0,
        skippedSymlinks: 0,
        skippedExcludedDirectories: 0,
        skippedSensitiveFiles: 0,
        fetchedAt: 999,
      };
    },
    dispose() {},
  };
}

describe("local workspace tools", () => {
  it("reads scoped files with environment provenance and no root path disclosure", async () => {
    const calls: {
      list?: LocalCodeListInput[];
      read?: LocalCodeReadFileInput[];
    } = {};
    const adapter = stubAdapter(calls);
    const tool = createLocalWorkspaceReadFileTool(adapter);
    const context = createAgentToolContext({
      runId: "run-1",
      attemptId: "attempt-1",
      manifest: manifest({ paths: ["src"] }),
    });
    const result = await tool.execute(
      { workspace: "local", path: "src/app.ts" },
      context,
    );
    expect(calls.read).toEqual([
      { root: ROOT, path: "src/app.ts" },
    ]);
    expect(result).toMatchObject({
      data: {
        workspace: "local",
        path: "src/app.ts",
        content: "const a = 1;",
        contentSha256: CONTENT_HASH,
        untrusted: true,
      },
      provenance: {
        sourceType: "environment",
        sourceRefs: [`local:local:src/app.ts#sha256:${CONTENT_HASH}`],
        revision: CONTENT_HASH,
      },
      trust: {
        authority: "observed_data",
        verification: "unverified",
        derivation: "observation",
      },
      truncated: false,
      observedAt: 888,
    });
    expect(result.sourceExcerpts).toEqual({
      [`local:local:src/app.ts#sha256:${CONTENT_HASH}`]: "const a = 1;",
    });
    expect(JSON.stringify(result)).not.toContain(ROOT);
    expect(result.resultRefs).toBeUndefined();
  });

  it("passes line ranges to the worker and tags ranged evidence refs", async () => {
    const calls: {
      list?: LocalCodeListInput[];
      read?: LocalCodeReadFileInput[];
    } = {};
    const adapter = stubAdapter(calls);
    const tool = createLocalWorkspaceReadFileTool(adapter);
    const context = createAgentToolContext({
      runId: "run-range",
      attemptId: "attempt-range",
      manifest: manifest({ paths: ["src"] }),
    });
    const result = await tool.execute(
      { path: "src/app.ts", startLine: 2, endLine: 3 },
      context,
    );
    expect(calls.read).toEqual([
      { root: ROOT, path: "src/app.ts", startLine: 2, endLine: 3 },
    ]);
    expect(result.data).toMatchObject({
      startLine: 2,
      endLine: 3,
      totalLines: 4,
    });
    expect(result.provenance.sourceRefs).toEqual([
      `local:local:src/app.ts#sha256:${CONTENT_HASH}#lines:2-3`,
    ]);
  });

  it("searches scoped local workspace as discovery-only untrusted data", async () => {
    const calls: {
      list?: LocalCodeListInput[];
      read?: LocalCodeReadFileInput[];
      search?: LocalCodeSearchInput[];
    } = {};
    const adapter = stubAdapter(calls);
    const tool = createLocalWorkspaceSearchTool(adapter);
    const context = createAgentToolContext({
      runId: "run-search",
      attemptId: "attempt-search",
      manifest: manifest({ paths: ["src"] }),
    });
    const result = await tool.execute(
      { path: "src", query: "const", caseSensitive: true, limit: 10 },
      context,
    );
    expect(calls.search).toEqual([
      {
        root: ROOT,
        query: "const",
        caseSensitive: true,
        pathPrefixes: ["src"],
        limit: 10,
      },
    ]);
    expect(result).toMatchObject({
      data: {
        workspace: "local",
        untrusted: true,
        matches: [{ path: "src/app.ts", line: 1, column: 1 }],
        scannedFiles: 1,
        scannedBytes: 12,
        truncated: false,
        skippedSensitiveFiles: 0,
      },
      provenance: {
        sourceType: "environment",
        sourceRefs: ["local-search:local"],
      },
      trust: {
        authority: "observed_data",
        verification: "unverified",
        derivation: "observation",
      },
      discoveryOnly: true,
      observedAt: 999,
    });
    expect(JSON.stringify(result)).not.toContain(ROOT);
  });

  it("lists workspace discovery results without evidence eligibility", async () => {
    const calls: {
      list?: LocalCodeListInput[];
      read?: LocalCodeReadFileInput[];
    } = {};
    const adapter = stubAdapter(calls);
    const tool = createLocalWorkspaceListTool(adapter);
    const context = createAgentToolContext({
      runId: "run-1",
      attemptId: "attempt-1",
      manifest: manifest({ paths: ["src"] }),
    });
    const result = await tool.execute({ path: "src", limit: 25 }, context);
    expect(calls.list).toEqual([
      {
        root: ROOT,
        pathPrefixes: ["src"],
        offset: 0,
        maxEntries: 25,
      },
    ]);
    expect(result).toMatchObject({
      data: {
        workspace: "local",
        untrusted: true,
        entries: [{ path: "src/app.ts", type: "blob" }],
      },
      provenance: {
        sourceType: "environment",
        sourceRefs: ["local-tree:local:src"],
      },
      discoveryOnly: true,
      observedAt: 777,
    });
    expect(JSON.stringify(result)).not.toContain(ROOT);
  });

  it("enforces workspace, path, and approval scope server-side", async () => {
    const calls: {
      list?: LocalCodeListInput[];
      read?: LocalCodeReadFileInput[];
    } = {};
    const adapter = stubAdapter(calls);
    const readTool = createLocalWorkspaceReadFileTool(adapter);
    const listTool = createLocalWorkspaceListTool(adapter);
    const searchTool = createLocalWorkspaceSearchTool(adapter);
    const context = createAgentToolContext({
      runId: "run-1",
      attemptId: "attempt-1",
      manifest: manifest({ paths: ["src"] }),
    });

    await expect(
      readTool.execute({ workspace: "other", path: "src/app.ts" }, context),
    ).rejects.toThrow(/outside this Run's authorized scope/);
    await expect(
      readTool.execute({ path: "docs/readme.md" }, context),
    ).rejects.toThrow(/outside this Run's authorized scope/);
    await expect(
      readTool.execute({ path: "src/../secret.ts" }, context),
    ).rejects.toThrow(/escapes/);
    await expect(
      listTool.execute({ path: "docs" }, context),
    ).rejects.toThrow(/outside this Run's authorized scope/);
    await expect(
      searchTool.execute({ path: "docs", query: "safe" }, context),
    ).rejects.toThrow(/outside this Run's authorized scope/);

    const unapproved = createAgentToolContext({
      runId: "run-2",
      attemptId: "attempt-2",
      manifest: manifest({ approved: false }),
    });
    await expect(
      readTool.execute({ path: "src/app.ts" }, unapproved),
    ).rejects.toThrow(/authorization is missing/);

    const multiple = createAgentToolContext({
      runId: "run-3",
      attemptId: "attempt-3",
      manifest: manifest({ duplicateScope: true }),
    });
    await expect(
      readTool.execute({ path: "src/app.ts" }, multiple),
    ).rejects.toThrow(/specify which workspace/);
    await expect(
      readTool.execute({ workspace: "second", path: "src/app.ts" }, multiple),
    ).resolves.toMatchObject({
      data: { workspace: "second" },
    });
    expect(calls.read).toEqual([
      {
        root: "/private/tmp/other-project",
        path: "src/app.ts",
      },
    ]);
  });

  it("requires a local workspace resource scope", async () => {
    const adapter = stubAdapter({});
    const tool = createLocalWorkspaceReadFileTool(adapter);
    const context = createAgentToolContext({
      runId: "run-1",
      attemptId: "attempt-1",
      manifest: {
        ...manifest(),
        resourceScopes: [{ kind: "board", boardId: "board-1" }],
      },
    });
    await expect(
      tool.execute({ path: "src/app.ts" }, context),
    ).rejects.toThrow(/No local workspace scope/);
  });
});
