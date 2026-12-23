export type AgentRunStatus =
  | "running"
  | "completed"
  | "failed"
  | "cancelled"
  | "waiting_for_reconciliation";

export type AgentToolInvocationStatus =
  | "executing"
  | "succeeded"
  | "failed"
  | "denied"
  | "cancelled"
  | "outcome_unknown";

export type AgentToolSideEffect =
  | "read"
  | "propose"
  | "environment_write"
  | "command_execution";

export interface AgentRuntimeRequirements {
  runtime?: string;
  model?: string;
  provider?: string;
}

export interface AgentTaskManifestDto {
  taskGoal: string;
  taskConstraints: string[];
  initialScope: {
    workspaceId: string;
    boardId: string;
    discussionId?: string;
    objectIds?: string[];
  };
  contextSnapshotRef?: string | null;
  capabilityProfile: {
    id: string;
    allowedTools: string[];
  };
  resourceScopes: Array<
    | { kind: "board"; boardId: string }
    | {
        kind: "repository";
        id: string;
        refs?: string[];
        paths?: string[];
      }
    | {
        kind: "local_workspace";
        id: string;
        paths?: string[];
        approval:
          | {
              kind: "local_workspace_read_only";
              approvedAt: number;
            }
          | {
              kind: "authorization_required";
            };
      }
    | { kind: "web"; domain?: string }
  >;
  toolPolicyVersion: string;
  budget?: {
    maxToolCalls?: number;
    maxDurationMs?: number;
    maxTokens?: number;
  };
  runtimeRequirements?: AgentRuntimeRequirements;
  agentRole?: {
    id: string;
    instructionProfileVersion: string;
  };
}

export interface AgentTokenUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  totalTokens: number;
}

export interface AgentExecutionAttemptDto {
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

export interface AgentToolTrustDto {
  authority: string;
  verification: string;
  derivation: string;
}

export type AgentProvenanceSourceType =
  | "weave"
  | "external"
  | "environment"
  | "model";

export interface AgentEvidenceRecordDto {
  ref: string;
  sourceType: AgentProvenanceSourceType;
  revision?: string;
  observedAt: number;
  invocationId: string;
  toolId: string;
  attemptId: string;
  truncated: boolean;
  trust: AgentToolTrustDto;
  excerpt?: string;
  excerptTruncated?: boolean;
}

export interface AgentToolResultSummaryDto {
  sourceType?: AgentProvenanceSourceType;
  sourceRefs: string[];
  revision?: string;
  observedAt?: number;
  discoveryOnly?: boolean;
  truncated: boolean;
  trust: AgentToolTrustDto;
  evidenceRefs?: string[];
  proposalIds?: string[];
  sourceExcerpts?: Record<
    string,
    { text: string; truncated: boolean }
  >;
}

export interface AgentDiscussionMessageRefDto {
  discussionId: string;
  messageId: string;
  requestId: string;
  sharedAt: number;
}

export interface AgentRunRecordDto {
  id: string;
  taskManifest: AgentTaskManifestDto;
  status: AgentRunStatus;
  currentAttempt: AgentExecutionAttemptDto;
  runtimeSessionRefs: string[];
  resultRefs: {
    answerText?: string;
    evidenceRefs: string[];
    evidenceRecords?: AgentEvidenceRecordDto[];
    proposalIds: string[];
    discussionMessages?: AgentDiscussionMessageRefDto[];
  };
  failureSummary?: string;
  createdAt: number;
  updatedAt: number;
}

export interface AgentToolInvocationIntentDto {
  toolPolicyVersion: string;
  recordedAt: number;
  idempotencyKey?: string;
  target?: string;
  resourceRefs?: string[];
  approvalRef?: string;
}

export type AgentReconciliationOutcomeDto =
  | "succeeded"
  | "failed"
  | "not_executed";

export interface AgentToolReconciliationDto {
  outcome: AgentReconciliationOutcomeDto;
  resolvedAt: number;
  resolvedBy: {
    type: "user" | "ai" | "import";
    provider?: string;
    model?: string;
    source?: string;
  };
  note?: string;
  externalRef?: string;
}

export interface AgentToolInvocationDto {
  id: string;
  runId: string;
  attemptId: string;
  toolId: string;
  toolVersion: string;
  sideEffect: AgentToolSideEffect;
  status: AgentToolInvocationStatus;
  workspaceId: string;
  boardId: string;
  argumentsHash: string;
  startedAt: number;
  finishedAt?: number;
  errorCode?: string;
  errorMessage?: string;
  intent?: AgentToolInvocationIntentDto;
  reconciliation?: AgentToolReconciliationDto;
  resultSummary?: AgentToolResultSummaryDto;
}

export interface ReconcileAgentInvocationInput {
  invocationId: string;
  outcome: AgentReconciliationOutcomeDto;
  note?: string;
  externalRef?: string;
}

export interface ReconcileAgentInvocationResponse {
  run: AgentRunRecordDto;
  invocation: AgentToolInvocationDto;
  remainingUnresolved: number;
}

export interface AgentRepositoryScopeInput {
  id: string;
  refs?: string[];
  paths?: string[];
}

export interface StartAgentRunInput {
  boardId: string;
  discussionId?: string;
  selectedObjectIds?: string[];
  taskGoal: string;
  taskConstraints?: string[];
  repositoryScopes?: AgentRepositoryScopeInput[];
  localWorkspaces?: Array<{
    id: string;
    root: string;
    paths?: string[];
    authorizeReadOnly: true;
  }>;
  webDomains?: string[];
}

export interface ExportAgentSessionResponse {
  sessionRef: string;
  sessionId: string;
  content: string;
  bytes: number;
  sha256: string;
}

export interface ShareAgentAnswerResponse {
  messageId: string;
  discussionId: string;
  reused: boolean;
}
