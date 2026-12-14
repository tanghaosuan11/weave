const DECISION_ANALYSIS_HASH_VERSION = "decision-analysis-v1";

export interface DecisionAnalysisHashMember {
  objectId: string;
  role: string;
  revision: string;
}

export interface DecisionAnalysisHashInput {
  decisionId: string;
  frameRevision: string;
  composition: string;
  compositionNotes?: string;
  members: DecisionAnalysisHashMember[];
  sourceMessageIds: string[];
}

/**
 * Stable SHA-256 fingerprint of the exact decision-analysis input. Both the
 * analysis service and the save command use this function so a draft cannot be
 * saved against a changed frame or changed source revisions.
 */
export async function computeDecisionAnalysisInputHash(
  input: DecisionAnalysisHashInput,
): Promise<string> {
  const canonical = JSON.stringify({
    version: DECISION_ANALYSIS_HASH_VERSION,
    decisionId: input.decisionId,
    frameRevision: input.frameRevision,
    composition: input.composition,
    compositionNotes: input.compositionNotes ?? null,
    members: [...input.members]
      .sort(
        (a, b) =>
          a.objectId.localeCompare(b.objectId) ||
          a.role.localeCompare(b.role),
      )
      .map((member) => ({
        objectId: member.objectId,
        role: member.role,
        revision: member.revision,
      })),
    sourceMessageIds: [...new Set(input.sourceMessageIds)].sort(),
  });
  const bytes = new TextEncoder().encode(canonical);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}
