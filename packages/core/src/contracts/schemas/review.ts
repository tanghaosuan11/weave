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
} from "./common.js";

export const reviewFindingKindSchema = z.enum([
  "unsupported_claim",
  "missing_evidence",
  "contradiction",
  "hidden_assumption",
  "open_question",
  "weak_relation",
]);

export type ReviewFindingKind = z.infer<typeof reviewFindingKindSchema>;

const objectAliasSchema = z.string().regex(/^O[1-9][0-9]*$/);
const relationAliasSchema = z.string().regex(/^R[1-9][0-9]*$/);

export const thinkingScopeSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("selection"),
    objectIds: z.array(idSchema).min(1).max(12),
  }),
  z.strictObject({
    kind: z.literal("inquiry"),
    rootObjectIds: z.array(idSchema).min(1).max(3),
  }),
]);

export type ThinkingScope = z.infer<typeof thinkingScopeSchema>;

export const reviewObjectContextSchema = z.strictObject({
  alias: objectAliasSchema,
  objectId: idSchema,
  revision: revisionSchema,
  type: knowledgeTypeSchema,
  title: z.string().max(160),
  bodyExcerpt: z.string().max(2000),
  details: detailsSchema,
  origin: actorSchema,
  annotations: z.array(annotationContextSchema).max(10).optional(),
});

export const reviewRelationContextSchema = z.strictObject({
  alias: relationAliasSchema,
  relationId: idSchema,
  revision: revisionSchema,
  sourceAlias: objectAliasSchema,
  targetAlias: objectAliasSchema,
  type: relationTypeSchema,
  statement: z.string().max(1000).optional(),
  reviewStatus: reviewStatusSchema,
  origin: actorSchema,
});

export const reviewContextSchema = z.strictObject({
  board: z.strictObject({
    id: idSchema,
    title: z.string().max(160),
    revision: revisionSchema,
  }),
  scope: thinkingScopeSchema,
  objects: z.array(reviewObjectContextSchema).min(1).max(30),
  relations: z.array(reviewRelationContextSchema).max(60),
});

export type ReviewContext = z.infer<typeof reviewContextSchema>;
export type ReviewObjectContext = z.infer<typeof reviewObjectContextSchema>;
export type ReviewRelationContext = z.infer<typeof reviewRelationContextSchema>;

export const aiReviewHttpRequestSchema = z.strictObject({
  requestId: z.string().min(1).max(128),
  boardId: idSchema,
  context: reviewContextSchema,
});

export type AIReviewHttpRequest = z.infer<typeof aiReviewHttpRequestSchema>;

export const reviewFindingDraftSchema = z.strictObject({
  kind: reviewFindingKindSchema,
  targets: z
    .array(
      z.discriminatedUnion("kind", [
        z.strictObject({
          kind: z.literal("object"),
          // Keep the draft loose; the program validates aliases against the
          // context and drops invalid findings.
          alias: z.string().min(1).max(32),
        }),
        z.strictObject({
          kind: z.literal("relation"),
          alias: z.string().min(1).max(32),
        }),
      ]),
    )
    .min(1)
    .max(4),
  explanation: z.string().trim().min(1).max(1200),
  suggestedAction: z.string().trim().min(1).max(600).optional(),
});

export type ReviewFindingDraft = z.infer<typeof reviewFindingDraftSchema>;

export const thinkingReviewDraftSchema = z.strictObject({
  summary: z.string().trim().max(1200),
  // Accept a few extras and let the program rank/trim to 3. Rejecting the
  // whole review because the model returned four rows is too brittle.
  findings: z.array(reviewFindingDraftSchema).max(10),
});

export type ThinkingReviewDraft = z.infer<typeof thinkingReviewDraftSchema>;

export const reviewObjectTargetSchema = z.strictObject({
  kind: z.literal("object"),
  objectId: idSchema,
  revision: revisionSchema,
  type: knowledgeTypeSchema,
  title: z.string().max(160),
});

export const reviewRelationTargetSchema = z.strictObject({
  kind: z.literal("relation"),
  relationId: idSchema,
  revision: revisionSchema,
  sourceObjectId: idSchema,
  targetObjectId: idSchema,
  sourceTitle: z.string().max(160),
  targetTitle: z.string().max(160),
  type: relationTypeSchema,
});

export const reviewTargetSchema = z.discriminatedUnion("kind", [
  reviewObjectTargetSchema,
  reviewRelationTargetSchema,
]);

export type ReviewTarget = z.infer<typeof reviewTargetSchema>;

export const thinkingReviewFindingSchema = z.strictObject({
  /** Stable dismissal key: kind + target ids + target revisions. */
  key: z.string().min(1).max(1000),
  kind: reviewFindingKindSchema,
  targets: z.array(reviewTargetSchema).min(1).max(4),
  explanation: z.string().max(1200),
  suggestedAction: z.string().max(600).optional(),
});

export type ThinkingReviewFinding = z.infer<typeof thinkingReviewFindingSchema>;

export const thinkingReviewSchema = z.strictObject({
  schemaVersion: z.literal(1),
  scope: thinkingScopeSchema,
  reviewed: z.strictObject({
    objects: z.array(
      z.strictObject({
        objectId: idSchema,
        revision: revisionSchema,
      }),
    ),
    relations: z.array(
      z.strictObject({
        relationId: idSchema,
        revision: revisionSchema,
      }),
    ),
  }),
  summary: z.string().max(1200),
  findings: z.array(thinkingReviewFindingSchema).max(3),
});

export type ThinkingReview = z.infer<typeof thinkingReviewSchema>;
