import { describe, expect, it } from "vitest";
import { createCommandBus } from "./bus.js";
import { allCommandHandlers } from "./handlers/index.js";
import type {
  DatabaseRecord,
  TableName,
  TransactionContext,
  TransactionRunner,
} from "../ports/transaction.js";
import {
  activeObjectAnnotations,
  computeDecisionAnalysisInputHash,
  resolveObjectAnnotations,
  type AIProposalDraft,
  type AIProposalRecord,
  type AssistantMessage,
  type Board,
  type BoardPlacement,
  type Discussion,
  type Decision,
  type DecisionAnalysis,
  type DiscussionOutcome,
  type HistoryEntry,
  type KnowledgeObject,
  type KnowledgeObjectDetails,
  type KnowledgeObjectType,
  type Relation,
} from "../../index.js";

function createMemoryRunner(): TransactionRunner {
  const store = new Map<TableName, Map<string, unknown>>();
  let clock = Date.now();
  const ensure = (table: TableName) => {
    if (!store.has(table)) store.set(table, new Map());
    return store.get(table)!;
  };

  const makeTx = (): TransactionContext => ({
    now: () => {
      clock += 1;
      return clock;
    },
    newId: () => crypto.randomUUID(),
    newRevision: () => crypto.randomUUID(),
    async get(table, id) {
      return ensure(table).get(id) as never;
    },
    async add(table, record) {
      const id =
        "id" in (record as object)
          ? String((record as { id: string }).id)
          : String((record as { boardId: string }).boardId);
      ensure(table).set(id, structuredClone(record));
    },
    async put(table, record) {
      const id =
        "id" in (record as object)
          ? String((record as { id: string }).id)
          : String((record as { boardId: string }).boardId);
      ensure(table).set(id, structuredClone(record));
    },
    async delete(table, id) {
      ensure(table).delete(id);
    },
    async listPlacementsByBoard(boardId) {
      return [...ensure("placements").values()].filter(
        (p) => (p as BoardPlacement).boardId === boardId,
      ) as BoardPlacement[];
    },
    async listPlacementsByObject(objectId) {
      return [...ensure("placements").values()].filter(
        (p) => (p as BoardPlacement).objectId === objectId,
      ) as BoardPlacement[];
    },
    async listPlacementsBySection(sectionId) {
      return [...ensure("placements").values()].filter(
        (p) => (p as BoardPlacement).sectionId === sectionId,
      ) as BoardPlacement[];
    },
    async listRelationsByObject(objectId) {
      return [...ensure("relations").values()].filter((r) => {
        const rel = r as Relation;
        return (
          rel.sourceObjectId === objectId || rel.targetObjectId === objectId
        );
      }) as Relation[];
    },
    async listRelationsByWorkspace(workspaceId) {
      return [...ensure("relations").values()].filter(
        (r) => (r as Relation).workspaceId === workspaceId,
      ) as Relation[];
    },
    async findRelation(workspaceId, source, target, type) {
      return [...ensure("relations").values()].find((r) => {
        const rel = r as Relation;
        return (
          rel.workspaceId === workspaceId &&
          rel.sourceObjectId === source &&
          rel.targetObjectId === target &&
          rel.type === type
        );
      }) as Relation | undefined;
    },
    async findMessageByRequestId(discussionId, requestId) {
      return [...ensure("messages").values()].find((message) => {
        const item = message as AssistantMessage;
        return (
          item.discussionId === discussionId &&
          item.role === "assistant" &&
          item.requestId === requestId
        );
      }) as AssistantMessage | undefined;
    },
    async listOutcomesByDiscussion(discussionId) {
      return [...ensure("discussionOutcomes").values()].filter(
        (outcome) =>
          (outcome as DiscussionOutcome).discussionId === discussionId,
      ) as DiscussionOutcome[];
    },
    async findOutcomeByCaptureKey(discussionId, captureKey) {
      return [...ensure("discussionOutcomes").values()].find((outcome) => {
        const item = outcome as DiscussionOutcome;
        return (
          item.discussionId === discussionId &&
          item.captureKey === captureKey
        );
      }) as DiscussionOutcome | undefined;
    },
    async listHistory(workspaceId) {
      return [...ensure("history").values()].filter(
        (h) => (h as { workspaceId: string }).workspaceId === workspaceId,
      ) as never[];
    },
    async listHistoryMeta(workspaceId) {
      return [...ensure("history").values()]
        .filter(
          (h) => (h as { workspaceId: string }).workspaceId === workspaceId,
        )
        .map((h) => {
          const entry = h as {
            id: string;
            sequence: number;
            status: "applied" | "undone";
            createdAt: number;
          };
          return {
            id: entry.id,
            sequence: entry.sequence,
            status: entry.status,
            createdAt: entry.createdAt,
          };
        });
    },
    async listDecisionAnalysisRuns(decisionId) {
      return [...ensure("decisionAnalysisRuns").values()].filter(
        (run) => (run as { decisionId: string }).decisionId === decisionId,
      ) as never[];
    },
    async listObjectsByIds(ids) {
      return ids
        .map((id) => ensure("objects").get(id))
        .filter(Boolean) as KnowledgeObject[];
    },
  });

  let tail: Promise<void> = Promise.resolve();
  const cloneStore = () => {
    const copy = new Map<TableName, Map<string, unknown>>();
    for (const [table, rows] of store) {
      copy.set(
        table,
        new Map(
          [...rows.entries()].map(([id, record]) => [
            id,
            structuredClone(record),
          ]),
        ),
      );
    }
    return copy;
  };

  return {
    async run(_tables, fn) {
      const run = tail.then(async () => {
        const snapshot = cloneStore();
        try {
          return await fn(makeTx());
        } catch (error) {
          store.clear();
          for (const [table, rows] of snapshot) {
            store.set(table, new Map(rows));
          }
          throw error;
        }
      });
      tail = run.then(
        () => undefined,
        () => undefined,
      );
      return run;
    },
  };
}

async function seedWorkspaceAndBoard(
  runner: TransactionRunner,
): Promise<{ workspaceId: string; boardId: string }> {
  const workspaceId = crypto.randomUUID();
  const boardId = crypto.randomUUID();
  const now = Date.now();
  await runner.run(["workspaces", "boards"], async (tx) => {
    await tx.add("workspaces", {
      id: workspaceId,
      workspaceId,
      name: "W",
      createdAt: now,
      updatedAt: now,
      revision: crypto.randomUUID(),
    });
    await tx.add("boards", {
      id: boardId,
      workspaceId,
      title: "B",
      createdAt: now,
      updatedAt: now,
      revision: crypto.randomUUID(),
    });
  });
  return { workspaceId, boardId };
}

async function seedKeptOutcome(
  runner: TransactionRunner,
  bus: ReturnType<typeof createCommandBus>,
  boardId: string,
): Promise<{
  discussionId: string;
  outcomeId: string;
  outcomeRevision: string;
}> {
  const meta = () => ({
    commandId: crypto.randomUUID(),
    actor: { type: "user" as const },
    issuedAt: Date.now(),
  });
  const discussion = await bus.execute({
    meta: meta(),
    command: {
      type: "create_discussion",
      boardId,
      title: "Promotion discussion",
    },
  });
  expect(discussion.ok).toBe(true);
  if (!discussion.ok) throw new Error("create discussion failed");
  const discussionId = String(
    (discussion.value.result as { discussionId: string }).discussionId,
  );
  const appended = await bus.execute({
    meta: meta(),
    command: {
      type: "append_user_message",
      discussionId,
      content: "A source message",
      contextSnapshot: {
        boardId,
        selectedObjectIds: [],
        objects: [],
        relations: [],
        recentMessages: [],
        boardRevision: 0,
        createdAt: Date.now(),
      },
    },
  });
  expect(appended.ok).toBe(true);
  if (!appended.ok) throw new Error("append message failed");
  const messageId = String(
    (appended.value.result as { messageId: string }).messageId,
  );
  const kept = await bus.execute({
    meta: meta(),
    command: {
      type: "keep_discussion_outcome",
      discussionId,
      text: "A kept outcome ready to promote.",
      sourceMessageIds: [messageId],
      capturedFrom: {
        kind: "summary_claim",
        summaryUpdatedAt: Date.now(),
        coveredThroughMessageId: messageId,
        category: "userAsserted",
      },
    },
  });
  expect(kept.ok).toBe(true);
  if (!kept.ok) throw new Error("keep outcome failed");
  return {
    discussionId,
    outcomeId: String(
      (kept.value.result as { outcomeId: string }).outcomeId,
    ),
    outcomeRevision: String(
      (kept.value.result as { revision: string }).revision,
    ),
  };
}

const TYPED_DETAIL_CASES: Array<{
  type: KnowledgeObjectType;
  details: KnowledgeObjectDetails;
}> = [
  { type: "note", details: { kind: "none" } },
  { type: "claim", details: { kind: "none" } },
  { type: "fact", details: { kind: "none" } },
  {
    type: "question",
    details: { kind: "question", status: "open" },
  },
  {
    type: "hypothesis",
    details: { kind: "hypothesis", status: "untested" },
  },
  {
    type: "conclusion",
    details: { kind: "conclusion", status: "draft" },
  },
  {
    type: "counterargument",
    details: { kind: "counterargument" },
  },
  {
    type: "evidence",
    details: { kind: "evidence", evidence: { sourceKind: "other" } },
  },
];

describe("CommandBus memory", () => {
  it("creates object and placement then undoes", async () => {
    const runner = createMemoryRunner();
    const bus = createCommandBus(runner, allCommandHandlers);
    const workspaceId = crypto.randomUUID();
    const boardId = crypto.randomUUID();
    const now = Date.now();

    await runner.run(["workspaces", "boards"], async (tx) => {
      await tx.add("workspaces", {
        id: workspaceId,
        workspaceId,
        name: "W",
        createdAt: now,
        updatedAt: now,
        revision: crypto.randomUUID(),
      });
      await tx.add("boards", {
        id: boardId,
        workspaceId,
        title: "B",
        createdAt: now,
        updatedAt: now,
        revision: crypto.randomUUID(),
      });
    });

    const created = await bus.execute({
      meta: {
        commandId: crypto.randomUUID(),
        actor: { type: "user" },
        issuedAt: Date.now(),
      },
      command: {
        type: "create_object_and_place",
        workspaceId,
        boardId,
        input: { type: "note", title: "Hello", body: "world" },
        rect: { x: 10, y: 20, width: 260, height: 160 },
      },
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const placements = await runner.run(["placements"], (tx) =>
      tx.listPlacementsByBoard(boardId),
    );
    expect(placements).toHaveLength(1);

    const undone = await bus.undo(workspaceId);
    expect(undone.ok).toBe(true);
    const afterUndo = await runner.run(["placements", "objects"], async (tx) => ({
      placements: await tx.listPlacementsByBoard(boardId),
      objects: await tx.listObjectsByIds(
        placements.map((p) => p.objectId),
      ),
    }));
    expect(afterUndo.placements).toHaveLength(0);
  });

  it("writes validated discussion sources when creating an object", async () => {
    const runner = createMemoryRunner();
    const bus = createCommandBus(runner, allCommandHandlers);
    const { workspaceId, boardId } = await seedWorkspaceAndBoard(runner);
    const meta = () => ({
      commandId: crypto.randomUUID(),
      actor: { type: "user" as const },
      issuedAt: Date.now(),
    });

    const discussion = await bus.execute({
      meta: meta(),
      command: {
        type: "create_discussion",
        boardId,
        title: "Source discussion",
      },
    });
    expect(discussion.ok).toBe(true);
    if (!discussion.ok) return;
    const discussionId = String(
      (discussion.value.result as { discussionId: string }).discussionId,
    );

    const appended = await bus.execute({
      meta: meta(),
      command: {
        type: "append_user_message",
        discussionId,
        content: "This claim comes from the discussion.",
        contextSnapshot: {
          boardId,
          selectedObjectIds: [],
          objects: [],
          relations: [],
          recentMessages: [],
          boardRevision: 0,
          createdAt: Date.now(),
        },
      },
    });
    expect(appended.ok).toBe(true);
    if (!appended.ok) return;
    const messageId = String(
      (appended.value.result as { messageId: string }).messageId,
    );

    const source = {
      kind: "discussion_message" as const,
      discussionId,
      messageId,
    };
    const created = await bus.execute({
      meta: meta(),
      command: {
        type: "create_object_and_place",
        workspaceId,
        boardId,
        input: {
          type: "claim",
          title: "Sourced claim",
          body: "Body",
          sources: [source, source],
        },
        rect: { x: 10, y: 20, width: 260, height: 160 },
      },
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const objectId = String(
      (created.value.result as { objectId: string }).objectId,
    );
    const object = (await runner.run(["objects"], (tx) =>
      tx.get("objects", objectId),
    )) as KnowledgeObject;
    expect(object.sources).toEqual([source]);

    const invalid = await bus.execute({
      meta: meta(),
      command: {
        type: "create_object_and_place",
        workspaceId,
        boardId,
        input: {
          type: "claim",
          title: "Invalid source",
          body: "Body",
          sources: [
            {
              kind: "discussion_message",
              discussionId,
              messageId: crypto.randomUUID(),
            },
          ],
        },
        rect: { x: 300, y: 20, width: 260, height: 160 },
      },
    });
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) {
      expect(invalid.error.code).toBe("NOT_FOUND");
    }
  });

  it("resizes placement rect and heightMode, then undoes", async () => {
    const runner = createMemoryRunner();
    const bus = createCommandBus(runner, allCommandHandlers);
    const workspaceId = crypto.randomUUID();
    const boardId = crypto.randomUUID();
    const now = Date.now();

    await runner.run(["workspaces", "boards"], async (tx) => {
      await tx.add("workspaces", {
        id: workspaceId,
        workspaceId,
        name: "W",
        createdAt: now,
        updatedAt: now,
        revision: crypto.randomUUID(),
      });
      await tx.add("boards", {
        id: boardId,
        workspaceId,
        title: "B",
        createdAt: now,
        updatedAt: now,
        revision: crypto.randomUUID(),
      });
    });

    const created = await bus.execute({
      meta: {
        commandId: crypto.randomUUID(),
        actor: { type: "user" },
        issuedAt: Date.now(),
      },
      command: {
        type: "create_object_and_place",
        workspaceId,
        boardId,
        input: { type: "note", title: "Resize me", body: "body" },
        rect: { x: 10, y: 20, width: 260, height: 160 },
      },
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const before = await runner.run(["placements"], (tx) =>
      tx.listPlacementsByBoard(boardId),
    );
    expect(before).toHaveLength(1);
    expect(before[0]?.heightMode).toBe("auto");

    const resized = await bus.execute({
      meta: {
        commandId: crypto.randomUUID(),
        actor: { type: "user" },
        issuedAt: Date.now(),
      },
      command: {
        type: "resize_placement",
        placementId: before[0]!.id,
        expectedRevision: before[0]!.revision,
        rect: { x: 5, y: 8, width: 400, height: 300 },
        heightMode: "fixed",
      },
    });
    expect(resized.ok).toBe(true);

    const afterResize = await runner.run(["placements"], (tx) =>
      tx.listPlacementsByBoard(boardId),
    );
    expect(afterResize[0]).toMatchObject({
      x: 5,
      y: 8,
      width: 400,
      height: 300,
      heightMode: "fixed",
    });

    const undone = await bus.undo(workspaceId);
    expect(undone.ok).toBe(true);
    const afterUndo = await runner.run(["placements"], (tx) =>
      tx.listPlacementsByBoard(boardId),
    );
    expect(afterUndo[0]).toMatchObject({
      x: 10,
      y: 20,
      width: 260,
      height: 160,
      heightMode: "auto",
    });
  });

  it("rejects resize_placement below minimum size", async () => {
    const runner = createMemoryRunner();
    const bus = createCommandBus(runner, allCommandHandlers);
    const workspaceId = crypto.randomUUID();
    const boardId = crypto.randomUUID();
    const now = Date.now();

    await runner.run(["workspaces", "boards"], async (tx) => {
      await tx.add("workspaces", {
        id: workspaceId,
        workspaceId,
        name: "W",
        createdAt: now,
        updatedAt: now,
        revision: crypto.randomUUID(),
      });
      await tx.add("boards", {
        id: boardId,
        workspaceId,
        title: "B",
        createdAt: now,
        updatedAt: now,
        revision: crypto.randomUUID(),
      });
    });

    const created = await bus.execute({
      meta: {
        commandId: crypto.randomUUID(),
        actor: { type: "user" },
        issuedAt: Date.now(),
      },
      command: {
        type: "create_object_and_place",
        workspaceId,
        boardId,
        input: { type: "note", title: "Tiny", body: "x" },
        rect: { x: 0, y: 0, width: 260, height: 160 },
      },
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const [placement] = await runner.run(["placements"], (tx) =>
      tx.listPlacementsByBoard(boardId),
    );

    const failed = await bus.execute({
      meta: {
        commandId: crypto.randomUUID(),
        actor: { type: "user" },
        issuedAt: Date.now(),
      },
      command: {
        type: "resize_placement",
        placementId: placement!.id,
        expectedRevision: placement!.revision,
        rect: { x: 0, y: 0, width: 80, height: 40 },
        heightMode: "fixed",
      },
    });
    expect(failed.ok).toBe(false);
  });

  it("keeps normalized details on create_object for every type", async () => {
    const runner = createMemoryRunner();
    const bus = createCommandBus(runner, allCommandHandlers);
    const { workspaceId } = await seedWorkspaceAndBoard(runner);

    for (const spec of TYPED_DETAIL_CASES) {
      const result = await bus.execute({
        meta: {
          commandId: crypto.randomUUID(),
          actor: { type: "user" },
          issuedAt: Date.now(),
        },
        command: {
          type: "create_object",
          workspaceId,
          input: { type: spec.type, title: `Direct ${spec.type}`, body: "" },
        },
      });
      expect(result.ok).toBe(true);
      if (!result.ok) continue;
      const objectId = String(
        (result.value.result as { objectId: string }).objectId,
      );
      const object = (await runner.run(["objects"], (tx) =>
        tx.get("objects", objectId),
      )) as KnowledgeObject;
      expect(object.type).toBe(spec.type);
      expect(object.details).toEqual(spec.details);
    }
  });

  it("keeps normalized details on create_object_and_place for every type", async () => {
    const runner = createMemoryRunner();
    const bus = createCommandBus(runner, allCommandHandlers);
    const { workspaceId, boardId } = await seedWorkspaceAndBoard(runner);

    for (const [index, spec] of TYPED_DETAIL_CASES.entries()) {
      const result = await bus.execute({
        meta: {
          commandId: crypto.randomUUID(),
          actor: { type: "user" },
          issuedAt: Date.now(),
        },
        command: {
          type: "create_object_and_place",
          workspaceId,
          boardId,
          input: { type: spec.type, title: `Placed ${spec.type}`, body: "" },
          rect: { x: index * 20, y: index * 20, width: 260, height: 160 },
        },
      });
      expect(result.ok).toBe(true);
      if (!result.ok) continue;
      const objectId = String(
        (result.value.result as { objectId: string }).objectId,
      );
      const object = (await runner.run(["objects"], (tx) =>
        tx.get("objects", objectId),
      )) as KnowledgeObject;
      expect(object.type).toBe(spec.type);
      expect(object.details).toEqual(spec.details);
    }
  });

  it("reclassifies an object with default details and undoes it", async () => {
    const runner = createMemoryRunner();
    const bus = createCommandBus(runner, allCommandHandlers);
    const { workspaceId } = await seedWorkspaceAndBoard(runner);

    const created = await bus.execute({
      meta: {
        commandId: crypto.randomUUID(),
        actor: { type: "user" },
        issuedAt: Date.now(),
      },
      command: {
        type: "create_object",
        workspaceId,
        input: { type: "note", title: "Might be a hypothesis", body: "body" },
      },
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const objectId = String(
      (created.value.result as { objectId: string }).objectId,
    );
    const before = (await runner.run(["objects"], (tx) =>
      tx.get("objects", objectId),
    )) as KnowledgeObject;

    const reclassified = await bus.execute({
      meta: {
        commandId: crypto.randomUUID(),
        actor: { type: "user" },
        issuedAt: Date.now(),
      },
      command: {
        type: "reclassify_object",
        objectId,
        expectedRevision: before.revision,
        targetType: "hypothesis",
      },
    });
    expect(reclassified.ok).toBe(true);

    const after = (await runner.run(["objects"], (tx) =>
      tx.get("objects", objectId),
    )) as KnowledgeObject;
    expect(after.type).toBe("hypothesis");
    expect(after.details).toEqual({
      kind: "hypothesis",
      status: "untested",
    });
    expect(after.title).toBe("Might be a hypothesis");
    expect(after.body.text).toBe("body");

    const undone = await bus.undo(workspaceId);
    expect(undone.ok).toBe(true);
    const restored = (await runner.run(["objects"], (tx) =>
      tx.get("objects", objectId),
    )) as KnowledgeObject;
    expect(restored.type).toBe("note");
    expect(restored.details).toEqual({ kind: "none" });
  });

  it("rejects reclassifying to the current type", async () => {
    const runner = createMemoryRunner();
    const bus = createCommandBus(runner, allCommandHandlers);
    const { workspaceId } = await seedWorkspaceAndBoard(runner);
    const created = await bus.execute({
      meta: {
        commandId: crypto.randomUUID(),
        actor: { type: "user" },
        issuedAt: Date.now(),
      },
      command: {
        type: "create_object",
        workspaceId,
        input: { type: "claim", title: "Already a claim", body: "" },
      },
    });
    if (!created.ok) throw new Error("create failed");
    const objectId = String(
      (created.value.result as { objectId: string }).objectId,
    );
    const object = (await runner.run(["objects"], (tx) =>
      tx.get("objects", objectId),
    )) as KnowledgeObject;
    const result = await bus.execute({
      meta: {
        commandId: crypto.randomUUID(),
        actor: { type: "user" },
        issuedAt: Date.now(),
      },
      command: {
        type: "reclassify_object",
        objectId,
        expectedRevision: object.revision,
        targetType: "claim",
      },
    });
    expect(result.ok).toBe(false);
  });

  it("applies a proposal reclassification and enforces context membership", async () => {
    const runner = createMemoryRunner();
    const bus = createCommandBus(runner, allCommandHandlers);
    const { workspaceId, boardId } = await seedWorkspaceAndBoard(runner);
    const created = await bus.execute({
      meta: {
        commandId: crypto.randomUUID(),
        actor: { type: "user" },
        issuedAt: Date.now(),
      },
      command: {
        type: "create_object",
        workspaceId,
        input: { type: "note", title: "Actually a claim", body: "body" },
      },
    });
    if (!created.ok) throw new Error("create failed");
    const objectId = String(
      (created.value.result as { objectId: string }).objectId,
    );
    const object = (await runner.run(["objects"], (tx) =>
      tx.get("objects", objectId),
    )) as KnowledgeObject;

    async function insertProposal(
      baseObjectRevisions: AIProposalRecord["baseObjectRevisions"],
    ): Promise<string> {
      const proposalId = crypto.randomUUID();
      const now = Date.now();
      const proposal: AIProposalRecord = {
        id: proposalId,
        workspaceId,
        boardId,
        discussionId: crypto.randomUUID(),
        assistantMessageId: crypto.randomUUID(),
        draft: {
          schemaVersion: 1,
          summary: "Reclassify",
          response: "",
          operations: [
            {
              opId: "op1",
              type: "reclassify_object",
              target: { kind: "existing", objectId },
              targetType: "claim",
            },
          ],
        },
        status: "pending",
        operationStates: [{ opId: "op1", status: "pending" }],
        observedBoardRevision: crypto.randomUUID(),
        baseObjectRevisions,
        createdAt: now,
        updatedAt: now,
        revision: crypto.randomUUID(),
      };
      await runner.run(["proposals"], async (tx) => {
        await tx.add("proposals", proposal);
      });
      return proposalId;
    }

    const proposalId = await insertProposal([
      { objectId, revision: object.revision },
    ]);
    const applied = await bus.execute({
      meta: {
        commandId: crypto.randomUUID(),
        actor: { type: "user" },
        issuedAt: Date.now(),
      },
      command: { type: "apply_proposal", proposalId, operationIds: ["op1"] },
    });
    expect(applied.ok).toBe(true);
    const after = (await runner.run(["objects"], (tx) =>
      tx.get("objects", objectId),
    )) as KnowledgeObject;
    expect(after.type).toBe("claim");
    expect(after.details).toEqual({ kind: "none" });

    const outsideContext = await insertProposal([]);
    const rejected = await bus.execute({
      meta: {
        commandId: crypto.randomUUID(),
        actor: { type: "user" },
        issuedAt: Date.now(),
      },
      command: {
        type: "apply_proposal",
        proposalId: outsideContext,
        operationIds: ["op1"],
      },
    });
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) {
      expect(rejected.error.code).toBe("INVALID_REFERENCE");
    }
  });

  it("applies update_relation and rejects a stale relation base", async () => {
    const runner = createMemoryRunner();
    const bus = createCommandBus(runner, allCommandHandlers);
    const { workspaceId, boardId } = await seedWorkspaceAndBoard(runner);

    async function createObject(title: string): Promise<string> {
      const result = await bus.execute({
        meta: {
          commandId: crypto.randomUUID(),
          actor: { type: "user" },
          issuedAt: Date.now(),
        },
        command: {
          type: "create_object",
          workspaceId,
          input: { type: "claim", title, body: "" },
        },
      });
      expect(result.ok).toBe(true);
      if (!result.ok) throw new Error("create object failed");
      return String((result.value.result as { objectId: string }).objectId);
    }

    const sourceObjectId = await createObject("Source");
    const targetObjectId = await createObject("Target");
    const createdRelation = await bus.execute({
      meta: {
        commandId: crypto.randomUUID(),
        actor: { type: "user" },
        issuedAt: Date.now(),
      },
      command: {
        type: "create_relation",
        workspaceId,
        sourceObjectId,
        targetObjectId,
        relationType: "supports",
      },
    });
    expect(createdRelation.ok).toBe(true);
    if (!createdRelation.ok) throw new Error("create relation failed");
    const relationId = String(
      (createdRelation.value.result as { relationId: string }).relationId,
    );
    const relationBefore = (
      await runner.run(["relations"], (tx) =>
        tx.listRelationsByWorkspace(workspaceId),
      )
    ).find((relation) => relation.id === relationId)!;

    async function insertProposal(baseRevision: string): Promise<string> {
      const proposalId = crypto.randomUUID();
      const now = Date.now();
      const proposal: AIProposalRecord = {
        id: proposalId,
        workspaceId,
        boardId,
        discussionId: crypto.randomUUID(),
        assistantMessageId: crypto.randomUUID(),
        draft: {
          schemaVersion: 1,
          summary: "Review relation",
          response: "",
          operations: [
            {
              opId: "op1",
              type: "update_relation",
              target: { relationId },
              patch: { reviewStatus: "challenged" },
            },
          ],
        },
        status: "pending",
        operationStates: [{ opId: "op1", status: "pending" }],
        observedBoardRevision: crypto.randomUUID(),
        baseObjectRevisions: [],
        baseRelationRevisions: [
          { relationId, revision: baseRevision },
        ],
        createdAt: now,
        updatedAt: now,
        revision: crypto.randomUUID(),
      };
      await runner.run(["proposals"], async (tx) => {
        await tx.add("proposals", proposal);
      });
      return proposalId;
    }

    const proposalId = await insertProposal(relationBefore.revision);
    const applied = await bus.execute({
      meta: {
        commandId: crypto.randomUUID(),
        actor: { type: "user" },
        issuedAt: Date.now(),
      },
      command: {
        type: "apply_proposal",
        proposalId,
        operationIds: ["op1"],
      },
    });
    expect(applied.ok).toBe(true);
    const relationAfter = (
      await runner.run(["relations"], (tx) =>
        tx.listRelationsByWorkspace(workspaceId),
      )
    ).find((relation) => relation.id === relationId)!;
    expect(relationAfter.reviewStatus).toBe("challenged");

    const staleProposalId = await insertProposal(relationBefore.revision);
    const touch = await bus.execute({
      meta: {
        commandId: crypto.randomUUID(),
        actor: { type: "user" },
        issuedAt: Date.now(),
      },
      command: {
        type: "update_relation",
        relationId,
        expectedRevision: relationAfter.revision,
        patch: { reviewStatus: "endorsed" },
      },
    });
    expect(touch.ok).toBe(true);
    const stale = await bus.execute({
      meta: {
        commandId: crypto.randomUUID(),
        actor: { type: "user" },
        issuedAt: Date.now(),
      },
      command: {
        type: "apply_proposal",
        proposalId: staleProposalId,
        operationIds: ["op1"],
      },
    });
    expect(stale.ok).toBe(false);
    if (!stale.ok) {
      expect(stale.error.code).toBe("PROPOSAL_STALE");
    }
  });

  it("keeps normalized details on apply_proposal", async () => {
    const runner = createMemoryRunner();
    const bus = createCommandBus(runner, allCommandHandlers);
    const { workspaceId, boardId } = await seedWorkspaceAndBoard(runner);
    const proposalId = crypto.randomUUID();
    const now = Date.now();
    const proposal: AIProposalRecord = {
      id: proposalId,
      workspaceId,
      boardId,
      discussionId: crypto.randomUUID(),
      assistantMessageId: crypto.randomUUID(),
      draft: {
        schemaVersion: 1,
        summary: "Add a question",
        response: "A question",
        operations: [
          {
            opId: "op1",
            type: "create_object",
            ref: "q1",
            object: {
              type: "question",
              title: "AI question",
              body: "",
              details: { kind: "question", status: "answered" },
            },
          },
        ],
      },
      status: "pending",
      operationStates: [{ opId: "op1", status: "pending" }],
      observedBoardRevision: crypto.randomUUID(),
      baseObjectRevisions: [],
      createdAt: now,
      updatedAt: now,
      revision: crypto.randomUUID(),
    };
    await runner.run(["proposals"], async (tx) => {
      await tx.add("proposals", proposal);
    });

    const applied = await bus.execute({
      meta: {
        commandId: crypto.randomUUID(),
        actor: { type: "user" },
        issuedAt: Date.now(),
      },
      command: {
        type: "apply_proposal",
        proposalId,
        operationIds: ["op1"],
      },
    });
    expect(applied.ok).toBe(true);

    const updatedProposal = (await runner.run(["proposals"], (tx) =>
      tx.get("proposals", proposalId),
    )) as AIProposalRecord;
    const objectId = updatedProposal.operationStates[0]?.resolvedEntityId;
    expect(objectId).toBeTruthy();
    const object = (await runner.run(["objects"], (tx) =>
      tx.get("objects", objectId!),
    )) as KnowledgeObject;
    expect(object.details).toEqual({
      kind: "question",
      status: "answered",
    });
    expect(object.origin).toEqual({ type: "ai" });
  });

  it("appends an AI annotation without changing the body, then undoes", async () => {
    const runner = createMemoryRunner();
    const bus = createCommandBus(runner, allCommandHandlers);
    const { workspaceId, boardId } = await seedWorkspaceAndBoard(runner);
    const now = Date.now();
    const objectId = crypto.randomUUID();
    const object = {
      id: objectId,
      workspaceId,
      type: "claim" as const,
      title: "User claim",
      body: { format: "markdown" as const, text: "User-authored body." },
      details: { kind: "none" as const },
      tags: [],
      origin: { type: "user" as const },
      createdAt: now,
      updatedAt: now,
      revision: "object-rev",
    } satisfies KnowledgeObject;
    await runner.run(["objects"], (tx) => tx.add("objects", object));

    const proposalId = crypto.randomUUID();
    const proposal: AIProposalRecord = {
      id: proposalId,
      workspaceId,
      boardId,
      discussionId: crypto.randomUUID(),
      assistantMessageId: crypto.randomUUID(),
      draft: {
        schemaVersion: 1,
        summary: "Add an annotation",
        response: "",
        operations: [
          {
            opId: "op1",
            type: "append_object_annotation",
            target: { kind: "existing", objectId },
            text: "AI addition kept separate from the body.",
          },
        ],
      },
      status: "pending",
      operationStates: [{ opId: "op1", status: "pending" }],
      observedBoardRevision: crypto.randomUUID(),
      baseObjectRevisions: [{ objectId, revision: object.revision }],
      createdAt: now,
      updatedAt: now,
      revision: crypto.randomUUID(),
    };
    await runner.run(["proposals"], (tx) => tx.add("proposals", proposal));

    const applied = await bus.execute({
      meta: {
        commandId: crypto.randomUUID(),
        actor: { type: "user" },
        issuedAt: Date.now(),
      },
      command: {
        type: "apply_proposal",
        proposalId,
        operationIds: ["op1"],
      },
    });
    expect(applied.ok).toBe(true);

    const updated = (await runner.run(["objects"], (tx) =>
      tx.get("objects", objectId),
    )) as KnowledgeObject;
    expect(updated.body.text).toBe("User-authored body.");
    expect(updated.annotations).toHaveLength(1);
    expect(updated.annotations?.[0]).toMatchObject({
      text: "AI addition kept separate from the body.",
      origin: { type: "ai" },
      proposalId,
      generatedBy: {
        kind: "proposal_operation",
        proposalId,
        operationId: "op1",
        discussionId: proposal.discussionId,
        assistantMessageId: proposal.assistantMessageId,
      },
    });
    expect(updated.revision).not.toBe(object.revision);

    const undone = await bus.undo(workspaceId);
    expect(undone.ok).toBe(true);
    const restored = (await runner.run(["objects"], (tx) =>
      tx.get("objects", objectId),
    )) as KnowledgeObject;
    expect(restored.body.text).toBe("User-authored body.");
    expect(resolveObjectAnnotations(restored)).toEqual([]);
  });

  it("does not append the same annotation from repeated proposals", async () => {
    const runner = createMemoryRunner();
    const bus = createCommandBus(runner, allCommandHandlers);
    const { workspaceId, boardId } = await seedWorkspaceAndBoard(runner);
    const now = Date.now();
    const objectId = crypto.randomUUID();
    const object = {
      id: objectId,
      workspaceId,
      type: "claim" as const,
      title: "User claim",
      body: { format: "markdown" as const, text: "User-authored body." },
      details: { kind: "none" as const },
      tags: [],
      origin: { type: "user" as const },
      createdAt: now,
      updatedAt: now,
      revision: "object-rev",
    } satisfies KnowledgeObject;
    await runner.run(["objects"], (tx) => tx.add("objects", object));

    async function applyAnnotationProposal(
      text: string,
      expectedRevision: string,
    ): Promise<string> {
      const proposalId = crypto.randomUUID();
      const proposal: AIProposalRecord = {
        id: proposalId,
        workspaceId,
        boardId,
        discussionId: crypto.randomUUID(),
        assistantMessageId: crypto.randomUUID(),
        draft: {
          schemaVersion: 1,
          summary: "Add an annotation",
          response: "",
          operations: [
            {
              opId: "op1",
              type: "append_object_annotation",
              target: { kind: "existing", objectId },
              text,
            },
          ],
        },
        status: "pending",
        operationStates: [{ opId: "op1", status: "pending" }],
        observedBoardRevision: crypto.randomUUID(),
        baseObjectRevisions: [{ objectId, revision: expectedRevision }],
        createdAt: now,
        updatedAt: now,
        revision: crypto.randomUUID(),
      };
      await runner.run(["proposals"], (tx) => tx.add("proposals", proposal));
      const applied = await bus.execute({
        meta: {
          commandId: crypto.randomUUID(),
          actor: { type: "user" },
          issuedAt: Date.now(),
        },
        command: {
          type: "apply_proposal",
          proposalId,
          operationIds: ["op1"],
        },
      });
      expect(applied.ok).toBe(true);
      return proposalId;
    }

    await applyAnnotationProposal("Repeated supplement.", object.revision);
    let current = (await runner.run(["objects"], (tx) =>
      tx.get("objects", objectId),
    )) as KnowledgeObject;
    expect(current.annotations).toHaveLength(1);

    await applyAnnotationProposal("Repeated supplement.", current.revision);
    current = (await runner.run(["objects"], (tx) =>
      tx.get("objects", objectId),
    )) as KnowledgeObject;
    expect(
      resolveObjectAnnotations(current).filter(
        (annotation) => annotation.removedAt === undefined,
      ),
    ).toHaveLength(1);
  });

  it("rejects an annotation proposal when the target changed", async () => {
    const runner = createMemoryRunner();
    const bus = createCommandBus(runner, allCommandHandlers);
    const { workspaceId, boardId } = await seedWorkspaceAndBoard(runner);
    const now = Date.now();
    const objectId = crypto.randomUUID();
    const object = {
      id: objectId,
      workspaceId,
      type: "claim" as const,
      title: "User claim",
      body: { format: "markdown" as const, text: "User-authored body." },
      details: { kind: "none" as const },
      tags: [],
      origin: { type: "user" as const },
      createdAt: now,
      updatedAt: now,
      revision: "object-rev",
    } satisfies KnowledgeObject;
    await runner.run(["objects"], (tx) => tx.add("objects", object));

    const proposalId = crypto.randomUUID();
    const proposal: AIProposalRecord = {
      id: proposalId,
      workspaceId,
      boardId,
      discussionId: crypto.randomUUID(),
      assistantMessageId: crypto.randomUUID(),
      draft: {
        schemaVersion: 1,
        summary: "Add an annotation",
        response: "",
        operations: [
          {
            opId: "op1",
            type: "append_object_annotation",
            target: { kind: "existing", objectId },
            text: "AI addition.",
          },
        ],
      },
      status: "pending",
      operationStates: [{ opId: "op1", status: "pending" }],
      observedBoardRevision: crypto.randomUUID(),
      baseObjectRevisions: [{ objectId, revision: object.revision }],
      createdAt: now,
      updatedAt: now,
      revision: crypto.randomUUID(),
    };
    await runner.run(["proposals"], (tx) => tx.add("proposals", proposal));

    const edit = await bus.execute({
      meta: {
        commandId: crypto.randomUUID(),
        actor: { type: "user" },
        issuedAt: Date.now(),
      },
      command: {
        type: "update_object",
        objectId,
        expectedRevision: object.revision,
        patch: { body: { format: "markdown", text: "Edited body." } },
      },
    });
    expect(edit.ok).toBe(true);

    const stale = await bus.execute({
      meta: {
        commandId: crypto.randomUUID(),
        actor: { type: "user" },
        issuedAt: Date.now(),
      },
      command: {
        type: "apply_proposal",
        proposalId,
        operationIds: ["op1"],
      },
    });
    expect(stale.ok).toBe(false);
    if (!stale.ok) {
      expect(stale.error.code).toBe("PROPOSAL_STALE");
    }
  });

  it("stores a structured revisit condition on an object", async () => {
    const runner = createMemoryRunner();
    const bus = createCommandBus(runner, allCommandHandlers);
    const { workspaceId } = await seedWorkspaceAndBoard(runner);

    const created = await bus.execute({
      meta: {
        commandId: crypto.randomUUID(),
        actor: { type: "user" },
        issuedAt: Date.now(),
      },
      command: {
        type: "create_object",
        workspaceId,
        input: {
          type: "hypothesis",
          title: "Judgment stays scarce",
          body: "Verification stays human.",
        },
      },
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const objectId = String(
      (created.value.result as { objectId: string }).objectId,
    );
    const object = (await runner.run(["objects"], (tx) =>
      tx.get("objects", objectId),
    )) as KnowledgeObject;

    const updated = await bus.execute({
      meta: {
        commandId: crypto.randomUUID(),
        actor: { type: "user" },
        issuedAt: Date.now(),
      },
      command: {
        type: "update_object",
        objectId,
        expectedRevision: object.revision,
        patch: {
          revisit: {
            assumptions: ["Verification stays human"],
            when: "Automated verification becomes cheap",
            rationale: "Crystallized from a discussion conclusion.",
          },
        },
      },
    });
    expect(updated.ok).toBe(true);
    const next = (await runner.run(["objects"], (tx) =>
      tx.get("objects", objectId),
    )) as KnowledgeObject;
    expect(next.revisit).toEqual({
      assumptions: ["Verification stays human"],
      when: "Automated verification becomes cheap",
      rationale: "Crystallized from a discussion conclusion.",
    });

    const cleared = await bus.execute({
      meta: {
        commandId: crypto.randomUUID(),
        actor: { type: "user" },
        issuedAt: Date.now(),
      },
      command: {
        type: "update_object",
        objectId,
        expectedRevision: next.revision,
        patch: { revisit: null },
      },
    });
    expect(cleared.ok).toBe(true);
    const clearedObject = (await runner.run(["objects"], (tx) =>
      tx.get("objects", objectId),
    )) as KnowledgeObject;
    expect(clearedObject.revisit).toBeUndefined();
  });

  it("appends a revisit review to the object", async () => {
    const runner = createMemoryRunner();
    const bus = createCommandBus(runner, allCommandHandlers);
    const { workspaceId, boardId } = await seedWorkspaceAndBoard(runner);

    const created = await bus.execute({
      meta: {
        commandId: crypto.randomUUID(),
        actor: { type: "user" },
        issuedAt: Date.now(),
      },
      command: {
        type: "create_object_and_place",
        workspaceId,
        boardId,
        input: {
          type: "hypothesis",
          title: "Judgment stays scarce",
          body: "Verification stays human.",
        },
        rect: { x: 0, y: 0, width: 280, height: 168 },
      },
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const objectId = String(
      (created.value.result as { objectId: string }).objectId,
    );
    const object = (await runner.run(["objects"], (tx) =>
      tx.get("objects", objectId),
    )) as KnowledgeObject;

    const reviewed = await bus.execute({
      meta: {
        commandId: crypto.randomUUID(),
        actor: { type: "user" },
        issuedAt: Date.now(),
      },
      command: {
        type: "record_revisit_review",
        boardId,
        objectId,
        objectRevision: object.revision,
        candidateKey: "revisit-condition|object",
        outcome: "condition_changed",
        note: "The verification cost assumption changed.",
      },
    });
    expect(reviewed.ok).toBe(true);
    const next = (await runner.run(["objects"], (tx) =>
      tx.get("objects", objectId),
    )) as KnowledgeObject;
    expect(next.revision).not.toBe(object.revision);
    expect(next.revisitReviews).toHaveLength(1);
    expect(next.revisitReviews?.[0]).toMatchObject({
      candidateKey: "revisit-condition|object",
      outcome: "condition_changed",
      note: "The verification cost assumption changed.",
      objectRevision: object.revision,
    });

    const followUp = await bus.execute({
      meta: {
        commandId: crypto.randomUUID(),
        actor: { type: "user" },
        issuedAt: Date.now(),
      },
      command: {
        type: "record_revisit_review",
        boardId,
        objectId,
        objectRevision: next.revision,
        candidateKey: "revisit-condition|object",
        outcome: "still_valid",
        nextReviewAt: 1893456000000,
      },
    });
    expect(followUp.ok).toBe(true);
    if (!followUp.ok) return;
    const final = (await runner.run(["objects"], (tx) =>
      tx.get("objects", objectId),
    )) as KnowledgeObject;
    expect(final.revisitReviews?.[1]).toMatchObject({
      outcome: "still_valid",
      nextReviewAt: 1893456000000,
      objectRevision: next.revision,
    });
    expect(
      String((followUp.value.result as { revision: string }).revision),
    ).toBe(final.revision);

    const invalidNextDate = await bus.execute({
      meta: {
        commandId: crypto.randomUUID(),
        actor: { type: "user" },
        issuedAt: Date.now(),
      },
      command: {
        type: "record_revisit_review",
        boardId,
        objectId,
        objectRevision: final.revision,
        candidateKey: "revisit-condition|object",
        outcome: "condition_changed",
        nextReviewAt: 1893456000000,
      },
    });
    expect(invalidNextDate.ok).toBe(false);
    if (!invalidNextDate.ok) {
      expect(invalidNextDate.error.code).toBe("VALIDATION_FAILED");
    }
  });

  it("renames a discussion and preserves user titles on undo", async () => {
    const runner = createMemoryRunner();
    const bus = createCommandBus(runner, allCommandHandlers);
    const { boardId } = await seedWorkspaceAndBoard(runner);

    const created = await bus.execute({
      meta: {
        commandId: crypto.randomUUID(),
        actor: { type: "user" },
        issuedAt: Date.now(),
      },
      command: {
        type: "create_discussion",
        boardId,
        title: "New discussion",
      },
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const discussionId = String(
      (created.value.result as { discussionId: string }).discussionId,
    );
    const before = (await runner.run(["discussions"], (tx) =>
      tx.get("discussions", discussionId),
    )) as Discussion;
    expect(before.titleSource).toBe("auto");

    const renamed = await bus.execute({
      meta: {
        commandId: crypto.randomUUID(),
        actor: { type: "user" },
        issuedAt: Date.now(),
      },
      command: {
        type: "update_discussion",
        discussionId,
        expectedRevision: before.revision,
        patch: { title: "Agent vs SaaS" },
      },
    });
    expect(renamed.ok).toBe(true);

    const after = (await runner.run(["discussions"], (tx) =>
      tx.get("discussions", discussionId),
    )) as Discussion;
    expect(after.title).toBe("Agent vs SaaS");
    expect(after.titleSource).toBe("user");

    const undone = await bus.undo(after.workspaceId);
    expect(undone.ok).toBe(true);
    const restored = (await runner.run(["discussions"], (tx) =>
      tx.get("discussions", discussionId),
    )) as Discussion;
    expect(restored.title).toBe("New discussion");
    expect(restored.titleSource).toBe("auto");
  });

  it("rejects a context snapshot from another board", async () => {
    const runner = createMemoryRunner();
    const bus = createCommandBus(runner, allCommandHandlers);
    const { workspaceId, boardId } = await seedWorkspaceAndBoard(runner);
    const otherBoardId = crypto.randomUUID();
    const createdAt = Date.now();
    await runner.run(["boards"], (tx) =>
      tx.add("boards", {
        id: otherBoardId,
        workspaceId,
        title: "Other board",
        createdAt,
        updatedAt: createdAt,
        revision: crypto.randomUUID(),
      }),
    );

    const meta = () => ({
      commandId: crypto.randomUUID(),
      actor: { type: "user" as const },
      issuedAt: Date.now(),
    });
    const created = await bus.execute({
      meta: meta(),
      command: {
        type: "create_discussion",
        boardId,
        title: "Scoped discussion",
      },
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const discussionId = String(
      (created.value.result as { discussionId: string }).discussionId,
    );

    const snapshot = (snapshotBoardId: string) => ({
      boardId: snapshotBoardId,
      selectedObjectIds: [],
      objects: [],
      relations: [],
      recentMessages: [],
      boardRevision: 0,
      createdAt,
    });

    const wrongBoard = await bus.execute({
      meta: meta(),
      command: {
        type: "append_user_message",
        discussionId,
        content: "wrong board",
        contextSnapshot: snapshot(otherBoardId),
      },
    });
    expect(wrongBoard.ok).toBe(false);
    if (!wrongBoard.ok) {
      expect(wrongBoard.error.code).toBe("INVALID_REFERENCE");
    }

    const rightBoard = await bus.execute({
      meta: meta(),
      command: {
        type: "append_user_message",
        discussionId,
        content: "right board",
        contextSnapshot: snapshot(boardId),
      },
    });
    expect(rightBoard.ok).toBe(true);
    if (!rightBoard.ok) return;
    const messageId = String(
      (rightBoard.value.result as { messageId: string }).messageId,
    );
    const message = await runner.run(["messages"], (tx) =>
      tx.get("messages", messageId),
    );
    expect(message?.content).toBe("right board");
  });

  it("moves a started assistant turn to a cancelled terminal state", async () => {
    const runner = createMemoryRunner();
    const bus = createCommandBus(runner, allCommandHandlers);
    const { boardId } = await seedWorkspaceAndBoard(runner);
    const meta = () => ({
      commandId: crypto.randomUUID(),
      actor: { type: "user" as const },
      issuedAt: Date.now(),
    });

    const created = await bus.execute({
      meta: meta(),
      command: {
        type: "create_discussion",
        boardId,
        title: "Cancel discussion",
      },
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const discussionId = String(
      (created.value.result as { discussionId: string }).discussionId,
    );

    const started = await bus.execute({
      meta: meta(),
      command: {
        type: "start_assistant_turn",
        discussionId,
        requestId: crypto.randomUUID(),
      },
    });
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    const messageId = String(
      (started.value.result as { messageId: string }).messageId,
    );
    const streaming = await runner.run(["messages"], (tx) =>
      tx.get("messages", messageId),
    );
    expect(streaming?.status).toBe("streaming");

    const cancelled = await bus.execute({
      meta: meta(),
      command: {
        type: "fail_assistant_turn",
        messageId,
        status: "cancelled",
        finalContent: "Partial answer",
      },
    });
    expect(cancelled.ok).toBe(true);
    const final = await runner.run(["messages"], (tx) =>
      tx.get("messages", messageId),
    );
    expect(final?.status).toBe("cancelled");
    expect(final?.content).toBe("Partial answer");
  });

  it("records an answer audit on a completed assistant message", async () => {
    const runner = createMemoryRunner();
    const bus = createCommandBus(runner, allCommandHandlers);
    const { workspaceId, boardId } = await seedWorkspaceAndBoard(runner);
    const meta = () => ({
      commandId: crypto.randomUUID(),
      actor: { type: "user" as const },
      issuedAt: Date.now(),
    });
    const created = await bus.execute({
      meta: meta(),
      command: {
        type: "create_discussion",
        boardId,
        title: "Audit discussion",
      },
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const discussionId = String(
      (created.value.result as { discussionId: string }).discussionId,
    );
    const started = await bus.execute({
      meta: meta(),
      command: {
        type: "start_assistant_turn",
        discussionId,
        requestId: crypto.randomUUID(),
      },
    });
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    const messageId = String(
      (started.value.result as { messageId: string }).messageId,
    );
    const completed = await bus.execute({
      meta: meta(),
      command: {
        type: "complete_assistant_turn",
        messageId,
        content: "METR found a 19% slowdown.",
      },
    });
    expect(completed.ok).toBe(true);
    if (!completed.ok) return;
    const before = await runner.run(["messages"], (tx) =>
      tx.get("messages", messageId),
    );
    if (!before) return;
    expect(
      String(
        (completed.value.result as { messageRevision: string })
          .messageRevision,
      ),
    ).toBe(before.revision);

    const audit = {
      schemaVersion: 1 as const,
      auditedAt: 1,
      claims: [
        {
          text: "METR found a 19% slowdown.",
          provenance: {
            kind: "board" as const,
            objects: [
              {
                objectId: crypto.randomUUID(),
                revision: crypto.randomUUID(),
                title: "METR 2025",
              },
            ],
          },
        },
      ],
    };
    const recorded = await bus.execute({
      meta: meta(),
      command: {
        type: "record_answer_audit",
        messageId,
        expectedRevision: before.revision,
        audit,
      },
    });
    expect(recorded.ok).toBe(true);
    const after = (await runner.run(["messages"], (tx) =>
      tx.get("messages", messageId),
    )) as AssistantMessage | undefined;
    if (!after) return;
    expect(after.answerAudit).toEqual(audit);
    expect(after.revision).not.toBe(before.revision);

    const stale = await bus.execute({
      meta: meta(),
      command: {
        type: "record_answer_audit",
        messageId,
        expectedRevision: before.revision,
        audit,
      },
    });
    expect(stale.ok).toBe(false);
    if (!stale.ok) {
      expect(stale.error.code).toBe("REVISION_CONFLICT");
    }

    const source = await bus.execute({
      meta: meta(),
      command: {
        type: "create_object_and_place",
        workspaceId,
        boardId,
        input: {
          type: "note",
          title: "Manual source",
          body: "User-selected source.",
        },
        rect: { x: 0, y: 0, width: 260, height: 160 },
      },
    });
    expect(source.ok).toBe(true);
    if (!source.ok) return;
    const sourceObjectId = String(
      (source.value.result as { objectId: string }).objectId,
    );
    const sourceObject = await runner.run(["objects"], (tx) =>
      tx.get("objects", sourceObjectId),
    );
    if (!sourceObject) return;

    const corrected = await bus.execute({
      meta: meta(),
      command: {
        type: "correct_answer_claim",
        messageId,
        expectedRevision: after.revision,
        claimIndex: 0,
        provenance: { kind: "board", objectIds: [sourceObjectId] },
      },
    });
    expect(corrected.ok).toBe(true);
    if (!corrected.ok) return;
    const correctedMessage = (await runner.run(["messages"], (tx) =>
      tx.get("messages", messageId),
    )) as AssistantMessage | undefined;
    if (!correctedMessage) return;
    expect(
      String(
        (corrected.value.result as { revision: string }).revision,
      ),
    ).toBe(correctedMessage.revision);
    expect(correctedMessage.answerAudit?.claims[0]?.provenance).toEqual({
      kind: "board",
      objects: [
        {
          objectId: sourceObject.id,
          revision: sourceObject.revision,
          title: "Manual source",
        },
      ],
    });
    expect(
      correctedMessage.answerAudit?.claims[0]?.review?.originalProvenance,
    ).toEqual(audit.claims[0]?.provenance);

    const relaxed = await bus.execute({
      meta: meta(),
      command: {
        type: "correct_answer_claim",
        messageId,
        expectedRevision: correctedMessage.revision,
        claimIndex: 0,
        provenance: { kind: "unverified" },
      },
    });
    expect(relaxed.ok).toBe(true);
    const relaxedMessage = (await runner.run(["messages"], (tx) =>
      tx.get("messages", messageId),
    )) as AssistantMessage | undefined;
    if (!relaxedMessage) return;
    expect(relaxedMessage.answerAudit?.claims[0]).toMatchObject({
      provenance: { kind: "unverified" },
      review: {
        originalProvenance: audit.claims[0]?.provenance,
      },
    });

    const reaudited = await bus.execute({
      meta: meta(),
      command: {
        type: "record_answer_audit",
        messageId,
        expectedRevision: relaxedMessage.revision,
        audit: {
          ...audit,
          claims: [
            {
              ...audit.claims[0]!,
              provenance: { kind: "inference", basedOn: [] },
            },
          ],
        },
      },
    });
    expect(reaudited.ok).toBe(true);
    const reauditedMessage = (await runner.run(["messages"], (tx) =>
      tx.get("messages", messageId),
    )) as AssistantMessage | undefined;
    if (!reauditedMessage) return;
    expect(reauditedMessage.answerAudit?.claims[0]).toMatchObject({
      provenance: { kind: "unverified" },
      review: {
        originalProvenance: audit.claims[0]?.provenance,
      },
    });

    const restored = await bus.execute({
      meta: meta(),
      command: {
        type: "restore_answer_claim",
        messageId,
        expectedRevision: reauditedMessage.revision,
        claimIndex: 0,
      },
    });
    expect(restored.ok).toBe(true);
    const restoredMessage = (await runner.run(["messages"], (tx) =>
      tx.get("messages", messageId),
    )) as AssistantMessage | undefined;
    if (!restoredMessage) return;
    expect(restoredMessage.answerAudit?.claims[0]).toMatchObject({
      provenance: audit.claims[0]?.provenance,
      review: {
        originalProvenance: audit.claims[0]?.provenance,
        restoredBy: { type: "user" },
      },
    });
    expect(
      restoredMessage.answerAudit?.claims[0]?.review?.restoredAt,
    ).toBeGreaterThan(0);

    const repeatRestore = await bus.execute({
      meta: meta(),
      command: {
        type: "restore_answer_claim",
        messageId,
        expectedRevision: restoredMessage.revision,
        claimIndex: 0,
      },
    });
    expect(repeatRestore.ok).toBe(false);
    if (!repeatRestore.ok) {
      expect(repeatRestore.error.code).toBe("VALIDATION_FAILED");
    }

    const recorrected = await bus.execute({
      meta: meta(),
      command: {
        type: "correct_answer_claim",
        messageId,
        expectedRevision: restoredMessage.revision,
        claimIndex: 0,
        provenance: { kind: "board", objectIds: [sourceObjectId] },
      },
    });
    expect(recorrected.ok).toBe(true);
    const recorrectedMessage = (await runner.run(["messages"], (tx) =>
      tx.get("messages", messageId),
    )) as AssistantMessage | undefined;
    expect(recorrectedMessage?.answerAudit?.claims[0]).toMatchObject({
      provenance: {
        kind: "board",
        objects: [{ objectId: sourceObjectId, title: "Manual source" }],
      },
      review: {
        originalProvenance: audit.claims[0]?.provenance,
      },
    });
    expect(
      recorrectedMessage?.answerAudit?.claims[0]?.review?.restoredAt,
    ).toBeUndefined();

    const invalid = await bus.execute({
      meta: meta(),
      command: {
        type: "correct_answer_claim",
        messageId,
        expectedRevision: recorrectedMessage!.revision,
        claimIndex: 0,
        provenance: {
          kind: "board",
          objectIds: [crypto.randomUUID()],
        },
      },
    });
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) {
      expect(invalid.error.code).toBe("INVALID_REFERENCE");
    }
  });

  it("persists discussion scope and pinned context with validation", async () => {
    const runner = createMemoryRunner();
    const bus = createCommandBus(runner, allCommandHandlers);
    const { workspaceId, boardId } = await seedWorkspaceAndBoard(runner);
    const now = Date.now();
    const root = {
      id: crypto.randomUUID(),
      workspaceId,
      type: "question" as const,
      title: "Root question",
      body: { format: "markdown" as const, text: "" },
      details: { kind: "question" as const, status: "open" as const },
      tags: [],
      origin: { type: "user" as const },
      createdAt: now,
      updatedAt: now,
      revision: crypto.randomUUID(),
    } satisfies KnowledgeObject;
    const pinned = {
      ...root,
      id: crypto.randomUUID(),
      type: "claim" as const,
      title: "Pinned claim",
      details: { kind: "none" as const },
      revision: crypto.randomUUID(),
    } satisfies KnowledgeObject;
    await runner.run(["objects"], async (tx) => {
      await tx.add("objects", root);
      await tx.add("objects", pinned);
    });

    const created = await bus.execute({
      meta: {
        commandId: crypto.randomUUID(),
        actor: { type: "user" },
        issuedAt: Date.now(),
      },
      command: {
        type: "create_discussion",
        boardId,
        title: "Scoped discussion",
        scope: { kind: "inquiry", rootObjectIds: [root.id] },
        pinnedObjectIds: [pinned.id],
      },
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const discussionId = String(
      (created.value.result as { discussionId: string }).discussionId,
    );
    let discussion = (await runner.run(["discussions"], (tx) =>
      tx.get("discussions", discussionId),
    )) as Discussion;
    expect(discussion.scope).toEqual({
      kind: "inquiry",
      rootObjectIds: [root.id],
    });
    expect(discussion.pinnedObjectIds).toEqual([pinned.id]);

    const updated = await bus.execute({
      meta: {
        commandId: crypto.randomUUID(),
        actor: { type: "user" },
        issuedAt: Date.now(),
      },
      command: {
        type: "update_discussion",
        discussionId,
        expectedRevision: discussion.revision,
        patch: {
          scope: { kind: "selection", objectIds: [pinned.id] },
          pinnedObjectIds: [],
        },
      },
    });
    expect(updated.ok).toBe(true);
    discussion = (await runner.run(["discussions"], (tx) =>
      tx.get("discussions", discussionId),
    )) as Discussion;
    expect(discussion.scope).toEqual({
      kind: "selection",
      objectIds: [pinned.id],
    });
    expect(discussion.pinnedObjectIds).toEqual([]);

    const invalid = await bus.execute({
      meta: {
        commandId: crypto.randomUUID(),
        actor: { type: "user" },
        issuedAt: Date.now(),
      },
      command: {
        type: "update_discussion",
        discussionId,
        expectedRevision: discussion.revision,
        patch: { pinnedObjectIds: [crypto.randomUUID()] },
      },
    });
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) {
      expect(invalid.error.code).toBe("INVALID_REFERENCE");
    }
  });

  it("stores a discussion summary, validates coverage, and keeps it out of history", async () => {
    const runner = createMemoryRunner();
    const bus = createCommandBus(runner, allCommandHandlers);
    const { workspaceId, boardId } = await seedWorkspaceAndBoard(runner);

    const created = await bus.execute({
      meta: {
        commandId: crypto.randomUUID(),
        actor: { type: "user" },
        issuedAt: Date.now(),
      },
      command: {
        type: "create_discussion",
        boardId,
        title: "Summary discussion",
      },
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const discussionId = String(
      (created.value.result as { discussionId: string }).discussionId,
    );
    const now = Date.now();
    const messageId = crypto.randomUUID();
    await runner.run(["messages"], (tx) =>
      tx.add("messages", {
        id: messageId,
        workspaceId,
        discussionId,
        role: "user",
        content: "User position",
        contextSnapshot: {},
        status: "complete",
        createdAt: now,
        updatedAt: now,
        revision: crypto.randomUUID(),
      } as never),
    );

    let discussion = (await runner.run(["discussions"], (tx) =>
      tx.get("discussions", discussionId),
    )) as Discussion;
    const updated = await bus.execute({
      meta: {
        commandId: crypto.randomUUID(),
        actor: { type: "user" },
        issuedAt: Date.now(),
      },
      command: {
        type: "update_discussion_summary",
        discussionId,
        expectedRevision: discussion.revision,
        summary: {
          overview: "The user stated a position.",
          userAsserted: [
            { text: "User position", sourceMessageIds: [messageId] },
          ],
          aiSuggested: [],
          unresolved: [],
          coveredThroughMessageId: messageId,
        },
      },
    });
    expect(updated.ok).toBe(true);
    discussion = (await runner.run(["discussions"], (tx) =>
      tx.get("discussions", discussionId),
    )) as Discussion;
    expect(discussion.summary?.overview).toBe(
      "The user stated a position.",
    );
    expect(discussion.summary?.coveredThroughMessageId).toBe(messageId);

    const invalid = await bus.execute({
      meta: {
        commandId: crypto.randomUUID(),
        actor: { type: "user" },
        issuedAt: Date.now(),
      },
      command: {
        type: "update_discussion_summary",
        discussionId,
        expectedRevision: discussion.revision,
        summary: {
          overview: "Bad coverage",
          userAsserted: [],
          aiSuggested: [],
          unresolved: [],
          coveredThroughMessageId: crypto.randomUUID(),
        },
      },
    });
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) {
      expect(invalid.error.code).toBe("INVALID_REFERENCE");
    }

    const undone = await bus.undo(workspaceId);
    expect(undone.ok).toBe(false);
    if (!undone.ok) {
      expect(undone.error.code).toBe("NOT_FOUND");
    }
    discussion = (await runner.run(["discussions"], (tx) =>
      tx.get("discussions", discussionId),
    )) as Discussion;
    expect(discussion.summary?.overview).toBe(
      "The user stated a position.",
    );
  });

  it("does not let canvas undo remove a discussion summary", async () => {
    const runner = createMemoryRunner();
    const bus = createCommandBus(runner, allCommandHandlers);
    const { workspaceId, boardId } = await seedWorkspaceAndBoard(runner);
    const meta = () => ({
      commandId: crypto.randomUUID(),
      actor: { type: "user" as const },
      issuedAt: Date.now(),
    });

    const created = await bus.execute({
      meta: meta(),
      command: {
        type: "create_discussion",
        boardId,
        title: "Undo scope",
      },
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const discussionId = String(
      (created.value.result as { discussionId: string }).discussionId,
    );

    const appended = await bus.execute({
      meta: meta(),
      command: {
        type: "append_user_message",
        discussionId,
        content: "A durable research position.",
        contextSnapshot: {
          boardId,
          selectedObjectIds: [],
          objects: [],
          relations: [],
          recentMessages: [],
          boardRevision: 0,
          createdAt: Date.now(),
        },
      },
    });
    expect(appended.ok).toBe(true);
    if (!appended.ok) return;
    const messageId = String(
      (appended.value.result as { messageId: string }).messageId,
    );

    const discussion = (await runner.run(["discussions"], (tx) =>
      tx.get("discussions", discussionId),
    )) as Discussion;
    const summarized = await bus.execute({
      meta: meta(),
      command: {
        type: "update_discussion_summary",
        discussionId,
        expectedRevision: discussion.revision,
        summary: {
          overview: "The user stated a durable research position.",
          userAsserted: [
            {
              text: "A durable research position.",
              sourceMessageIds: [messageId],
            },
          ],
          aiSuggested: [],
          unresolved: [],
          coveredThroughMessageId: messageId,
        },
      },
    });
    expect(summarized.ok).toBe(true);
    if (!summarized.ok) return;
    expect(summarized.value.historyId).toBeNull();

    const placed = await bus.execute({
      meta: meta(),
      command: {
        type: "create_object_and_place",
        workspaceId,
        boardId,
        input: { type: "note", title: "Canvas change", body: "undo me" },
        rect: { x: 10, y: 20, width: 260, height: 160 },
      },
    });
    expect(placed.ok).toBe(true);

    const history = (await runner.run(["history"], (tx) =>
      tx.listHistory(workspaceId),
    )) as HistoryEntry[];
    expect(history.map((entry) => entry.commandType)).toEqual([
      "create_object_and_place",
    ]);

    const undone = await bus.undo(workspaceId);
    expect(undone.ok).toBe(true);
    const afterUndo = await runner.run(
      ["placements", "discussions"],
      async (tx) => ({
        placements: await tx.listPlacementsByBoard(boardId),
        discussion: (await tx.get(
          "discussions",
          discussionId,
        )) as Discussion,
      }),
    );
    expect(afterUndo.placements).toHaveLength(0);
    expect(afterUndo.discussion.summary?.overview).toBe(
      "The user stated a durable research position.",
    );
    expect(afterUndo.discussion.summary?.coveredThroughMessageId).toBe(
      messageId,
    );
  });

  it("creates, updates, and archives a decision frame with global undo", async () => {
    const runner = createMemoryRunner();
    const bus = createCommandBus(runner, allCommandHandlers);
    const { workspaceId, boardId } = await seedWorkspaceAndBoard(runner);
    const meta = () => ({
      commandId: crypto.randomUUID(),
      actor: { type: "user" as const },
      issuedAt: Date.now(),
    });

    const discussion = await bus.execute({
      meta: meta(),
      command: {
        type: "create_discussion",
        boardId,
        title: "Decision frame",
      },
    });
    expect(discussion.ok).toBe(true);
    if (!discussion.ok) return;
    const discussionId = String(
      (discussion.value.result as { discussionId: string }).discussionId,
    );

    const place = async (type: KnowledgeObjectType, title: string) => {
      const result = await bus.execute({
        meta: meta(),
        command: {
          type: "create_object_and_place",
          workspaceId,
          boardId,
          input: { type, title, body: title },
          rect: { x: 10, y: 10, width: 200, height: 120 },
        },
      });
      expect(result.ok).toBe(true);
      if (!result.ok) throw new Error("place failed");
      return String(
        (result.value.result as { objectId: string }).objectId,
      );
    };

    const questionId = await place("question", "Which route?");
    const optionA = await place("note", "Route A");
    const optionB = await place("note", "Route B");
    const optionC = await place("note", "Route C");
    const criterionId = await place("note", "Learning");
    const scenarioId = await place("note", "Resource-rich");
    const evidenceId = await place("evidence", "Evidence");

    const invalidFrame = {
      questionObjectId: questionId,
      optionObjectIds: [questionId, optionB],
      criterionObjectIds: [criterionId],
      scenarioObjectIds: [scenarioId],
      evidenceObjectIds: [evidenceId],
      composition: "alternatives" as const,
    };
    const invalid = await bus.execute({
      meta: meta(),
      command: {
        type: "create_decision",
        boardId,
        primaryDiscussionId: discussionId,
        frame: invalidFrame,
      },
    });
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) {
      expect(invalid.error.code).toBe("VALIDATION_FAILED");
    }

    const created = await bus.execute({
      meta: meta(),
      command: {
        type: "create_decision",
        boardId,
        primaryDiscussionId: discussionId,
        frame: {
          questionObjectId: questionId,
          optionObjectIds: [optionA, optionB],
          criterionObjectIds: [criterionId],
          scenarioObjectIds: [scenarioId],
          evidenceObjectIds: [evidenceId],
          composition: "alternatives",
        },
      },
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.value.historyId).not.toBeNull();
    const decisionId = String(
      (created.value.result as { decisionId: string }).decisionId,
    );
    const createdRevision = String(
      (created.value.result as { revision: string }).revision,
    );

    let decision = (await runner.run(["decisions"], (tx) =>
      tx.get("decisions", decisionId),
    )) as Decision;
    expect(decision).toMatchObject({
      boardId,
      primaryDiscussionId: discussionId,
      title: "Which route?",
      frame: {
        questionObjectId: questionId,
        optionObjectIds: [optionA, optionB],
        criterionObjectIds: [criterionId],
        scenarioObjectIds: [scenarioId],
        evidenceObjectIds: [evidenceId],
        composition: "alternatives",
      },
    });
    const linkedDiscussion = (await runner.run(["discussions"], (tx) =>
      tx.get("discussions", discussionId),
    )) as Discussion;
    expect(linkedDiscussion.decisionId).toBe(decisionId);

    const mixedWithoutNotes = await bus.execute({
      meta: meta(),
      command: {
        type: "update_decision_frame",
        decisionId,
        expectedRevision: createdRevision,
        frame: {
          questionObjectId: questionId,
          optionObjectIds: [optionA, optionB],
          criterionObjectIds: [criterionId],
          scenarioObjectIds: [scenarioId],
          evidenceObjectIds: [evidenceId],
          composition: "mixed",
        },
      },
    });
    expect(mixedWithoutNotes.ok).toBe(false);
    if (!mixedWithoutNotes.ok) {
      expect(mixedWithoutNotes.error.code).toBe("VALIDATION_FAILED");
    }

    const updated = await bus.execute({
      meta: meta(),
      command: {
        type: "update_decision_frame",
        decisionId,
        expectedRevision: createdRevision,
        title: "Which route and combination?",
        frame: {
          questionObjectId: questionId,
          optionObjectIds: [optionA, optionB, optionC],
          criterionObjectIds: [criterionId],
          scenarioObjectIds: [scenarioId],
          evidenceObjectIds: [evidenceId],
          composition: "mixed",
          compositionNotes: "A conflicts with C; B can combine with C.",
        },
      },
    });
    expect(updated.ok).toBe(true);
    if (!updated.ok) return;
    expect(updated.value.historyId).not.toBeNull();
    const updatedRevision = String(
      (updated.value.result as { revision: string }).revision,
    );

    const duplicateCreate = await bus.execute({
      meta: meta(),
      command: {
        type: "create_decision",
        boardId,
        primaryDiscussionId: discussionId,
        frame: {
          questionObjectId: questionId,
          optionObjectIds: [optionA, optionB],
          criterionObjectIds: [criterionId],
          scenarioObjectIds: [],
          evidenceObjectIds: [],
          composition: "alternatives",
        },
      },
    });
    expect(duplicateCreate.ok).toBe(false);
    if (!duplicateCreate.ok) {
      expect(duplicateCreate.error.code).toBe("VALIDATION_FAILED");
    }

    const archived = await bus.execute({
      meta: meta(),
      command: {
        type: "archive_decision",
        decisionId,
        expectedRevision: updatedRevision,
      },
    });
    expect(archived.ok).toBe(true);
    if (!archived.ok) return;
    expect(archived.value.historyId).not.toBeNull();

    decision = (await runner.run(["decisions"], (tx) =>
      tx.get("decisions", decisionId),
    )) as Decision;
    expect(decision.title).toBe("Which route and combination?");
    expect(decision.frame.optionObjectIds).toEqual([
      optionA,
      optionB,
      optionC,
    ]);
    expect(decision.frame.composition).toBe("mixed");
    expect(decision.archivedAt).toBeDefined();

    const replacement = await bus.execute({
      meta: meta(),
      command: {
        type: "create_decision",
        boardId,
        primaryDiscussionId: discussionId,
        frame: {
          questionObjectId: questionId,
          optionObjectIds: [optionA, optionC],
          criterionObjectIds: [criterionId],
          scenarioObjectIds: [],
          evidenceObjectIds: [],
          composition: "composable",
        },
      },
    });
    expect(replacement.ok).toBe(true);
    if (!replacement.ok) return;
    const replacementId = String(
      (replacement.value.result as { decisionId: string }).decisionId,
    );
    expect(replacementId).not.toBe(decisionId);
    const relinked = (await runner.run(["discussions"], (tx) =>
      tx.get("discussions", discussionId),
    )) as Discussion;
    expect(relinked.decisionId).toBe(replacementId);

    const history = (await runner.run(["history"], (tx) =>
      tx.listHistory(workspaceId),
    )) as HistoryEntry[];
    expect(
      history.filter((entry) =>
        [
          "create_decision",
          "update_decision_frame",
          "archive_decision",
        ].includes(entry.commandType),
      ),
    ).toHaveLength(4);
  });

  it("saves a decision analysis run and commits a decision outcome", async () => {
    const runner = createMemoryRunner();
    const bus = createCommandBus(runner, allCommandHandlers);
    const { workspaceId, boardId } = await seedWorkspaceAndBoard(runner);
    const meta = () => ({
      commandId: crypto.randomUUID(),
      actor: { type: "user" as const },
      issuedAt: Date.now(),
    });

    const discussion = await bus.execute({
      meta: meta(),
      command: {
        type: "create_discussion",
        boardId,
        title: "Decision analysis",
      },
    });
    expect(discussion.ok).toBe(true);
    if (!discussion.ok) return;
    const discussionId = String(
      (discussion.value.result as { discussionId: string }).discussionId,
    );

    const place = async (type: KnowledgeObjectType, title: string) => {
      const result = await bus.execute({
        meta: meta(),
        command: {
          type: "create_object_and_place",
          workspaceId,
          boardId,
          input: { type, title, body: title },
          rect: { x: 10, y: 10, width: 200, height: 120 },
        },
      });
      expect(result.ok).toBe(true);
      if (!result.ok) throw new Error("place failed");
      return String(
        (result.value.result as { objectId: string }).objectId,
      );
    };

    const questionId = await place("question", "Which route?");
    const optionA = await place("note", "Route A");
    const optionB = await place("note", "Route B");
    const criterionId = await place("note", "Learning");
    const scenarioId = await place("note", "Resource-poor");
    const evidenceId = await place("evidence", "Evidence");

    const now = Date.now();
    const messageId = crypto.randomUUID();
    await runner.run(["messages"], (tx) =>
      tx.add("messages", {
        id: messageId,
        workspaceId,
        discussionId,
        role: "user",
        content: "Which route?",
        contextSnapshot: {
          boardId,
          selectedObjectIds: [],
          objects: [],
          relations: [],
          recentMessages: [],
          boardRevision: 0,
          createdAt: now,
        },
        status: "complete",
        createdAt: now,
        updatedAt: now,
        revision: crypto.randomUUID(),
      } as never),
    );

    const created = await bus.execute({
      meta: meta(),
      command: {
        type: "create_decision",
        boardId,
        primaryDiscussionId: discussionId,
        frame: {
          questionObjectId: questionId,
          optionObjectIds: [optionA, optionB],
          criterionObjectIds: [criterionId],
          scenarioObjectIds: [scenarioId],
          evidenceObjectIds: [evidenceId],
          composition: "alternatives",
        },
      },
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const decisionId = String(
      (created.value.result as { decisionId: string }).decisionId,
    );

    let decision = (await runner.run(["decisions"], (tx) =>
      tx.get("decisions", decisionId),
    )) as Decision;

    const member = async (
      id: string,
      role:
        | "question"
        | "option"
        | "criterion"
        | "scenario"
        | "evidence",
    ) => {
      const object = (await runner.run(["objects"], (tx) =>
        tx.get("objects", id),
      )) as KnowledgeObject;
      return {
        objectId: id,
        role,
        revision: object.revision,
        title: object.title,
        excerpt: object.body.text,
        tags: object.tags,
      };
    };

    const evidence = (await runner.run(["objects"], (tx) =>
      tx.get("objects", evidenceId),
    )) as KnowledgeObject;
    const evidenceRef = {
      objectId: evidenceId,
      revision: evidence.revision,
      title: evidence.title,
    };
    const inputSnapshot = {
      frameRevision: decision.frame.revision,
      members: [
        await member(questionId, "question"),
        await member(optionA, "option"),
        await member(optionB, "option"),
        await member(criterionId, "criterion"),
        await member(scenarioId, "scenario"),
        await member(evidenceId, "evidence"),
      ],
      sourceUserMessageIds: [messageId],
      contextBuilderVersion: "test",
      promptVersion: "test",
    };
    const analysis: DecisionAnalysis = {
      summary: "Route B is more robust in the resource-poor scenario.",
      evaluations: [
        {
          optionId: optionA,
          criterionId,
          assessment: "mixed",
          basis: "inference",
          rationale: "A has some learning value.",
          sourceRefs: [evidenceRef],
        },
        {
          optionId: optionB,
          criterionId,
          assessment: "favorable",
          basis: "inference",
          rationale: "B fits the evidence better.",
          sourceRefs: [evidenceRef],
        },
      ],
      scenarioRankings: [
        {
          scenarioId,
          applicable: true,
          orderedOptionIds: [optionB, optionA],
          rationale: "B is more robust with limited resources.",
          uncertainties: ["Teacher capacity is unknown."],
          sourceRefs: [evidenceRef],
        },
      ],
      rules: [
        {
          id: "R1",
          when: {
            scenarioIds: [scenarioId],
            conditionText: "Resources are limited.",
          },
          then: { optionIds: [optionB], mode: "single" },
          uncertainties: ["Sampling accuracy is unknown."],
          sourceRefs: [evidenceRef],
        },
      ],
      missingEvidence: [],
      assumptions: ["The evidence card is current."],
    };
    const inputHash = await computeDecisionAnalysisInputHash({
      decisionId,
      frameRevision: decision.frame.revision,
      composition: decision.frame.composition,
      members: inputSnapshot.members,
      sourceMessageIds: [messageId],
    });

    const invalidHash = await bus.execute({
      meta: meta(),
      command: {
        type: "save_decision_analysis_run",
        decisionId,
        expectedRevision: decision.revision,
        expectedFrameRevision: decision.frame.revision,
        inputHash: "wrong",
        inputSnapshot,
        generatedAnalysis: analysis,
        acceptedAnalysis: analysis,
      },
    });
    expect(invalidHash.ok).toBe(false);
    if (!invalidHash.ok) {
      expect(invalidHash.error.code).toBe("VALIDATION_FAILED");
    }

    const saved = await bus.execute({
      meta: meta(),
      command: {
        type: "save_decision_analysis_run",
        decisionId,
        expectedRevision: decision.revision,
        expectedFrameRevision: decision.frame.revision,
        inputHash,
        inputSnapshot,
        generatedAnalysis: analysis,
        acceptedAnalysis: analysis,
        model: { providerId: "fake", modelId: "fake" },
      },
    });
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;
    expect(saved.value.historyId).toBeNull();
    const runId = String(
      (saved.value.result as { runId: string }).runId,
    );

    decision = (await runner.run(["decisions"], (tx) =>
      tx.get("decisions", decisionId),
    )) as Decision;
    expect(decision.analysisRuns).toBeUndefined();
    const savedRun = await runner.run(["decisionAnalysisRuns"], (tx) =>
      tx.get("decisionAnalysisRuns", runId),
    );
    expect(savedRun).toMatchObject({
      id: runId,
      decisionId,
      frameRevision: decision.frame.revision,
      inputHash,
      model: { providerId: "fake", modelId: "fake" },
    });
    expect(
      await runner.run(["decisionAnalysisRuns"], (tx) =>
        tx.listDecisionAnalysisRuns(decisionId),
      ),
    ).toHaveLength(1);

    const committed = await bus.execute({
      meta: meta(),
      command: {
        type: "commit_decision",
        decisionId,
        expectedRevision: decision.revision,
        analysisRunId: runId,
        ruleId: "R1",
        text: "Use route B in the resource-poor scenario.",
      },
    });
    expect(committed.ok).toBe(true);
    if (!committed.ok) return;
    expect(committed.value.historyId).not.toBeNull();

    decision = (await runner.run(["decisions"], (tx) =>
      tx.get("decisions", decisionId),
    )) as Decision;
    const current = decision.currentDecision;
    expect(current).toMatchObject({
      analysisRunId: runId,
      ruleId: "R1",
    });
    expect(current?.outcomeId).toBeDefined();

    const outcomes = (await runner.run(["discussionOutcomes"], (tx) =>
      tx.listOutcomesByDiscussion(discussionId),
    )) as DiscussionOutcome[];
    expect(outcomes).toHaveLength(1);
    expect(outcomes[0]).toMatchObject({
      id: current?.outcomeId,
      kind: "decision",
      status: "kept",
      capturedFrom: {
        kind: "decision_analysis",
        decisionId,
        analysisRunId: runId,
        ruleId: "R1",
      },
      sourceMessageIds: [messageId],
    });

    const history = (await runner.run(["history"], (tx) =>
      tx.listHistory(workspaceId),
    )) as HistoryEntry[];
    expect(
      history.filter((entry) =>
        ["save_decision_analysis_run", "commit_decision"].includes(
          entry.commandType,
        ),
      ),
    ).toHaveLength(1);

    const undoneCommit = await bus.undo(workspaceId);
    expect(undoneCommit.ok).toBe(true);
    decision = (await runner.run(["decisions"], (tx) =>
      tx.get("decisions", decisionId),
    )) as Decision;
    expect(decision.currentDecision).toBeUndefined();
    expect(
      await runner.run(["discussionOutcomes"], (tx) =>
        tx.get("discussionOutcomes", current!.outcomeId),
      ),
    ).toBeUndefined();
    expect(
      await runner.run(["decisionAnalysisRuns"], (tx) =>
        tx.get("decisionAnalysisRuns", runId),
      ),
    ).toBeDefined();
    const redoneCommit = await bus.redo(workspaceId);
    expect(redoneCommit.ok).toBe(true);
    decision = (await runner.run(["decisions"], (tx) =>
      tx.get("decisions", decisionId),
    )) as Decision;
    expect(decision.currentDecision?.outcomeId).toBe(current?.outcomeId);
  });

  it("blocks undoing decision creation once analysis runs exist", async () => {
    const runner = createMemoryRunner();
    const bus = createCommandBus(runner, allCommandHandlers);
    const { workspaceId, boardId } = await seedWorkspaceAndBoard(runner);
    const meta = () => ({
      commandId: crypto.randomUUID(),
      actor: { type: "user" as const },
      issuedAt: Date.now(),
    });

    const discussion = await bus.execute({
      meta: meta(),
      command: { type: "create_discussion", boardId, title: "Decision runs" },
    });
    expect(discussion.ok).toBe(true);
    if (!discussion.ok) return;
    const discussionId = String(
      (discussion.value.result as { discussionId: string }).discussionId,
    );
    const place = async (type: KnowledgeObjectType, title: string) => {
      const result = await bus.execute({
        meta: meta(),
        command: {
          type: "create_object_and_place",
          workspaceId,
          boardId,
          input: { type, title, body: title },
          rect: { x: 10, y: 10, width: 200, height: 120 },
        },
      });
      expect(result.ok).toBe(true);
      if (!result.ok) throw new Error("place failed");
      return String((result.value.result as { objectId: string }).objectId);
    };
    const questionId = await place("question", "Which route?");
    const optionA = await place("note", "Route A");
    const optionB = await place("note", "Route B");
    const criterionId = await place("note", "Learning");
    const created = await bus.execute({
      meta: meta(),
      command: {
        type: "create_decision",
        boardId,
        primaryDiscussionId: discussionId,
        frame: {
          questionObjectId: questionId,
          optionObjectIds: [optionA, optionB],
          criterionObjectIds: [criterionId],
          scenarioObjectIds: [],
          evidenceObjectIds: [],
          composition: "alternatives",
        },
      },
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const decisionId = String(
      (created.value.result as { decisionId: string }).decisionId,
    );
    const runId = crypto.randomUUID();
    await runner.run(["decisionAnalysisRuns"], (tx) =>
      tx.add("decisionAnalysisRuns", {
        id: runId,
        decisionId,
        frameRevision: "frame",
        inputHash: "hash",
        inputSnapshot: {
          frameRevision: "frame",
          members: [],
          sourceUserMessageIds: [],
        },
        generatedAnalysis: {
          summary: "",
          evaluations: [],
          scenarioRankings: [],
          rules: [],
          missingEvidence: [],
          assumptions: [],
        },
        acceptedAnalysis: {
          summary: "",
          evaluations: [],
          scenarioRankings: [],
          rules: [],
          missingEvidence: [],
          assumptions: [],
        },
        model: { providerId: "x", modelId: "y" },
        sourceUserMessageIds: [],
        createdAt: 1,
        savedAt: 1,
        savedBy: { type: "user" },
      } as never),
    );
    const undone = await bus.undo(workspaceId);
    expect(undone.ok).toBe(false);
    if (!undone.ok) {
      expect(undone.error.code).toBe("REVISION_CONFLICT");
    }
    expect(
      await runner.run(["decisions"], (tx) => tx.get("decisions", decisionId)),
    ).toBeDefined();
  });

  it("creates a discussion proposal and persists operation sources on apply", async () => {
    const runner = createMemoryRunner();
    const bus = createCommandBus(runner, allCommandHandlers);
    const { workspaceId, boardId } = await seedWorkspaceAndBoard(runner);
    const created = await bus.execute({
      meta: {
        commandId: crypto.randomUUID(),
        actor: { type: "user" },
        issuedAt: Date.now(),
      },
      command: {
        type: "create_discussion",
        boardId,
        title: "Synthesis discussion",
      },
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const discussionId = String(
      (created.value.result as { discussionId: string }).discussionId,
    );
    const appended = await bus.execute({
      meta: {
        commandId: crypto.randomUUID(),
        actor: { type: "user" },
        issuedAt: Date.now(),
      },
      command: {
        type: "append_user_message",
        discussionId,
        content: "This synthesized claim comes from the discussion.",
        contextSnapshot: {
          boardId,
          selectedObjectIds: [],
          objects: [],
          relations: [],
          recentMessages: [],
          boardRevision: 0,
          createdAt: Date.now(),
        },
      },
    });
    expect(appended.ok).toBe(true);
    if (!appended.ok) return;
    const messageId = String(
      (appended.value.result as { messageId: string }).messageId,
    );
    const source = {
      kind: "discussion_message" as const,
      discussionId,
      messageId,
    };

    const proposalResult = await bus.execute({
      meta: {
        commandId: crypto.randomUUID(),
        actor: { type: "user" },
        issuedAt: Date.now(),
      },
      command: {
        type: "create_discussion_proposal",
        discussionId,
        draft: {
          schemaVersion: 1,
          summary: "Synthesized discussion",
          response: "",
          operations: [
            {
              opId: "op1",
              type: "create_object",
              ref: "item_1",
              object: {
                type: "claim",
                title: "Synthesized claim",
                body: "From the discussion.",
              },
            },
            {
              opId: "op2",
              type: "place_object",
              object: { kind: "new", ref: "item_1" },
            },
          ],
        },
        operationSources: { op1: [source] },
        observedBoardRevision: crypto.randomUUID(),
        baseObjectRevisions: [],
      },
    });
    expect(proposalResult.ok).toBe(true);
    if (!proposalResult.ok) return;
    const proposalId = String(
      (proposalResult.value.result as { proposalId: string }).proposalId,
    );
    let proposal = (await runner.run(["proposals"], (tx) =>
      tx.get("proposals", proposalId),
    )) as AIProposalRecord;
    expect(proposal.assistantMessageId).toBeUndefined();
    expect(proposal.operationSources?.op1).toEqual([source]);

    const applied = await bus.execute({
      meta: {
        commandId: crypto.randomUUID(),
        actor: { type: "user" },
        issuedAt: Date.now(),
      },
      command: {
        type: "apply_proposal",
        proposalId,
        operationIds: ["op1", "op2"],
      },
    });
    expect(applied.ok).toBe(true);
    proposal = (await runner.run(["proposals"], (tx) =>
      tx.get("proposals", proposalId),
    )) as AIProposalRecord;
    const objectId = proposal.operationStates[0]?.resolvedEntityId;
    const object = (await runner.run(["objects"], (tx) =>
      tx.get("objects", objectId!),
    )) as KnowledgeObject;
    expect(object.sources).toEqual([source]);
    expect(object.origin).toEqual({ type: "ai" });
    expect(object.generatedBy).toEqual({
      kind: "proposal_operation",
      proposalId,
      operationId: "op1",
      discussionId,
    });

    const updated = await bus.execute({
      meta: {
        commandId: crypto.randomUUID(),
        actor: { type: "user" },
        issuedAt: Date.now(),
      },
      command: {
        type: "update_object",
        objectId: object.id,
        expectedRevision: object.revision,
        patch: { title: "Updated synthesized claim" },
      },
    });
    expect(updated.ok).toBe(true);
    const updatedObject = (await runner.run(["objects"], (tx) =>
      tx.get("objects", object.id),
    )) as KnowledgeObject;
    expect(updatedObject.title).toBe("Updated synthesized claim");
    expect(updatedObject.generatedBy).toEqual(object.generatedBy);
  });

  it("persists operation sources from a completed assistant turn", async () => {
    const runner = createMemoryRunner();
    const bus = createCommandBus(runner, allCommandHandlers);
    const { workspaceId, boardId } = await seedWorkspaceAndBoard(runner);
    const meta = () => ({
      commandId: crypto.randomUUID(),
      actor: { type: "user" as const },
      issuedAt: Date.now(),
    });
    const created = await bus.execute({
      meta: meta(),
      command: {
        type: "create_discussion",
        boardId,
        title: "Assistant proposal sources",
      },
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const discussionId = String(
      (created.value.result as { discussionId: string }).discussionId,
    );
    const appended = await bus.execute({
      meta: meta(),
      command: {
        type: "append_user_message",
        discussionId,
        content: "Capture this as a claim.",
        contextSnapshot: {
          boardId,
          selectedObjectIds: [],
          objects: [],
          relations: [],
          recentMessages: [],
          boardRevision: 0,
          createdAt: Date.now(),
        },
      },
    });
    expect(appended.ok).toBe(true);
    if (!appended.ok) return;
    const userMessageId = String(
      (appended.value.result as { messageId: string }).messageId,
    );
    const started = await bus.execute({
      meta: meta(),
      command: {
        type: "start_assistant_turn",
        discussionId,
        requestId: crypto.randomUUID(),
      },
    });
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    const assistantMessageId = String(
      (started.value.result as { messageId: string }).messageId,
    );
    const source = {
      kind: "discussion_message" as const,
      discussionId,
      messageId: userMessageId,
    };
    const completed = await bus.execute({
      meta: meta(),
      command: {
        type: "complete_assistant_turn",
        messageId: assistantMessageId,
        content: "Captured claim.",
        proposal: {
          boardId,
          draft: {
            schemaVersion: 1,
            summary: "Capture",
            response: "",
            operations: [
              {
                opId: "create_1",
                type: "create_object",
                ref: "item_1",
                object: {
                  type: "claim",
                  title: "Captured claim",
                  body: "From the user thought.",
                },
              },
              {
                opId: "place_1",
                type: "place_object",
                object: { kind: "new", ref: "item_1" },
              },
              {
                opId: "create_2",
                type: "create_object",
                ref: "item_2",
                object: {
                  type: "claim",
                  title: "Second captured claim",
                  body: "Also from the user thought.",
                },
              },
              {
                opId: "place_2",
                type: "place_object",
                object: { kind: "new", ref: "item_2" },
              },
              {
                opId: "relation_1",
                type: "create_relation",
                source: { kind: "new", ref: "item_1" },
                target: { kind: "new", ref: "item_2" },
                relationType: "related_to",
              },
            ],
          },
          operationSources: {
            create_1: [source],
            create_2: [source],
            relation_1: [source],
          },
          observedBoardRevision: crypto.randomUUID(),
          baseObjectRevisions: [],
          inputDependencies: [
            {
              kind: "evidence",
              ref: "github:acme/demo@abc:README.md#sha256:123",
              sourceType: "external",
              revision: "abc",
              observedAt: 123,
            },
          ],
        },
      },
    });
    expect(completed.ok).toBe(true);
    if (!completed.ok) return;
    const proposalId = String(
      (completed.value.result as { proposalId: string }).proposalId,
    );
    const proposal = (await runner.run(["proposals"], (tx) =>
      tx.get("proposals", proposalId),
    )) as AIProposalRecord;
    expect(proposal.assistantMessageId).toBe(assistantMessageId);
    expect(proposal.inputDependencies).toEqual([
      {
        kind: "evidence",
        ref: "github:acme/demo@abc:README.md#sha256:123",
        sourceType: "external",
        revision: "abc",
        observedAt: 123,
      },
    ]);
    expect(proposal.operationSources).toEqual({
      create_1: [source],
      create_2: [source],
      relation_1: [source],
    });

    const applied = await bus.execute({
      meta: meta(),
      command: {
        type: "apply_proposal",
        proposalId,
        operationIds: [
          "create_1",
          "place_1",
          "create_2",
          "place_2",
          "relation_1",
        ],
      },
    });
    expect(applied.ok).toBe(true);
    const refreshed = (await runner.run(["proposals"], (tx) =>
      tx.get("proposals", proposalId),
    )) as AIProposalRecord;
    const createOneState = refreshed.operationStates.find(
      (state) => state.opId === "create_1",
    );
    expect(createOneState?.resolvedObjectId).toBe(
      createOneState?.resolvedEntityId,
    );
    expect(createOneState?.resolvedObjectId).toBeTruthy();
    const placeOneState = refreshed.operationStates.find(
      (state) => state.opId === "place_1",
    );
    expect(placeOneState?.resolvedPlacementId).toBe(
      placeOneState?.resolvedEntityId,
    );
    expect(placeOneState?.resolvedPlacementId).toBeTruthy();
    const relationOneState = refreshed.operationStates.find(
      (state) => state.opId === "relation_1",
    );
    expect(relationOneState?.resolvedRelationId).toBe(
      relationOneState?.resolvedEntityId,
    );
    expect(relationOneState?.resolvedRelationId).toBeTruthy();
    const objectId =
      createOneState?.resolvedObjectId ?? createOneState?.resolvedEntityId;
    const object = (await runner.run(["objects"], (tx) =>
      tx.get("objects", objectId!),
    )) as KnowledgeObject;
    expect(object.sources).toEqual([source]);
    expect(object.generatedBy).toEqual({
      kind: "proposal_operation",
      proposalId,
      operationId: "create_1",
      discussionId,
      assistantMessageId,
    });

    const relationId = refreshed.operationStates.find(
      (state) => state.opId === "relation_1",
    )?.resolvedEntityId;
    const relation = (
      await runner.run(["relations"], (tx) =>
        tx.listRelationsByWorkspace(workspaceId),
      )
    ).find((item) => item.id === relationId);
    expect(relation?.generatedBy).toEqual({
      kind: "proposal_operation",
      proposalId,
      operationId: "relation_1",
      discussionId,
      assistantMessageId,
    });
  });

  it("writes revisit metadata when a proposal creates an object", async () => {
    const runner = createMemoryRunner();
    const bus = createCommandBus(runner, allCommandHandlers);
    const { boardId } = await seedWorkspaceAndBoard(runner);
    const board = (await runner.run(["boards"], (tx) =>
      tx.get("boards", boardId),
    )) as Board;
    const discussion = await bus.execute({
      meta: {
        commandId: crypto.randomUUID(),
        actor: { type: "user" },
        issuedAt: Date.now(),
      },
      command: {
        type: "create_discussion",
        boardId,
        title: "Atomic crystallization",
      },
    });
    expect(discussion.ok).toBe(true);
    if (!discussion.ok) return;
    const discussionId = String(
      (discussion.value.result as { discussionId: string }).discussionId,
    );
    const created = await bus.execute({
      meta: {
        commandId: crypto.randomUUID(),
        actor: { type: "user" },
        issuedAt: Date.now(),
      },
      command: {
        type: "create_discussion_proposal",
        discussionId,
        draft: {
          schemaVersion: 1,
          summary: "Crystallized card",
          response: "",
          operations: [
            {
              opId: "create_1",
              type: "create_object",
              ref: "item_1",
              object: {
                type: "hypothesis",
                title: "Verification stays expensive",
                body: "Generation gets cheaper; verification does not.",
                revisit: {
                  assumptions: ["Verification stays human"],
                  when: "Automated verification becomes cheap",
                  rationale: "Worth reviewing later.",
                },
              },
            },
            {
              opId: "place_1",
              type: "place_object",
              object: { kind: "new", ref: "item_1" },
            },
          ],
        },
        observedBoardRevision: board.revision,
        baseObjectRevisions: [],
      },
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const proposalId = String(
      (created.value.result as { proposalId: string }).proposalId,
    );
    const applied = await bus.execute({
      meta: {
        commandId: crypto.randomUUID(),
        actor: { type: "user" },
        issuedAt: Date.now(),
      },
      command: {
        type: "apply_proposal",
        proposalId,
        operationIds: ["create_1", "place_1"],
      },
    });
    expect(applied.ok).toBe(true);
    const proposal = (await runner.run(["proposals"], (tx) =>
      tx.get("proposals", proposalId),
    )) as AIProposalRecord;
    const objectId = proposal.operationStates[0]?.resolvedEntityId;
    const object = (await runner.run(["objects"], (tx) =>
      tx.get("objects", objectId!),
    )) as KnowledgeObject;
    expect(object.revisit).toEqual({
      assumptions: ["Verification stays human"],
      when: "Automated verification becomes cheap",
      rationale: "Worth reviewing later.",
    });
  });

  it("edits annotations and tombstones removals with undo", async () => {
    const runner = createMemoryRunner();
    const bus = createCommandBus(runner, allCommandHandlers);
    const { workspaceId } = await seedWorkspaceAndBoard(runner);
    const now = Date.now();
    const objectId = crypto.randomUUID();
    const annotationId = crypto.randomUUID();
    const object = {
      id: objectId,
      workspaceId,
      type: "claim" as const,
      title: "Annotated claim",
      body: { format: "markdown" as const, text: "User body." },
      details: { kind: "none" as const },
      tags: [],
      origin: { type: "user" as const },
      createdAt: now,
      updatedAt: now,
      revision: "object-rev",
      annotations: [
        {
          id: annotationId,
          text: "Original AI addition.",
          origin: { type: "ai" as const },
          proposalId: crypto.randomUUID(),
          createdAt: now,
        },
      ],
    } satisfies KnowledgeObject;
    await runner.run(["objects"], (tx) => tx.add("objects", object));

    const edited = await bus.execute({
      meta: {
        commandId: crypto.randomUUID(),
        actor: { type: "user" },
        issuedAt: Date.now(),
      },
      command: {
        type: "update_object_annotation",
        objectId,
        annotationId,
        expectedRevision: object.revision,
        text: "User-edited addition.",
      },
    });
    expect(edited.ok).toBe(true);

    let current = (await runner.run(["objects"], (tx) =>
      tx.get("objects", objectId),
    )) as KnowledgeObject;
    expect(current.annotations?.[0]).toMatchObject({
      text: "User-edited addition.",
      originalText: "Original AI addition.",
      origin: { type: "ai" },
      editedBy: { type: "user" },
    });
    expect(current.body.text).toBe("User body.");

    const undoneEdit = await bus.undo(workspaceId);
    expect(undoneEdit.ok).toBe(true);
    current = (await runner.run(["objects"], (tx) =>
      tx.get("objects", objectId),
    )) as KnowledgeObject;
    expect(current.annotations?.[0]?.text).toBe("Original AI addition.");
    expect(current.annotations?.[0]?.originalText).toBeUndefined();

    const editedAgain = await bus.execute({
      meta: {
        commandId: crypto.randomUUID(),
        actor: { type: "user" },
        issuedAt: Date.now(),
      },
      command: {
        type: "update_object_annotation",
        objectId,
        annotationId,
        expectedRevision: current.revision,
        text: "User-edited addition.",
      },
    });
    expect(editedAgain.ok).toBe(true);
    current = (await runner.run(["objects"], (tx) =>
      tx.get("objects", objectId),
    )) as KnowledgeObject;

    const staleRemove = await bus.execute({
      meta: {
        commandId: crypto.randomUUID(),
        actor: { type: "user" },
        issuedAt: Date.now(),
      },
      command: {
        type: "remove_object_annotation",
        objectId,
        annotationId,
        expectedRevision: object.revision,
      },
    });
    expect(staleRemove.ok).toBe(false);
    if (!staleRemove.ok) {
      expect(staleRemove.error.code).toBe("REVISION_CONFLICT");
    }

    const removed = await bus.execute({
      meta: {
        commandId: crypto.randomUUID(),
        actor: { type: "user" },
        issuedAt: Date.now(),
      },
      command: {
        type: "remove_object_annotation",
        objectId,
        annotationId,
        expectedRevision: current.revision,
      },
    });
    expect(removed.ok).toBe(true);
    current = (await runner.run(["objects"], (tx) =>
      tx.get("objects", objectId),
    )) as KnowledgeObject;
    expect(resolveObjectAnnotations(current)).toHaveLength(1);
    expect(activeObjectAnnotations(current)).toHaveLength(0);
    expect(current.annotations?.[0]?.removedAt).toBeDefined();
    expect(current.annotations?.[0]?.removedBy).toEqual({ type: "user" });

    const undoneRemove = await bus.undo(workspaceId);
    expect(undoneRemove.ok).toBe(true);
    current = (await runner.run(["objects"], (tx) =>
      tx.get("objects", objectId),
    )) as KnowledgeObject;
    expect(activeObjectAnnotations(current)).toHaveLength(1);
    expect(current.annotations?.[0]?.removedAt).toBeUndefined();
  });

  it("keeps redo after a non-undoable write to an unrelated tracked entity", async () => {
    const runner = createMemoryRunner();
    const bus = createCommandBus(runner, allCommandHandlers);
    const { workspaceId, boardId } = await seedWorkspaceAndBoard(runner);
    const meta = () => ({
      commandId: crypto.randomUUID(),
      actor: { type: "user" as const },
      issuedAt: Date.now(),
    });

    const discussion = await bus.execute({
      meta: meta(),
      command: {
        type: "create_discussion",
        boardId,
        title: "Redo barrier",
      },
    });
    expect(discussion.ok).toBe(true);
    if (!discussion.ok) return;
    const discussionId = String(
      (discussion.value.result as { discussionId: string }).discussionId,
    );

    const placed = await bus.execute({
      meta: meta(),
      command: {
        type: "create_object_and_place",
        workspaceId,
        boardId,
        input: { type: "note", title: "Undo me", body: "x" },
        rect: { x: 10, y: 10, width: 200, height: 120 },
      },
    });
    expect(placed.ok).toBe(true);

    const undone = await bus.undo(workspaceId);
    expect(undone.ok).toBe(true);

    const appended = await bus.execute({
      meta: meta(),
      command: {
        type: "append_user_message",
        discussionId,
        content: "A new message after undo",
        contextSnapshot: {
          boardId,
          selectedObjectIds: [],
          objects: [],
          relations: [],
          recentMessages: [],
          boardRevision: 0,
          createdAt: Date.now(),
        },
      },
    });
    expect(appended.ok).toBe(true);

    const redone = await bus.redo(workspaceId);
    expect(redone.ok).toBe(true);
    expect(
      await runner.run(["placements"], (tx) =>
        tx.listPlacementsByBoard(boardId),
      ),
    ).toHaveLength(1);
  });

  it("undoes and redoes multiple steps in strict sequence order", async () => {
    const runner = createMemoryRunner();
    const bus = createCommandBus(runner, allCommandHandlers);
    const { workspaceId } = await seedWorkspaceAndBoard(runner);
    const meta = () => ({
      commandId: crypto.randomUUID(),
      actor: { type: "user" as const },
      issuedAt: Date.now(),
    });

    const create = async (title: string) => {
      const result = await bus.execute({
        meta: meta(),
        command: {
          type: "create_object",
          workspaceId,
          input: { type: "note", title, body: "" },
        },
      });
      expect(result.ok).toBe(true);
      if (!result.ok) throw new Error("create failed");
      return String((result.value.result as { objectId: string }).objectId);
    };

    const objectA = await create("A");
    const objectB = await create("B");
    const related = await bus.execute({
      meta: meta(),
      command: {
        type: "create_relation",
        workspaceId,
        sourceObjectId: objectA,
        targetObjectId: objectB,
        relationType: "supports",
      },
    });
    expect(related.ok).toBe(true);

    expect((await bus.undo(workspaceId)).ok).toBe(true);
    expect((await bus.undo(workspaceId)).ok).toBe(true);

    const afterUndoB = await runner.run(["objects"], (tx) =>
      tx.get("objects", objectB),
    );
    expect(afterUndoB).toBeUndefined();

    const redoB = await bus.redo(workspaceId);
    expect(redoB.ok).toBe(true);
    expect(
      await runner.run(["objects"], (tx) => tx.get("objects", objectB)),
    ).toBeDefined();
    expect(
      await runner.run(["relations"], (tx) =>
        tx.listRelationsByWorkspace(workspaceId),
      ),
    ).toHaveLength(0);

    const redoRelation = await bus.redo(workspaceId);
    expect(redoRelation.ok).toBe(true);
    expect(
      await runner.run(["relations"], (tx) =>
        tx.listRelationsByWorkspace(workspaceId),
      ),
    ).toHaveLength(1);
  });

  it("rejects undo when the expected history id is stale", async () => {
    const runner = createMemoryRunner();
    const bus = createCommandBus(runner, allCommandHandlers);
    const { workspaceId } = await seedWorkspaceAndBoard(runner);
    const meta = () => ({
      commandId: crypto.randomUUID(),
      actor: { type: "user" as const },
      issuedAt: Date.now(),
    });
    const first = await bus.execute({
      meta: meta(),
      command: {
        type: "create_object",
        workspaceId,
        input: { type: "note", title: "First", body: "" },
      },
    });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const firstHistoryId = first.value.historyId!;

    const second = await bus.execute({
      meta: meta(),
      command: {
        type: "create_object",
        workspaceId,
        input: { type: "note", title: "Second", body: "" },
      },
    });
    expect(second.ok).toBe(true);

    const stale = await bus.undo(workspaceId, firstHistoryId);
    expect(stale.ok).toBe(false);
    if (!stale.ok) {
      expect(stale.error.code).toBe("HISTORY_STATE_CHANGED");
    }
  });

  it("preserves non-undoable discussion summaries when undoing a title change", async () => {
    const runner = createMemoryRunner();
    const bus = createCommandBus(runner, allCommandHandlers);
    const { boardId } = await seedWorkspaceAndBoard(runner);
    const meta = () => ({
      commandId: crypto.randomUUID(),
      actor: { type: "user" as const },
      issuedAt: Date.now(),
    });

    const created = await bus.execute({
      meta: meta(),
      command: { type: "create_discussion", boardId, title: "Original title" },
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const discussionId = String(
      (created.value.result as { discussionId: string }).discussionId,
    );
    const discussion = (await runner.run(["discussions"], (tx) =>
      tx.get("discussions", discussionId),
    )) as Discussion;

    const renamed = await bus.execute({
      meta: meta(),
      command: {
        type: "update_discussion",
        discussionId,
        expectedRevision: discussion.revision,
        patch: { title: "Renamed title" },
      },
    });
    expect(renamed.ok).toBe(true);

    const appended = await bus.execute({
      meta: meta(),
      command: {
        type: "append_user_message",
        discussionId,
        content: "Durable summary source",
        contextSnapshot: {
          boardId,
          selectedObjectIds: [],
          objects: [],
          relations: [],
          recentMessages: [],
          boardRevision: 0,
          createdAt: Date.now(),
        },
      },
    });
    expect(appended.ok).toBe(true);
    if (!appended.ok) return;
    const messageId = String(
      (appended.value.result as { messageId: string }).messageId,
    );
    const afterAppend = (await runner.run(["discussions"], (tx) =>
      tx.get("discussions", discussionId),
    )) as Discussion;
    const summarized = await bus.execute({
      meta: meta(),
      command: {
        type: "update_discussion_summary",
        discussionId,
        expectedRevision: afterAppend.revision,
        summary: {
          overview: "Keep this summary.",
          userAsserted: [],
          aiSuggested: [],
          unresolved: [],
          coveredThroughMessageId: messageId,
        },
      },
    });
    expect(summarized.ok).toBe(true);

    const undone = await bus.undo(afterAppend.workspaceId);
    expect(undone.ok).toBe(true);
    const restored = (await runner.run(["discussions"], (tx) =>
      tx.get("discussions", discussionId),
    )) as Discussion;
    expect(restored.title).toBe("Original title");
    expect(restored.summary?.overview).toBe("Keep this summary.");
  });

  it("preserves append-only revisit reviews when undoing object edits", async () => {
    const runner = createMemoryRunner();
    const bus = createCommandBus(runner, allCommandHandlers);
    const { workspaceId, boardId } = await seedWorkspaceAndBoard(runner);
    const meta = () => ({
      commandId: crypto.randomUUID(),
      actor: { type: "user" as const },
      issuedAt: Date.now(),
    });
    const placed = await bus.execute({
      meta: meta(),
      command: {
        type: "create_object_and_place",
        workspaceId,
        boardId,
        input: { type: "note", title: "Original", body: "Body" },
        rect: { x: 10, y: 10, width: 200, height: 120 },
      },
    });
    expect(placed.ok).toBe(true);
    if (!placed.ok) return;
    const objectId = String(
      (placed.value.result as { objectId: string }).objectId,
    );
    const original = (await runner.run(["objects"], (tx) =>
      tx.get("objects", objectId),
    )) as KnowledgeObject;
    const updated = await bus.execute({
      meta: meta(),
      command: {
        type: "update_object",
        objectId,
        expectedRevision: original.revision,
        patch: { title: "Edited" },
      },
    });
    expect(updated.ok).toBe(true);
    const afterUpdate = (await runner.run(["objects"], (tx) =>
      tx.get("objects", objectId),
    )) as KnowledgeObject;
    const reviewed = await bus.execute({
      meta: meta(),
      command: {
        type: "record_revisit_review",
        boardId,
        objectId,
        objectRevision: afterUpdate.revision,
        candidateKey: "revisit-condition|object",
        outcome: "still_valid",
      },
    });
    expect(reviewed.ok).toBe(true);

    const undone = await bus.undo(workspaceId);
    expect(undone.ok).toBe(true);
    const restored = (await runner.run(["objects"], (tx) =>
      tx.get("objects", objectId),
    )) as KnowledgeObject;
    expect(restored.title).toBe("Original");
    expect(restored.revisitReviews).toHaveLength(1);
  });

  it("rejects undo when a field changed after the operation", async () => {
    const runner = createMemoryRunner();
    const bus = createCommandBus(runner, allCommandHandlers);
    const { workspaceId, boardId } = await seedWorkspaceAndBoard(runner);
    const meta = () => ({
      commandId: crypto.randomUUID(),
      actor: { type: "user" as const },
      issuedAt: Date.now(),
    });
    const placed = await bus.execute({
      meta: meta(),
      command: {
        type: "create_object_and_place",
        workspaceId,
        boardId,
        input: { type: "note", title: "Original", body: "" },
        rect: { x: 10, y: 10, width: 200, height: 120 },
      },
    });
    expect(placed.ok).toBe(true);
    if (!placed.ok) return;
    const objectId = String(
      (placed.value.result as { objectId: string }).objectId,
    );
    const beforeEdit = (await runner.run(["objects"], (tx) =>
      tx.get("objects", objectId),
    )) as KnowledgeObject;
    const edited = await bus.execute({
      meta: meta(),
      command: {
        type: "update_object",
        objectId,
        expectedRevision: beforeEdit.revision,
        patch: { title: "Edited" },
      },
    });
    expect(edited.ok).toBe(true);

    await runner.run(["objects"], async (tx) => {
      const current = (await tx.get("objects", objectId)) as KnowledgeObject;
      await tx.put("objects", {
        ...current,
        title: "External edit",
        revision: crypto.randomUUID(),
      });
    });

    const undone = await bus.undo(workspaceId);
    expect(undone.ok).toBe(false);
    if (!undone.ok) {
      expect(undone.error.code).toBe("REVISION_CONFLICT");
    }
    const current = (await runner.run(["objects"], (tx) =>
      tx.get("objects", objectId),
    )) as KnowledgeObject;
    expect(current.title).toBe("External edit");
  });

  it("rejects undo when a created entity was modified later", async () => {
    const runner = createMemoryRunner();
    const bus = createCommandBus(runner, allCommandHandlers);
    const { workspaceId } = await seedWorkspaceAndBoard(runner);
    const meta = () => ({
      commandId: crypto.randomUUID(),
      actor: { type: "user" as const },
      issuedAt: Date.now(),
    });
    const created = await bus.execute({
      meta: meta(),
      command: {
        type: "create_object",
        workspaceId,
        input: { type: "note", title: "Original", body: "" },
      },
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const objectId = String(
      (created.value.result as { objectId: string }).objectId,
    );
    await runner.run(["objects"], async (tx) => {
      const current = (await tx.get("objects", objectId)) as KnowledgeObject;
      await tx.put("objects", { ...current, title: "Modified" });
    });
    const undone = await bus.undo(workspaceId);
    expect(undone.ok).toBe(false);
    if (!undone.ok) {
      expect(undone.error.code).toBe("REVISION_CONFLICT");
    }
  });

  it("fails undo atomically when any one of multiple changes conflicts", async () => {
    const runner = createMemoryRunner();
    const bus = createCommandBus(runner, allCommandHandlers);
    const { workspaceId, boardId } = await seedWorkspaceAndBoard(runner);
    const meta = () => ({
      commandId: crypto.randomUUID(),
      actor: { type: "user" as const },
      issuedAt: Date.now(),
    });
    const placed = await bus.execute({
      meta: meta(),
      command: {
        type: "create_object_and_place",
        workspaceId,
        boardId,
        input: { type: "note", title: "Original", body: "" },
        rect: { x: 10, y: 10, width: 200, height: 120 },
      },
    });
    expect(placed.ok).toBe(true);
    if (!placed.ok) return;
    const objectId = String(
      (placed.value.result as { objectId: string }).objectId,
    );
    await runner.run(["objects"], async (tx) => {
      const current = (await tx.get("objects", objectId)) as KnowledgeObject;
      await tx.put("objects", { ...current, title: "Modified" });
    });
    const undone = await bus.undo(workspaceId);
    expect(undone.ok).toBe(false);
    expect(
      await runner.run(["placements"], (tx) =>
        tx.listPlacementsByBoard(boardId),
      ),
    ).toHaveLength(1);
    expect(
      await runner.run(["objects"], (tx) => tx.get("objects", objectId)),
    ).toBeDefined();
  });

  it("rejects undo when restored relations would dangle or violate uniqueness", async () => {
    const runner = createMemoryRunner();
    const bus = createCommandBus(runner, allCommandHandlers);
    const { workspaceId } = await seedWorkspaceAndBoard(runner);
    const meta = () => ({
      commandId: crypto.randomUUID(),
      actor: { type: "user" as const },
      issuedAt: Date.now(),
    });
    const create = async (title: string) => {
      const result = await bus.execute({
        meta: meta(),
        command: {
          type: "create_object",
          workspaceId,
          input: { type: "note", title, body: "" },
        },
      });
      expect(result.ok).toBe(true);
      if (!result.ok) throw new Error("create failed");
      return String((result.value.result as { objectId: string }).objectId);
    };
    const a = await create("A");
    const b = await create("B");
    const related = await bus.execute({
      meta: meta(),
      command: {
        type: "create_relation",
        workspaceId,
        sourceObjectId: a,
        targetObjectId: b,
        relationType: "supports",
      },
    });
    expect(related.ok).toBe(true);
    if (!related.ok) return;
    const relationId = String(
      (related.value.result as { relationId: string }).relationId,
    );
    const relation = (await runner.run(["relations"], (tx) =>
      tx.get("relations", relationId),
    )) as never as { revision: string };
    const deleted = await bus.execute({
      meta: meta(),
      command: {
        type: "delete_relation",
        relationId,
        expectedRevision: relation.revision,
      },
    });
    expect(deleted.ok).toBe(true);

    await runner.run(["objects"], (tx) => tx.delete("objects", b));
    const undone = await bus.undo(workspaceId);
    expect(undone.ok).toBe(false);
    if (!undone.ok) {
      expect(undone.error.code).toBe("REVISION_CONFLICT");
    }
    expect(
      await runner.run(["relations"], (tx) => tx.get("relations", relationId)),
    ).toBeUndefined();
  });

  it("keeps, updates, dismisses, and restores a discussion outcome", async () => {
    const runner = createMemoryRunner();
    const bus = createCommandBus(runner, allCommandHandlers);
    const { workspaceId, boardId } = await seedWorkspaceAndBoard(runner);
    const meta = () => ({
      commandId: crypto.randomUUID(),
      actor: { type: "user" as const },
      issuedAt: Date.now(),
    });
    const snapshot = () => ({
      boardId,
      selectedObjectIds: [],
      objects: [],
      relations: [],
      recentMessages: [],
      boardRevision: 0,
      createdAt: Date.now(),
    });
    const append = async (content: string): Promise<string> => {
      const result = await bus.execute({
        meta: meta(),
        command: {
          type: "append_user_message",
          discussionId,
          content,
          contextSnapshot: snapshot(),
        },
      });
      expect(result.ok).toBe(true);
      if (!result.ok) throw new Error("append failed");
      return String(
        (result.value.result as { messageId: string }).messageId,
      );
    };

    const created = await bus.execute({
      meta: meta(),
      command: {
        type: "create_discussion",
        boardId,
        title: "Outcome lifecycle",
      },
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const discussionId = String(
      (created.value.result as { discussionId: string }).discussionId,
    );

    const firstMessageId = await append("First source message");
    const secondMessageId = await append("Second source message");
    const capturedFrom = {
      kind: "summary_claim" as const,
      summaryUpdatedAt: Date.now(),
      coveredThroughMessageId: firstMessageId,
      category: "userAsserted" as const,
    };

    const kept = await bus.execute({
      meta: meta(),
      command: {
        type: "keep_discussion_outcome",
        discussionId,
        text: "Short-term speed is not long-term productivity.",
        sourceMessageIds: [firstMessageId, secondMessageId],
        capturedFrom,
      },
    });
    expect(kept.ok).toBe(true);
    if (!kept.ok) return;
    const outcomeId = String(
      (kept.value.result as { outcomeId: string }).outcomeId,
    );
    const keptRevision = String(
      (kept.value.result as { revision: string }).revision,
    );

    let outcome = (await runner.run(["discussionOutcomes"], (tx) =>
      tx.get("discussionOutcomes", outcomeId),
    )) as DiscussionOutcome;
    expect(outcome).toMatchObject({
      status: "kept",
      workspaceId,
      discussionId,
      origin: { type: "ai" },
      keptBy: { type: "user" },
    });

    const again = await bus.execute({
      meta: meta(),
      command: {
        type: "keep_discussion_outcome",
        discussionId,
        kind: "decision",
        text: "  short-term speed is not long-term productivity. ",
        sourceMessageIds: [secondMessageId, firstMessageId],
        capturedFrom: {
          ...capturedFrom,
          summaryUpdatedAt: capturedFrom.summaryUpdatedAt + 1,
        },
      },
    });
    expect(again.ok).toBe(true);
    if (!again.ok) return;
    expect(
      (again.value.result as { outcomeId: string; reused: boolean }),
    ).toMatchObject({ outcomeId, reused: true });

    const updated = await bus.execute({
      meta: meta(),
      command: {
        type: "update_discussion_outcome",
        outcomeId,
        expectedRevision: keptRevision,
        patch: {
          text: "Edited outcome text.",
          kind: "decision",
        },
      },
    });
    expect(updated.ok).toBe(true);
    if (!updated.ok) return;
    const updatedRevision = String(
      (updated.value.result as { revision: string }).revision,
    );
    outcome = (await runner.run(["discussionOutcomes"], (tx) =>
      tx.get("discussionOutcomes", outcomeId),
    )) as DiscussionOutcome;
    expect(outcome.text).toBe("Edited outcome text.");
    expect(outcome.kind).toBe("decision");
    expect(outcome.originalText).toBe(
      "Short-term speed is not long-term productivity.",
    );
    expect(outcome.editedBy).toEqual({ type: "user" });

    const discussion = (await runner.run(["discussions"], (tx) =>
      tx.get("discussions", discussionId),
    )) as Discussion;
    const summarized = await bus.execute({
      meta: meta(),
      command: {
        type: "update_discussion_summary",
        discussionId,
        expectedRevision: discussion.revision,
        summary: {
          overview: "A summary",
          userAsserted: [
            {
              text: "Short-term speed is not long-term productivity.",
              sourceMessageIds: [firstMessageId],
            },
          ],
          aiSuggested: [],
          unresolved: [],
          coveredThroughMessageId: secondMessageId,
        },
      },
    });
    expect(summarized.ok).toBe(true);
    outcome = (await runner.run(["discussionOutcomes"], (tx) =>
      tx.get("discussionOutcomes", outcomeId),
    )) as DiscussionOutcome;
    expect(outcome.text).toBe("Edited outcome text.");
    expect(outcome.status).toBe("kept");

    const undone = await bus.undo(workspaceId);
    expect(undone.ok).toBe(true);
    outcome = (await runner.run(["discussionOutcomes"], (tx) =>
      tx.get("discussionOutcomes", outcomeId),
    )) as DiscussionOutcome;
    expect(outcome.text).toBe(
      "Short-term speed is not long-term productivity.",
    );
    expect(outcome.kind).toBe("finding");
    expect(outcome.originalText).toBeUndefined();
    expect(outcome.editedAt).toBeUndefined();
    const summaryAfterUndo = (await runner.run(["discussions"], (tx) =>
      tx.get("discussions", discussionId),
    )) as Discussion;
    expect(summaryAfterUndo.summary?.overview).toBe("A summary");

    const redone = await bus.redo(workspaceId);
    expect(redone.ok).toBe(true);
    outcome = (await runner.run(["discussionOutcomes"], (tx) =>
      tx.get("discussionOutcomes", outcomeId),
    )) as DiscussionOutcome;
    expect(outcome.text).toBe("Edited outcome text.");
    expect(outcome.kind).toBe("decision");
    const redoneRevision = String(outcome.revision);

    const dismissed = await bus.execute({
      meta: meta(),
      command: {
        type: "dismiss_discussion_outcome",
        outcomeId,
        expectedRevision: redoneRevision,
      },
    });
    expect(dismissed.ok).toBe(true);
    if (!dismissed.ok) return;
    const dismissedRevision = String(
      (dismissed.value.result as { revision: string }).revision,
    );
    outcome = (await runner.run(["discussionOutcomes"], (tx) =>
      tx.get("discussionOutcomes", outcomeId),
    )) as DiscussionOutcome;
    expect(outcome.status).toBe("dismissed");
    expect(outcome.dismissedAt).toBeDefined();

    const editWhileDismissed = await bus.execute({
      meta: meta(),
      command: {
        type: "update_discussion_outcome",
        outcomeId,
        expectedRevision: dismissedRevision,
        patch: { text: "Should fail" },
      },
    });
    expect(editWhileDismissed.ok).toBe(false);
    if (!editWhileDismissed.ok) {
      expect(editWhileDismissed.error.code).toBe("VALIDATION_FAILED");
    }

    const restored = await bus.execute({
      meta: meta(),
      command: {
        type: "restore_discussion_outcome",
        outcomeId,
        expectedRevision: dismissedRevision,
      },
    });
    expect(restored.ok).toBe(true);
    outcome = (await runner.run(["discussionOutcomes"], (tx) =>
      tx.get("discussionOutcomes", outcomeId),
    )) as DiscussionOutcome;
    expect(outcome.status).toBe("kept");
    expect(outcome.dismissedAt).toBeUndefined();
    expect(outcome.keptAt).toBeGreaterThanOrEqual(
      capturedFrom.summaryUpdatedAt,
    );
  });

  it("rejects a discussion outcome whose sources are outside the discussion", async () => {
    const runner = createMemoryRunner();
    const bus = createCommandBus(runner, allCommandHandlers);
    const { boardId } = await seedWorkspaceAndBoard(runner);
    const meta = () => ({
      commandId: crypto.randomUUID(),
      actor: { type: "user" as const },
      issuedAt: Date.now(),
    });
    const snapshot = () => ({
      boardId,
      selectedObjectIds: [],
      objects: [],
      relations: [],
      recentMessages: [],
      boardRevision: 0,
      createdAt: Date.now(),
    });

    const createDiscussion = async (title: string) => {
      const result = await bus.execute({
        meta: meta(),
        command: { type: "create_discussion", boardId, title },
      });
      expect(result.ok).toBe(true);
      if (!result.ok) throw new Error("create discussion failed");
      return String(
        (result.value.result as { discussionId: string }).discussionId,
      );
    };
    const discussionA = await createDiscussion("A");
    const discussionB = await createDiscussion("B");
    const appended = await bus.execute({
      meta: meta(),
      command: {
        type: "append_user_message",
        discussionId: discussionA,
        content: "Only belongs to A",
        contextSnapshot: snapshot(),
      },
    });
    expect(appended.ok).toBe(true);
    if (!appended.ok) return;
    const messageId = String(
      (appended.value.result as { messageId: string }).messageId,
    );

    const kept = await bus.execute({
      meta: meta(),
      command: {
        type: "keep_discussion_outcome",
        discussionId: discussionB,
        text: "Cross discussion claim",
        sourceMessageIds: [messageId],
        capturedFrom: {
          kind: "summary_claim",
          summaryUpdatedAt: Date.now(),
          coveredThroughMessageId: messageId,
          category: "aiSuggested",
        },
      },
    });
    expect(kept.ok).toBe(false);
    if (!kept.ok) {
      expect(kept.error.code).toBe("INVALID_REFERENCE");
    }
  });

  it("promotes an outcome through create and place, then undoes and redoes", async () => {
    const runner = createMemoryRunner();
    const bus = createCommandBus(runner, allCommandHandlers);
    const { workspaceId, boardId } = await seedWorkspaceAndBoard(runner);
    const board = (await runner.run(["boards"], (tx) =>
      tx.get("boards", boardId),
    ))!;
    const { discussionId, outcomeId, outcomeRevision } =
      await seedKeptOutcome(runner, bus, boardId);
    const meta = () => ({
      commandId: crypto.randomUUID(),
      actor: { type: "user" as const },
      issuedAt: Date.now(),
    });
    const createOpId = "promotion_create";
    const placeOpId = "promotion_place";
    const draft: AIProposalDraft = {
      schemaVersion: 1,
      summary: "Promote a kept outcome.",
      response: "",
      operations: [
        {
          opId: createOpId,
          type: "create_object",
          ref: "promotion_object",
          object: {
            type: "claim",
            title: "Promoted claim",
            body: "Promoted from a kept outcome.",
          },
          rationale: "Keep the outcome as a durable claim.",
        },
        {
          opId: placeOpId,
          type: "place_object",
          object: { kind: "new", ref: "promotion_object" },
          rationale: "Place the new claim on the board.",
        },
      ],
    };

    const proposal = await bus.execute({
      meta: meta(),
      command: {
        type: "create_discussion_proposal",
        discussionId,
        draft,
        observedBoardRevision: board.revision,
        baseObjectRevisions: [],
        promotionSource: {
          outcomeId,
          outcomeRevision,
          createObjectOpId: createOpId,
          placeObjectOpId: placeOpId,
        },
      },
    });
    expect(proposal.ok).toBe(true);
    if (!proposal.ok) return;
    const proposalId = String(
      (proposal.value.result as { proposalId: string }).proposalId,
    );

    const partial = await bus.execute({
      meta: meta(),
      command: {
        type: "apply_proposal",
        proposalId,
        operationIds: [createOpId],
      },
    });
    expect(partial.ok).toBe(false);
    if (!partial.ok) {
      expect(partial.error.code).toBe("PROPOSAL_DEPENDENCY_MISSING");
    }
    expect(
      await runner.run(["placements"], (tx) =>
        tx.listPlacementsByBoard(boardId),
      ),
    ).toHaveLength(0);

    const applied = await bus.execute({
      meta: meta(),
      command: {
        type: "apply_proposal",
        proposalId,
        operationIds: [createOpId, placeOpId],
      },
    });
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;

    let outcome = (await runner.run(["discussionOutcomes"], (tx) =>
      tx.get("discussionOutcomes", outcomeId),
    )) as DiscussionOutcome;
    expect(outcome.status).toBe("promoted");
    expect(outcome.promotedObjectId).toBeDefined();
    const placements = await runner.run(["placements"], (tx) =>
      tx.listPlacementsByBoard(boardId),
    );
    expect(placements).toHaveLength(1);
    expect(placements[0]?.objectId).toBe(outcome.promotedObjectId);
    const object = await runner.run(["objects"], (tx) =>
      tx.get("objects", outcome.promotedObjectId!),
    );
    expect(object?.title).toBe("Promoted claim");
    expect(object?.origin).toEqual({ type: "ai" });

    const undone = await bus.undo(workspaceId);
    expect(undone.ok).toBe(true);
    outcome = (await runner.run(["discussionOutcomes"], (tx) =>
      tx.get("discussionOutcomes", outcomeId),
    )) as DiscussionOutcome;
    expect(outcome.status).toBe("kept");
    expect(outcome.promotedObjectId).toBeUndefined();
    expect(
      await runner.run(["placements"], (tx) =>
        tx.listPlacementsByBoard(boardId),
      ),
    ).toHaveLength(0);

    const redone = await bus.redo(workspaceId);
    expect(redone.ok).toBe(true);
    outcome = (await runner.run(["discussionOutcomes"], (tx) =>
      tx.get("discussionOutcomes", outcomeId),
    )) as DiscussionOutcome;
    expect(outcome.status).toBe("promoted");
  });

  it("records proposal input dependencies and rejects only stale related inputs", async () => {
    const runner = createMemoryRunner();
    const bus = createCommandBus(runner, allCommandHandlers);
    const { workspaceId, boardId } = await seedWorkspaceAndBoard(runner);
    const meta = () => ({
      commandId: crypto.randomUUID(),
      actor: { type: "user" as const },
      issuedAt: Date.now(),
    });

    async function createCard(
      title: string,
    ): Promise<{ id: string; revision: string }> {
      const result = await bus.execute({
        meta: meta(),
        command: {
          type: "create_object",
          workspaceId,
          input: { type: "claim", title, body: "body" },
        },
      });
      expect(result.ok).toBe(true);
      if (!result.ok) throw new Error("create object failed");
      const objectId = String(
        (result.value.result as { objectId: string }).objectId,
      );
      const object = (await runner.run(["objects"], (tx) =>
        tx.get("objects", objectId),
      )) as KnowledgeObject;
      return { id: objectId, revision: object.revision };
    }

    const inputObject = await createCard("Input object");
    const secondObject = await createCard("Second object");
    const unrelatedObject = await createCard("Unrelated object");
    const relationCreated = await bus.execute({
      meta: meta(),
      command: {
        type: "create_relation",
        workspaceId,
        sourceObjectId: inputObject.id,
        targetObjectId: secondObject.id,
        relationType: "supports",
      },
    });
    expect(relationCreated.ok).toBe(true);
    if (!relationCreated.ok) return;
    const relationId = String(
      (relationCreated.value.result as { relationId: string }).relationId,
    );
    const relation = (await runner.run(["relations"], (tx) =>
      tx.get("relations", relationId),
    )) as Relation;

    const discussion = await bus.execute({
      meta: meta(),
      command: {
        type: "create_discussion",
        boardId,
        title: "Dependency discussion",
      },
    });
    expect(discussion.ok).toBe(true);
    if (!discussion.ok) return;
    const discussionId = String(
      (discussion.value.result as { discussionId: string }).discussionId,
    );
    const board = (await runner.run(["boards"], (tx) =>
      tx.get("boards", boardId),
    )) as Board;

    const decisionId = crypto.randomUUID();
    const frameRevision = crypto.randomUUID();
    const now = Date.now();
    await runner.run(["decisions"], async (tx) => {
      await tx.add("decisions", {
        id: decisionId,
        workspaceId,
        boardId,
        primaryDiscussionId: discussionId,
        title: "Decision dependency",
        frame: {
          questionObjectId: crypto.randomUUID(),
          optionObjectIds: [crypto.randomUUID(), crypto.randomUUID()],
          criterionObjectIds: [],
          scenarioObjectIds: [],
          evidenceObjectIds: [],
          composition: "alternatives",
          revision: frameRevision,
        },
        createdAt: now,
        updatedAt: now,
        revision: crypto.randomUUID(),
      } satisfies Decision);
    });

    const evidenceDependency: NonNullable<
      AIProposalRecord["inputDependencies"]
    >[number] = {
      kind: "evidence",
      ref: "github:acme/demo@abc:README.md#sha256:123",
      sourceType: "external",
      revision: "abc",
      observedAt: 123,
    };

    async function createProposal(input: {
      deps?: AIProposalRecord["inputDependencies"];
      target?: { id: string; revision: string };
      summary?: string;
    }): Promise<string> {
      const draft: AIProposalDraft = input.target
        ? {
            schemaVersion: 1,
            summary: input.summary ?? "Update object",
            response: "",
            operations: [
              {
                opId: "update",
                type: "update_object",
                target: { kind: "existing", objectId: input.target.id },
                patch: { title: "Updated title" },
              },
            ],
          }
        : {
            schemaVersion: 1,
            summary: input.summary ?? "Create object",
            response: "",
            operations: [
              {
                opId: "create",
                type: "create_object",
                ref: "new_1",
                object: { type: "claim", title: "New claim", body: "body" },
              },
              {
                opId: "place",
                type: "place_object",
                object: { kind: "new", ref: "new_1" },
              },
            ],
          };
      const result = await bus.execute({
        meta: meta(),
        command: {
          type: "create_discussion_proposal",
          discussionId,
          draft,
          observedBoardRevision: board.revision,
          baseObjectRevisions: input.target
            ? [{ objectId: input.target.id, revision: input.target.revision }]
            : [],
          ...(input.deps ? { inputDependencies: input.deps } : {}),
        },
      });
      expect(result.ok).toBe(true);
      if (!result.ok) throw new Error("create proposal failed");
      return String(
        (result.value.result as { proposalId: string }).proposalId,
      );
    }

    async function apply(proposalId: string, operationIds: string[]) {
      return bus.execute({
        meta: meta(),
        command: { type: "apply_proposal", proposalId, operationIds },
      });
    }

    // Fresh dependencies apply; duplicate entries are normalized on creation.
    const freshId = await createProposal({
      target: inputObject,
      summary: "Fresh dependency proposal",
      deps: [
        {
          kind: "object_revision",
          ref: `object:${inputObject.id}@${inputObject.revision}`,
          objectId: inputObject.id,
          revision: inputObject.revision,
        },
        {
          kind: "object_revision",
          ref: `object:${inputObject.id}@${inputObject.revision}`,
          objectId: inputObject.id,
          revision: inputObject.revision,
        },
        {
          kind: "relation_revision",
          ref: `relation:${relationId}@${relation.revision}`,
          relationId,
          revision: relation.revision,
        },
        {
          kind: "decision_revision",
          ref: `decision:${decisionId}@${frameRevision}`,
          decisionId,
          frameRevision,
        },
        evidenceDependency,
      ],
    });
    const stored = (await runner.run(["proposals"], (tx) =>
      tx.get("proposals", freshId),
    )) as AIProposalRecord;
    expect(stored.inputDependencies).toHaveLength(4);
    expect(stored.inputDependencies).toEqual([
      {
        kind: "object_revision",
        ref: `object:${inputObject.id}@${inputObject.revision}`,
        objectId: inputObject.id,
        revision: inputObject.revision,
      },
      {
        kind: "relation_revision",
        ref: `relation:${relationId}@${relation.revision}`,
        relationId,
        revision: relation.revision,
      },
      {
        kind: "decision_revision",
        ref: `decision:${decisionId}@${frameRevision}`,
        decisionId,
        frameRevision,
      },
      evidenceDependency,
    ]);
    expect((await apply(freshId, ["update"])).ok).toBe(true);

    // Updating an unrelated object does not mechanically block acceptance.
    const independentId = await createProposal({
      target: secondObject,
      summary: "Unrelated edit should not block",
      deps: [
        {
          kind: "object_revision",
          ref: `object:${secondObject.id}@${secondObject.revision}`,
          objectId: secondObject.id,
          revision: secondObject.revision,
        },
      ],
    });
    const unrelatedEdit = await bus.execute({
      meta: meta(),
      command: {
        type: "update_object",
        objectId: unrelatedObject.id,
        expectedRevision: unrelatedObject.revision,
        patch: { title: "Edited unrelated object" },
      },
    });
    expect(unrelatedEdit.ok).toBe(true);
    expect((await apply(independentId, ["update"])).ok).toBe(true);

    // A changed recorded object dependency is stale even for a create-only draft.
    const staleObjectId = await createProposal({
      summary: "Stale object dependency",
      deps: [
        {
          kind: "object_revision",
          ref: `object:${inputObject.id}@${inputObject.revision}`,
          objectId: inputObject.id,
          revision: inputObject.revision,
        },
      ],
    });
    const placementsBefore = (await runner.run(["placements"], (tx) =>
      tx.listPlacementsByBoard(boardId),
    )).length;
    const staleObject = await apply(staleObjectId, ["create", "place"]);
    expect(staleObject.ok).toBe(false);
    if (!staleObject.ok) {
      expect(staleObject.error.code).toBe("PROPOSAL_STALE");
    }
    expect(
      (await runner.run(["placements"], (tx) =>
        tx.listPlacementsByBoard(boardId),
      )).length,
    ).toBe(placementsBefore);

    // A changed recorded relation dependency is stale.
    const staleRelationId = await createProposal({
      summary: "Stale relation dependency",
      deps: [
        {
          kind: "relation_revision",
          ref: `relation:${relationId}@${relation.revision}`,
          relationId,
          revision: relation.revision,
        },
      ],
    });
    const relationEdit = await bus.execute({
      meta: meta(),
      command: {
        type: "update_relation",
        relationId,
        expectedRevision: relation.revision,
        patch: { reviewStatus: "challenged" },
      },
    });
    expect(relationEdit.ok).toBe(true);
    const staleRelation = await apply(staleRelationId, ["create", "place"]);
    expect(staleRelation.ok).toBe(false);
    if (!staleRelation.ok) {
      expect(staleRelation.error.code).toBe("PROPOSAL_STALE");
    }

    // A changed Decision frame revision is stale.
    const staleDecisionId = await createProposal({
      summary: "Stale decision dependency",
      deps: [
        {
          kind: "decision_revision",
          ref: `decision:${decisionId}@${frameRevision}`,
          decisionId,
          frameRevision,
        },
      ],
    });
    await runner.run(["decisions"], async (tx) => {
      const decision = (await tx.get("decisions", decisionId))!;
      await tx.put("decisions", {
        ...decision,
        frame: { ...decision.frame, revision: crypto.randomUUID() },
        revision: crypto.randomUUID(),
        updatedAt: Date.now(),
      });
    });
    const staleDecision = await apply(staleDecisionId, ["create", "place"]);
    expect(staleDecision.ok).toBe(false);
    if (!staleDecision.ok) {
      expect(staleDecision.error.code).toBe("PROPOSAL_STALE");
    }
  });

  it("rejects a promotion proposal after the outcome changed", async () => {
    const runner = createMemoryRunner();
    const bus = createCommandBus(runner, allCommandHandlers);
    const { boardId } = await seedWorkspaceAndBoard(runner);
    const board = (await runner.run(["boards"], (tx) =>
      tx.get("boards", boardId),
    ))!;
    const { discussionId, outcomeId, outcomeRevision } =
      await seedKeptOutcome(runner, bus, boardId);
    const meta = () => ({
      commandId: crypto.randomUUID(),
      actor: { type: "user" as const },
      issuedAt: Date.now(),
    });
    const createOpId = "promotion_create";
    const placeOpId = "promotion_place";
    const draft: AIProposalDraft = {
      schemaVersion: 1,
      summary: "Promote a kept outcome.",
      response: "",
      operations: [
        {
          opId: createOpId,
          type: "create_object",
          ref: "promotion_object",
          object: {
            type: "claim",
            title: "Promoted claim",
            body: "Promoted from a kept outcome.",
          },
        },
        {
          opId: placeOpId,
          type: "place_object",
          object: { kind: "new", ref: "promotion_object" },
        },
      ],
    };
    const proposal = await bus.execute({
      meta: meta(),
      command: {
        type: "create_discussion_proposal",
        discussionId,
        draft,
        observedBoardRevision: board.revision,
        baseObjectRevisions: [],
        promotionSource: {
          outcomeId,
          outcomeRevision,
          createObjectOpId: createOpId,
          placeObjectOpId: placeOpId,
        },
      },
    });
    expect(proposal.ok).toBe(true);
    if (!proposal.ok) return;
    const proposalId = String(
      (proposal.value.result as { proposalId: string }).proposalId,
    );

    const edited = await bus.execute({
      meta: meta(),
      command: {
        type: "update_discussion_outcome",
        outcomeId,
        expectedRevision: outcomeRevision,
        patch: { text: "Changed after the proposal." },
      },
    });
    expect(edited.ok).toBe(true);

    const applied = await bus.execute({
      meta: meta(),
      command: {
        type: "apply_proposal",
        proposalId,
        operationIds: [createOpId, placeOpId],
      },
    });
    expect(applied.ok).toBe(false);
    if (!applied.ok) {
      expect(applied.error.code).toBe("PROPOSAL_STALE");
    }
    expect(
      await runner.run(["placements"], (tx) =>
        tx.listPlacementsByBoard(boardId),
      ),
    ).toHaveLength(0);
  });

  it("creates path-scoped branch discussions and supports backtrack/conclude", async () => {
    const runner = createMemoryRunner();
    const bus = createCommandBus(runner, allCommandHandlers);
    const { workspaceId, boardId } = await seedWorkspaceAndBoard(runner);
    const meta = () => ({
      commandId: crypto.randomUUID(),
      actor: { type: "user" as const },
      issuedAt: Date.now(),
    });
    async function createCard(title: string, x: number) {
      const result = await bus.execute({
        meta: meta(),
        command: {
          type: "create_object_and_place",
          workspaceId,
          boardId,
          input: { type: "question", title },
          rect: { x, y: 0, width: 260, height: 160 },
        },
      });
      expect(result.ok).toBe(true);
      if (!result.ok) throw new Error("create card failed");
      return {
        objectId: String(
          (result.value.result as { objectId: string }).objectId,
        ),
        placementId: String(
          (result.value.result as { placementId: string }).placementId,
        ),
      };
    }
    async function linkPartOf(childId: string, parentId: string) {
      const result = await bus.execute({
        meta: meta(),
        command: {
          type: "create_relation",
          workspaceId,
          sourceObjectId: childId,
          targetObjectId: parentId,
          relationType: "part_of",
        },
      });
      expect(result.ok).toBe(true);
    }
    const root = await createCard("Root", 0);
    const parent = await createCard("Parent", 300);
    const childA = await createCard("Child A", 600);
    const childB = await createCard("Child B", 600);
    const grandchild = await createCard("Grandchild", 900);
    await linkPartOf(parent.objectId, root.objectId);
    await linkPartOf(childA.objectId, parent.objectId);
    await linkPartOf(childB.objectId, parent.objectId);
    await linkPartOf(grandchild.objectId, childA.objectId);

    const parentCreated = await bus.execute({
      meta: meta(),
      command: {
        type: "create_discussion",
        boardId,
        title: "Parent branch",
        anchorObjectId: parent.objectId,
      },
    });
    expect(parentCreated.ok).toBe(true);
    if (!parentCreated.ok) return;
    const parentDiscussionId = String(
      (parentCreated.value.result as { discussionId: string }).discussionId,
    );
    const parentDiscussion = (await runner.run(["discussions"], (tx) =>
      tx.get("discussions", parentDiscussionId),
    )) as Discussion;
    expect(parentDiscussion.scope).toEqual({
      kind: "selection",
      objectIds: [root.objectId, parent.objectId],
    });
    expect(parentDiscussion.branch).toMatchObject({
      anchorObjectId: parent.objectId,
      status: "active",
    });
    const branchScopeUpdate = await bus.execute({
      meta: meta(),
      command: {
        type: "update_discussion",
        discussionId: parentDiscussionId,
        expectedRevision: parentDiscussion.revision,
        patch: { scope: { kind: "open" } },
      },
    });
    expect(branchScopeUpdate.ok).toBe(false);
    if (!branchScopeUpdate.ok) {
      expect(branchScopeUpdate.error.code).toBe("VALIDATION_FAILED");
    }

    const childCreated = await bus.execute({
      meta: meta(),
      command: {
        type: "create_discussion",
        boardId,
        title: "Child A branch",
        anchorObjectId: childA.objectId,
        parentDiscussionId,
      },
    });
    expect(childCreated.ok).toBe(true);
    if (!childCreated.ok) return;
    const childDiscussionId = String(
      (childCreated.value.result as { discussionId: string }).discussionId,
    );
    const childDiscussion = (await runner.run(["discussions"], (tx) =>
      tx.get("discussions", childDiscussionId),
    )) as Discussion;
    expect(childDiscussion.scope).toEqual({
      kind: "selection",
      objectIds: [root.objectId, parent.objectId, childA.objectId],
    });
    expect(childDiscussion.branch?.parentDiscussionId).toBe(
      parentDiscussionId,
    );

    const siblingCreated = await bus.execute({
      meta: meta(),
      command: {
        type: "create_discussion",
        boardId,
        title: "Child B branch",
        anchorObjectId: childB.objectId,
        parentDiscussionId,
      },
    });
    expect(siblingCreated.ok).toBe(true);
    if (!siblingCreated.ok) return;
    const siblingDiscussionId = String(
      (siblingCreated.value.result as { discussionId: string }).discussionId,
    );
    const siblingDiscussion = (await runner.run(["discussions"], (tx) =>
      tx.get("discussions", siblingDiscussionId),
    )) as Discussion;
    expect(siblingDiscussion.scope).toEqual({
      kind: "selection",
      objectIds: [root.objectId, parent.objectId, childB.objectId],
    });

    const grandchildCreated = await bus.execute({
      meta: meta(),
      command: {
        type: "create_discussion",
        boardId,
        title: "Grandchild branch",
        anchorObjectId: grandchild.objectId,
        parentDiscussionId: childDiscussionId,
      },
    });
    expect(grandchildCreated.ok).toBe(true);
    if (!grandchildCreated.ok) return;
    const grandchildDiscussionId = String(
      (grandchildCreated.value.result as { discussionId: string })
        .discussionId,
    );
    const grandchildDiscussion = (await runner.run(["discussions"], (tx) =>
      tx.get("discussions", grandchildDiscussionId),
    )) as Discussion;
    expect(grandchildDiscussion.scope).toEqual({
      kind: "selection",
      objectIds: [
        root.objectId,
        parent.objectId,
        childA.objectId,
        grandchild.objectId,
      ],
    });

    const backtrackWithoutReason = await bus.execute({
      meta: meta(),
      command: {
        type: "update_discussion_branch",
        discussionId: childDiscussionId,
        expectedRevision: childDiscussion.revision,
        patch: { status: "backtracked" },
      },
    });
    expect(backtrackWithoutReason.ok).toBe(false);

    const backtracked = await bus.execute({
      meta: meta(),
      command: {
        type: "update_discussion_branch",
        discussionId: childDiscussionId,
        expectedRevision: childDiscussion.revision,
        patch: {
          status: "backtracked",
          backtrackReason: "Allies are hedging, not withdrawing.",
        },
      },
    });
    expect(backtracked.ok).toBe(true);
    const afterBacktrack = (await runner.run(["discussions"], (tx) =>
      tx.get("discussions", childDiscussionId),
    )) as Discussion;
    expect(afterBacktrack.branch?.status).toBe("backtracked");
    expect(afterBacktrack.branch?.backtrackReason).toBe(
      "Allies are hedging, not withdrawing.",
    );
    expect(afterBacktrack.branch?.backtrackedAt).toEqual(expect.any(Number));

    const appendedSource = await bus.execute({
      meta: meta(),
      command: {
        type: "append_user_message",
        discussionId: childDiscussionId,
        content: "Conclusion source message",
        contextSnapshot: {
          boardId,
          selectedObjectIds: [],
          objects: [],
          relations: [],
          recentMessages: [],
          boardRevision: 0,
          createdAt: Date.now(),
        },
      },
    });
    expect(appendedSource.ok).toBe(true);
    if (!appendedSource.ok) return;
    const sourceMessageId = String(
      (appendedSource.value.result as { messageId: string }).messageId,
    );
    const afterSource = (await runner.run(["discussions"], (tx) =>
      tx.get("discussions", childDiscussionId),
    )) as Discussion;
    const concluded = await bus.execute({
      meta: meta(),
      command: {
        type: "update_discussion_branch",
        discussionId: childDiscussionId,
        expectedRevision: afterSource.revision,
        patch: {
          status: "concluded",
          conclusionSummary: "Programmatic confrontation is the base case.",
          conclusionSourceMessageIds: [sourceMessageId],
          conclusionSourceObjectIds: [root.objectId, childA.objectId],
        },
      },
    });
    expect(concluded.ok).toBe(true);
    const afterConclude = (await runner.run(["discussions"], (tx) =>
      tx.get("discussions", childDiscussionId),
    )) as Discussion;
    expect(afterConclude.branch?.status).toBe("concluded");
    expect(afterConclude.branch?.backtrackReason).toBeUndefined();
    expect(afterConclude.branch?.conclusionSummary).toBe(
      "Programmatic confrontation is the base case.",
    );
    expect(afterConclude.branch?.conclusionSourceMessageIds).toEqual([
      sourceMessageId,
    ]);
    expect(afterConclude.branch?.conclusionSourceObjectIds).toEqual([
      root.objectId,
      childA.objectId,
    ]);
    expect(afterConclude.branch?.concludedAt).toEqual(expect.any(Number));

    const reopened = await bus.execute({
      meta: meta(),
      command: {
        type: "update_discussion_branch",
        discussionId: childDiscussionId,
        expectedRevision: afterConclude.revision,
        patch: { status: "active" },
      },
    });
    expect(reopened.ok).toBe(true);
    const afterReopen = (await runner.run(["discussions"], (tx) =>
      tx.get("discussions", childDiscussionId),
    )) as Discussion;
    expect(afterReopen.branch?.status).toBe("active");
    expect(afterReopen.branch?.concludedAt).toBeUndefined();
    expect(afterReopen.branch?.conclusionSummary).toBeUndefined();
    expect(afterReopen.branch?.conclusionSourceMessageIds).toBeUndefined();
    expect(afterReopen.branch?.conclusionSourceObjectIds).toBeUndefined();

    const plain = await bus.execute({
      meta: meta(),
      command: {
        type: "create_discussion",
        boardId,
        title: "Plain discussion",
      },
    });
    expect(plain.ok).toBe(true);
    if (!plain.ok) return;
    const plainId = String(
      (plain.value.result as { discussionId: string }).discussionId,
    );
    const plainDiscussion = (await runner.run(["discussions"], (tx) =>
      tx.get("discussions", plainId),
    )) as Discussion;
    const plainUpdate = await bus.execute({
      meta: meta(),
      command: {
        type: "update_discussion_branch",
        discussionId: plainId,
        expectedRevision: plainDiscussion.revision,
        patch: { status: "concluded" },
      },
    });
    expect(plainUpdate.ok).toBe(false);
    if (!plainUpdate.ok) {
      expect(plainUpdate.error.code).toBe("VALIDATION_FAILED");
    }
  });

  it("trims history to the newest 500 entries by sequence", async () => {
    const runner = createMemoryRunner();
    const bus = createCommandBus(runner, allCommandHandlers);
    const { workspaceId } = await seedWorkspaceAndBoard(runner);
    const meta = () => ({
      commandId: crypto.randomUUID(),
      actor: { type: "user" as const },
      issuedAt: Date.now(),
    });
    for (let index = 0; index < 505; index += 1) {
      const result = await bus.execute({
        meta: meta(),
        command: {
          type: "create_object",
          workspaceId,
          input: { type: "note", title: `History ${index}`, body: "" },
        },
      });
      expect(result.ok).toBe(true);
    }
    const history = await runner.run(["history"], (tx) =>
      tx.listHistoryMeta(workspaceId),
    );
    expect(history).toHaveLength(500);
    expect(history.map((entry) => entry.sequence)).toEqual(
      Array.from({ length: 500 }, (_, index) => index + 6),
    );
  });

  it("coalesces same edit-session update_object saves into one history entry", async () => {
    const runner = createMemoryRunner();
    const bus = createCommandBus(runner, allCommandHandlers);
    const { workspaceId, boardId } = await seedWorkspaceAndBoard(runner);
    const meta = (groupId?: string) => ({
      commandId: crypto.randomUUID(),
      actor: { type: "user" as const },
      issuedAt: Date.now(),
      ...(groupId ? { historyGroupId: groupId } : {}),
    });
    const placed = await bus.execute({
      meta: meta(),
      command: {
        type: "create_object_and_place",
        workspaceId,
        boardId,
        input: { type: "note", title: "Original", body: "Body" },
        rect: { x: 10, y: 10, width: 200, height: 120 },
      },
    });
    expect(placed.ok).toBe(true);
    if (!placed.ok) return;
    const objectId = String(
      (placed.value.result as { objectId: string }).objectId,
    );
    let object = (await runner.run(["objects"], (tx) =>
      tx.get("objects", objectId),
    )) as KnowledgeObject;
    const groupId = "edit-session-1";

    const first = await bus.execute({
      meta: meta(groupId),
      command: {
        type: "update_object",
        objectId,
        expectedRevision: object.revision,
        patch: { title: "Step 1" },
      },
    });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    object = (await runner.run(["objects"], (tx) =>
      tx.get("objects", objectId),
    )) as KnowledgeObject;
    const second = await bus.execute({
      meta: meta(groupId),
      command: {
        type: "update_object",
        objectId,
        expectedRevision: object.revision,
        patch: { title: "Step 2", body: { format: "markdown", text: "Changed" } },
      },
    });
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.value.historyId).toBe(first.value.historyId);

    object = (await runner.run(["objects"], (tx) =>
      tx.get("objects", objectId),
    )) as KnowledgeObject;
    const third = await bus.execute({
      meta: meta("edit-session-2"),
      command: {
        type: "update_object",
        objectId,
        expectedRevision: object.revision,
        patch: { title: "Another session" },
      },
    });
    expect(third.ok).toBe(true);
    if (!third.ok) return;
    expect(third.value.historyId).not.toBe(first.value.historyId);

    const history = (await runner.run(["history"], (tx) =>
      tx.listHistory(workspaceId),
    )) as HistoryEntry[];
    expect(
      history.filter((entry) => entry.commandType === "update_object"),
    ).toHaveLength(2);

    const undone = await bus.undo(workspaceId);
    expect(undone.ok).toBe(true);
    object = (await runner.run(["objects"], (tx) =>
      tx.get("objects", objectId),
    )) as KnowledgeObject;
    expect(object.title).toBe("Step 2");
    expect(object.body.text).toBe("Changed");

    expect((await bus.undo(workspaceId)).ok).toBe(true);
    object = (await runner.run(["objects"], (tx) =>
      tx.get("objects", objectId),
    )) as KnowledgeObject;
    expect(object.title).toBe("Original");
    expect(object.body.text).toBe("Body");

    expect((await bus.redo(workspaceId)).ok).toBe(true);
    object = (await runner.run(["objects"], (tx) =>
      tx.get("objects", objectId),
    )) as KnowledgeObject;
    expect(object.title).toBe("Step 2");
    expect(object.body.text).toBe("Changed");
  });

  it("accepts a stale observedBoardRevision as audit context without gating apply", async () => {
    const runner = createMemoryRunner();
    const bus = createCommandBus(runner, allCommandHandlers);
    const { workspaceId, boardId } = await seedWorkspaceAndBoard(runner);
    const board = (await runner.run(["boards"], (tx) =>
      tx.get("boards", boardId),
    ))!;
    const created = await bus.execute({
      meta: {
        commandId: crypto.randomUUID(),
        actor: { type: "user" },
        issuedAt: Date.now(),
      },
      command: {
        type: "create_object",
        workspaceId,
        input: { type: "note", title: "Draft context", body: "body" },
      },
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const objectId = String(
      (created.value.result as { objectId: string }).objectId,
    );
    const object = (await runner.run(["objects"], (tx) =>
      tx.get("objects", objectId),
    )) as KnowledgeObject;
    const discussion = await bus.execute({
      meta: {
        commandId: crypto.randomUUID(),
        actor: { type: "user" },
        issuedAt: Date.now(),
      },
      command: {
        type: "create_discussion",
        boardId,
        title: "Observed board revision",
      },
    });
    expect(discussion.ok).toBe(true);
    if (!discussion.ok) return;
    const discussionId = String(
      (discussion.value.result as { discussionId: string }).discussionId,
    );
    const proposal = await bus.execute({
      meta: {
        commandId: crypto.randomUUID(),
        actor: { type: "user" },
        issuedAt: Date.now(),
      },
      command: {
        type: "create_discussion_proposal",
        discussionId,
        draft: {
          schemaVersion: 1,
          summary: "Stale board metadata revision is provenance only",
          response: "",
          operations: [
            {
              opId: "update",
              type: "update_object",
              target: { kind: "existing", objectId },
              patch: { tags: ["audited"] },
            },
          ],
        },
        observedBoardRevision: "stale-board-metadata-revision",
        baseObjectRevisions: [
          { objectId, revision: object.revision },
        ],
      },
    });
    expect(proposal.ok).toBe(true);
    if (!proposal.ok) return;
    expect(board.revision).not.toBe("stale-board-metadata-revision");
    const proposalId = String(
      (proposal.value.result as { proposalId: string }).proposalId,
    );
    expect(
      (
        (await runner.run(["proposals"], (tx) =>
          tx.get("proposals", proposalId),
        )) as AIProposalRecord
      ).observedBoardRevision,
    ).toBe("stale-board-metadata-revision");
    const applied = await bus.execute({
      meta: {
        commandId: crypto.randomUUID(),
        actor: { type: "user" },
        issuedAt: Date.now(),
      },
      command: {
        type: "apply_proposal",
        proposalId,
        operationIds: ["update"],
      },
    });
    expect(applied.ok).toBe(true);
  });

  it("appends an idempotent completed assistant answer to a discussion", async () => {
    const runner = createMemoryRunner();
    const bus = createCommandBus(runner, allCommandHandlers);
    const { workspaceId, boardId } = await seedWorkspaceAndBoard(runner);
    const meta = () => ({
      commandId: crypto.randomUUID(),
      actor: { type: "user" as const },
      issuedAt: Date.now(),
    });
    const discussion = await bus.execute({
      meta: meta(),
      command: {
        type: "create_discussion",
        boardId,
        title: "Research answer discussion",
      },
    });
    expect(discussion.ok).toBe(true);
    if (!discussion.ok) return;
    const discussionId = String(
      (discussion.value.result as { discussionId: string }).discussionId,
    );
    const requestId = `agent-run:${crypto.randomUUID()}`;
    const first = await bus.execute({
      meta: meta(),
      command: {
        type: "append_assistant_answer",
        discussionId,
        requestId,
        content: "  Research answer from a completed run.  ",
        provider: "pi",
        model: "weave-model",
      },
    });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const messageId = String(
      (first.value.result as { messageId: string }).messageId,
    );
    expect(first.value.result).toMatchObject({
      messageId,
      discussionId,
      workspaceId,
      reused: false,
    });
    const message = (await runner.run(["messages"], (tx) =>
      tx.get("messages", messageId),
    )) as AssistantMessage;
    expect(message).toMatchObject({
      id: messageId,
      workspaceId,
      discussionId,
      requestId,
      role: "assistant",
      status: "complete",
      content: "Research answer from a completed run.",
      provider: "pi",
      model: "weave-model",
      proposalId: null,
    });

    const replay = await bus.execute({
      meta: meta(),
      command: {
        type: "append_assistant_answer",
        discussionId,
        requestId,
        content: "Different content should not replace the answer.",
      },
    });
    expect(replay.ok).toBe(true);
    if (!replay.ok) return;
    expect(replay.value.result).toMatchObject({
      messageId,
      discussionId,
      workspaceId,
      reused: true,
    });
    const stored = (await runner.run(["messages"], (tx) =>
      tx.get("messages", messageId),
    )) as AssistantMessage;
    expect(stored.content).toBe("Research answer from a completed run.");
    expect(stored.revision).toBe(message.revision);

    const streamingRequestId = "streaming-answer-request";
    const streaming = await bus.execute({
      meta: meta(),
      command: {
        type: "start_assistant_turn",
        discussionId,
        requestId: streamingRequestId,
      },
    });
    expect(streaming.ok).toBe(true);
    const collision = await bus.execute({
      meta: meta(),
      command: {
        type: "append_assistant_answer",
        discussionId,
        requestId: streamingRequestId,
        content: "Should not complete a streaming turn",
      },
    });
    expect(collision.ok).toBe(false);
    if (!collision.ok) {
      expect(collision.error.code).toBe("VALIDATION_FAILED");
    }
  });
});
