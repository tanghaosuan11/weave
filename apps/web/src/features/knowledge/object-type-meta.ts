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

/**
 * Per-type accent hues — spread around the wheel so cards scan distinctly
 * while staying soft enough for a quiet canvas.
 */
const TYPE_HUE: Record<KnowledgeObjectType, number> = {
  note: 250, // slate-blue
  question: 55, // amber
  claim: 290, // violet
  evidence: 145, // green
  fact: 195, // cyan
  hypothesis: 310, // magenta
  counterargument: 25, // coral
  conclusion: 85, // lime-olive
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
  // Mid chroma — readable as type color without candy saturation.
  return `oklch(0.46 0.09 ${h})`;
}

export function objectTypeSoftFill(type: KnowledgeObjectType): string {
  const h = TYPE_HUE[type];
  // Near-white wash so the type bar reads as paper, not a sticker.
  return `oklch(0.975 0.016 ${h})`;
}

export function objectTypeBorder(type: KnowledgeObjectType): string {
  const h = TYPE_HUE[type];
  return `oklch(0.88 0.03 ${h})`;
}

export function relationTypeLabelKey(type: RelationType): MessageKey {
  return RELATION_LABEL_KEY[type];
}
