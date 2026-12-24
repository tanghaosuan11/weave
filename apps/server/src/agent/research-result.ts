import { createHash } from "node:crypto";
import { z } from "zod";
import type { AgentToolInvocationRecord } from "./contracts.js";

export const AGENT_RESEARCH_RESULT_SCHEMA_VERSION = 1 as const;

export const agentResearchFindingBasisSchema = z
  .enum(["source_reported", "synthesis", "inference"])
  .describe(
    "How the finding is derived: source_reported = directly stated by observed content; synthesis = combines multiple observed sources; inference = judgment going beyond observed content.",
  );

export const agentResearchEvidenceRelationSchema = z
  .enum(["supports", "challenges", "qualifies", "context"])
  .describe(
    "How this cited evidence relates to the Finding's own statement: supports = supports the statement; challenges = contradicts or challenges the statement; qualifies = bounds or conditions the statement; context = background only. When a Finding itself reports a retraction or challenge to an earlier claim, cite evidence that justifies the retraction as supports or qualifies, not challenges.",
  );

export const agentResearchEvidenceSufficiencySchema = z
  .enum(["sufficient", "partial", "insufficient", "not_assessed"])
  .describe(
    "How strongly the cited evidence supports the Finding's statement. Must match the statement's strength and the cited evidence; use insufficient or partial when key inputs are unobserved.",
  );

const findingIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(
    /^[A-Za-z0-9][A-Za-z0-9_-]*$/,
    "finding id must be a run-local identifier",
  );

export const agentResearchEvidenceLinkSchema = z.strictObject({
  ref: z
    .string()
    .trim()
    .min(1)
    .max(400)
    .describe(
      "Evidence Ref observed by a successful non-discovery observation tool in this Run. Never use search discovery output, prior results, or invented refs.",
    ),
  relation: agentResearchEvidenceRelationSchema,
  note: z
    .string()
    .trim()
    .min(1)
    .max(500)
    .optional()
    .describe(
      "Optional short explanation of how this evidence relates to this Finding.",
    ),
});

export const agentResearchFindingSchema = z.strictObject({
  id: findingIdSchema,
  statement: z.string().trim().min(1).max(1000),
  basis: agentResearchFindingBasisSchema,
  evidenceLinks: z.array(agentResearchEvidenceLinkSchema).max(20),
  evidenceSufficiency: agentResearchEvidenceSufficiencySchema,
  limitations: z.array(z.string().trim().min(1).max(400)).max(10).optional(),
});

export const agentResearchResultSchema = z
  .strictObject({
    schemaVersion: z.literal(AGENT_RESEARCH_RESULT_SCHEMA_VERSION),
    summary: z.string().trim().min(1).max(2000),
    findings: z.array(agentResearchFindingSchema).max(20),
    limitations: z.array(z.string().trim().min(1).max(500)).max(10),
    openQuestions: z.array(z.string().trim().min(1).max(500)).max(10),
  })
  .superRefine((value, ctx) => {
    const seen = new Set<string>();
    for (const [index, finding] of value.findings.entries()) {
      if (seen.has(finding.id)) {
        ctx.addIssue({
          code: "custom",
          path: ["findings", index, "id"],
          message: `duplicate finding id: ${finding.id}`,
        });
      }
      seen.add(finding.id);
    }
  });

export type AgentResearchResultV1 = z.infer<
  typeof agentResearchResultSchema
>;
export type AgentResearchFinding = z.infer<
  typeof agentResearchFindingSchema
>;
export type AgentResearchEvidenceLink = z.infer<
  typeof agentResearchEvidenceLinkSchema
>;
export type AgentResearchFindingBasis = z.infer<
  typeof agentResearchFindingBasisSchema
>;
export type AgentResearchEvidenceRelation = z.infer<
  typeof agentResearchEvidenceRelationSchema
>;
export type AgentResearchEvidenceSufficiency = z.infer<
  typeof agentResearchEvidenceSufficiencySchema
>;

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([, entry]) => entry !== undefined)
        .sort(([left], [right]) =>
          left < right ? -1 : left > right ? 1 : 0,
        )
        .map(([key, entry]) => [key, canonicalize(entry)]),
    );
  }
  return value;
}

/** Stable content hash for immutable prior-result references. */
export function hashAgentResearchResult(result: AgentResearchResultV1): string {
  return createHash("sha256")
    .update(JSON.stringify(canonicalize(result)))
    .digest("hex");
}


export const AGENT_PRIOR_RESULT_LIMITS = {
  maxFindings: 5,
  maxEvidenceLinksPerFinding: 5,
  maxFindingLimitations: 2,
  maxLimitations: 4,
  maxOpenQuestions: 6,
  summaryChars: 800,
  statementChars: 400,
  findingLimitationChars: 200,
  limitationChars: 240,
  openQuestionChars: 240,
  evidenceRefChars: 180,
} as const;

export interface AgentPriorResearchEvidenceLinkProjection {
  ref: string;
  relation: AgentResearchEvidenceRelation;
}

export interface AgentPriorResearchFindingProjection {
  id: string;
  statement: string;
  basis: AgentResearchFindingBasis;
  evidenceLinks: AgentPriorResearchEvidenceLinkProjection[];
  evidenceSufficiency: AgentResearchEvidenceSufficiency;
  limitations?: string[];
}

export interface AgentPriorResearchResultProjection {
  summary: string;
  findings: AgentPriorResearchFindingProjection[];
  limitations: string[];
  openQuestions: string[];
}

/**
 * Immutable, bounded reference to a prior Run's Result. The hash identifies the
 * full immutable Result; the projection is intentionally smaller and never
 * copies raw Evidence excerpts or becomes Evidence for the new Run.
 */
export interface AgentPriorResearchResultSnapshot {
  runId: string;
  schemaVersion: 1;
  resultHash: string;
  projection: AgentPriorResearchResultProjection;
}

function truncateText(value: string, maxChars: number): string {
  const trimmed = value.trim();
  if (trimmed.length <= maxChars) return trimmed;
  if (maxChars <= 1) return trimmed.slice(0, maxChars);
  return `${trimmed.slice(0, maxChars - 1)}…`;
}

/** Build the bounded projection injected into a follow-up Run's input. */
export function projectAgentResearchResultForPriorRun(
  result: AgentResearchResultV1,
): AgentPriorResearchResultProjection {
  return {
    summary: truncateText(
      result.summary,
      AGENT_PRIOR_RESULT_LIMITS.summaryChars,
    ),
    findings: result.findings
      .slice(0, AGENT_PRIOR_RESULT_LIMITS.maxFindings)
      .map((finding) => ({
        id: finding.id,
        statement: truncateText(
          finding.statement,
          AGENT_PRIOR_RESULT_LIMITS.statementChars,
        ),
        basis: finding.basis,
        evidenceLinks: finding.evidenceLinks
          .slice(0, AGENT_PRIOR_RESULT_LIMITS.maxEvidenceLinksPerFinding)
          .map((link) => ({
            ref: truncateText(
              link.ref,
              AGENT_PRIOR_RESULT_LIMITS.evidenceRefChars,
            ),
            relation: link.relation,
          })),
        evidenceSufficiency: finding.evidenceSufficiency,
        ...(finding.limitations && finding.limitations.length > 0
          ? {
              limitations: finding.limitations
                .slice(
                  0,
                  AGENT_PRIOR_RESULT_LIMITS.maxFindingLimitations,
                )
                .map((limitation) =>
                  truncateText(
                    limitation,
                    AGENT_PRIOR_RESULT_LIMITS.findingLimitationChars,
                  ),
                ),
            }
          : {}),
      })),
    limitations: result.limitations
      .slice(0, AGENT_PRIOR_RESULT_LIMITS.maxLimitations)
      .map((limitation) =>
        truncateText(
          limitation,
          AGENT_PRIOR_RESULT_LIMITS.limitationChars,
        ),
      ),
    openQuestions: result.openQuestions
      .slice(0, AGENT_PRIOR_RESULT_LIMITS.maxOpenQuestions)
      .map((question) =>
        truncateText(question, AGENT_PRIOR_RESULT_LIMITS.openQuestionChars),
      ),
  };
}

/**
 * Collect Evidence Refs that were actually observed in this Run. Only
 * successful non-discovery observation invocations qualify; model analysis and
 * Proposal drafts can cite these refs but never become observations themselves.
 */
export function collectObservedEvidenceRefs(
  invocations: AgentToolInvocationRecord[],
): Set<string> {
  const observed = new Set<string>();
  for (const invocation of invocations) {
    if (invocation.status !== "succeeded") continue;
    const summary = invocation.resultSummary;
    if (!summary || summary.discoveryOnly) continue;
    if (summary.trust.derivation !== "observation") continue;
    for (const ref of summary.sourceRefs) observed.add(ref);
  }
  return observed;
}

/** Return cited refs that are not valid observations of this Run. */
export function validateResearchResultEvidenceRefs(
  result: AgentResearchResultV1,
  invocations: AgentToolInvocationRecord[],
): string[] {
  const observed = collectObservedEvidenceRefs(invocations);
  const cited = [
    ...new Set(
      result.findings.flatMap((finding) =>
        finding.evidenceLinks.map((link) => link.ref),
      ),
    ),
  ];
  return cited.filter((ref) => !observed.has(ref));
}
