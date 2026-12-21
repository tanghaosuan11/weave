import { createHash } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AIProposalDraft } from "@thinking/core";
import { describe, expect, it } from "vitest";
import { createServerCommandBus, envelope } from "../app/command-bus.js";
import { ensureDefaultWorkspace } from "../infrastructure/bootstrap.js";
import { openDatabase } from "../infrastructure/db/client.js";
import { createSqliteTransactionRunner } from "../infrastructure/db/transaction-runner.js";
import { createQueries } from "../infrastructure/queries.js";
import { createInMemoryAgentRunStore } from "./agent-run-store.js";
import type { AgentTaskManifest } from "./contracts.js";
import { createLocalCodeReadOnlyResourceAdapter } from "./local-code-resource-adapter.js";
import { createLocalWorkspaceReadFileTool } from "./local-code-tools.js";
import { createSubmitCanvasProposalTool } from "./proposal-tools.js";
import { createAgentToolContext } from "./tool-context.js";
import { createToolGateway } from "./tool-gateway.js";

describe("local workspace evidence integration", () => {
  it("carries local file hashes into proposal dependencies and knowledge trace", async () => {
    const rawRoot = mkdtempSync(join(tmpdir(), "weave-local-evidence-"));
    const root = realpathSync(rawRoot);
    const content = "export const mode = 'safe';\n";
    mkdirSync(join(root, "src"), { recursive: true });
    writeFileSync(join(root, "src/app.ts"), content);
    const contentSha256 = createHash("sha256")
      .update(content)
      .digest("hex");
    const { db, sqlite } = openDatabase(":memory:");
    const adapter = createLocalCodeReadOnlyResourceAdapter({
      now: () => 555,
    });
    try {
      const bus = createServerCommandBus(
        createSqliteTransactionRunner(db, sqlite),
      );
      const queries = createQueries(db);
      const boot = await ensureDefaultWorkspace(db);
      const createdDiscussion = await bus.execute(
        envelope({
          type: "create_discussion",
          boardId: boot.board.id,
          title: "Local evidence discussion",
        }),
      );
      expect(createdDiscussion.ok).toBe(true);
      if (!createdDiscussion.ok) return;
      const discussionId = String(
        (createdDiscussion.value.result as { discussionId: string })
          .discussionId,
      );
      const store = createInMemoryAgentRunStore();
      const manifest: AgentTaskManifest = {
        taskGoal: "Inspect local code",
        taskConstraints: [],
        initialScope: {
          workspaceId: boot.workspace.id,
          boardId: boot.board.id,
          discussionId,
        },
        capabilityProfile: {
          id: "research_readonly_v3",
          allowedTools: [
            "read_local_workspace_file",
            "submit_canvas_proposal",
          ],
        },
        resourceScopes: [
          { kind: "board", boardId: boot.board.id },
          {
            kind: "local_workspace",
            id: "local",
            root,
            paths: ["src"],
            approval: {
              kind: "local_workspace_read_only",
              approvedAt: 100,
            },
          },
        ],
        toolPolicyVersion: "research-readonly-v3",
      };
      const toolContext = createAgentToolContext({
        runId: "run-local-evidence",
        attemptId: "attempt-local-evidence",
        manifest,
      });
      const definitions = [
        createLocalWorkspaceReadFileTool(adapter),
        createSubmitCanvasProposalTool({
          bus,
          queries,
          runStore: store,
        }),
      ];
      const gateway = createToolGateway({ definitions, store });
      const sourceRef = `local:local:src/app.ts#sha256:${contentSha256}`;
      const readResult = await gateway.execute(
        "read_local_workspace_file",
        { path: "src/app.ts" },
        toolContext,
      );
      expect(readResult.provenance).toMatchObject({
        sourceType: "environment",
        sourceRefs: [sourceRef],
        revision: contentSha256,
      });
      expect(readResult.observedAt).toBe(555);

      const draft: AIProposalDraft = {
        schemaVersion: 1,
        summary: "Record observed local source",
        response: "",
        operations: [
          {
            opId: "create",
            type: "create_object",
            ref: "card_1",
            object: {
              type: "claim",
              title: "Local source observation",
              body: "src/app.ts sets mode to safe.",
            },
          },
          {
            opId: "place",
            type: "place_object",
            object: { kind: "new", ref: "card_1" },
          },
        ],
      };
      const proposalResult = await gateway.execute(
        "submit_canvas_proposal",
        { draft, citedSourceRefs: [sourceRef] },
        toolContext,
      );
      const proposalId = (proposalResult.data as { proposalId: string })
        .proposalId;
      const expectedDependencies = [
        {
          kind: "evidence" as const,
          ref: sourceRef,
          sourceType: "environment" as const,
          revision: contentSha256,
          observedAt: 555,
          excerpt: "export const mode = 'safe';",
          excerptTruncated: false,
        },
      ];
      expect(
        queries.getProposal(proposalId)?.inputDependencies,
      ).toEqual(expectedDependencies);

      const applied = await bus.execute(
        envelope({
          type: "apply_proposal",
          proposalId,
          operationIds: ["create", "place"],
        }),
      );
      expect(applied.ok).toBe(true);
      const objectId = queries
        .getProposal(proposalId)
        ?.operationStates.find((state) => state.opId === "create")
        ?.resolvedEntityId;
      expect(objectId).toBeDefined();
      const trace = queries.getObjectTrace(objectId!, boot.board.id);
      expect(trace?.generation[0]?.source.inputDependencies).toEqual(
        expectedDependencies,
      );
    } finally {
      adapter.dispose();
      rmSync(rawRoot, { recursive: true, force: true });
    }
  });
});
