import type { Actor, EntityBase, Timestamp } from "../common/types.js";

export type KnowledgeObjectType =
  | "note"
  | "question"
  | "claim"
  | "evidence"
  | "fact"
  | "hypothesis"
  | "conclusion";

export interface EvidenceDetails {
  sourceKind: "url" | "document" | "dataset" | "quote" | "other";
  sourceUrl?: string;
  sourceTitle?: string;
  author?: string;
  publishedAt?: Timestamp;
  accessedAt?: Timestamp;
  excerpt?: string;
}

export interface EmptyDetails {
  kind: "none";
}

export interface EvidenceObjectDetails {
  kind: "evidence";
  evidence: EvidenceDetails;
}

export type KnowledgeObjectDetails = EmptyDetails | EvidenceObjectDetails;

export interface KnowledgeObjectBase<T extends KnowledgeObjectType> extends EntityBase {
  type: T;
  title: string;
  body: {
    format: "markdown";
    text: string;
  };
  details: KnowledgeObjectDetails;
  tags: string[];
  origin: Actor;
}

export type KnowledgeObject =
  | (KnowledgeObjectBase<"note"> & { details: EmptyDetails })
  | (KnowledgeObjectBase<"question"> & { details: EmptyDetails })
  | (KnowledgeObjectBase<"claim"> & { details: EmptyDetails })
  | (KnowledgeObjectBase<"evidence"> & { details: EvidenceObjectDetails })
  | (KnowledgeObjectBase<"fact"> & { details: EmptyDetails })
  | (KnowledgeObjectBase<"hypothesis"> & { details: EmptyDetails })
  | (KnowledgeObjectBase<"conclusion"> & { details: EmptyDetails });

export interface CreateKnowledgeObjectInput {
  type: KnowledgeObjectType;
  title: string;
  body?: string;
  tags?: string[];
  details?: KnowledgeObjectDetails;
}

export function assertObjectDetailsMatchType(
  type: KnowledgeObjectType,
  details: KnowledgeObjectDetails,
): void {
  if (type === "evidence" && details.kind !== "evidence") {
    throw Object.assign(new Error("evidence object requires evidence details"), {
      code: "VALIDATION_FAILED",
    });
  }
  if (type !== "evidence" && details.kind === "evidence") {
    throw Object.assign(new Error("evidence details only allowed for evidence object"), {
      code: "VALIDATION_FAILED",
    });
  }
}

export function normalizeObjectDetails(
  type: KnowledgeObjectType,
  details?: KnowledgeObjectDetails,
): KnowledgeObjectDetails {
  if (type === "evidence") {
    if (!details || details.kind !== "evidence") {
      throw Object.assign(new Error("evidence object requires evidence details"), {
        code: "VALIDATION_FAILED",
      });
    }
    return details;
  }
  return details?.kind === "none" || !details ? { kind: "none" } : details;
}
