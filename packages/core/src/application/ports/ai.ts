import type {
  Actor,
  BoardId,
  DiscussionId,
  ObjectId,
  RelationId,
  Revision,
} from "../../domain/common/types.js";
import type { AIProposalDraft } from "../../contracts/schemas/proposal.js";
import type { AIContextDto } from "../../contracts/schemas/ai.js";
import type {
  KnowledgeObjectDetails,
} from "../../domain/knowledge/types.js";
import type { KnowledgeObjectType } from "../../domain/knowledge/types.js";
import type {
  DecisionFrame,
  DecisionFrameRole,
  OptionComposition,
} from "../../domain/decision/types.js";
import type {
  RelationReviewStatus,
  RelationType,
} from "../../domain/relation/types.js";
import type { DiscussionContextSnapshot, DiscussionScope, DiscussionSummary } from "../../domain/discussion/types.js";
import type { AIContextOutcome } from "../../domain/discussion/outcome.js";

export type AITaskMode = "answer" | "propose" | "review" | "extract";

export interface AIContext {
  board: {
    id: BoardId;
    title: string;
    revision: Revision;
  };
  scopeKind?: "inquiry" | "selection" | "open";
  summary?: {
    overview: string;
    userAsserted: string[];
    aiSuggested: string[];
    unresolved: string[];
  };
  /** User-kept working results from the discussion; never formal evidence. */
  keptOutcomes?: AIContextOutcome[];
  decision?: {
    id: string;
    frameRevision: Revision;
    composition: OptionComposition;
    compositionNotes?: string;
  };
  selectedObjects: Array<{
    id: ObjectId;
    revision: Revision;
    includedAs: "root" | "pinned" | "turn_reference" | "related" | "search_result";
    type: KnowledgeObjectType;
    title: string;
    tags: string[];
    decisionRole?: DecisionFrameRole;
    bodyExcerpt: string;
    details: KnowledgeObjectDetails;
    origin: Actor;
    annotations?: Array<{
      text: string;
      origin: Actor;
      createdAt: number;
      editedAt?: number;
    }>;
  }>;
  relatedObjects: Array<{
    id: ObjectId;
    revision: Revision;
    includedAs: "root" | "pinned" | "turn_reference" | "related" | "search_result";
    type: KnowledgeObjectType;
    title: string;
    tags: string[];
    decisionRole?: DecisionFrameRole;
    bodyExcerpt: string;
    details: KnowledgeObjectDetails;
    origin: Actor;
    annotations?: Array<{
      text: string;
      origin: Actor;
      createdAt: number;
      editedAt?: number;
    }>;
  }>;
  relations: Array<{
    id: RelationId;
    revision: Revision;
    sourceObjectId: ObjectId;
    targetObjectId: ObjectId;
    type: RelationType;
    statement?: string;
    reviewStatus: RelationReviewStatus;
    origin: Actor;
  }>;
  recentMessages: Array<{
    role: "user" | "assistant";
    content: string;
  }>;
}

export interface GenerateTurnRequest {
  requestId: string;
  mode: AITaskMode;
  prompt: string;
  /** Server-resolved canonical context identity. */
  contextHash: string;
  requestHash: string;
  /** Existing streaming assistant message owned by the server turn. */
  assistantMessageId: string;
  boardId: BoardId;
  discussionId: DiscussionId;
}

export type AIGatewayEvent =
  | { type: "reasoning_delta"; text: string }
  | { type: "delta"; text: string }
  | { type: "proposal_draft"; draft: AIProposalDraft }
  | { type: "usage"; inputTokens?: number; outputTokens?: number }
  | { type: "done" }
  | { type: "error"; code: string; message: string };

export interface AIGateway {
  streamTurn(
    request: GenerateTurnRequest,
    signal?: AbortSignal,
  ): AsyncIterable<AIGatewayEvent>;
}

export interface BuildContextInput {
  boardId: BoardId;
  userPrompt: string;
  selectedObjectIds: ObjectId[];
  visibleObjectIds?: ObjectId[];
  discussionId: DiscussionId;
  scope?: DiscussionScope;
  pinnedObjectIds?: ObjectId[];
  turnReferenceIds?: ObjectId[];
  summary?: DiscussionSummary;
  decision?: { id: string; frame: DecisionFrame };
  historyMessageLimit?: number;
}

export interface ContextBuilder {
  build(input: BuildContextInput): Promise<{
    context: AIContext;
    snapshot: DiscussionContextSnapshot;
  }>;
}

export type { AIContextDto };
