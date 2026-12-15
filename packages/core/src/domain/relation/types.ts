import type {
  Actor,
  EntityBase,
  KnowledgeSource,
  ObjectId,
  ProposalGeneration,
} from "../common/types.js";

export type RelationType =
  | "supports"
  | "contradicts"
  | "causes"
  | "depends_on"
  | "related_to"
  | "part_of";

export type RelationReviewStatus = "unreviewed" | "endorsed" | "challenged";

export interface Relation extends EntityBase {
  sourceObjectId: ObjectId;
  targetObjectId: ObjectId;
  type: RelationType;
  statement?: string;
  reviewStatus: RelationReviewStatus;
  origin: Actor;
  sources?: KnowledgeSource[];
  /** The proposal operation that created this relation, when known. */
  generatedBy?: ProposalGeneration;
}

export const RELATION_TYPES: RelationType[] = [
  "supports",
  "contradicts",
  "causes",
  "depends_on",
  "related_to",
  "part_of",
];
