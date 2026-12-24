import type {
  AgentRunStore,
  AgentToolDefinition,
} from "./contracts.js";
import {
  agentResearchResultSchema,
  validateResearchResultEvidenceRefs,
  type AgentResearchResultV1,
} from "./research-result.js";

export interface SubmitResearchResultData {
  accepted: true;
  findingCount: number;
}

/**
 * Records the structured result artifact for the current Run. This is a Run
 * artifact submission, not a business write, Proposal, or external side effect;
 * the service layer promotes it into AgentRun only when the Run completes.
 */
export function createSubmitResearchResultTool(deps: {
  runStore: Pick<AgentRunStore, "listToolInvocations">;
}): AgentToolDefinition<AgentResearchResultV1, SubmitResearchResultData> {
  return {
    id: "submit_research_result",
    version: "1",
    description:
      "Submit the final structured Research Result v1 for this Run before finishing. Call this once with the final result after collecting observations. Use unique run-local finding ids; cite only Evidence Refs observed by successful non-discovery observation tools in this Run (never discovery/search results, prior model output, or invented refs). Set basis, evidenceLinks relation (relative to the Finding's own statement), and evidenceSufficiency by their meaning rather than filling every enum value; back specific factual claims with cited evidence and include limitations and openQuestions. This records a Run artifact only and never creates or applies Knowledge cards or Proposals.",
    sideEffect: "run_artifact",
    inputSchema: agentResearchResultSchema,
    resourceScopeKinds: [],
    describeIntent(_input, context) {
      return {
        idempotencyKey: `research-result:${context.runId}`,
        target: `run:${context.runId}`,
        resourceRefs: [`run:${context.runId}`, "research-result-v1"],
      };
    },
    async execute(result, context) {
      const invocations = await deps.runStore.listToolInvocations(
        context.runId,
      );
      const citedRefs = [
        ...new Set(
          result.findings.flatMap((finding) =>
            finding.evidenceLinks.map((link) => link.ref),
          ),
        ),
      ];
      const unknownRefs = validateResearchResultEvidenceRefs(
        result,
        invocations,
      );
      if (unknownRefs.length > 0) {
        throw new Error(
          `Research result cited evidence refs not observed in this Run: ${unknownRefs.slice(0, 3).join(", ")}`,
        );
      }
      return {
        data: {
          accepted: true,
          findingCount: result.findings.length,
        },
        provenance: {
          sourceType: "model",
          sourceRefs: [`research-result:${context.runId}`],
        },
        trust: {
          authority: "model_inference",
          verification: "unverified",
          derivation: "analysis",
        },
        truncated: false,
        resultRefs: {
          evidenceRefs: citedRefs,
        },
        researchResult: result,
      };
    },
  };
}
