import { z } from "zod";
import { OPTION_COMPOSITIONS } from "../../domain/decision/types.js";
import {
  idSchema,
  knowledgeTypeSchema,
  revisionSchema,
} from "./common.js";

const optionAliasSchema = z.string().regex(/^O[1-9][0-9]*$/);
const criterionAliasSchema = z.string().regex(/^K[1-9][0-9]*$/);
const scenarioAliasSchema = z.string().regex(/^S[1-9][0-9]*$/);
const evidenceAliasSchema = z.string().regex(/^E[1-9][0-9]*$/);

const analysisTextSchema = z.string().trim().min(1).max(1200);
const rationaleSchema = z.string().trim().min(1).max(800);
const uncertaintySchema = z.string().trim().min(1).max(400);
const sourceAliasesSchema = z.array(evidenceAliasSchema).max(6);

const taggedObjectFields = {
  type: knowledgeTypeSchema,
  title: z.string().trim().min(1).max(160),
  bodyExcerpt: z.string().max(4000),
  tags: z.array(z.string().trim().min(1).max(64)).max(20),
};

export const decisionAnalysisQuestionSchema = z.strictObject(
  taggedObjectFields,
);

export const decisionAnalysisOptionSchema = z.strictObject({
  alias: optionAliasSchema,
  ...taggedObjectFields,
});

export const decisionAnalysisCriterionSchema = z.strictObject({
  alias: criterionAliasSchema,
  ...taggedObjectFields,
});

export const decisionAnalysisScenarioSchema = z.strictObject({
  alias: scenarioAliasSchema,
  ...taggedObjectFields,
});

export const decisionAnalysisEvidenceSchema = z.strictObject({
  alias: evidenceAliasSchema,
  ...taggedObjectFields,
});

/** Endpoint request from the browser. The server loads the authoritative frame. */
export const decisionAnalysisRequestSchema = z.strictObject({
  requestId: z.string().min(1).max(128),
  decisionId: idSchema,
  expectedFrameRevision: revisionSchema,
  sourceUserMessageIds: z.array(idSchema).max(4).optional(),
});

/** Prepared, alias-only request passed to the model orchestrator. */
export const decisionAnalysisHttpRequestSchema = z.strictObject({
  requestId: z.string().min(1).max(128),
  decisionId: idSchema,
  frameRevision: revisionSchema,
  title: z.string().trim().min(1).max(160),
  question: decisionAnalysisQuestionSchema,
  options: z.array(decisionAnalysisOptionSchema).min(2).max(4),
  criteria: z.array(decisionAnalysisCriterionSchema).min(1).max(5),
  scenarios: z.array(decisionAnalysisScenarioSchema).max(5),
  evidence: z.array(decisionAnalysisEvidenceSchema).max(8),
  composition: z.enum(OPTION_COMPOSITIONS),
  compositionNotes: z.string().trim().max(500).optional(),
});

export const decisionAnalysisExtractionSchema = z.strictObject({
  summary: analysisTextSchema,
  evaluations: z
    .array(
      z.strictObject({
        optionAlias: optionAliasSchema,
        criterionAlias: criterionAliasSchema,
        assessment: z.enum([
          "favorable",
          "mixed",
          "unfavorable",
          "unknown",
        ]),
        basis: z.enum(["direct", "inference", "unknown"]),
        rationale: rationaleSchema,
        sourceAliases: sourceAliasesSchema.optional(),
      }),
    )
    .max(64),
  scenarioRankings: z
    .array(
      z.strictObject({
        scenarioAlias: scenarioAliasSchema,
        applicable: z.boolean(),
        notApplicableReason: z.string().trim().max(400).optional(),
        orderedOptionAliases: z.array(optionAliasSchema).max(4),
        rationale: rationaleSchema,
        uncertainties: z.array(uncertaintySchema).max(5).optional(),
        sourceAliases: sourceAliasesSchema.optional(),
      }),
    )
    .max(8),
  rules: z
    .array(
      z.strictObject({
        id: z.string().trim().min(1).max(32),
        when: z.strictObject({
          scenarioAliases: z.array(scenarioAliasSchema).max(8),
          conditionText: z.string().trim().min(1).max(600),
        }),
        then: z.strictObject({
          optionAliases: z.array(optionAliasSchema).min(1).max(4),
          mode: z.enum(["single", "combine"]),
        }),
        uncertainties: z.array(uncertaintySchema).max(5).optional(),
        sourceAliases: sourceAliasesSchema.optional(),
      }),
    )
    .max(12),
  missingEvidence: z
    .array(
      z.strictObject({
        optionAlias: optionAliasSchema.optional(),
        criterionAlias: criterionAliasSchema.optional(),
        scenarioAlias: scenarioAliasSchema.optional(),
        reason: z.string().trim().min(1).max(500),
      }),
    )
    .max(20)
    .optional(),
  assumptions: z
    .array(z.string().trim().min(1).max(500))
    .max(10)
    .optional(),
});

export const decisionAnalysisSourceRefSchema = z.strictObject({
  objectId: idSchema,
  revision: revisionSchema,
  title: z.string().trim().min(1).max(160),
});

export const decisionAnalysisSchema = z.strictObject({
  summary: analysisTextSchema,
  evaluations: z
    .array(
      z.strictObject({
        optionId: idSchema,
        criterionId: idSchema,
        assessment: z.enum([
          "favorable",
          "mixed",
          "unfavorable",
          "unknown",
        ]),
        basis: z.enum(["direct", "inference", "unknown"]),
        rationale: rationaleSchema,
        sourceRefs: z.array(decisionAnalysisSourceRefSchema).max(6),
      }),
    )
    .max(64),
  scenarioRankings: z
    .array(
      z.strictObject({
        scenarioId: idSchema,
        applicable: z.boolean(),
        notApplicableReason: z.string().trim().max(400).optional(),
        orderedOptionIds: z.array(idSchema).max(4),
        rationale: rationaleSchema,
        uncertainties: z.array(uncertaintySchema).max(5),
        sourceRefs: z.array(decisionAnalysisSourceRefSchema).max(6),
      }),
    )
    .max(8),
  rules: z
    .array(
      z.strictObject({
        id: z.string().trim().min(1).max(32),
        when: z.strictObject({
          scenarioIds: z.array(idSchema).max(8),
          conditionText: z.string().trim().min(1).max(600),
        }),
        then: z.strictObject({
          optionIds: z.array(idSchema).min(1).max(4),
          mode: z.enum(["single", "combine"]),
        }),
        uncertainties: z.array(uncertaintySchema).max(5),
        sourceRefs: z.array(decisionAnalysisSourceRefSchema).max(6),
      }),
    )
    .max(12),
  missingEvidence: z
    .array(
      z.strictObject({
        optionId: idSchema.optional(),
        criterionId: idSchema.optional(),
        scenarioId: idSchema.optional(),
        reason: z.string().trim().min(1).max(500),
      }),
    )
    .max(20),
  assumptions: z.array(z.string().trim().min(1).max(500)).max(10),
});

export const decisionAnalysisInputSnapshotSchema = z.strictObject({
  frameRevision: revisionSchema,
  members: z
    .array(
      z.strictObject({
        objectId: idSchema,
        role: z.enum([
          "question",
          "option",
          "criterion",
          "scenario",
          "evidence",
        ]),
        revision: revisionSchema,
        title: z.string().trim().min(1).max(160),
        excerpt: z.string().max(4000),
        tags: z.array(z.string().trim().min(1).max(64)).max(20),
      }),
    )
    .min(1)
    .max(23),
  sourceUserMessageIds: z.array(idSchema).min(1).max(4),
  contextBuilderVersion: z.string().max(64).optional(),
  promptVersion: z.string().max(64).optional(),
});

export const decisionAnalysisDraftSchema = z.strictObject({
  decisionId: idSchema,
  frameRevision: revisionSchema,
  inputHash: z.string().min(1).max(128),
  inputSnapshot: decisionAnalysisInputSnapshotSchema,
  analysis: decisionAnalysisSchema,
  warnings: z.array(z.string().max(500)).max(20),
  model: z
    .strictObject({
      providerId: z.string().min(1).max(100),
      modelId: z.string().min(1).max(100),
    })
    .optional(),
});

export type DecisionAnalysisRequest = z.infer<
  typeof decisionAnalysisRequestSchema
>;
export type DecisionAnalysisHttpRequest = z.infer<
  typeof decisionAnalysisHttpRequestSchema
>;
export type DecisionAnalysisExtraction = z.infer<
  typeof decisionAnalysisExtractionSchema
>;
export type DecisionAnalysis = z.infer<typeof decisionAnalysisSchema>;
export type DecisionAnalysisSourceRef = z.infer<
  typeof decisionAnalysisSourceRefSchema
>;
export type DecisionAnalysisDraft = z.infer<
  typeof decisionAnalysisDraftSchema
>;
