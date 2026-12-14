import type {
  AnswerAuditDraft,
  AnswerAuditHttpRequest,
} from "../../contracts/schemas/answer-audit.js";
import type {
  AnswerAudit,
  AnswerAuditSource,
  AnswerClaimProvenance,
} from "../../domain/discussion/types.js";

function normalize(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function uniqueSources(
  aliases: string[] | undefined,
  byAlias: Map<string, AnswerAuditHttpRequest["objects"][number]>,
): AnswerAuditSource[] {
  const seen = new Set<string>();
  const sources: AnswerAuditSource[] = [];
  for (const alias of aliases ?? []) {
    const object = byAlias.get(alias);
    if (!object || seen.has(object.objectId)) continue;
    seen.add(object.objectId);
    sources.push({
      objectId: object.objectId,
      revision: object.revision,
      title: object.title,
    });
  }
  return sources;
}

/**
 * Convert the audit model's alias-only claims into persisted provenance.
 * Quotes must be normalized substrings of the answer; invented quotes are
 * dropped. A board claim with no valid aliases degrades to unverified
 * instead of silently pointing at the wrong card.
 */
export function mapAnswerAuditDraft(
  draft: AnswerAuditDraft,
  request: AnswerAuditHttpRequest,
  auditedAt: number,
): AnswerAudit {
  const normalizedAnswer = normalize(request.answer);
  const byAlias = new Map(
    request.objects.map((object) => [object.alias, object]),
  );
  const seen = new Set<string>();
  const claims: AnswerAudit["claims"] = [];

  for (const raw of draft.claims) {
    const text = raw.text.trim();
    const normalizedClaim = normalize(text);
    if (!normalizedClaim || !normalizedAnswer.includes(normalizedClaim)) {
      continue;
    }
    if (seen.has(normalizedClaim)) continue;
    seen.add(normalizedClaim);

    let provenance: AnswerClaimProvenance;
    if (raw.provenance.kind === "board") {
      const objects = uniqueSources(
        raw.provenance.objectAliases,
        byAlias,
      );
      provenance =
        objects.length > 0
          ? { kind: "board", objects }
          : { kind: "unverified" };
    } else if (raw.provenance.kind === "inference") {
      provenance = {
        kind: "inference",
        basedOn: uniqueSources(raw.provenance.basedOnAliases, byAlias),
      };
    } else {
      provenance = { kind: raw.provenance.kind };
    }

    claims.push({ text, provenance });
    if (claims.length >= 20) break;
  }

  return { schemaVersion: 1, auditedAt, claims };
}
