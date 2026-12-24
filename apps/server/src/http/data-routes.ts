import { Hono } from "hono";
import {
  CommandRequestSchema,
  HISTORY_TABLES,
  evaluateProposalInputDependencies,
  type CommandBus,
  type BoardViewState,
  type HistoryTableName,
  type ProposalFreshnessReport,
} from "@thinking/core";
import { z } from "zod";
import { envelope } from "../app/command-bus.js";
import type { Queries } from "../infrastructure/queries.js";
import type { AppDb } from "../infrastructure/db/client.js";
import * as tables from "../infrastructure/db/schema.js";
import { ensureDefaultWorkspace } from "../infrastructure/bootstrap.js";
import { redactAgentRunForExport } from "../agent/agent-run-redaction.js";
import type { AgentRunRecord } from "../agent/contracts.js";
import type { WriteCoordinator } from "../infrastructure/db/write-coordinator.js";

const boardViewStateSchema = z.strictObject({
  boardId: z.string().uuid(),
  viewport: z.strictObject({
    x: z.number().finite(),
    y: z.number().finite(),
    zoom: z.number().finite().positive().max(8),
  }),
  updatedAt: z.number().int().nonnegative(),
});

export function createDataRoutes(options: {
  bus: CommandBus;
  queries: Queries;
  db: AppDb;
  coordinator?: WriteCoordinator;
}) {
  const { bus, queries, db, coordinator } = options;
  const runExclusive = <T>(task: () => T | Promise<T>): Promise<T> =>
    coordinator ? coordinator.runExclusive(task) : Promise.resolve().then(task);
  const runTransaction = <T>(task: () => T | Promise<T>): Promise<T> =>
    coordinator
      ? coordinator.runTransaction(async () => await task())
      : Promise.resolve().then(task);
  const app = new Hono();

  app.get("/bootstrap", async (c) => {
    const boot = await runExclusive(() => ensureDefaultWorkspace(db));
    return c.json(boot);
  });

  app.get("/workspace", (c) => {
    const workspace = queries.getWorkspace();
    if (!workspace) return c.json({ code: "NOT_FOUND" }, 404);
    return c.json({
      workspace,
      boards: queries.listBoards(workspace.id),
    });
  });

  app.get("/boards/:boardId/snapshot", (c) => {
    const snapshot = queries.getBoardSnapshot(c.req.param("boardId"));
    if (!snapshot) return c.json({ code: "NOT_FOUND" }, 404);
    return c.json(snapshot);
  });

  app.get("/objects/:objectId", (c) => {
    const object = queries.getObject(c.req.param("objectId"));
    if (!object) return c.json({ code: "NOT_FOUND" }, 404);
    return c.json(object);
  });

  app.get("/objects/:objectId/trace", (c) => {
    const trace = queries.getObjectTrace(
      c.req.param("objectId"),
      c.req.query("boardId") ?? null,
    );
    if (!trace) return c.json({ code: "NOT_FOUND" }, 404);
    return c.json(trace);
  });

  app.get("/objects/:objectId/annotations/:annotationId/trace", (c) => {
    const trace = queries.getAnnotationTrace(
      c.req.param("objectId"),
      c.req.param("annotationId"),
    );
    if (!trace) return c.json({ code: "NOT_FOUND" }, 404);
    return c.json(trace);
  });

  app.get("/relations/:relationId/trace", (c) => {
    const trace = queries.getRelationTrace(
      c.req.param("relationId"),
    );
    if (!trace) return c.json({ code: "NOT_FOUND" }, 404);
    return c.json(trace);
  });

  app.get("/objects/:objectId/changes", (c) => {
    const object = queries.getObject(c.req.param("objectId"));
    if (!object) return c.json({ code: "NOT_FOUND" }, 404);
    const raw = Number(c.req.query("limit") ?? "100");
    return c.json(
      queries.listEntityChanges(object.workspaceId, {
        entityTable: "objects",
        entityId: object.id,
        limit: Number.isFinite(raw) ? raw : 100,
      }),
    );
  });

  app.get("/workspace/:workspaceId/entity-changes", (c) => {
    const entityTable = c.req.query("entityTable");
    if (entityTable && !HISTORY_TABLES.has(entityTable as HistoryTableName)) {
      return c.json(
        {
          code: "VALIDATION_FAILED",
          message: `Unknown entityTable: ${entityTable}`,
        },
        400,
      );
    }
    const raw = Number(c.req.query("limit") ?? "100");
    return c.json(
      queries.listEntityChanges(c.req.param("workspaceId"), {
        ...(entityTable
          ? { entityTable: entityTable as HistoryTableName }
          : {}),
        ...(c.req.query("entityId")
          ? { entityId: c.req.query("entityId")! }
          : {}),
        limit: Number.isFinite(raw) ? raw : 100,
      }),
    );
  });

  app.put("/boards/:boardId/view-state", async (c) => {
    const boardId = c.req.param("boardId");
    const parsed = boardViewStateSchema.safeParse(await c.req.json());
    if (!parsed.success) {
      return c.json(
        { code: "VALIDATION_FAILED", message: parsed.error.message },
        400,
      );
    }
    const body = parsed.data as BoardViewState;
    if (body.boardId !== boardId) {
      return c.json({ code: "VALIDATION_FAILED", message: "boardId mismatch" }, 400);
    }
    await runExclusive(() => {
      db.insert(tables.boardViewStates)
        .values({
          boardId,
          updatedAt: body.updatedAt,
          payload: JSON.stringify(body),
        })
        .onConflictDoUpdate({
          target: tables.boardViewStates.boardId,
          set: {
            updatedAt: body.updatedAt,
            payload: JSON.stringify(body),
          },
        })
        .run();
    });
    return c.json({ ok: true });
  });

  app.get("/boards/:boardId/discussions", (c) => {
    return c.json(queries.listDiscussions(c.req.param("boardId")));
  });

  app.get("/discussions/:discussionId", (c) => {
    const discussion = queries.getDiscussion(c.req.param("discussionId"));
    if (!discussion) {
      return c.json(
        { code: "NOT_FOUND", message: "Discussion not found" },
        404,
      );
    }
    return c.json(discussion);
  });

  app.get("/discussions/:discussionId/messages", (c) => {
    return c.json(queries.listMessages(c.req.param("discussionId")));
  });

  app.get("/discussions/:discussionId/outcomes", (c) => {
    return c.json(
      queries.listDiscussionOutcomes(c.req.param("discussionId")),
    );
  });

  app.get("/discussions/:discussionId/proposals", (c) => {
    return c.json(queries.listProposals(c.req.param("discussionId")));
  });

  app.get("/boards/:boardId/decisions", (c) => {
    return c.json(queries.listDecisionsByBoard(c.req.param("boardId")));
  });

  app.get("/decisions/:decisionId", (c) => {
    const decision = queries.getDecision(c.req.param("decisionId"));
    if (!decision) return c.json({ code: "NOT_FOUND" }, 404);
    return c.json(decision);
  });

  app.get("/proposals/:proposalId", (c) => {
    const proposal = queries.getProposal(c.req.param("proposalId"));
    if (!proposal) return c.json({ code: "NOT_FOUND" }, 404);
    return c.json(proposal);
  });

  app.get("/proposals/:proposalId/freshness", async (c) => {
    const proposal = queries.getProposal(c.req.param("proposalId"));
    if (!proposal) {
      return c.json({ code: "NOT_FOUND", message: "Proposal not found" }, 404);
    }
    const evaluation = await evaluateProposalInputDependencies(proposal, {
      getObject: (objectId) => queries.getObject(objectId),
      getRelation: (relationId) => queries.getRelation(relationId),
      getDecision: (decisionId) => queries.getDecision(decisionId),
    });
    const report: ProposalFreshnessReport = {
      proposalId: proposal.id,
      fresh: evaluation.fresh,
      dependencies: evaluation.dependencies.map(
        ({ dependency, status, reason }) => ({
          kind: dependency.kind,
          ref: dependency.ref,
          status,
          ...(reason ? { reason } : {}),
        }),
      ),
    };
    return c.json(report);
  });

  app.post("/commands", async (c) => {
    const json = await c.req.json();
    const parsed = CommandRequestSchema.safeParse(json);
    if (!parsed.success) {
      return c.json(
        {
          code: "VALIDATION_FAILED",
          message: parsed.error.message,
          details: parsed.error.issues,
        },
        400,
      );
    }
    const body = parsed.data;
    const result = await bus.execute(
      envelope(body.command, body.actor ?? { type: "user" }, {
        ...(body.correlationId ? { correlationId: body.correlationId } : {}),
        ...(body.historyGroupId ? { historyGroupId: body.historyGroupId } : {}),
      }),
    );
    if (!result.ok) {
      return c.json(result.error, 400);
    }
    return c.json(result.value);
  });

  app.post("/undo", async (c) => {
    const body = (await c.req.json()) as { workspaceId: string; historyId?: string };
    const result = await bus.undo(body.workspaceId, body.historyId);
    if (!result.ok) return c.json(result.error, 400);
    return c.json(result.value);
  });

  app.post("/redo", async (c) => {
    const body = (await c.req.json()) as { workspaceId: string; historyId?: string };
    const result = await bus.redo(body.workspaceId, body.historyId);
    if (!result.ok) return c.json(result.error, 400);
    return c.json(result.value);
  });

  app.get("/workspace/:workspaceId/audit", (c) => {
    const raw = Number(c.req.query("limit") ?? "100");
    return c.json(
      queries.listAuditEvents(c.req.param("workspaceId"), {
        limit: Number.isFinite(raw) ? raw : 100,
      }),
    );
  });

  app.get("/workspace/:workspaceId/history-state", (c) => {
    return c.json(queries.getHistoryState(c.req.param("workspaceId")));
  });

  app.get("/workspace/:workspaceId/history", (c) => {
    const raw = Number(c.req.query("limit") ?? "50");
    return c.json(
      queries.getHistory(c.req.param("workspaceId"), {
        limit: Number.isFinite(raw) ? raw : 50,
      }),
    );
  });

  app.get("/workspace/:workspaceId/export", (c) => {
    return c.json(queries.exportWorkspace(c.req.param("workspaceId")));
  });

  app.post("/workspace/import", async (c) => {
    const envelope = await c.req.json();
    if (envelope.schemaVersion !== 1 && envelope.schemaVersion !== 2 && envelope.schemaVersion !== 3) {
      return c.json({ code: "VALIDATION_FAILED", message: "bad schemaVersion" }, 400);
    }
    const data = envelope.data;
    const boot = await runTransaction(async () => {
      sqliteReplaceAll(db, data);
      return ensureDefaultWorkspace(db);
    });
    return c.json(boot);
  });

  return app;
}

function sqliteReplaceAll(db: AppDb, data: Record<string, unknown[]>) {
  db.delete(tables.agentSessionOperations).run();
  db.delete(tables.agentToolInvocations).run();
  db.delete(tables.agentRuns).run();
  db.delete(tables.answerAuditJobs).run();
  db.delete(tables.contextResolutions).run();
  db.delete(tables.history).run();
  db.delete(tables.auditEvents).run();
  db.delete(tables.entityChanges).run();
  db.delete(tables.proposals).run();
  db.delete(tables.discussionOutcomes).run();
  db.delete(tables.decisionAnalysisRuns).run();
  db.delete(tables.decisions).run();
  db.delete(tables.messages).run();
  db.delete(tables.discussions).run();
  db.delete(tables.boardViewStates).run();
  db.delete(tables.sections).run();
  db.delete(tables.placements).run();
  db.delete(tables.relations).run();
  db.delete(tables.objects).run();
  db.delete(tables.boards).run();
  db.delete(tables.workspaces).run();

  for (const ws of data.workspaces ?? []) {
    const r = ws as { id: string; updatedAt: number };
    db.insert(tables.workspaces)
      .values({ id: r.id, updatedAt: r.updatedAt, payload: JSON.stringify(ws) })
      .run();
  }
  for (const board of data.boards ?? []) {
    const r = board as { id: string; workspaceId: string; updatedAt: number };
    db.insert(tables.boards)
      .values({
        id: r.id,
        workspaceId: r.workspaceId,
        updatedAt: r.updatedAt,
        payload: JSON.stringify(board),
      })
      .run();
  }
  for (const object of data.objects ?? []) {
    const r = object as {
      id: string;
      workspaceId: string;
      type: string;
      updatedAt: number;
    };
    db.insert(tables.objects)
      .values({
        id: r.id,
        workspaceId: r.workspaceId,
        type: r.type,
        updatedAt: r.updatedAt,
        payload: JSON.stringify(object),
      })
      .run();
  }
  for (const relation of data.relations ?? []) {
    const r = relation as {
      id: string;
      workspaceId: string;
      sourceObjectId: string;
      targetObjectId: string;
      type: string;
    };
    db.insert(tables.relations)
      .values({
        id: r.id,
        workspaceId: r.workspaceId,
        sourceObjectId: r.sourceObjectId,
        targetObjectId: r.targetObjectId,
        type: r.type,
        payload: JSON.stringify(relation),
      })
      .run();
  }
  for (const placement of data.placements ?? []) {
    const r = placement as {
      id: string;
      workspaceId: string;
      boardId: string;
      objectId: string;
      sectionId: string | null;
      updatedAt: number;
    };
    db.insert(tables.placements)
      .values({
        id: r.id,
        workspaceId: r.workspaceId,
        boardId: r.boardId,
        objectId: r.objectId,
        sectionId: r.sectionId,
        updatedAt: r.updatedAt,
        payload: JSON.stringify(placement),
      })
      .run();
  }
  for (const section of data.sections ?? []) {
    const r = section as {
      id: string;
      workspaceId: string;
      boardId: string;
      updatedAt: number;
    };
    db.insert(tables.sections)
      .values({
        id: r.id,
        workspaceId: r.workspaceId,
        boardId: r.boardId,
        updatedAt: r.updatedAt,
        payload: JSON.stringify(section),
      })
      .run();
  }
  for (const view of data.boardViewStates ?? []) {
    const r = view as { boardId: string; updatedAt: number };
    db.insert(tables.boardViewStates)
      .values({
        boardId: r.boardId,
        updatedAt: r.updatedAt,
        payload: JSON.stringify(view),
      })
      .run();
  }
  for (const discussion of data.discussions ?? []) {
    const r = discussion as {
      id: string;
      workspaceId: string;
      boardId: string;
      updatedAt: number;
    };
    db.insert(tables.discussions)
      .values({
        id: r.id,
        workspaceId: r.workspaceId,
        boardId: r.boardId,
        updatedAt: r.updatedAt,
        payload: JSON.stringify(discussion),
      })
      .run();
  }
  for (const message of data.messages ?? []) {
    const r = message as {
      id: string;
      workspaceId: string;
      discussionId: string;
      createdAt: number;
      role: string;
      requestId?: string;
    };
    db.insert(tables.messages)
      .values({
        id: r.id,
        workspaceId: r.workspaceId,
        discussionId: r.discussionId,
        requestId: r.role === "assistant" ? r.requestId ?? null : null,
        createdAt: r.createdAt,
        payload: JSON.stringify(message),
      })
      .run();
  }
  for (const outcome of data.discussionOutcomes ?? []) {
    const r = outcome as {
      id: string;
      workspaceId: string;
      discussionId: string;
      captureKey: string;
      kind: string;
      status: string;
      createdAt: number;
      updatedAt: number;
    };
    db.insert(tables.discussionOutcomes)
      .values({
        id: r.id,
        workspaceId: r.workspaceId,
        discussionId: r.discussionId,
        captureKey: r.captureKey,
        kind: r.kind,
        status: r.status,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
        payload: JSON.stringify(outcome),
      })
      .run();
  }
  for (const decision of data.decisions ?? []) {
    const raw = decision as Record<string, unknown> & {
      id: string;
      workspaceId: string;
      boardId: string;
      primaryDiscussionId: string;
      updatedAt: number;
    };
    const runs = Array.isArray(raw.analysisRuns)
      ? (raw.analysisRuns as Array<Record<string, unknown>>)
      : [];
    const { analysisRuns: _analysisRuns, ...decisionPayload } = raw;
    db.insert(tables.decisions)
      .values({
        id: raw.id,
        workspaceId: raw.workspaceId,
        boardId: raw.boardId,
        primaryDiscussionId: raw.primaryDiscussionId,
        updatedAt: raw.updatedAt,
        payload: JSON.stringify(decisionPayload),
      })
      .run();
    for (const run of runs) {
      if (!run || typeof run.id !== "string") continue;
      db.insert(tables.decisionAnalysisRuns)
        .values({
          id: run.id,
          decisionId:
            typeof run.decisionId === "string" ? run.decisionId : raw.id,
          createdAt:
            typeof run.createdAt === "number" ? run.createdAt : Date.now(),
          payload: JSON.stringify(run),
        })
        .run();
    }
  }
  for (const proposal of data.proposals ?? []) {
    const r = proposal as {
      id: string;
      workspaceId: string;
      boardId: string;
      discussionId: string;
      status: string;
      createdAt: number;
    };
    db.insert(tables.proposals)
      .values({
        id: r.id,
        workspaceId: r.workspaceId,
        boardId: r.boardId,
        discussionId: r.discussionId,
        status: r.status,
        createdAt: r.createdAt,
        payload: JSON.stringify(proposal),
      })
      .run();
  }
  for (const event of data.auditEvents ?? []) {
    const r = event as {
      id: string;
      workspaceId: string;
      boardId: string | null;
      kind: string;
      commandType: string;
      createdAt: number;
    };
    db.insert(tables.auditEvents)
      .values({
        id: r.id,
        workspaceId: r.workspaceId,
        boardId: r.boardId ?? null,
        kind: r.kind,
        commandType: r.commandType,
        createdAt: r.createdAt,
        payload: JSON.stringify(event),
      })
      .run();
  }
  for (const change of data.entityChanges ?? []) {
    const r = change as {
      id: string;
      workspaceId: string;
      boardId: string | null;
      entityTable: string;
      entityId: string;
      commandId: string;
      commandType: string;
      createdAt: number;
    };
    db.insert(tables.entityChanges)
      .values({
        id: r.id,
        workspaceId: r.workspaceId,
        boardId: r.boardId ?? null,
        entityTable: r.entityTable,
        entityId: r.entityId,
        commandId: r.commandId,
        commandType: r.commandType,
        createdAt: r.createdAt,
        payload: JSON.stringify(change),
      })
      .run();
  }
  for (const run of data.agentRuns ?? []) {
    const r = run as {
      id: string;
      taskManifest: {
        initialScope: { workspaceId: string; boardId: string };
      };
      status: string;
      createdAt: number;
      updatedAt: number;
    };
    const importedRun = redactAgentRunForExport(
      run as AgentRunRecord,
    );
    db.insert(tables.agentRuns)
      .values({
        id: r.id,
        workspaceId: r.taskManifest.initialScope.workspaceId,
        boardId: r.taskManifest.initialScope.boardId,
        status: r.status,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
        payload: JSON.stringify(importedRun),
      })
      .run();
  }
  for (const invocation of data.agentToolInvocations ?? []) {
    const r = invocation as {
      id: string;
      runId: string;
      workspaceId: string;
      boardId: string;
      toolId: string;
      status: string;
      startedAt: number;
      finishedAt?: number;
    };
    db.insert(tables.agentToolInvocations)
      .values({
        id: r.id,
        runId: r.runId,
        workspaceId: r.workspaceId,
        boardId: r.boardId,
        toolId: r.toolId,
        status: r.status,
        startedAt: r.startedAt,
        finishedAt: r.finishedAt ?? null,
        payload: JSON.stringify(invocation),
      })
      .run();
  }
  for (const operation of data.agentSessionOperations ?? []) {
    const r = operation as {
      id: string;
      sessionRef: string;
      operation: string;
      status: string;
      createdAt: number;
    };
    db.insert(tables.agentSessionOperations)
      .values({
        id: r.id,
        sessionRef: r.sessionRef,
        operation: r.operation,
        status: r.status,
        createdAt: r.createdAt,
        payload: JSON.stringify(operation),
      })
      .run();
  }
}
