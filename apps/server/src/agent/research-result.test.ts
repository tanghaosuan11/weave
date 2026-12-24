import { describe, expect, it } from "vitest";
import { z } from "zod";
import type {
  AgentResearchResultV1,
  AgentToolInvocationRecord,
} from "./contracts.js";
import {
  AGENT_PRIOR_RESULT_LIMITS,
  agentResearchResultSchema,
  collectObservedEvidenceRefs,
  hashAgentResearchResult,
  projectAgentResearchResultForPriorRun,
  validateResearchResultEvidenceRefs,
} from "./research-result.js";

function validResult(
  overrides: Partial<AgentResearchResultV1> = {},
): AgentResearchResultV1 {
  return {
    schemaVersion: 1,
    summary: "Governance decisions need explicit review boundaries.",
    findings: [
      {
        id: "f1",
        statement: "The board note calls for explicit review boundaries.",
        basis: "source_reported",
        evidenceLinks: [
          {
            ref: "object:obj-1@rev-1",
            relation: "supports",
            note: "Directly observed in the board note.",
          },
        ],
        evidenceSufficiency: "partial",
        limitations: ["Only one board note was observed."],
      },
    ],
    limitations: ["No external sources were inspected."],
    openQuestions: ["Does the rule apply to archived proposals?"],
    ...overrides,
  };
}

function invocation(
  input: Partial<AgentToolInvocationRecord> & {
    sourceRefs?: string[];
    discoveryOnly?: boolean;
    derivation?: NonNullable<
      AgentToolInvocationRecord["resultSummary"]
    >["trust"]["derivation"];
  },
): AgentToolInvocationRecord {
  const { sourceRefs, discoveryOnly, derivation, ...rest } = input;
  return {
    id: "invocation-1",
    runId: "run-1",
    attemptId: "attempt-1",
    toolId: "read_source",
    toolVersion: "1",
    sideEffect: "read",
    status: "succeeded",
    workspaceId: "ws-1",
    boardId: "board-1",
    argumentsHash: "hash",
    startedAt: 1,
    ...rest,
    ...(sourceRefs
      ? {
          resultSummary: {
            sourceRefs,
            truncated: false,
            trust: {
              authority: "authoritative_record",
              verification: "unverified",
              derivation: derivation ?? "observation",
            },
            ...(discoveryOnly ? { discoveryOnly: true } : {}),
          },
        }
      : {}),
  };
}

describe("AgentResearchResultV1", () => {
  it("validates the minimal v1 contract and rejects ambiguous findings", () => {
    expect(agentResearchResultSchema.parse(validResult())).toEqual(
      validResult(),
    );
    expect(
      agentResearchResultSchema.safeParse({
        ...validResult(),
        schemaVersion: 2,
      }).success,
    ).toBe(false);
    expect(
      agentResearchResultSchema.safeParse({
        ...validResult(),
        findings: [
          validResult().findings[0]!,
          validResult().findings[0]!,
        ],
      }).success,
    ).toBe(false);
    expect(
      agentResearchResultSchema.safeParse({
        ...validResult(),
        reviewStatus: "accepted",
      }).success,
    ).toBe(false);
    expect(
      agentResearchResultSchema.safeParse({
        ...validResult(),
        findings: [
          {
            ...validResult().findings[0]!,
            evidenceSufficiency: "disputed",
          },
        ],
      }).success,
    ).toBe(false);
  });

  it("converts to a usable JSON Schema for Pi tool registration", () => {
    const schema = z.toJSONSchema(agentResearchResultSchema, {
      io: "input",
    }) as Record<string, unknown>;
    expect(schema).toMatchObject({
      type: "object",
      additionalProperties: false,
      required: [
        "schemaVersion",
        "summary",
        "findings",
        "limitations",
        "openQuestions",
      ],
    });
    const serialized = JSON.stringify(schema);
    expect(serialized).toContain(
      "How this cited evidence relates to the Finding's own statement",
    );
    expect(serialized).toContain(
      "How strongly the cited evidence supports the Finding's statement",
    );
    expect(serialized).toContain(
      "How the finding is derived",
    );
  });

  it("hashes the result independently of object key order", () => {
    const left = validResult();
    const right = {
      openQuestions: [...left.openQuestions],
      limitations: [...left.limitations],
      findings: left.findings.map((finding) => ({
        limitations: finding.limitations,
        evidenceSufficiency: finding.evidenceSufficiency,
        evidenceLinks: finding.evidenceLinks.map((link) => ({
          note: link.note,
          relation: link.relation,
          ref: link.ref,
        })),
        basis: finding.basis,
        statement: finding.statement,
        id: finding.id,
      })),
      summary: left.summary,
      schemaVersion: left.schemaVersion,
    } as AgentResearchResultV1;
    expect(hashAgentResearchResult(left)).toBe(
      hashAgentResearchResult(right),
    );
    expect(
      hashAgentResearchResult({ ...left, summary: "Different summary" }),
    ).not.toBe(hashAgentResearchResult(left));
  });

  it("projects prior results into a bounded reference without mutating them", () => {
    const longLinks = Array.from(
      { length: AGENT_PRIOR_RESULT_LIMITS.maxEvidenceLinksPerFinding + 3 },
      (_, index) => ({
        ref: `source:${index}:${"r".repeat(
          AGENT_PRIOR_RESULT_LIMITS.evidenceRefChars * 2,
        )}`,
        relation: "supports" as const,
        note: "Notes are omitted from the bounded projection.",
      }),
    );
    const result = validResult({
      summary: `Summary ${"s".repeat(2_000)}`,
      findings: Array.from(
        { length: AGENT_PRIOR_RESULT_LIMITS.maxFindings + 4 },
        (_, index) => ({
          id: `f${index + 1}`,
          statement: `Statement ${"t".repeat(900)}`,
          basis: "synthesis" as const,
          evidenceLinks: longLinks,
          evidenceSufficiency: "partial" as const,
          limitations: Array.from(
            {
              length:
                AGENT_PRIOR_RESULT_LIMITS.maxFindingLimitations + 2,
            },
            (__, limitationIndex) =>
              `Finding limitation ${limitationIndex} ${"l".repeat(400)}`,
          ),
        }),
      ),
      limitations: Array.from(
        { length: AGENT_PRIOR_RESULT_LIMITS.maxLimitations + 3 },
        (_, index) => `Limitation ${index} ${"m".repeat(500)}`,
      ),
      openQuestions: Array.from(
        { length: AGENT_PRIOR_RESULT_LIMITS.maxOpenQuestions + 3 },
        (_, index) => `Question ${index} ${"q".repeat(500)}`,
      ),
    });
    const before = structuredClone(result);
    const projection = projectAgentResearchResultForPriorRun(result);

    expect(result).toEqual(before);
    expect(projection.summary.length).toBeLessThanOrEqual(
      AGENT_PRIOR_RESULT_LIMITS.summaryChars,
    );
    expect(projection.summary.endsWith("…")).toBe(true);
    expect(projection.findings).toHaveLength(
      AGENT_PRIOR_RESULT_LIMITS.maxFindings,
    );
    expect(projection.findings[0]?.statement.length).toBeLessThanOrEqual(
      AGENT_PRIOR_RESULT_LIMITS.statementChars,
    );
    expect(projection.findings[0]?.evidenceLinks).toHaveLength(
      AGENT_PRIOR_RESULT_LIMITS.maxEvidenceLinksPerFinding,
    );
    expect(
      projection.findings[0]?.evidenceLinks[0]?.ref.length,
    ).toBeLessThanOrEqual(AGENT_PRIOR_RESULT_LIMITS.evidenceRefChars);
    expect(
      projection.findings[0]?.evidenceLinks[0],
    ).not.toHaveProperty("note");
    expect(projection.findings[0]?.limitations).toHaveLength(
      AGENT_PRIOR_RESULT_LIMITS.maxFindingLimitations,
    );
    expect(projection.limitations).toHaveLength(
      AGENT_PRIOR_RESULT_LIMITS.maxLimitations,
    );
    expect(projection.openQuestions).toHaveLength(
      AGENT_PRIOR_RESULT_LIMITS.maxOpenQuestions,
    );
  });

  it("accepts only refs observed by successful non-discovery observations", () => {
    const invocations: AgentToolInvocationRecord[] = [
      invocation({ id: "obs", sourceRefs: ["source:observed"] }),
      invocation({
        id: "discovery",
        sourceRefs: ["source:discovery"],
        discoveryOnly: true,
      }),
      invocation({
        id: "analysis",
        sourceRefs: ["source:analysis"],
        derivation: "analysis",
      }),
      invocation({
        id: "failed",
        status: "failed",
        sourceRefs: ["source:failed"],
      }),
    ];
    expect([...collectObservedEvidenceRefs(invocations)]).toEqual([
      "source:observed",
    ]);

    const result = validResult({
      findings: [
        {
          id: "f1",
          statement: "Observed claim",
          basis: "source_reported",
          evidenceLinks: [
            { ref: "source:observed", relation: "supports" },
            { ref: "source:discovery", relation: "context" },
          ],
          evidenceSufficiency: "partial",
        },
        {
          id: "f2",
          statement: "Fabricated claim",
          basis: "inference",
          evidenceLinks: [
            { ref: "source:analysis", relation: "supports" },
            { ref: "source:failed", relation: "supports" },
            { ref: "source:invented", relation: "supports" },
          ],
          evidenceSufficiency: "insufficient",
        },
      ],
    });
    expect(validateResearchResultEvidenceRefs(result, invocations)).toEqual([
      "source:discovery",
      "source:analysis",
      "source:failed",
      "source:invented",
    ]);
  });
});
