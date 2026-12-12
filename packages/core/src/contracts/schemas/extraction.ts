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
 * Relations are a separate, explicit extraction. Endpoints reference an
 * index in either the extracted items or the existing board objects, never
 * a model-generated id.
 */
export const relationExtractionEndpointSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("extracted"),
    index: z.number().int().min(0).max(5),
  }),
  z.strictObject({
    kind: z.literal("existing"),
    index: z.number().int().min(0).max(11),
  }),
]);

export type RelationExtractionEndpoint = z.infer<
  typeof relationExtractionEndpointSchema
>;

export const relationExtractionSchema = z.strictObject({
  relations: z
    .array(
      z.strictObject({
        source: relationExtractionEndpointSchema,
        target: relationExtractionEndpointSchema,
        type: relationTypeSchema,
        statement: z.string().max(1000).optional(),
      }),
    )
    .max(10),
});

export type RelationExtraction = z.infer<typeof relationExtractionSchema>;

export const relationExtractionExistingObjectSchema = z.strictObject({
  objectId: idSchema,
  type: knowledgeTypeSchema,
  title: z.string().max(160),
  bodyExcerpt: z.string().max(2000).optional(),
});

export const relationExtractionHttpRequestSchema = z.strictObject({
  requestId: z.string().min(1).max(128),
  boardId: idSchema,
  sourceText: z.string().max(20_000).optional(),
  items: z.array(objectExtractionItemSchema).min(1).max(6),
  existingObjects: z
    .array(relationExtractionExistingObjectSchema)
    .max(12)
    .optional(),
});

export type RelationExtractionHttpRequest = z.infer<
  typeof relationExtractionHttpRequestSchema
>;

/**
 * Additive updates to existing cards. The model returns an annotation, not a
 * replacement title/body, so the user-authored body stays intact.
 */
export const objectUpdateExtractionUpdateSchema = z.strictObject({
  objectIndex: z.number().int().min(0).max(11),
  annotation: z.string().trim().min(1).max(2000),
  reason: z.string().trim().max(300).optional(),
});

export const objectUpdateExtractionSchema = z.strictObject({
  updates: z.array(objectUpdateExtractionUpdateSchema).max(4),
});

export type ObjectUpdateExtraction = z.infer<
  typeof objectUpdateExtractionSchema
>;
export type ObjectUpdateExtractionUpdate = z.infer<
  typeof objectUpdateExtractionUpdateSchema
>;

export const objectUpdateExtractionHttpRequestSchema = z.strictObject({
  requestId: z.string().min(1).max(128),
  boardId: idSchema,
  sourceText: z.string().trim().min(1).max(20_000),
  objects: z
    .array(
      z.strictObject({
        objectId: idSchema,
        type: knowledgeTypeSchema,
        title: z.string().max(160),
        bodyExcerpt: z.string().max(2000),
        annotations: z.array(z.string().max(1000)).max(6).optional(),
      }),
    )
    .min(1)
    .max(12),
});

export type ObjectUpdateExtractionHttpRequest = z.infer<
  typeof objectUpdateExtractionHttpRequestSchema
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
