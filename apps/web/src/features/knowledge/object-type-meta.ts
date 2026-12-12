import type { KnowledgeObjectType, RelationType } from "@thinking/core";
import type { LucideIcon } from "lucide-react";
import {
  CircleCheck,
  FileSearch,
  Flag,
  FlaskConical,
  HelpCircle,
  Quote,
  ShieldAlert,
  StickyNote,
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

/** Per-type accent hue (oklch) — forest family, distinct roles. */
const TYPE_HUE: Record<KnowledgeObjectType, number> = {
  note: 165,
  question: 200,
  claim: 145,
  evidence: 85,
  fact: 155,
  hypothesis: 175,
  counterargument: 25,
  conclusion: 130,
};

const TYPE_ICON: Record<KnowledgeObjectType, LucideIcon> = {
  note: StickyNote,
  question: HelpCircle,
  claim: Quote,
  evidence: FileSearch,
  fact: CircleCheck,
  hypothesis: FlaskConical,
  counterargument: ShieldAlert,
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
  const h = TYPE_HUE[type];
  return `oklch(0.48 0.1 ${h})`;
}

export function objectTypeSoftFill(type: KnowledgeObjectType): string {
  const h = TYPE_HUE[type];
  return `oklch(0.94 0.035 ${h})`;
}

export function relationTypeLabelKey(type: RelationType): MessageKey {
  return RELATION_LABEL_KEY[type];
}
