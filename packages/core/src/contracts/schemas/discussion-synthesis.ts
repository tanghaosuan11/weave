import { z } from "zod";
import {
  bodyTextSchema,
  idSchema,
  knowledgeTypeSchema,
  relationTypeSchema,
  titleSchema,
} from "./common.js";
import { discussionSummaryDraftSchema } from "./discussion-summary.js";
import { relationExtractionEndpointSchema } from "./extraction.js";

const sourceMessageIndexesSchema = z
  .array(z.number().int().min(0).max(99))
  .min(1)
  .max(8);

export const discussionSynthesisItemSchema = z.strictObject({
  type: knowledgeTypeSchema,
  title: titleSchema,
  body: bodyTextSchema,
  sourceMessageIndexes: sourceMessageIndexesSchema,
});

export const discussionSynthesisRelationSchema = z.strictObject({
  source: relationExtractionEndpointSchema,
  target: relationExtractionEndpointSchema,
  type: relationTypeSchema,
  statement: z.string().max(1000).optional(),
  sourceMessageIndexes: sourceMessageIndexesSchema,
});

export const discussionSynthesisOpenQuestionSchema = z.strictObject({
  text: z.string().trim().min(1).max(300),
  sourceMessageIndexes: sourceMessageIndexesSchema,
});

export const discussionSynthesisExtractionSchema = z.strictObject({
  items: z.array(discussionSynthesisItemSchema).max(5),
  relations: z.array(discussionSynthesisRelationSchema).max(8),
  openQuestions: z.array(discussionSynthesisOpenQuestionSchema).max(3),
});

export type DiscussionSynthesisExtraction = z.infer<
  typeof discussionSynthesisExtractionSchema
>;
export type DiscussionSynthesisItem = z.infer<
  typeof discussionSynthesisItemSchema
>;
export type DiscussionSynthesisRelation = z.infer<
  typeof discussionSynthesisRelationSchema
>;
export type DiscussionSynthesisOpenQuestion = z.infer<
  typeof discussionSynthesisOpenQuestionSchema
>;

export const discussionSynthesisHttpRequestSchema = z.strictObject({
  requestId: z.string().min(1).max(128),
  boardId: idSchema,
  discussionId: idSchema,
  messages: z
    .array(
      z.strictObject({
        messageId: idSchema,
        role: z.enum(["user", "assistant"]),
        content: z.string().max(8000),
      }),
    )
    .min(1)
    .max(100),
  existingObjects: z
    .array(
      z.strictObject({
        objectId: idSchema,
        type: knowledgeTypeSchema,
        title: z.string().max(160),
        bodyExcerpt: z.string().max(1200).optional(),
      }),
    )
    .max(12)
    .optional(),
  summary: discussionSummaryDraftSchema.optional(),
});

export type DiscussionSynthesisHttpRequest = z.infer<
  typeof discussionSynthesisHttpRequestSchema
>;
