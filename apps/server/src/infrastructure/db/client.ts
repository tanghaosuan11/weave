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
  "decision_analysis_runs",
  "messages",
  "proposals",
  "history",
  "audit_events",
  "entity_changes",
  "attachments",
  "context_resolutions",
  "answer_audit_jobs",
  "agent_runs",
  "agent_tool_invocations",
  "agent_session_operations",
] as const;

export function openDatabase(dbPath = defaultPath): {
  sqlite: SqliteDb;
  db: ReturnType<typeof drizzle<typeof schema>>;
  dbPath: string;
  readSqlite: SqliteDb;
  readDb: ReturnType<typeof drizzle<typeof schema>>;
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
  sqlite.pragma("busy_timeout = 5000");
  const db = drizzle(sqlite, { schema });
  migrate(sqlite);

  let readSqlite = sqlite;
  let readDb = db;
  if (!memory) {
    readSqlite = new Database(dbPath);
    readSqlite.pragma("query_only = ON");
    readSqlite.pragma("busy_timeout = 5000");
    readDb = drizzle(readSqlite, { schema });
  }
  return { sqlite, db, dbPath, readSqlite, readDb };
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

    CREATE TABLE IF NOT EXISTS decision_analysis_runs (
      id TEXT PRIMARY KEY NOT NULL,
      decision_id TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      payload TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS decision_analysis_runs_decision_idx
      ON decision_analysis_runs(decision_id, created_at);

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
      sequence INTEGER,
      status TEXT,
      group_id TEXT,
      payload TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS history_workspace_created_idx ON history(workspace_id, created_at);
    CREATE INDEX IF NOT EXISTS history_board_created_idx ON history(board_id, created_at);

    CREATE TABLE IF NOT EXISTS audit_events (
      id TEXT PRIMARY KEY NOT NULL,
      workspace_id TEXT NOT NULL,
      board_id TEXT,
      kind TEXT NOT NULL,
      command_type TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      payload TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS audit_events_workspace_created_idx ON audit_events(workspace_id, created_at);

    CREATE TABLE IF NOT EXISTS entity_changes (
      id TEXT PRIMARY KEY NOT NULL,
      workspace_id TEXT NOT NULL,
      board_id TEXT,
      entity_table TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      command_id TEXT NOT NULL,
      command_type TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      payload TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS entity_changes_workspace_created_idx ON entity_changes(workspace_id, created_at);
    CREATE INDEX IF NOT EXISTS entity_changes_entity_created_idx ON entity_changes(entity_table, entity_id, created_at);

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

    CREATE TABLE IF NOT EXISTS agent_runs (
      id TEXT PRIMARY KEY NOT NULL,
      workspace_id TEXT NOT NULL,
      board_id TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      payload TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS agent_runs_workspace_created_idx ON agent_runs(workspace_id, created_at);
    CREATE INDEX IF NOT EXISTS agent_runs_board_updated_idx ON agent_runs(board_id, updated_at);

    CREATE TABLE IF NOT EXISTS agent_tool_invocations (
      id TEXT PRIMARY KEY NOT NULL,
      run_id TEXT NOT NULL,
      workspace_id TEXT NOT NULL,
      board_id TEXT NOT NULL,
      tool_id TEXT NOT NULL,
      status TEXT NOT NULL,
      started_at INTEGER NOT NULL,
      finished_at INTEGER,
      payload TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS agent_tool_invocations_run_started_idx ON agent_tool_invocations(run_id, started_at);
    CREATE INDEX IF NOT EXISTS agent_tool_invocations_workspace_started_idx ON agent_tool_invocations(workspace_id, started_at);

    CREATE TABLE IF NOT EXISTS agent_session_operations (
      id TEXT PRIMARY KEY NOT NULL,
      session_ref TEXT NOT NULL,
      operation TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      payload TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS agent_session_operations_ref_created_idx ON agent_session_operations(session_ref, created_at);
    CREATE INDEX IF NOT EXISTS agent_session_operations_operation_status_idx ON agent_session_operations(operation, status);
  `);
  migrateHistoryMetadata(sqlite);
  migrateDecisionAnalysisRuns(sqlite);
}

function migrateDecisionAnalysisRuns(sqlite: SqliteDb) {
  const rows = sqlite
    .prepare(`SELECT id, payload FROM decisions`)
    .all() as Array<{ id: string; payload: string }>;
  const insertRun = sqlite.prepare(
    `INSERT OR IGNORE INTO decision_analysis_runs
       (id, decision_id, created_at, payload)
     VALUES (?, ?, ?, ?)`,
  );
  const updateDecision = sqlite.prepare(
    `UPDATE decisions SET payload = ? WHERE id = ?`,
  );
  for (const row of rows) {
    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(row.payload) as Record<string, unknown>;
    } catch {
      continue;
    }
    if (!Object.prototype.hasOwnProperty.call(payload, "analysisRuns")) {
      continue;
    }
    const runs = Array.isArray(payload.analysisRuns)
      ? (payload.analysisRuns as Array<Record<string, unknown>>)
      : [];
    for (const run of runs) {
      if (!run || typeof run.id !== "string") continue;
      insertRun.run(
        run.id,
        typeof run.decisionId === "string" ? run.decisionId : row.id,
        typeof run.createdAt === "number" ? run.createdAt : Date.now(),
        JSON.stringify(run),
      );
    }
    const { analysisRuns: _analysisRuns, ...rest } = payload;
    updateDecision.run(JSON.stringify(rest), row.id);
  }
}

function migrateHistoryMetadata(sqlite: SqliteDb) {
  const columns = sqlite
    .prepare(`PRAGMA table_info(history)`)
    .all() as Array<{ name: string }>;
  const names = new Set(columns.map((column) => column.name));
  if (!names.has("sequence")) {
    sqlite.exec("ALTER TABLE history ADD COLUMN sequence INTEGER");
  }
  if (!names.has("status")) {
    sqlite.exec("ALTER TABLE history ADD COLUMN status TEXT");
  }
  sqlite.exec(
    "CREATE UNIQUE INDEX IF NOT EXISTS history_workspace_sequence_uidx ON history(workspace_id, sequence)",
  );

  const rows = sqlite
    .prepare(
      `SELECT rowid AS row_id, id, workspace_id, created_at, sequence, status, payload
       FROM history
       ORDER BY workspace_id, created_at, rowid`,
    )
    .all() as Array<{
    row_id: number;
    id: string;
    workspace_id: string;
    created_at: number;
    sequence: number | null;
    status: string | null;
    payload: string;
  }>;
  const nextByWorkspace = new Map<string, number>();
  const update = sqlite.prepare(
    `UPDATE history SET sequence = ?, status = ?, payload = ? WHERE rowid = ?`,
  );
  for (const row of rows) {
    let payload: Record<string, unknown> = {};
    try {
      payload = JSON.parse(row.payload) as Record<string, unknown>;
    } catch {
      payload = {};
    }
    let next = nextByWorkspace.get(row.workspace_id);
    if (next === undefined) {
      const maxRow = sqlite
        .prepare(
          `SELECT MAX(sequence) AS max_sequence FROM history WHERE workspace_id = ?`,
        )
        .get(row.workspace_id) as { max_sequence: number | null };
      next = (maxRow.max_sequence ?? 0) + 1;
    }
    let sequence = row.sequence;
    if (sequence == null) {
      sequence = next;
      nextByWorkspace.set(row.workspace_id, sequence + 1);
    } else {
      nextByWorkspace.set(
        row.workspace_id,
        Math.max(next, sequence + 1),
      );
    }
    const status =
      row.status ??
      (payload.status === "undone" ? "undone" : "applied");
    const nextPayload = {
      ...payload,
      sequence,
      status,
    };
    update.run(sequence, status, JSON.stringify(nextPayload), row.row_id);
  }
}

export type AppDb = ReturnType<typeof openDatabase>["db"];
export type Sqlite = SqliteDb;
