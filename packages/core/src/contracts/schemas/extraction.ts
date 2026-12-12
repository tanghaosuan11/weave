import { z } from "zod";
import {
  bodyTextSchema,
  idSchema,
  knowledgeTypeSchema,
  relationTypeSchema,
  titleSchema,
} from "./common.js";

/**
 * Model-facing extraction: flat items only. No ids, revisions, refs,
 * positions, dependencies, or relation planning.
 */
export const objectExtractionItemSchema = z.strictObject({
  type: knowledgeTypeSchema,
  title: titleSchema,
  body: bodyTextSchema,
});

export const objectExtractionSchema = z.strictObject({
  items: z.array(objectExtractionItemSchema).min(1).max(6),
});

export type ObjectExtraction = z.infer<typeof objectExtractionSchema>;
export type ObjectExtractionItem = z.infer<typeof objectExtractionItemSchema>;

/**
 * Relations are a separate, explicit extraction. Indices refer to the
 * object extraction array, not to model-generated ids.
 */
export const relationExtractionSchema = z.strictObject({
  relations: z
    .array(
      z.strictObject({
        sourceIndex: z.number().int().min(0).max(5),
        targetIndex: z.number().int().min(0).max(5),
        type: relationTypeSchema,
        statement: z.string().max(1000).optional(),
      }),
    )
    .max(10),
});

export type RelationExtraction = z.infer<typeof relationExtractionSchema>;

export const relationExtractionHttpRequestSchema = z.strictObject({
  requestId: z.string().min(1).max(128),
  boardId: idSchema,
  sourceText: z.string().max(20_000).optional(),
  items: z.array(objectExtractionItemSchema).min(1).max(6),
});

export type RelationExtractionHttpRequest = z.infer<
  typeof relationExtractionHttpRequestSchema
>;

export const objectExtractionHttpRequestSchema = z.strictObject({
  requestId: z.string().min(1).max(128),
  boardId: idSchema,
  sourceText: z.string().trim().min(1).max(20_000),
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

export type ObjectExtractionHttpRequest = z.infer<
  typeof objectExtractionHttpRequestSchema
>;
