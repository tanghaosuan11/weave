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
  RelationReviewStatus,
  RelationType,
} from "../../domain/relation/types.js";
import type { DiscussionContextSnapshot } from "../../domain/discussion/types.js";

export type AITaskMode = "answer" | "propose" | "review" | "extract";

export interface AIContext {
  board: {
    id: BoardId;
    title: string;
    revision: Revision;
  };
  selectedObjects: Array<{
    id: ObjectId;
    revision: Revision;
    type: KnowledgeObjectType;
    title: string;
    bodyExcerpt: string;
    details: KnowledgeObjectDetails;
    origin: Actor;
  }>;
  relatedObjects: Array<{
    id: ObjectId;
    revision: Revision;
    type: KnowledgeObjectType;
    title: string;
    bodyExcerpt: string;
    details: KnowledgeObjectDetails;
    origin: Actor;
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
  context: AIContext;
  boardId: BoardId;
  discussionId: DiscussionId;
}

export type AIGatewayEvent =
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
  historyMessageLimit?: number;
}

export interface ContextBuilder {
  build(input: BuildContextInput): Promise<{
    context: AIContext;
    snapshot: DiscussionContextSnapshot;
  }>;
}

export type { AIContextDto };
