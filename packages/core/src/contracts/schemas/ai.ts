import { z } from "zod";
import {
  actorSchema,
  annotationContextSchema,
  detailsSchema,
  idSchema,
  knowledgeTypeSchema,
  relationTypeSchema,
  reviewStatusSchema,
  revisionSchema,
  timestampSchema,
} from "./common.js";
import { discussionSummaryContextSchema } from "./discussion-summary.js";
import { optionCompositionSchema } from "./decision.js";
import {
  discussionOutcomeKindSchema,
  outcomeCapturedFromSchema,
} from "./discussion-outcome.js";

const includedAsSchema = z.enum([
  "root",
  "pinned",
  "turn_reference",
  "related",
  "search_result",
]);

const aiContextOutcomeSchema = z.strictObject({
  id: idSchema,
  revision: revisionSchema,
  kind: discussionOutcomeKindSchema,
  text: z.string().max(4000),
  origin: actorSchema,
  keptBy: actorSchema,
  keptAt: timestampSchema,
  sourceMessageIds: z.array(idSchema).max(4),
  capturedFrom: outcomeCapturedFromSchema,
});

export const aiContextSchema = z.strictObject({
  board: z.strictObject({
    id: idSchema,
    title: z.string().max(160),
    revision: revisionSchema,
  }),
  scopeKind: z.enum(["inquiry", "selection", "open"]).optional(),
  summary: discussionSummaryContextSchema.optional(),
  keptOutcomes: z.array(aiContextOutcomeSchema).max(12).optional(),
  decision: z
    .strictObject({
      id: idSchema,
      frameRevision: revisionSchema,
      composition: optionCompositionSchema,
      compositionNotes: z.string().max(500).optional(),
    })
    .optional(),
  selectedObjects: z
    .array(
      z.strictObject({
        id: idSchema,
        revision: revisionSchema,
        includedAs: includedAsSchema,
        type: knowledgeTypeSchema,
        title: z.string().max(160),
        tags: z.array(z.string().trim().min(1).max(64)).max(20).default([]),
        decisionRole: z
          .enum(["question", "option", "criterion", "scenario", "evidence"])
          .optional(),
        bodyExcerpt: z.string().max(4000),
        details: detailsSchema,
        origin: actorSchema,
        annotations: z.array(annotationContextSchema).max(10).optional(),
      }),
    )
    .max(30),
  relatedObjects: z
    .array(
      z.strictObject({
        id: idSchema,
        revision: revisionSchema,
        includedAs: includedAsSchema,
        type: knowledgeTypeSchema,
        title: z.string().max(160),
        tags: z.array(z.string().trim().min(1).max(64)).max(20).default([]),
        decisionRole: z
          .enum(["question", "option", "criterion", "scenario", "evidence"])
          .optional(),
        bodyExcerpt: z.string().max(2000),
        details: detailsSchema,
        origin: actorSchema,
        annotations: z.array(annotationContextSchema).max(10).optional(),
      }),
    )
    .max(40),
  relations: z
    .array(
      z.strictObject({
        id: idSchema,
        revision: revisionSchema,
        sourceObjectId: idSchema,
        targetObjectId: idSchema,
        type: relationTypeSchema,
        statement: z.string().max(1000).optional(),
        reviewStatus: reviewStatusSchema,
        origin: actorSchema,
      }),
    )
    .max(100),
  recentMessages: z
    .array(
      z.strictObject({
        role: z.enum(["user", "assistant"]),
        content: z.string().max(8000),
      }),
    )
    .max(20),
});

export const aiTurnHttpRequestSchema = z.strictObject({
  requestId: z.string().min(1).max(128),
  mode: z.enum(["answer", "propose"]),
  prompt: z.string().trim().min(1).max(8000),
  boardId: idSchema,
  discussionId: idSchema,
  context: aiContextSchema,
});

export type AITurnHttpRequest = z.infer<typeof aiTurnHttpRequestSchema>;
export type AIContextDto = z.infer<typeof aiContextSchema>;
