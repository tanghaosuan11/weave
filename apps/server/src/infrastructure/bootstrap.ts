import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import {
  repairLegacyObjectDetails,
  type Board,
  type KnowledgeObject,
  type Workspace,
} from "@thinking/core";
import type { AppDb } from "./db/client.js";
import * as tables from "./db/schema.js";

export async function ensureDefaultWorkspace(db: AppDb): Promise<{
  workspace: Workspace;
  board: Board;
}> {
  const existing = db.select().from(tables.workspaces).all()[0];
  if (existing) {
    const workspace = JSON.parse(existing.payload) as Workspace;
    const boardRow = db
      .select()
      .from(tables.boards)
      .where(eq(tables.boards.workspaceId, workspace.id))
      .all()[0];
    if (boardRow) {
      return { workspace, board: JSON.parse(boardRow.payload) as Board };
    }
    const board = createBoardRecord(workspace.id, "Main Board");
    insertBoard(db, board);
    return { workspace, board };
  }

  const now = Date.now();
  const id = randomUUID();
  const workspace: Workspace = {
    id,
    workspaceId: id,
    name: "My Thinking Space",
    description: "SQLite-backed workspace",
    createdAt: now,
    updatedAt: now,
    revision: randomUUID(),
  };
  db.insert(tables.workspaces)
    .values({
      id: workspace.id,
      updatedAt: workspace.updatedAt,
      payload: JSON.stringify(workspace),
    })
    .run();
  const board = createBoardRecord(workspace.id, "Main Board");
  insertBoard(db, board);
  return { workspace, board };
}

function createBoardRecord(workspaceId: string, title: string): Board {
  const now = Date.now();
  return {
    id: randomUUID(),
    workspaceId,
    title,
    createdAt: now,
    updatedAt: now,
    revision: randomUUID(),
  };
}

function insertBoard(db: AppDb, board: Board) {
  db.insert(tables.boards)
    .values({
      id: board.id,
      workspaceId: board.workspaceId,
      updatedAt: board.updatedAt,
      payload: JSON.stringify(board),
    })
    .run();
}

/**
 * One-time, idempotent repair for typed objects persisted with `kind: "none"`.
 * Non-default statuses were already lost when the object was created; this
 * only restores the documented default for each type.
 */
export function normalizeLegacyObjectDetails(db: AppDb): number {
  const rows = db.select().from(tables.objects).all();
  let repaired = 0;
  for (const row of rows) {
    const object = JSON.parse(row.payload) as KnowledgeObject;
    const result = repairLegacyObjectDetails(object);
    if (!result.changed) continue;
    db.update(tables.objects)
      .set({ payload: JSON.stringify(result.object) })
      .where(eq(tables.objects.id, row.id))
      .run();
    repaired += 1;
  }
  return repaired;
}

export function recoverStreamingMessages(db: AppDb): void {
  const rows = db.select().from(tables.messages).all();
  for (const row of rows) {
    const message = JSON.parse(row.payload) as {
      role: string;
      status?: string;
      revision: string;
      updatedAt: number;
      [key: string]: unknown;
    };
    if (message.role === "assistant" && message.status === "streaming") {
      const next = {
        ...message,
        status: "error",
        errorCode: "STREAM_INTERRUPTED",
        updatedAt: Date.now(),
        revision: randomUUID(),
      };
      db.update(tables.messages)
        .set({ payload: JSON.stringify(next) })
        .where(eq(tables.messages.id, row.id))
        .run();
    }
  }
}
