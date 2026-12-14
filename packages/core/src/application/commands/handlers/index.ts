import type { CommandHandler } from "../handler.js";
import {
  createBoardHandler,
  updateBoardHandler,
  createObjectHandler,
  createObjectAndPlaceHandler,
  updateObjectHandler,
  reclassifyObjectHandler,
  deleteObjectHandler,
} from "./board-object.js";
import {
  createRelationHandler,
  updateRelationHandler,
  deleteRelationHandler,
  placeObjectHandler,
  movePlacementHandler,
  movePlacementsHandler,
  resizePlacementHandler,
  assignPlacementToSectionHandler,
  removePlacementHandler,
} from "./relation-placement.js";
import {
  createSectionHandler,
  updateSectionHandler,
  moveSectionHandler,
  deleteSectionHandler,
} from "./section.js";
import {
  createDiscussionHandler,
  updateDiscussionHandler,
  updateDiscussionSummaryHandler,
  createDiscussionProposalHandler,
  appendUserMessageHandler,
  startAssistantTurnHandler,
  completeAssistantTurnHandler,
  failAssistantTurnHandler,
  recordAnswerAuditHandler,
  correctAnswerClaimHandler,
  restoreAnswerClaimHandler,
} from "./discussion.js";
import {
  applyProposalHandler,
  rejectProposalOperationsHandler,
} from "./proposal.js";
import {
  removeObjectAnnotationHandler,
  updateObjectAnnotationHandler,
} from "./object-annotation.js";
import { recordRevisitReviewHandler } from "./revisit.js";
import {
  dismissDiscussionOutcomeHandler,
  keepDiscussionOutcomeHandler,
  restoreDiscussionOutcomeHandler,
  updateDiscussionOutcomeHandler,
} from "./discussion-outcome.js";
import {
  archiveDecisionHandler,
  createDecisionHandler,
  updateDecisionFrameHandler,
} from "./decision.js";

export const allCommandHandlers: CommandHandler[] = [
  createBoardHandler,
  updateBoardHandler,
  createObjectHandler,
  createObjectAndPlaceHandler,
  updateObjectHandler,
  recordRevisitReviewHandler,
  updateObjectAnnotationHandler,
  removeObjectAnnotationHandler,
  reclassifyObjectHandler,
  deleteObjectHandler,
  createRelationHandler,
  updateRelationHandler,
  deleteRelationHandler,
  placeObjectHandler,
  movePlacementHandler,
  movePlacementsHandler,
  resizePlacementHandler,
  assignPlacementToSectionHandler,
  removePlacementHandler,
  createSectionHandler,
  updateSectionHandler,
  moveSectionHandler,
  deleteSectionHandler,
  createDiscussionHandler,
  updateDiscussionHandler,
  updateDiscussionSummaryHandler,
  createDiscussionProposalHandler,
  keepDiscussionOutcomeHandler,
  updateDiscussionOutcomeHandler,
  dismissDiscussionOutcomeHandler,
  restoreDiscussionOutcomeHandler,
  appendUserMessageHandler,
  startAssistantTurnHandler,
  completeAssistantTurnHandler,
  failAssistantTurnHandler,
  recordAnswerAuditHandler,
  correctAnswerClaimHandler,
  restoreAnswerClaimHandler,
  applyProposalHandler,
  rejectProposalOperationsHandler,
  createDecisionHandler,
  updateDecisionFrameHandler,
  archiveDecisionHandler,
];
