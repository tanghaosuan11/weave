import { z } from "zod";
import {
  detailsSchema,
  idSchema,
  knowledgeTypeSchema,
  relationTypeSchema,
  reviewStatusSchema,
  revisionSchema,
} from "./common.js";

export const aiContextSchema = z.strictObject({
  board: z.strictObject({
    id: idSchema,
    title: z.string(),
    revision: revisionSchema,
  }),
  selectedObjects: z.array(
    z.strictObject({
      id: idSchema,
      revision: revisionSchema,
      type: knowledgeTypeSchema,
      title: z.string(),
      bodyExcerpt: z.string(),
      details: detailsSchema,
    }),
  ),
  relatedObjects: z.array(
    z.strictObject({
      id: idSchema,
      revision: revisionSchema,
      type: knowledgeTypeSchema,
      title: z.string(),
      bodyExcerpt: z.string(),
    }),
  ),
  relations: z.array(
    z.strictObject({
      id: idSchema,
      revision: revisionSchema,
      sourceObjectId: idSchema,
      targetObjectId: idSchema,
      type: relationTypeSchema,
      statement: z.string().optional(),
      reviewStatus: reviewStatusSchema,
    }),
  ),
  recentMessages: z.array(
    z.strictObject({
      role: z.enum(["user", "assistant"]),
      content: z.string(),
    }),
  ),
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
