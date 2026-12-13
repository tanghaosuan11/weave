import { z } from "zod";
import { idSchema, timestampSchema } from "./common.js";

const summaryFields = {
  overview: z.string().trim().min(1).max(1200),
  userAsserted: z.array(z.string().trim().min(1).max(500)).max(8),
  aiSuggested: z.array(z.string().trim().min(1).max(500)).max(8),
  unresolved: z.array(z.string().trim().min(1).max(500)).max(8),
};

/** Model-facing summary draft: no ids, revisions, or coverage metadata. */
export const discussionSummaryDraftSchema = z.strictObject(summaryFields);

export type DiscussionSummaryDraft = z.infer<
  typeof discussionSummaryDraftSchema
>;

/** Summary payload stored on a discussion, with coverage. */
export const discussionSummaryInputSchema = z.strictObject({
  ...summaryFields,
  coveredThroughMessageId: idSchema,
});

export const discussionSummarySchema = z.strictObject({
  ...summaryFields,
  coveredThroughMessageId: idSchema,
  updatedAt: timestampSchema,
});

export type DiscussionSummaryInput = z.infer<
  typeof discussionSummaryInputSchema
>;

export const discussionSummaryHttpRequestSchema = z.strictObject({
  requestId: z.string().min(1).max(128),
  boardId: idSchema,
  messages: z
    .array(
      z.strictObject({
        role: z.enum(["user", "assistant"]),
        content: z.string().trim().min(1).max(8000),
      }),
    )
    .min(1)
    .max(100),
  previousSummary: discussionSummaryDraftSchema.optional(),
});

export type DiscussionSummaryHttpRequest = z.infer<
  typeof discussionSummaryHttpRequestSchema
>;
