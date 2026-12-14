import { z } from "zod";
import {
  DISCUSSION_OUTCOME_KINDS,
  DISCUSSION_OUTCOME_STATUSES,
  OUTCOME_CAPTURED_FROM_CATEGORIES,
} from "../../domain/discussion/outcome.js";
import {
  actorSchema,
  idSchema,
  revisionSchema,
  timestampSchema,
} from "./common.js";

export const discussionOutcomeKindSchema = z.enum(
  DISCUSSION_OUTCOME_KINDS,
);

export const discussionOutcomeStatusSchema = z.enum(
  DISCUSSION_OUTCOME_STATUSES,
);

export const outcomeCapturedFromCategorySchema = z.enum(
  OUTCOME_CAPTURED_FROM_CATEGORIES,
);

export const summaryClaimCapturedFromSchema = z.strictObject({
  kind: z.literal("summary_claim"),
  summaryUpdatedAt: timestampSchema,
  coveredThroughMessageId: idSchema,
  category: outcomeCapturedFromCategorySchema,
});

export const decisionAnalysisCapturedFromSchema = z.strictObject({
  kind: z.literal("decision_analysis"),
  decisionId: idSchema,
  analysisRunId: idSchema,
  ruleId: z.string().min(1).max(32).optional(),
});

export const outcomeCapturedFromSchema = z.discriminatedUnion("kind", [
  summaryClaimCapturedFromSchema,
  decisionAnalysisCapturedFromSchema,
]);

export const discussionOutcomeSchema = z.strictObject({
  id: idSchema,
  workspaceId: idSchema,
  discussionId: idSchema,
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
  revision: revisionSchema,

  kind: discussionOutcomeKindSchema,
  text: z.string().trim().min(1).max(4000),
  status: discussionOutcomeStatusSchema,

  origin: actorSchema,
  keptBy: actorSchema,

  sourceMessageIds: z.array(idSchema).min(1).max(4),
  capturedFrom: outcomeCapturedFromSchema,

  captureKey: z.string().min(1).max(8000),
  keptAt: timestampSchema,

  originalText: z.string().trim().min(1).max(4000).optional(),
  editedAt: timestampSchema.optional(),
  editedBy: actorSchema.optional(),

  dismissedAt: timestampSchema.optional(),

  promotedAt: timestampSchema.optional(),
  promotedObjectId: idSchema.optional(),
});

export type DiscussionOutcomeDto = z.infer<
  typeof discussionOutcomeSchema
>;
