export type AgentSessionOperationKind =
  | "export"
  | "delete"
  | "invalidate";

export interface AgentSessionOperationResult {
  bytes?: number;
  sha256?: string;
  deleted?: boolean;
  invalidated?: boolean;
}

export interface AgentSessionOperationRecord {
  id: string;
  sessionRef: string;
  operation: AgentSessionOperationKind;
  status: "executing" | "succeeded" | "failed";
  createdAt: number;
  errorCode?: string;
  errorMessage?: string;
  result?: AgentSessionOperationResult;
}

export interface AgentSessionOperationStore {
  recordOperation(
    record: AgentSessionOperationRecord,
  ): void | Promise<void>;
  listOperations(
    sessionRef?: string,
  ):
    | AgentSessionOperationRecord[]
    | Promise<AgentSessionOperationRecord[]>;
  isInvalidated(sessionRef: string): boolean | Promise<boolean>;
}
