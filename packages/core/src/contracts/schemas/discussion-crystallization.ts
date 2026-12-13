import { z } from "zod";
import {
  bodyTextSchema,
  idSchema,
  knowledgeTypeSchema,
  titleSchema,
} from "./common.js";

const sourceMessageIndexesSchema = z
  .array(z.number().int().min(0).max(99))
  .min(1)
  .max(6);

export const discussionCrystallizationItemSchema = z.strictObject({
  type: knowledgeTypeSchema,
  title: titleSchema,
  body: bodyTextSchema,
  sourceMessageIndexes: sourceMessageIndexesSchema,
  rationale: z.string().trim().min(1).max(300),
  assumptions: z
    .array(z.string().trim().min(1).max(200))
    .max(3),
  revisitWhen: z.string().trim().max(300).optional(),
});

export const discussionCrystallizationExtractionSchema = z.strictObject({
  items: z.array(discussionCrystallizationItemSchema).min(1).max(3),
});

export type DiscussionCrystallizationExtraction = z.infer<
  typeof discussionCrystallizationExtractionSchema
>;
export type DiscussionCrystallizationItem = z.infer<
  typeof discussionCrystallizationItemSchema
>;

export const discussionCrystallizationHttpRequestSchema = z.strictObject({
  requestId: z.string().min(1).max(128),
  boardId: idSchema,
  discussionId: idSchema,
  selectedText: z.string().trim().min(1).max(4000),
  messages: z
    .array(
      z.strictObject({
        messageId: idSchema,
        role: z.enum(["user", "assistant"]),
        content: z.string().max(8000),
      }),
    )
    .min(1)
    .max(20),
  existingObjects: z
    .array(
      z.strictObject({
        objectId: idSchema,
        type: knowledgeTypeSchema,
        title: z.string().max(160),
      }),
    )
    .max(12)
    .optional(),
});

export type DiscussionCrystallizationHttpRequest = z.infer<
  typeof discussionCrystallizationHttpRequestSchema
>;
