import { z } from "zod";
import { OPTION_COMPOSITIONS } from "../../domain/decision/types.js";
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

export const decisionSchema = z.strictObject({
  id: idSchema,
  workspaceId: idSchema,
  boardId: idSchema,
  primaryDiscussionId: idSchema,
  title: z.string().trim().min(1).max(160),
  frame: decisionFrameSchema,
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
  revision: revisionSchema,
  archivedAt: timestampSchema.optional(),
  archivedBy: actorSchema.optional(),
});

export type DecisionFrameInput = z.infer<typeof decisionFrameInputSchema>;
export type DecisionFrameDto = z.infer<typeof decisionFrameSchema>;
export type DecisionDto = z.infer<typeof decisionSchema>;
