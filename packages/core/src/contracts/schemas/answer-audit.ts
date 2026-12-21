import { z } from "zod";
import {
  actorSchema,
  annotationContextSchema,
  detailsSchema,
  idSchema,
  knowledgeTypeSchema,
  revisionSchema,
} from "./common.js";

const objectAliasSchema = z.string().regex(/^O[1-9][0-9]*$/);

export const answerAuditObjectSchema = z.strictObject({
  alias: objectAliasSchema,
  objectId: idSchema,
  revision: revisionSchema,
  type: knowledgeTypeSchema,
  title: z.string().max(160),
  bodyExcerpt: z.string().max(200_000),
  /** Same structured details shown to the answering model. */
  details: detailsSchema.optional(),
  /** Same approved annotations shown to the answering model. */
  annotations: z.array(annotationContextSchema).max(10).optional(),
});

export const answerAuditHttpRequestSchema = z.strictObject({
  requestId: z.string().min(1).max(128),
  boardId: idSchema,
  answer: z.string().min(1).max(100_000),
  objects: z.array(answerAuditObjectSchema).min(1).max(60),
});

export type AnswerAuditHttpRequest = z.infer<
  typeof answerAuditHttpRequestSchema
>;

const provenanceDraftSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("board"),
    objectAliases: z.array(objectAliasSchema).min(1).max(3),
  }),
  z.strictObject({ kind: z.literal("external") }),
  z.strictObject({
    kind: z.literal("inference"),
    basedOnAliases: z.array(objectAliasSchema).max(3).optional(),
  }),
  z.strictObject({ kind: z.literal("unverified") }),
]);

export const answerAuditDraftSchema = z.strictObject({
  claims: z
    .array(
      z.strictObject({
        text: z.string().min(1).max(500),
        provenance: provenanceDraftSchema,
      }),
    )
    .max(20),
});

export type AnswerAuditDraft = z.infer<typeof answerAuditDraftSchema>;

export const answerAuditSourceSchema = z.strictObject({
  objectId: idSchema,
  revision: revisionSchema,
  title: z.string().max(160),
});

export const answerClaimProvenanceSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("board"),
    objects: z.array(answerAuditSourceSchema).min(1).max(3),
  }),
  z.strictObject({ kind: z.literal("external") }),
  z.strictObject({
    kind: z.literal("inference"),
    basedOn: z.array(answerAuditSourceSchema).max(3),
  }),
  z.strictObject({ kind: z.literal("unverified") }),
]);

export const answerClaimAuditSchema = z.strictObject({
  text: z.string().min(1).max(500),
  provenance: answerClaimProvenanceSchema,
  review: z
    .strictObject({
      editedAt: z.number().int().nonnegative(),
      editedBy: actorSchema,
      originalProvenance: answerClaimProvenanceSchema,
      restoredAt: z.number().int().nonnegative().optional(),
      restoredBy: actorSchema.optional(),
    })
    .optional(),
});

const answerAuditLayerStatusSchema = z.enum([
  "not_run",
  "completed",
  "failed",
  "not_applicable",
]);

export const answerAuditSchema = z.strictObject({
  schemaVersion: z.literal(1),
  auditedAt: z.number().int().nonnegative(),
  claims: z.array(answerClaimAuditSchema).max(20),
  contextHash: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  requestHash: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  auditScope: z
    .enum(["canonical_context", "knowledge_cards_only", "custom"])
    .optional(),
  layers: z
    .strictObject({
      contextReceipt: answerAuditLayerStatusSchema,
      claimAttribution: answerAuditLayerStatusSchema,
      evidenceSupport: answerAuditLayerStatusSchema,
    })
    .optional(),
});

export type AnswerAuditParsed = z.infer<typeof answerAuditSchema>;

export const answerAuditJobRequestSchema = z.strictObject({
  messageId: idSchema,
  force: z.boolean().optional(),
});

export type AnswerAuditJobRequest = z.infer<
  typeof answerAuditJobRequestSchema
>;
