import { z } from "zod";
import { OPTION_COMPOSITIONS } from "../../domain/decision/types.js";
import {
  decisionAnalysisInputSnapshotSchema,
  decisionAnalysisSchema,
} from "./decision-analysis.js";
import {
  actorSchema,
  idSchema,
  revisionSchema,
  timestampSchema,
} from "./common.js";

export const optionCompositionSchema = z.enum(OPTION_COMPOSITIONS);

const decisionFrameFields = {
  questionObjectId: idSchema,
  optionObjectIds: z.array(idSchema).min(2).max(4),
  criterionObjectIds: z.array(idSchema).min(1).max(5),
  scenarioObjectIds: z.array(idSchema).max(5),
  evidenceObjectIds: z.array(idSchema).max(8),
  composition: optionCompositionSchema,
  compositionNotes: z.string().trim().max(500).optional(),
};

export const decisionFrameInputSchema = z.strictObject(
  decisionFrameFields,
);

export const decisionFrameSchema = z.strictObject({
  ...decisionFrameFields,
  revision: revisionSchema,
});

export const decisionAnalysisRunSchema = z.strictObject({
  id: idSchema,
  decisionId: idSchema,
  frameRevision: revisionSchema,
  inputHash: z.string().min(1).max(128),
  inputSnapshot: decisionAnalysisInputSnapshotSchema,
  generatedAnalysis: decisionAnalysisSchema,
  acceptedAnalysis: decisionAnalysisSchema,
  model: z.strictObject({
    providerId: z.string().min(1).max(100),
    modelId: z.string().min(1).max(100),
  }),
  sourceUserMessageIds: z.array(idSchema).min(1).max(4),
  createdAt: timestampSchema,
  savedAt: timestampSchema,
  savedBy: actorSchema,
});

export const decisionCurrentSchema = z.strictObject({
  discussionId: idSchema,
  outcomeId: idSchema,
  analysisRunId: idSchema,
  ruleId: z.string().min(1).max(32).optional(),
  decidedAt: timestampSchema,
  decidedBy: actorSchema,
});

export const decisionSchema = z.strictObject({
  id: idSchema,
  workspaceId: idSchema,
  boardId: idSchema,
  primaryDiscussionId: idSchema,
  title: z.string().trim().min(1).max(160),
  frame: decisionFrameSchema,
  analysisRuns: z.array(decisionAnalysisRunSchema).optional(),
  currentDecision: decisionCurrentSchema.optional(),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
  revision: revisionSchema,
  archivedAt: timestampSchema.optional(),
  archivedBy: actorSchema.optional(),
});

export type DecisionFrameInput = z.infer<typeof decisionFrameInputSchema>;
export type DecisionFrameDto = z.infer<typeof decisionFrameSchema>;
export type DecisionDto = z.infer<typeof decisionSchema>;
