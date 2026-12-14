import { z } from "zod";
import { idSchema, timestampSchema } from "./common.js";

const summaryTextSchema = z.string().trim().min(1).max(500);

/** Model-facing summary claim. Uses indexes into the request messages. */
export const discussionSummaryClaimDraftSchema = z.strictObject({
  text: summaryTextSchema,
  sourceMessageIndexes: z
    .array(z.number().int().min(0).max(99))
    .min(1)
    .max(4),
});

export type DiscussionSummaryClaimDraft = z.infer<
  typeof discussionSummaryClaimDraftSchema
>;

/**
 * Model-facing summary extraction. Every claim must cite at least one
 * provided message; summary text is not a source.
 */
export const discussionSummaryExtractionSchema = z.strictObject({
  overview: z.string().trim().min(1).max(1200),
  userAsserted: z.array(discussionSummaryClaimDraftSchema).max(8),
  aiSuggested: z.array(discussionSummaryClaimDraftSchema).max(8),
  unresolved: z.array(discussionSummaryClaimDraftSchema).max(8),
});

export type DiscussionSummaryExtraction = z.infer<
  typeof discussionSummaryExtractionSchema
>;

/** Stored summary claim with resolved message ids. */
export const discussionSummaryClaimSchema = z.strictObject({
  text: summaryTextSchema,
  sourceMessageIds: z.array(idSchema).max(4),
});

export type DiscussionSummaryClaimDto = z.infer<
  typeof discussionSummaryClaimSchema
>;

const summaryFields = {
  overview: z.string().trim().min(1).max(1200),
  userAsserted: z.array(discussionSummaryClaimSchema).max(8),
  aiSuggested: z.array(discussionSummaryClaimSchema).max(8),
  unresolved: z.array(discussionSummaryClaimSchema).max(8),
};

/** Summary payload returned by the AI route and stored on a discussion. */
export const discussionSummaryDraftSchema = z.strictObject(summaryFields);

export type DiscussionSummaryDraft = z.infer<
  typeof discussionSummaryDraftSchema
>;

/** Summary payload accepted by the update command, with coverage. */
export const discussionSummaryInputSchema = z.strictObject({
  ...summaryFields,
  coveredThroughMessageId: idSchema,
});

export const discussionSummarySchema = z.strictObject({
  ...summaryFields,
  coveredThroughMessageId: idSchema,
  summaryVersion: z.literal(2).optional(),
  updatedAt: timestampSchema,
});

export type DiscussionSummaryInput = z.infer<
  typeof discussionSummaryInputSchema
>;

/**
 * Chat context only needs the text, not source ids. Source-aware synthesis
 * uses the stored claims instead.
 */
export const discussionSummaryContextSchema = z.strictObject({
  overview: z.string().trim().min(1).max(1200),
  userAsserted: z.array(z.string().trim().min(1).max(500)).max(8),
  aiSuggested: z.array(z.string().trim().min(1).max(500)).max(8),
  unresolved: z.array(z.string().trim().min(1).max(500)).max(8),
});

export type DiscussionSummaryContext = z.infer<
  typeof discussionSummaryContextSchema
>;

export const discussionSummaryHttpRequestSchema = z.strictObject({
  requestId: z.string().min(1).max(128),
  boardId: idSchema,
  messages: z
    .array(
      z.strictObject({
        messageId: idSchema,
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
