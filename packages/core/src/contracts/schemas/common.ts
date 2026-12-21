import { z } from "zod";

export const idSchema = z.string().uuid();
export const revisionSchema = z.string().min(1);
export const timestampSchema = z.number().int().nonnegative();
export const titleSchema = z.string().trim().min(1).max(160);
export const bodyTextSchema = z.string().max(200_000);
export const tagSchema = z.string().trim().min(1).max(40);

export const pointSchema = z.strictObject({
  x: z.number().finite().min(-100_000).max(100_000),
  y: z.number().finite().min(-100_000).max(100_000),
});

export const sizeSchema = z.strictObject({
  width: z.number().finite().min(120).max(1600),
  height: z.number().finite().min(80).max(2000),
});

export const rectSchema = z.strictObject({
  x: z.number().finite().min(-100_000).max(100_000),
  y: z.number().finite().min(-100_000).max(100_000),
  width: z.number().finite().min(120).max(1600),
  height: z.number().finite().min(80).max(2000),
});

export const cardHeightModeSchema = z.enum(["auto", "fixed"]);

/** Card placement rect — tighter max than generic section rects. */
export const cardRectSchema = z.strictObject({
  x: z.number().finite().min(-100_000).max(100_000),
  y: z.number().finite().min(-100_000).max(100_000),
  width: z.number().finite().min(120).max(1200),
  height: z.number().finite().min(80).max(1000),
});

export const knowledgeTypeSchema = z.enum([
  "note",
  "question",
  "claim",
  "evidence",
  "fact",
  "hypothesis",
  "counterargument",
  "conclusion",
]);

export const relationTypeSchema = z.enum([
  "supports",
  "contradicts",
  "causes",
  "depends_on",
  "related_to",
  "part_of",
]);

export const reviewStatusSchema = z.enum(["unreviewed", "endorsed", "challenged"]);

export const emptyDetailsSchema = z.strictObject({ kind: z.literal("none") });

export const evidenceDetailsSchema = z.strictObject({
  kind: z.literal("evidence"),
  evidence: z.strictObject({
    sourceKind: z.enum(["url", "document", "dataset", "quote", "other"]),
    sourceUrl: z.string().url().max(2048).optional(),
    sourceTitle: z.string().max(300).optional(),
    author: z.string().max(200).optional(),
    publishedAt: timestampSchema.optional(),
    accessedAt: timestampSchema.optional(),
    excerpt: z.string().max(5000).optional(),
  }),
});

export const questionDetailsSchema = z.strictObject({
  kind: z.literal("question"),
  status: z.enum(["open", "answered", "parked"]),
});

export const hypothesisVerificationPlanSchema = z.strictObject({
  question: z.string().max(500).optional(),
  method: z.string().max(1000).optional(),
  measures: z.array(z.string().max(120)).max(8).optional(),
  supportCriteria: z.string().max(1000).optional(),
  refuteCriteria: z.string().max(1000).optional(),
});

export const hypothesisDetailsSchema = z.strictObject({
  kind: z.literal("hypothesis"),
  status: z.enum(["untested", "testing", "supported", "refuted"]),
  verificationPlan: hypothesisVerificationPlanSchema.optional(),
});

export const conclusionDetailsSchema = z.strictObject({
  kind: z.literal("conclusion"),
  status: z.enum(["draft", "tentative", "settled"]),
});

export const counterargumentDetailsSchema = z.strictObject({
  kind: z.literal("counterargument"),
});

export const detailsSchema = z.discriminatedUnion("kind", [
  emptyDetailsSchema,
  evidenceDetailsSchema,
  questionDetailsSchema,
  hypothesisDetailsSchema,
  conclusionDetailsSchema,
  counterargumentDetailsSchema,
]);

export const actorSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("user") }),
  z.strictObject({
    type: z.literal("ai"),
    provider: z.string().optional(),
    model: z.string().optional(),
  }),
  z.strictObject({ type: z.literal("import"), source: z.string() }),
]);

/** Provenance-bearing object annotation shown to AI/review contexts. */
export const annotationContextSchema = z.strictObject({
  text: z.string().max(4000),
  origin: actorSchema,
  createdAt: timestampSchema,
  editedAt: timestampSchema.optional(),
});

export const knowledgeSourceSchema = z.strictObject({
  kind: z.literal("discussion_message"),
  discussionId: idSchema,
  messageId: idSchema,
});

export const revisitConditionSchema = z.strictObject({
  assumptions: z.array(z.string().trim().min(1).max(200)).max(6),
  when: z.string().trim().max(300).optional(),
  rationale: z.string().trim().max(300).optional(),
});

export const revisitReviewOutcomeSchema = z.enum([
  "still_valid",
  "condition_changed",
  "invalidated",
]);
