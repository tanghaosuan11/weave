import type { Actor, HistoryChangeCounts, JsonValue } from "@thinking/core";
import type { TFunction } from "../../i18n";
import type { MessageKey } from "../../i18n/messages/en";

const COMMAND_LABEL_KEYS: Record<string, MessageKey> = {
  create_board: "history.command.board",
  update_board: "history.command.board",
  create_object: "history.command.addObject",
  create_object_and_place: "history.command.addObject",
  update_object: "history.command.updateObject",
  reclassify_object: "history.command.reclassifyObject",
  delete_object: "history.command.deleteObject",
  update_object_annotation: "history.command.updateAnnotation",
  remove_object_annotation: "history.command.removeAnnotation",
  create_relation: "history.command.addRelation",
  update_relation: "history.command.updateRelation",
  delete_relation: "history.command.deleteRelation",
  place_object: "history.command.placeObject",
  move_placement: "history.command.movePlacement",
  move_placements: "history.command.movePlacements",
  resize_placement: "history.command.resizePlacement",
  assign_placement_to_section: "history.command.assignSection",
  remove_placement: "history.command.removePlacement",
  create_section: "history.command.addSection",
  update_section: "history.command.updateSection",
  move_section: "history.command.moveSection",
  delete_section: "history.command.deleteSection",
  update_discussion: "history.command.updateDiscussion",
  update_discussion_branch: "history.command.updateBranch",
  apply_proposal: "history.command.applyProposal",
  reject_proposal_operations: "history.command.rejectProposal",
  keep_discussion_outcome: "history.command.keepOutcome",
  update_discussion_outcome: "history.command.updateOutcome",
  dismiss_discussion_outcome: "history.command.dismissOutcome",
  restore_discussion_outcome: "history.command.restoreOutcome",
  create_decision: "history.command.createDecision",
  update_decision_frame: "history.command.updateDecision",
  archive_decision: "history.command.archiveDecision",
  commit_decision: "history.command.commitDecision",
  create_discussion_proposal: "history.command.createProposal",
  start_assistant_turn: "history.command.startAssistantTurn",
  complete_assistant_turn: "history.command.completeAssistantTurn",
  fail_assistant_turn: "history.command.failAssistantTurn",
  save_decision_analysis_run: "history.command.saveDecisionAnalysis",
  record_answer_audit: "history.command.recordAnswerAudit",
  correct_answer_claim: "history.command.correctAnswerClaim",
  restore_answer_claim: "history.command.restoreAnswerClaim",
  record_revisit_review: "history.command.recordRevisitReview",
};

export function historyCommandLabel(
  commandType: string,
  t: TFunction,
): string {
  const key = COMMAND_LABEL_KEYS[commandType];
  return key ? t(key) : commandType.replace(/_/g, " ");
}

export function historyChangeSummary(
  counts: HistoryChangeCounts,
  t: TFunction,
): string {
  const parts: string[] = [];
  if (counts.created > 0) {
    parts.push(t("history.changesCreated", { count: counts.created }));
  }
  if (counts.updated > 0) {
    parts.push(t("history.changesUpdated", { count: counts.updated }));
  }
  if (counts.deleted > 0) {
    parts.push(t("history.changesDeleted", { count: counts.deleted }));
  }
  return parts.join(" · ");
}

export function formatHistoryBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function auditActorLabel(actor: Actor, t: TFunction): string {
  if (actor.type === "user") return t("history.audit.actor.user");
  if (actor.type === "import") return t("history.audit.actor.import");
  const model = actor.model ? ` · ${actor.model}` : "";
  return `${t("history.audit.actor.ai")}${model}`;
}

export function auditAffectedCount(details: JsonValue | null): number | null {
  if (!details || typeof details !== "object" || Array.isArray(details)) {
    return null;
  }
  const changed = (details as Record<string, JsonValue>).changedEntityIds;
  return Array.isArray(changed) ? changed.length : null;
}
