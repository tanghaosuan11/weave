import { z } from "zod";
import {
  bodyTextSchema,
  detailsSchema,
  idSchema,
  knowledgeTypeSchema,
  pointSchema,
  relationTypeSchema,
  revisionSchema,
  revisitConditionSchema,
  reviewStatusSchema,
  sizeSchema,
  tagSchema,
  titleSchema,
} from "./common.js";

const refSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[a-zA-Z][a-zA-Z0-9_-]*$/);

const proposedObjectSchema = z
  .strictObject({
    type: knowledgeTypeSchema,
    title: titleSchema,
    body: bodyTextSchema,
    tags: z.array(tagSchema).max(20).optional(),
    details: detailsSchema.optional(),
    revisit: revisitConditionSchema.optional(),
  })
  .superRefine((value, ctx) => {
    if (!value.details) return;
    const expected =
      value.type === "evidence"
        ? "evidence"
        : value.type === "question"
          ? "question"
          : value.type === "hypothesis"
            ? "hypothesis"
            : value.type === "conclusion"
              ? "conclusion"
              : value.type === "counterargument"
                ? "counterargument"
                : "none";
    if (value.details.kind !== expected) {
      ctx.addIssue({
        code: "custom",
        message: `${value.type} object requires details.kind=${expected}`,
      });
    }
  });

const objectRefSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("existing"), objectId: idSchema }),
  z.strictObject({ kind: z.literal("new"), ref: refSchema }),
]);

const sectionRefSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("existing"), sectionId: idSchema }),
  z.strictObject({ kind: z.literal("new"), ref: refSchema }),
]);

const operationBase = {
  opId: refSchema,
  rationale: z.string().max(1000).optional(),
};

const createObjectOperationSchema = z.strictObject({
  ...operationBase,
  type: z.literal("create_object"),
  ref: refSchema,
  object: proposedObjectSchema,
});

const updateObjectOperationSchema = z.strictObject({
  ...operationBase,
  type: z.literal("update_object"),
  target: z.strictObject({ kind: z.literal("existing"), objectId: idSchema }),
  patch: z
    .strictObject({
      title: titleSchema.optional(),
      body: bodyTextSchema.optional(),
      tags: z.array(tagSchema).max(20).optional(),
      details: detailsSchema.optional(),
    })
    .refine((patch) => Object.keys(patch).length > 0, "patch cannot be empty"),
});

const createRelationOperationSchema = z.strictObject({
  ...operationBase,
  type: z.literal("create_relation"),
  source: objectRefSchema,
  target: objectRefSchema,
  relationType: relationTypeSchema,
  statement: z.string().max(1000).optional(),
});

const appendObjectAnnotationOperationSchema = z.strictObject({
  ...operationBase,
  type: z.literal("append_object_annotation"),
  target: z.strictObject({ kind: z.literal("existing"), objectId: idSchema }),
  text: z.string().trim().min(1).max(4000),
});

const reclassifyObjectOperationSchema = z.strictObject({
  ...operationBase,
  type: z.literal("reclassify_object"),
  target: z.strictObject({
    kind: z.literal("existing"),
    objectId: idSchema,
  }),
  targetType: knowledgeTypeSchema,
});

const updateRelationOperationSchema = z.strictObject({
  ...operationBase,
  type: z.literal("update_relation"),
  target: z.strictObject({ relationId: idSchema }),
  patch: z
    .strictObject({
      type: relationTypeSchema.optional(),
      statement: z.string().max(1000).nullable().optional(),
      reviewStatus: reviewStatusSchema.optional(),
    })
    .refine((patch) => Object.keys(patch).length > 0, "patch cannot be empty"),
});

const createSectionOperationSchema = z.strictObject({
  ...operationBase,
  type: z.literal("create_section"),
  ref: refSchema,
  title: titleSchema,
  color: z.string().max(32).nullable().optional(),
});

const placeObjectOperationSchema = z.strictObject({
  ...operationBase,
  type: z.literal("place_object"),
  object: objectRefSchema,
  position: pointSchema.optional(),
  size: sizeSchema.optional(),
  section: sectionRefSchema.optional(),
});

export const promotionSourceSchema = z.strictObject({
  outcomeId: idSchema,
  outcomeRevision: revisionSchema,
  createObjectOpId: z.string().min(1).max(64),
  placeObjectOpId: z.string().min(1).max(64),
});

export type PromotionSourceDto = z.infer<typeof promotionSourceSchema>;

export const AIProposalDraftSchema = z
  .strictObject({
    schemaVersion: z.literal(1),
    summary: z.string().trim().min(1).max(500),
    response: z.string().max(12_000),
    operations: z
      .array(
        z.discriminatedUnion("type", [
          createObjectOperationSchema,
          updateObjectOperationSchema,
          appendObjectAnnotationOperationSchema,
          reclassifyObjectOperationSchema,
          createRelationOperationSchema,
          updateRelationOperationSchema,
          createSectionOperationSchema,
          placeObjectOperationSchema,
        ]),
      )
      .max(30),
    openQuestions: z.array(z.string().max(500)).max(10).optional(),
  })
  .superRefine((draft, ctx) => {
    const opIds = new Set<string>();
    const objectRefs = new Set<string>();
    const sectionRefs = new Set<string>();

    for (const [index, operation] of draft.operations.entries()) {
      if (opIds.has(operation.opId)) {
        ctx.addIssue({
          code: "custom",
          path: ["operations", index, "opId"],
          message: "duplicate opId",
        });
      }
      opIds.add(operation.opId);

      if (operation.type === "create_object") {
        if (objectRefs.has(operation.ref)) {
          ctx.addIssue({
            code: "custom",
            path: ["operations", index, "ref"],
            message: "duplicate object ref",
          });
        }
        objectRefs.add(operation.ref);
      }

      if (operation.type === "create_section") {
        if (sectionRefs.has(operation.ref)) {
          ctx.addIssue({
            code: "custom",
            path: ["operations", index, "ref"],
            message: "duplicate section ref",
          });
        }
        sectionRefs.add(operation.ref);
      }
    }

    for (const [index, operation] of draft.operations.entries()) {
      if (operation.type === "create_relation") {
        for (const ref of [operation.source, operation.target]) {
          if (ref.kind === "new" && !objectRefs.has(ref.ref)) {
            ctx.addIssue({
              code: "custom",
              path: ["operations", index],
              message: `unknown object ref: ${ref.ref}`,
            });
          }
        }
      }
      if (operation.type === "place_object") {
        if (operation.object.kind === "new" && !objectRefs.has(operation.object.ref)) {
          ctx.addIssue({
            code: "custom",
            path: ["operations", index],
            message: `unknown object ref: ${operation.object.ref}`,
          });
        }
        if (
          operation.section?.kind === "new" &&
          !sectionRefs.has(operation.section.ref)
        ) {
          ctx.addIssue({
            code: "custom",
            path: ["operations", index],
            message: `unknown section ref: ${operation.section.ref}`,
          });
        }
      }
    }
  });

export type AIProposalDraft = z.infer<typeof AIProposalDraftSchema>;
export type AIProposalOperation = AIProposalDraft["operations"][number];
