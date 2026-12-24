import {
  integer,
  sqliteTable,
  text,
  uniqueIndex,
  index,
  blob,
} from "drizzle-orm/sqlite-core";

/** All domain rows are stored as JSON text in `payload` for flexibility with union types.
 * Indexed columns are duplicated for query performance and uniqueness constraints.
 */
export const workspaces = sqliteTable(
  "workspaces",
  {
    id: text("id").primaryKey(),
    updatedAt: integer("updated_at").notNull(),
    payload: text("payload").notNull(),
  },
  (t) => [index("workspaces_updated_at_idx").on(t.updatedAt)],
);

export const boards = sqliteTable(
  "boards",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id").notNull(),
    updatedAt: integer("updated_at").notNull(),
    payload: text("payload").notNull(),
  },
  (t) => [
    index("boards_workspace_idx").on(t.workspaceId),
    index("boards_workspace_updated_idx").on(t.workspaceId, t.updatedAt),
  ],
);

export const objects = sqliteTable(
  "objects",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id").notNull(),
    type: text("type").notNull(),
    updatedAt: integer("updated_at").notNull(),
    payload: text("payload").notNull(),
  },
  (t) => [
    index("objects_workspace_idx").on(t.workspaceId),
    index("objects_workspace_type_idx").on(t.workspaceId, t.type),
  ],
);

export const relations = sqliteTable(
  "relations",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id").notNull(),
    sourceObjectId: text("source_object_id").notNull(),
    targetObjectId: text("target_object_id").notNull(),
    type: text("type").notNull(),
    payload: text("payload").notNull(),
  },
  (t) => [
    index("relations_source_idx").on(t.workspaceId, t.sourceObjectId),
    index("relations_target_idx").on(t.workspaceId, t.targetObjectId),
    uniqueIndex("relations_unique_idx").on(
      t.workspaceId,
      t.sourceObjectId,
      t.targetObjectId,
      t.type,
    ),
  ],
);

export const placements = sqliteTable(
  "placements",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id").notNull(),
    boardId: text("board_id").notNull(),
    objectId: text("object_id").notNull(),
    sectionId: text("section_id"),
    updatedAt: integer("updated_at").notNull(),
    payload: text("payload").notNull(),
  },
  (t) => [
    index("placements_board_idx").on(t.boardId),
    index("placements_object_idx").on(t.objectId),
    index("placements_section_idx").on(t.sectionId),
    uniqueIndex("placements_board_object_uidx").on(t.boardId, t.objectId),
  ],
);

export const sections = sqliteTable(
  "sections",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id").notNull(),
    boardId: text("board_id").notNull(),
    updatedAt: integer("updated_at").notNull(),
    payload: text("payload").notNull(),
  },
  (t) => [index("sections_board_idx").on(t.boardId)],
);

export const boardViewStates = sqliteTable("board_view_states", {
  boardId: text("board_id").primaryKey(),
  updatedAt: integer("updated_at").notNull(),
  payload: text("payload").notNull(),
});

export const discussions = sqliteTable(
  "discussions",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id").notNull(),
    boardId: text("board_id").notNull(),
    updatedAt: integer("updated_at").notNull(),
    payload: text("payload").notNull(),
  },
  (t) => [index("discussions_board_idx").on(t.boardId)],
);

export const discussionOutcomes = sqliteTable(
  "discussion_outcomes",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id").notNull(),
    discussionId: text("discussion_id").notNull(),
    captureKey: text("capture_key").notNull(),
    kind: text("kind").notNull(),
    status: text("status").notNull(),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
    payload: text("payload").notNull(),
  },
  (t) => [
    uniqueIndex("discussion_outcomes_capture_uidx").on(
      t.discussionId,
      t.captureKey,
    ),
    index("discussion_outcomes_discussion_idx").on(
      t.discussionId,
      t.createdAt,
    ),
    index("discussion_outcomes_workspace_status_idx").on(
      t.workspaceId,
      t.status,
    ),
  ],
);

export const decisions = sqliteTable(
  "decisions",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id").notNull(),
    boardId: text("board_id").notNull(),
    primaryDiscussionId: text("primary_discussion_id").notNull(),
    updatedAt: integer("updated_at").notNull(),
    payload: text("payload").notNull(),
  },
  (t) => [
    index("decisions_board_idx").on(t.boardId, t.updatedAt),
    index("decisions_discussion_idx").on(t.primaryDiscussionId),
  ],
);

export const decisionAnalysisRuns = sqliteTable(
  "decision_analysis_runs",
  {
    id: text("id").primaryKey(),
    decisionId: text("decision_id").notNull(),
    createdAt: integer("created_at").notNull(),
    payload: text("payload").notNull(),
  },
  (t) => [
    index("decision_analysis_runs_decision_idx").on(
      t.decisionId,
      t.createdAt,
    ),
  ],
);

export const messages = sqliteTable(
  "messages",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id").notNull(),
    discussionId: text("discussion_id").notNull(),
    requestId: text("request_id"),
    createdAt: integer("created_at").notNull(),
    payload: text("payload").notNull(),
  },
  (t) => [
    index("messages_discussion_idx").on(t.discussionId, t.createdAt),
    index("messages_request_idx").on(t.discussionId, t.requestId),
  ],
);

export const proposals = sqliteTable(
  "proposals",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id").notNull(),
    boardId: text("board_id").notNull(),
    discussionId: text("discussion_id").notNull(),
    status: text("status").notNull(),
    createdAt: integer("created_at").notNull(),
    payload: text("payload").notNull(),
  },
  (t) => [
    index("proposals_discussion_idx").on(t.discussionId, t.createdAt),
    index("proposals_board_status_idx").on(t.boardId, t.status),
  ],
);

export const auditEvents = sqliteTable(
  "audit_events",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id").notNull(),
    boardId: text("board_id"),
    kind: text("kind").notNull(),
    commandType: text("command_type").notNull(),
    createdAt: integer("created_at").notNull(),
    payload: text("payload").notNull(),
  },
  (t) => [
    index("audit_events_workspace_created_idx").on(
      t.workspaceId,
      t.createdAt,
    ),
  ],
);

export const entityChanges = sqliteTable(
  "entity_changes",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id").notNull(),
    boardId: text("board_id"),
    entityTable: text("entity_table").notNull(),
    entityId: text("entity_id").notNull(),
    commandId: text("command_id").notNull(),
    commandType: text("command_type").notNull(),
    createdAt: integer("created_at").notNull(),
    payload: text("payload").notNull(),
  },
  (t) => [
    index("entity_changes_workspace_created_idx").on(
      t.workspaceId,
      t.createdAt,
    ),
    index("entity_changes_entity_created_idx").on(
      t.entityTable,
      t.entityId,
      t.createdAt,
    ),
  ],
);

export const history = sqliteTable(
  "history",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id").notNull(),
    boardId: text("board_id"),
    createdAt: integer("created_at").notNull(),
    sequence: integer("sequence"),
    status: text("status"),
    groupId: text("group_id"),
    payload: text("payload").notNull(),
  },
  (t) => [
    index("history_workspace_created_idx").on(t.workspaceId, t.createdAt),
    index("history_board_created_idx").on(t.boardId, t.createdAt),
    uniqueIndex("history_workspace_sequence_uidx").on(
      t.workspaceId,
      t.sequence,
    ),
  ],
);

export const attachments = sqliteTable(
  "attachments",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id").notNull(),
    mimeType: text("mime_type").notNull(),
    createdAt: integer("created_at").notNull(),
    payload: text("payload").notNull(),
    bytes: blob("bytes", { mode: "buffer" }),
  },
  (t) => [index("attachments_workspace_idx").on(t.workspaceId)],
);

export const contextResolutions = sqliteTable(
  "context_resolutions",
  {
    requestHash: text("request_hash").primaryKey(),
    contextHash: text("context_hash").notNull(),
    boardId: text("board_id").notNull(),
    discussionId: text("discussion_id").notNull(),
    createdAt: integer("created_at").notNull(),
    payload: text("payload").notNull(),
  },
  (t) => [
    index("context_resolutions_context_idx").on(t.contextHash),
    index("context_resolutions_discussion_idx").on(
      t.discussionId,
      t.createdAt,
    ),
  ],
);

export const answerAuditJobs = sqliteTable(
  "answer_audit_jobs",
  {
    messageId: text("message_id").primaryKey(),
    workspaceId: text("workspace_id").notNull(),
    discussionId: text("discussion_id").notNull(),
    boardId: text("board_id").notNull(),
    status: text("status").notNull(),
    updatedAt: integer("updated_at").notNull(),
    payload: text("payload").notNull(),
  },
  (t) => [
    index("answer_audit_jobs_discussion_idx").on(
      t.discussionId,
      t.updatedAt,
    ),
    index("answer_audit_jobs_status_idx").on(t.status),
  ],
);

export const agentRuns = sqliteTable(
  "agent_runs",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id").notNull(),
    boardId: text("board_id").notNull(),
    status: text("status").notNull(),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
    payload: text("payload").notNull(),
  },
  (t) => [
    index("agent_runs_workspace_created_idx").on(
      t.workspaceId,
      t.createdAt,
    ),
    index("agent_runs_board_updated_idx").on(t.boardId, t.updatedAt),
  ],
);

export const agentToolInvocations = sqliteTable(
  "agent_tool_invocations",
  {
    id: text("id").primaryKey(),
    runId: text("run_id").notNull(),
    workspaceId: text("workspace_id").notNull(),
    boardId: text("board_id").notNull(),
    toolId: text("tool_id").notNull(),
    status: text("status").notNull(),
    startedAt: integer("started_at").notNull(),
    finishedAt: integer("finished_at"),
    payload: text("payload").notNull(),
  },
  (t) => [
    index("agent_tool_invocations_run_started_idx").on(
      t.runId,
      t.startedAt,
    ),
    index("agent_tool_invocations_workspace_started_idx").on(
      t.workspaceId,
      t.startedAt,
    ),
  ],
);

export const agentSessionOperations = sqliteTable(
  "agent_session_operations",
  {
    id: text("id").primaryKey(),
    sessionRef: text("session_ref").notNull(),
    operation: text("operation").notNull(),
    status: text("status").notNull(),
    createdAt: integer("created_at").notNull(),
    payload: text("payload").notNull(),
  },
  (t) => [
    index("agent_session_operations_ref_created_idx").on(
      t.sessionRef,
      t.createdAt,
    ),
    index("agent_session_operations_operation_status_idx").on(
      t.operation,
      t.status,
    ),
  ],
);

export const schema = {
  workspaces,
  boards,
  objects,
  relations,
  placements,
  sections,
  boardViewStates,
  discussions,
  discussionOutcomes,
  decisions,
  decisionAnalysisRuns,
  messages,
  proposals,
  history,
  auditEvents,
  entityChanges,
  attachments,
  contextResolutions,
  answerAuditJobs,
  agentRuns,
  agentToolInvocations,
  agentSessionOperations,
};

export type Schema = typeof schema;
