import type {
  BoardId,
  DiscussionId,
  ObjectId,
  WorkspaceId,
} from "../../domain/common/types.js";
import type {
  Board,
  BoardPlacement,
  BoardViewState,
  Section,
} from "../../domain/board/types.js";
import type {
  KnowledgeObject,
  KnowledgeObjectType,
} from "../../domain/knowledge/types.js";
import type { Relation } from "../../domain/relation/types.js";
import type { Discussion, Message } from "../../domain/discussion/types.js";
import type { AIProposalRecord } from "../../domain/proposal/types.js";

export interface BoardSnapshot {
  board: Board;
  viewState: BoardViewState | null;
  sections: Section[];
  placements: Array<{
    placement: BoardPlacement;
    object: KnowledgeObject;
  }>;
  /**
   * Board-visible render edges: both endpoints have a placement on this board.
   * Canvas, branch-path and layout code should use this list.
   */
  relations: Relation[];
  /**
   * Workspace-level knowledge relations. Context resolution, provenance trace,
   * review context and AI reasoning should use this list so relations are not
   * lost merely because their other endpoint lives on another Board.
   * Server snapshots always populate it; optional for legacy/mocked snapshots.
   */
  knowledgeRelations?: Relation[];
  /**
   * Workspace-level knowledge objects used to resolve cross-board relation
   * endpoints in context/review. Optional for legacy/mocked snapshots.
   */
  knowledgeObjects?: KnowledgeObject[];
}

/**
 * Knowledge relations for reasoning/context. Falls back to render relations for
 * legacy BoardSnapshot payloads that predate the split.
 */
export function knowledgeRelationsOf(snapshot: BoardSnapshot): Relation[] {
  return snapshot.knowledgeRelations ?? snapshot.relations;
}

/**
 * Workspace objects available to context/review. Falls back to placed objects
 * when a snapshot predates workspace-wide object indexing.
 */
export function knowledgeObjectsOf(snapshot: BoardSnapshot): KnowledgeObject[] {
  return (
    snapshot.knowledgeObjects ??
    snapshot.placements.map((item) => item.object)
  );
}

export interface BoardQueryPort {
  getBoard(boardId: BoardId): Promise<Board | null>;
  getBoardSnapshot(boardId: BoardId): Promise<BoardSnapshot | null>;
  listBoards(workspaceId: WorkspaceId): Promise<Board[]>;
}

export interface BoardViewStateRepository {
  get(boardId: BoardId): Promise<BoardViewState | null>;
  save(state: BoardViewState): Promise<void>;
}

export interface KnowledgeQueryPort {
  getObject(objectId: ObjectId): Promise<KnowledgeObject | null>;
  listObjects(
    workspaceId: WorkspaceId,
    options?: { type?: KnowledgeObjectType; limit?: number },
  ): Promise<KnowledgeObject[]>;
}

export interface DiscussionQueryPort {
  getDiscussion(discussionId: DiscussionId): Promise<Discussion | null>;
  listDiscussions(boardId: BoardId): Promise<Discussion[]>;
  listMessages(discussionId: DiscussionId): Promise<Message[]>;
  listProposals(discussionId: DiscussionId): Promise<AIProposalRecord[]>;
  getProposal(proposalId: string): Promise<AIProposalRecord | null>;
}

export interface WorkspaceQueryPort {
  getDefaultWorkspace(): Promise<{
    workspace: import("../../domain/board/types.js").Workspace;
    boards: Board[];
  } | null>;
}
