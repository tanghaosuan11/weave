import type {
  Actor,
  BoardId,
  DiscussionId,
  MessageId,
  ObjectId,
  WorkspaceId,
} from "@thinking/core";
import type { ZodType } from "zod";
import type {
  AgentPriorResearchResultSnapshot,
  AgentResearchResultV1,
} from "./research-result.js";

export type {
  AgentPriorResearchEvidenceLinkProjection,
  AgentPriorResearchFindingProjection,
  AgentPriorResearchResultProjection,
  AgentPriorResearchResultSnapshot,
  AgentResearchEvidenceLink,
  AgentResearchEvidenceRelation,
  AgentResearchEvidenceSufficiency,
  AgentResearchFinding,
  AgentResearchFindingBasis,
  AgentResearchResultV1,
} from "./research-result.js";

export type AgentRunStatus =
  | "running"
  | "completed"
  | "failed"
  | "cancelled"
  | "waiting_for_reconciliation";

export type AgentLocalWorkspaceApproval =
  | { kind: "local_workspace_read_only"; approvedAt: number }
  | { kind: "authorization_required" };

export type AgentResourceScope =
  | { kind: "board"; boardId: BoardId }
  | {
      kind: "repository";
      id: string;
      /** Allowed refs (branches/tags/commits). Defaults to ["main"]. */
      refs?: string[];
      /** Optional allowed path prefixes inside the repository. */
      paths?: string[];
    }
  | {
      kind: "local_workspace";
      /** Logical workspace id exposed to the model instead of the local path. */
      id: string;
      /** Server-resolved canonical root path; never shown to the model or public API/export. */
      root?: string;
      /** Optional allowed relative path prefixes inside the workspace. */
      paths?: string[];
      approval: AgentLocalWorkspaceApproval;
    }
  | { kind: "web"; domain?: string };

/**
 * Immutable definition of one research request. Runtime/model/provider details
 * belong to the execution attempt, not to the manifest.
 */
export interface AgentTaskManifest {
  taskGoal: string;
  taskConstraints: string[];
  initialScope: {
    workspaceId: WorkspaceId;
    boardId: BoardId;
    discussionId?: DiscussionId;
    objectIds?: ObjectId[];
  };
  contextSnapshotRef?: string | null;
  /** Immutable bounded projections of explicitly referenced prior Run results. */
  priorResearchResults?: AgentPriorResearchResultSnapshot[];
  capabilityProfile: {
    id: string;
    allowedTools: string[];
  };
  resourceScopes: AgentResourceScope[];
  toolPolicyVersion: string;
  /** Optional server-enforced execution budget for this Run. */
  budget?: {
    maxToolCalls?: number;
    maxDurationMs?: number;
    maxTokens?: number;
  };
  runtimeRequirements?: {
    runtime?: string;
    model?: string;
    provider?: string;
  };
  agentRole?: {
    id: string;
    instructionProfileVersion: string;
  };
}

export interface AgentRuntimeRequest {
  runId: string;
  attemptId: string;
  manifest: AgentTaskManifest;
}

export interface AgentTokenUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  /**
   * Token budget accounting intentionally uses the full runtime total,
   * including cache reads/writes, and is retained for observability.
   */
  totalTokens: number;
}

export type AgentRuntimeEvent =
  | { type: "text_delta"; text: string }
  | { type: "tool_started"; toolId: string }
  | { type: "tool_finished"; toolId: string; ok: boolean }
  | { type: "usage"; usage: AgentTokenUsage }
  | { type: "completed"; answer?: string }
  | { type: "failed"; message: string; code?: string }
  | { type: "cancelled" };

export interface AgentRuntimeInfo {
  runtimeVersion?: string;
  model?: string;
  provider?: string;
}

export interface AgentRuntimeSession {
  /** Opaque runtime-owned session reference. */
  runtimeSessionRef: string;
  /** Actual runtime/model configuration reported by the adapter. */
  runtimeInfo?: AgentRuntimeInfo;
  events: AsyncIterable<AgentRuntimeEvent>;
  cancel(): Promise<void>;
  dispose(): Promise<void>;
}

export interface AgentRuntimePort {
  start(
    request: AgentRuntimeRequest,
    options?: { signal?: AbortSignal },
  ): Promise<AgentRuntimeSession>;
}

export type AgentToolSideEffect =
  | "read"
  | "propose"
  | "run_artifact"
  | "environment_write"
  | "command_execution";

export interface AgentToolContext {
  runId: string;
  attemptId: string;
  workspaceId: WorkspaceId;
  boardId: BoardId;
  discussionId?: DiscussionId;
  capabilityProfile: AgentTaskManifest["capabilityProfile"];
  resourceScopes: AgentResourceScope[];
  toolPolicyVersion: string;
  contextSnapshotRef?: string;
  budget?: AgentTaskManifest["budget"];
}

export interface AgentToolProvenance {
  sourceType: "weave" | "external" | "environment" | "model";
  sourceRefs: string[];
  revision?: string;
}

export interface AgentToolTrust {
  authority:
    | "authoritative_record"
    | "external_unverified"
    | "observed_data"
    | "model_inference";
  verification: "unverified" | "verified" | "user_confirmed";
  derivation: "observation" | "analysis" | "user_conclusion";
}

export interface AgentToolResultRefs {
  evidenceRefs?: string[];
  proposalIds?: string[];
}

export interface AgentSourceExcerpt {
  text: string;
  truncated: boolean;
}

export interface AgentToolOutput<TData = unknown> {
  data: TData;
  provenance: AgentToolProvenance;
  trust: AgentToolTrust;
  truncated: boolean;
  /** Time the tool observed the source when known; audit falls back to finish time. */
  observedAt?: number;
  /** Discovery-only results may guide reads but cannot be cited as evidence. */
  discoveryOnly?: boolean;
  /**
   * Explicitly referenced result artifacts. Tool results are not evidence by
   * default; only refs selected by the tool/model contract are associated.
   */
  resultRefs?: AgentToolResultRefs;
  /**
   * Raw bounded excerpts keyed by source ref. The ToolGateway caps these
   * before persistence; only excerpts for explicitly cited refs are promoted
   * into Evidence Records.
   */
  sourceExcerpts?: Record<string, string>;
  /** Structured research result artifact emitted by an audited tool. */
  researchResult?: AgentResearchResultV1;
}

export interface AgentToolResultSummary {
  /** Optional for records persisted before structured provenance was added. */
  sourceType?: AgentToolProvenance["sourceType"];
  sourceRefs: string[];
  revision?: string;
  observedAt?: number;
  discoveryOnly?: boolean;
  truncated: boolean;
  trust: AgentToolTrust;
  evidenceRefs?: string[];
  proposalIds?: string[];
  /** Bounded excerpts persisted with the observation result for later citation. */
  sourceExcerpts?: Record<string, AgentSourceExcerpt>;
  /** Research Result v1 submitted by submit_research_result. */
  researchResult?: AgentResearchResultV1;
}

/**
 * Structured association between an explicitly cited evidence ref and the
 * successful Tool Invocation that observed it. Tool results remain separate
 * from Evidence; only cited refs are promoted into the Run Audit.
 */
export interface AgentEvidenceRecord {
  ref: string;
  sourceType: AgentToolProvenance["sourceType"];
  revision?: string;
  observedAt: number;
  invocationId: string;
  toolId: string;
  attemptId: string;
  truncated: boolean;
  trust: AgentToolTrust;
  /** Minimal bounded excerpt observed at citation time, when available. */
  excerpt?: string;
  excerptTruncated?: boolean;
}

export interface AgentToolIntentDescriptor {
  idempotencyKey?: string;
  target?: string;
  resourceRefs?: string[];
  approvalRef?: string;
}

export interface AgentToolExecutionOptions {
  signal?: AbortSignal;
}

export interface AgentToolDefinition<TInput = unknown, TData = unknown> {
  id: string;
  version: string;
  description: string;
  sideEffect: AgentToolSideEffect;
  inputSchema: ZodType<TInput>;
  /** Resource scope kinds required for this tool; empty means no resource scope required. */
  resourceScopeKinds?: AgentResourceScope["kind"][];
  /** Server-derived intent recorded before non-read side effects. */
  describeIntent?(
    input: TInput,
    context: AgentToolContext,
  ): AgentToolIntentDescriptor;
  execute(
    input: TInput,
    context: AgentToolContext,
    options?: AgentToolExecutionOptions,
  ): Promise<AgentToolOutput<TData>>;
}

export interface AgentToolResult<TData = unknown>
  extends AgentToolOutput<TData> {
  invocationId: string;
}

export type AgentToolInvocationStatus =
  | "executing"
  | "succeeded"
  | "failed"
  | "denied"
  | "cancelled"
  | "outcome_unknown";

export interface AgentToolInvocationIntent {
  toolPolicyVersion: string;
  recordedAt: number;
  idempotencyKey?: string;
  target?: string;
  resourceRefs?: string[];
  approvalRef?: string;
}

export type AgentReconciliationOutcome =
  | "succeeded"
  | "failed"
  | "not_executed";

export interface AgentToolReconciliation {
  outcome: AgentReconciliationOutcome;
  resolvedAt: number;
  resolvedBy: Actor;
  note?: string;
  externalRef?: string;
}

export interface AgentToolInvocationRecord {
  id: string;
  runId: string;
  attemptId: string;
  toolId: string;
  toolVersion: string;
  sideEffect: AgentToolSideEffect;
  status: AgentToolInvocationStatus;
  workspaceId: WorkspaceId;
  boardId: BoardId;
  /** Canonical SHA-256 of the invocation arguments. */
  argumentsHash: string;
  startedAt: number;
  finishedAt?: number;
  errorCode?: string;
  errorMessage?: string;
  /** Present for non-read side effects, persisted before execution. */
  intent?: AgentToolInvocationIntent;
  reconciliation?: AgentToolReconciliation;
  resultSummary?: AgentToolResultSummary;
}

export interface AgentDiscussionMessageRef {
  discussionId: DiscussionId;
  messageId: MessageId;
  requestId: string;
  sharedAt: number;
}

export interface AgentExecutionAttempt {
  attemptId: string;
  runtime: string;
  runtimeVersion?: string;
  model?: string;
  provider?: string;
  status: AgentRunStatus;
  startedAt: number;
  finishedAt?: number;
  runtimeSessionRef?: string;
  usage?: AgentTokenUsage;
  failureSummary?: string;
}

export interface AgentRunRecord {
  id: string;
  taskManifest: AgentTaskManifest;
  status: AgentRunStatus;
  currentAttempt: AgentExecutionAttempt;
  runtimeSessionRefs: string[];
  resultRefs: {
    answerText?: string;
    evidenceRefs: string[];
    /** Optional for runs persisted before structured evidence records existed. */
    evidenceRecords?: AgentEvidenceRecord[];
    proposalIds: string[];
    /** Immutable Research Result v1 produced by a completed Run. */
    researchResult?: AgentResearchResultV1;
    /** Discussion assistant messages created by explicitly sharing the answer. */
    discussionMessages?: AgentDiscussionMessageRef[];
  };
  failureSummary?: string;
  createdAt: number;
  updatedAt: number;
}

export interface AgentRunStore {
  saveRun(run: AgentRunRecord): void | Promise<void>;
  getRun(runId: string): AgentRunRecord | null | Promise<AgentRunRecord | null>;
  listRunningRuns(): AgentRunRecord[] | Promise<AgentRunRecord[]>;
  recordToolInvocation(
    record: AgentToolInvocationRecord,
  ): void | Promise<void>;
  listToolInvocations(
    runId: string,
  ): AgentToolInvocationRecord[] | Promise<AgentToolInvocationRecord[]>;
}
