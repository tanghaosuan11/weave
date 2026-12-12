import { describe, expect, it } from "vitest";
import { createCommandBus } from "./bus.js";
import { allCommandHandlers } from "./handlers/index.js";
import type {
  DatabaseRecord,
  TableName,
  TransactionContext,
  TransactionRunner,
} from "../ports/transaction.js";
import type { BoardPlacement, KnowledgeObject, Relation } from "../../index.js";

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
    async findMessageByRequestId() {
      return undefined;
    },
    async listHistory(workspaceId) {
      return [...ensure("history").values()].filter(
        (h) => (h as { workspaceId: string }).workspaceId === workspaceId,
      ) as never[];
    },
    async listObjectsByIds(ids) {
      return ids
        .map((id) => ensure("objects").get(id))
        .filter(Boolean) as KnowledgeObject[];
    },
  });

  return {
    async run(_tables, fn) {
      return fn(makeTx());
    },
  };
}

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
});
