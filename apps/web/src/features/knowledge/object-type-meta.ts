import type {
  KnowledgeObjectType,
  RelationReviewStatus,
  RelationType,
} from "@thinking/core";
import type { LucideIcon } from "lucide-react";
import {
  BookmarkCheck,
  CircleHelp,
  Flag,
  FlaskConical,
  MessageSquareQuote,
  SearchCheck,
  StickyNote,
  Swords,
} from "lucide-react";
import type { MessageKey } from "../../i18n/messages/en";

export const OBJECT_TYPES: KnowledgeObjectType[] = [
  "note",
  "question",
  "claim",
  "evidence",
  "fact",
  "hypothesis",
  "counterargument",
  "conclusion",
];

/**
 * Per-type semantic accents — CSS tokens so light/dark themes can tune them.
 * Type color stays low-area (identity dot + label) instead of card skins.
 */
const TYPE_ACCENT: Record<KnowledgeObjectType, string> = {
  note: "var(--type-note)",
  question: "var(--type-question)",
  claim: "var(--type-claim)",
  evidence: "var(--type-evidence)",
  fact: "var(--type-fact)",
  hypothesis: "var(--type-hypothesis)",
  counterargument: "var(--type-counterargument)",
  conclusion: "var(--type-conclusion)",
};

const TYPE_ICON: Record<KnowledgeObjectType, LucideIcon> = {
  note: StickyNote,
  question: CircleHelp,
  claim: MessageSquareQuote,
  evidence: SearchCheck,
  fact: BookmarkCheck,
  hypothesis: FlaskConical,
  counterargument: Swords,
  conclusion: Flag,
};

const TYPE_LABEL_KEY: Record<KnowledgeObjectType, MessageKey> = {
  note: "objectType.note",
  question: "objectType.question",
  claim: "objectType.claim",
  evidence: "objectType.evidence",
  fact: "objectType.fact",
  hypothesis: "objectType.hypothesis",
  counterargument: "objectType.counterargument",
  conclusion: "objectType.conclusion",
};

const TYPE_ROLE_KEY: Record<KnowledgeObjectType, MessageKey> = {
  note: "cardRole.note",
  question: "cardRole.question",
  claim: "cardRole.claim",
  evidence: "cardRole.evidence",
  fact: "cardRole.fact",
  hypothesis: "cardRole.hypothesis",
  counterargument: "cardRole.counterargument",
  conclusion: "cardRole.conclusion",
};

const RELATION_REVIEW_LABEL_KEY: Record<RelationReviewStatus, MessageKey> = {
  unreviewed: "relation.review.unreviewed",
  endorsed: "relation.review.endorsed",
  challenged: "relation.review.challenged",
};

const RELATION_LABEL_KEY: Record<RelationType, MessageKey> = {
  supports: "relationType.supports",
  contradicts: "relationType.contradicts",
  causes: "relationType.causes",
  depends_on: "relationType.depends_on",
  related_to: "relationType.related_to",
  part_of: "relationType.part_of",
};

export function objectTypeIcon(type: KnowledgeObjectType): LucideIcon {
  return TYPE_ICON[type];
}

export function objectTypeLabelKey(type: KnowledgeObjectType): MessageKey {
  return TYPE_LABEL_KEY[type];
}

export function objectTypeRoleKey(type: KnowledgeObjectType): MessageKey {
  return TYPE_ROLE_KEY[type];
}

export function objectTypeAccent(type: KnowledgeObjectType): string {
  return TYPE_ACCENT[type];
}

export function relationTypeLabelKey(type: RelationType): MessageKey {
  return RELATION_LABEL_KEY[type];
}

export function relationReviewStatusKey(
  status: RelationReviewStatus,
): MessageKey {
  return RELATION_REVIEW_LABEL_KEY[status];
}

/** Symmetric links stay undirected; everything else carries an arrow. */
export function isDirectedRelation(type: RelationType): boolean {
  return type !== "related_to";
}
