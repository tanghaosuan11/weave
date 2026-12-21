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

export const MAX_ANSWER_AUDIT_ALIASES = 8;
const MAX_ANSWER_AUDIT_CLAIMS = 20;

function normalizeAliasList(value: unknown): unknown {
  if (!Array.isArray(value)) return value;
  const unique: unknown[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (typeof item === "string") {
      if (seen.has(item)) continue;
      seen.add(item);
    }
    unique.push(item);
    if (unique.length >= MAX_ANSWER_AUDIT_ALIASES) break;
  }
  return unique;
}

/**
 * Clamp over-eager model citations before strict validation. The audit model
 * often cites more than the display cap when the context contains many
 * evidence cards; keeping the first N unique aliases preserves attribution
 * instead of failing the whole audit job.
 */
export function normalizeAnswerAuditDraftInput(value: unknown): unknown {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return value;
  }
  const input = value as Record<string, unknown>;
  if (!Array.isArray(input.claims)) return value;
  const claims = input.claims
    .slice(0, MAX_ANSWER_AUDIT_CLAIMS)
    .map((claim) => {
      if (!claim || typeof claim !== "object" || Array.isArray(claim)) {
        return claim;
      }
      const record = claim as Record<string, unknown>;
      const provenance = record.provenance;
      if (
        !provenance ||
        typeof provenance !== "object" ||
        Array.isArray(provenance)
      ) {
        return claim;
      }
      const p = provenance as Record<string, unknown>;
      if (p.kind === "board" && Array.isArray(p.objectAliases)) {
        return {
          ...record,
          provenance: {
            ...p,
            objectAliases: normalizeAliasList(p.objectAliases),
          },
        };
      }
      if (p.kind === "inference" && Array.isArray(p.basedOnAliases)) {
        return {
          ...record,
          provenance: {
            ...p,
            basedOnAliases: normalizeAliasList(p.basedOnAliases),
          },
        };
      }
      return claim;
    });
  return { ...input, claims };
}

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
    objectAliases: z
      .array(objectAliasSchema)
      .min(1)
      .max(MAX_ANSWER_AUDIT_ALIASES),
  }),
  z.strictObject({ kind: z.literal("external") }),
  z.strictObject({
    kind: z.literal("inference"),
    basedOnAliases: z
      .array(objectAliasSchema)
      .max(MAX_ANSWER_AUDIT_ALIASES)
      .optional(),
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
    objects: z
      .array(answerAuditSourceSchema)
      .min(1)
      .max(MAX_ANSWER_AUDIT_ALIASES),
  }),
  z.strictObject({ kind: z.literal("external") }),
  z.strictObject({
    kind: z.literal("inference"),
    basedOn: z.array(answerAuditSourceSchema).max(MAX_ANSWER_AUDIT_ALIASES),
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
