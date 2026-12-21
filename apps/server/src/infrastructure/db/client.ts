import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import * as schema from "./schema.js";

const defaultPath = path.resolve(
  process.env.WEAVE_DB_PATH ??
    path.join(process.cwd(), "data", "weave.sqlite"),
);

export type SqliteDb = Database.Database;

/** Tables created by migrate(). Kept here so smoke tests stay in sync with DDL. */
export const MIGRATED_TABLES = [
  "workspaces",
  "boards",
  "objects",
  "relations",
  "placements",
  "sections",
  "board_view_states",
  "discussions",
  "discussion_outcomes",
  "decisions",
  "messages",
  "proposals",
  "history",
  "attachments",
  "context_resolutions",
  "answer_audit_jobs",
] as const;

export function openDatabase(dbPath = defaultPath): {
  sqlite: SqliteDb;
  db: ReturnType<typeof drizzle<typeof schema>>;
  dbPath: string;
} {
  const memory = dbPath === ":memory:" || dbPath.includes("mode=memory");
  if (!memory) {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const sqlite = new Database(dbPath);
  if (!memory) {
    sqlite.pragma("journal_mode = WAL");
  }
  sqlite.pragma("foreign_keys = ON");
  const db = drizzle(sqlite, { schema });
  migrate(sqlite);
  return { sqlite, db, dbPath };
}

export function listUserTables(sqlite: SqliteDb): string[] {
  const rows = sqlite
    .prepare(
      `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`,
    )
    .all() as Array<{ name: string }>;
  return rows.map((row) => row.name);
}

function migrate(sqlite: SqliteDb) {
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS workspaces (
      id TEXT PRIMARY KEY NOT NULL,
      updated_at INTEGER NOT NULL,
      payload TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS workspaces_updated_at_idx ON workspaces(updated_at);

    CREATE TABLE IF NOT EXISTS boards (
      id TEXT PRIMARY KEY NOT NULL,
      workspace_id TEXT NOT NULL,
      updated_at INTEGER NOT NULL,
      payload TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS boards_workspace_idx ON boards(workspace_id);
    CREATE INDEX IF NOT EXISTS boards_workspace_updated_idx ON boards(workspace_id, updated_at);

    CREATE TABLE IF NOT EXISTS objects (
      id TEXT PRIMARY KEY NOT NULL,
      workspace_id TEXT NOT NULL,
      type TEXT NOT NULL,
      updated_at INTEGER NOT NULL,
      payload TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS objects_workspace_idx ON objects(workspace_id);
    CREATE INDEX IF NOT EXISTS objects_workspace_type_idx ON objects(workspace_id, type);

    CREATE TABLE IF NOT EXISTS relations (
      id TEXT PRIMARY KEY NOT NULL,
      workspace_id TEXT NOT NULL,
      source_object_id TEXT NOT NULL,
      target_object_id TEXT NOT NULL,
      type TEXT NOT NULL,
      payload TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS relations_source_idx ON relations(workspace_id, source_object_id);
    CREATE INDEX IF NOT EXISTS relations_target_idx ON relations(workspace_id, target_object_id);
    CREATE UNIQUE INDEX IF NOT EXISTS relations_unique_idx ON relations(workspace_id, source_object_id, target_object_id, type);

    CREATE TABLE IF NOT EXISTS placements (
      id TEXT PRIMARY KEY NOT NULL,
      workspace_id TEXT NOT NULL,
      board_id TEXT NOT NULL,
      object_id TEXT NOT NULL,
      section_id TEXT,
      updated_at INTEGER NOT NULL,
      payload TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS placements_board_idx ON placements(board_id);
    CREATE INDEX IF NOT EXISTS placements_object_idx ON placements(object_id);
    CREATE INDEX IF NOT EXISTS placements_section_idx ON placements(section_id);
    CREATE UNIQUE INDEX IF NOT EXISTS placements_board_object_uidx ON placements(board_id, object_id);

    CREATE TABLE IF NOT EXISTS sections (
      id TEXT PRIMARY KEY NOT NULL,
      workspace_id TEXT NOT NULL,
      board_id TEXT NOT NULL,
      updated_at INTEGER NOT NULL,
      payload TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS sections_board_idx ON sections(board_id);

    CREATE TABLE IF NOT EXISTS board_view_states (
      board_id TEXT PRIMARY KEY NOT NULL,
      updated_at INTEGER NOT NULL,
      payload TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS discussions (
      id TEXT PRIMARY KEY NOT NULL,
      workspace_id TEXT NOT NULL,
      board_id TEXT NOT NULL,
      updated_at INTEGER NOT NULL,
      payload TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS discussions_board_idx ON discussions(board_id);

    CREATE TABLE IF NOT EXISTS discussion_outcomes (
      id TEXT PRIMARY KEY NOT NULL,
      workspace_id TEXT NOT NULL,
      discussion_id TEXT NOT NULL,
      capture_key TEXT NOT NULL,
      kind TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      payload TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS discussion_outcomes_capture_uidx
      ON discussion_outcomes(discussion_id, capture_key);
    CREATE INDEX IF NOT EXISTS discussion_outcomes_discussion_idx
      ON discussion_outcomes(discussion_id, created_at);
    CREATE INDEX IF NOT EXISTS discussion_outcomes_workspace_status_idx
      ON discussion_outcomes(workspace_id, status);

    CREATE TABLE IF NOT EXISTS decisions (
      id TEXT PRIMARY KEY NOT NULL,
      workspace_id TEXT NOT NULL,
      board_id TEXT NOT NULL,
      primary_discussion_id TEXT NOT NULL,
      updated_at INTEGER NOT NULL,
      payload TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS decisions_board_idx
      ON decisions(board_id, updated_at);
    CREATE INDEX IF NOT EXISTS decisions_discussion_idx
      ON decisions(primary_discussion_id);

    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY NOT NULL,
      workspace_id TEXT NOT NULL,
      discussion_id TEXT NOT NULL,
      request_id TEXT,
      created_at INTEGER NOT NULL,
      payload TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS messages_discussion_idx ON messages(discussion_id, created_at);
    CREATE INDEX IF NOT EXISTS messages_request_idx ON messages(discussion_id, request_id);

    CREATE TABLE IF NOT EXISTS proposals (
      id TEXT PRIMARY KEY NOT NULL,
      workspace_id TEXT NOT NULL,
      board_id TEXT NOT NULL,
      discussion_id TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      payload TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS proposals_discussion_idx ON proposals(discussion_id, created_at);
    CREATE INDEX IF NOT EXISTS proposals_board_status_idx ON proposals(board_id, status);

    CREATE TABLE IF NOT EXISTS history (
      id TEXT PRIMARY KEY NOT NULL,
      workspace_id TEXT NOT NULL,
      board_id TEXT,
      created_at INTEGER NOT NULL,
      group_id TEXT,
      payload TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS history_workspace_created_idx ON history(workspace_id, created_at);
    CREATE INDEX IF NOT EXISTS history_board_created_idx ON history(board_id, created_at);

    CREATE TABLE IF NOT EXISTS attachments (
      id TEXT PRIMARY KEY NOT NULL,
      workspace_id TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      payload TEXT NOT NULL,
      bytes BLOB
    );
    CREATE INDEX IF NOT EXISTS attachments_workspace_idx ON attachments(workspace_id);

    CREATE TABLE IF NOT EXISTS context_resolutions (
      request_hash TEXT PRIMARY KEY NOT NULL,
      context_hash TEXT NOT NULL,
      board_id TEXT NOT NULL,
      discussion_id TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      payload TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS context_resolutions_context_idx ON context_resolutions(context_hash);
    CREATE INDEX IF NOT EXISTS context_resolutions_discussion_idx ON context_resolutions(discussion_id, created_at);

    CREATE TABLE IF NOT EXISTS answer_audit_jobs (
      message_id TEXT PRIMARY KEY NOT NULL,
      workspace_id TEXT NOT NULL,
      discussion_id TEXT NOT NULL,
      board_id TEXT NOT NULL,
      status TEXT NOT NULL,
      updated_at INTEGER NOT NULL,
      payload TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS answer_audit_jobs_discussion_idx ON answer_audit_jobs(discussion_id, updated_at);
    CREATE INDEX IF NOT EXISTS answer_audit_jobs_status_idx ON answer_audit_jobs(status);
  `);
}

export type AppDb = ReturnType<typeof openDatabase>["db"];
export type Sqlite = SqliteDb;
