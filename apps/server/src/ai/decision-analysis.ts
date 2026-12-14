import { randomUUID } from "node:crypto";
import {
  computeDecisionAnalysisInputHash,
  type Decision,
  type DecisionAnalysis,
  type DecisionAnalysisDraft,
  type DecisionAnalysisExtraction,
  type DecisionAnalysisHttpRequest,
  type DecisionAnalysisInputSnapshot,
  type DecisionAnalysisInputSnapshotMember,
  type DecisionAnalysisRequest,
  type DecisionAnalysisSourceRef,
  type KnowledgeObject,
  type Message,
} from "@thinking/core";

const DECISION_ANALYSIS_VERSION = "decision-analysis-v1";
const MAX_BODY_EXCERPT = 2000;

type DecisionAnalysisErrorCode =
  | "NOT_FOUND"
  | "STALE_FRAME"
  | "INVALID_REFERENCE"
  | "VALIDATION_FAILED"
  | "ANALYSIS_INVALID"
  | "INTERNAL_ERROR";

export class DecisionAnalysisError extends Error {
  readonly code: DecisionAnalysisErrorCode;
  readonly status: number;

  constructor(
    code: DecisionAnalysisErrorCode,
    message: string,
    status: number,
  ) {
    super(message);
    this.name = "DecisionAnalysisError";
    this.code = code;
    this.status = status;
  }
}

export interface DecisionAnalysisAliasTarget {
  objectId: string;
  revision: string;
  title: string;
}

export type DecisionAnalysisAliasMap = Map<
  string,
  DecisionAnalysisAliasTarget
>;

export interface DecisionAnalysisDependencies {
  getDecision: (decisionId: string) => Decision | null;
  getObject: (objectId: string) => KnowledgeObject | null;
  listMessages: (discussionId: string) => Message[];
  analyze: (
    request: DecisionAnalysisHttpRequest,
    signal?: AbortSignal,
  ) => Promise<DecisionAnalysisExtraction>;
  model?: {
    providerId: string;
    modelId: string;
  };
}

function excerpt(text: string): string {
  const trimmed = text.trim();
  if (trimmed.length <= MAX_BODY_EXCERPT) return trimmed;
  return `${trimmed.slice(0, MAX_BODY_EXCERPT)}…[truncated]`;
}

function objectFields(object: KnowledgeObject) {
  return {
    type: object.type,
    title: object.title,
    bodyExcerpt: excerpt(object.body.text),
    tags: object.tags,
  };
}

function loadObject(
  deps: Pick<DecisionAnalysisDependencies, "getObject">,
  workspaceId: string,
  objectId: string,
  role: string,
): KnowledgeObject {
  const object = deps.getObject(objectId);
  if (!object) {
    throw new DecisionAnalysisError(
      "INVALID_REFERENCE",
      `Decision ${role} card not found`,
      400,
    );
  }
  if (object.workspaceId !== workspaceId) {
    throw new DecisionAnalysisError(
      "INVALID_REFERENCE",
      `Decision ${role} card belongs to another workspace`,
      400,
    );
  }
  return object;
}

export function buildDecisionAnalysisRequest(
  decision: Decision,
  deps: Pick<DecisionAnalysisDependencies, "getObject">,
): {
  request: DecisionAnalysisHttpRequest;
  aliasMap: DecisionAnalysisAliasMap;
  members: DecisionAnalysisInputSnapshotMember[];
} {
  const frame = decision.frame;
  const question = loadObject(
    deps,
    decision.workspaceId,
    frame.questionObjectId,
    "question",
  );
  const options = frame.optionObjectIds.map((id) =>
    loadObject(
      deps,
      decision.workspaceId,
      id,
      "option",
    ),
  );
  const criteria = frame.criterionObjectIds.map((id) =>
    loadObject(
      deps,
      decision.workspaceId,
      id,
      "criterion",
    ),
  );
  const scenarios = frame.scenarioObjectIds.map((id) =>
    loadObject(
      deps,
      decision.workspaceId,
      id,
      "scenario",
    ),
  );
  const evidence = frame.evidenceObjectIds.map((id) =>
    loadObject(
      deps,
      decision.workspaceId,
      id,
      "evidence",
    ),
  );

  const aliasMap: DecisionAnalysisAliasMap = new Map();
  const members: DecisionAnalysisInputSnapshotMember[] = [];
  const addMember = (
    object: KnowledgeObject,
    role: DecisionAnalysisInputSnapshotMember["role"],
  ) => {
    members.push({
      objectId: object.id,
      role,
      revision: object.revision,
      title: object.title,
      excerpt: excerpt(object.body.text),
      tags: object.tags,
    });
  };
  addMember(question, "question");
  const optionAliases = options.map((object, index) => {
    const alias = `O${index + 1}`;
    addMember(object, "option");
    aliasMap.set(alias, {
      objectId: object.id,
      revision: object.revision,
      title: object.title,
    });
    return { alias, ...objectFields(object) };
  });
  const criterionAliases = criteria.map((object, index) => {
    const alias = `K${index + 1}`;
    addMember(object, "criterion");
    aliasMap.set(alias, {
      objectId: object.id,
      revision: object.revision,
      title: object.title,
    });
    return { alias, ...objectFields(object) };
  });
  const scenarioAliases = scenarios.map((object, index) => {
    const alias = `S${index + 1}`;
    addMember(object, "scenario");
    aliasMap.set(alias, {
      objectId: object.id,
      revision: object.revision,
      title: object.title,
    });
    return { alias, ...objectFields(object) };
  });
  const evidenceAliases = evidence.map((object, index) => {
    const alias = `E${index + 1}`;
    addMember(object, "evidence");
    aliasMap.set(alias, {
      objectId: object.id,
      revision: object.revision,
      title: object.title,
    });
    return { alias, ...objectFields(object) };
  });

  return {
    request: {
      requestId: randomUUID(),
      decisionId: decision.id,
      frameRevision: frame.revision,
      title: decision.title,
      question: objectFields(question),
      options: optionAliases,
      criteria: criterionAliases,
      scenarios: scenarioAliases,
      evidence: evidenceAliases,
      composition: frame.composition,
      ...(frame.compositionNotes
        ? { compositionNotes: frame.compositionNotes }
        : {}),
    },
    aliasMap,
    members,
  };
}

function sourceRefs(
  aliases: string[] | undefined,
  aliasMap: DecisionAnalysisAliasMap,
): DecisionAnalysisSourceRef[] {
  return (aliases ?? []).map((alias) => {
    const target = aliasMap.get(alias);
    if (!target || !alias.startsWith("E")) {
      throw new DecisionAnalysisError(
        "ANALYSIS_INVALID",
        `Decision analysis cited an unknown evidence alias: ${alias}`,
        502,
      );
    }
    return {
      objectId: target.objectId,
      revision: target.revision,
      title: target.title,
    };
  });
}

function aliasToObjectId(
  alias: string,
  aliasMap: DecisionAnalysisAliasMap,
  role: string,
): string {
  const target = aliasMap.get(alias);
  if (!target) {
    throw new DecisionAnalysisError(
      "ANALYSIS_INVALID",
      `Decision analysis cited an unknown ${role} alias: ${alias}`,
      502,
    );
  }
  return target.objectId;
}

function optionalAliasToObjectId(
  alias: string | undefined,
  aliasMap: DecisionAnalysisAliasMap,
  role: string,
): string | undefined {
  return alias ? aliasToObjectId(alias, aliasMap, role) : undefined;
}

export function mapDecisionAnalysisExtraction(
  extraction: DecisionAnalysisExtraction,
  aliasMap: DecisionAnalysisAliasMap,
): DecisionAnalysis {
  return {
    summary: extraction.summary,
    evaluations: extraction.evaluations.map((evaluation) => ({
      optionId: aliasToObjectId(
        evaluation.optionAlias,
        aliasMap,
        "option",
      ),
      criterionId: aliasToObjectId(
        evaluation.criterionAlias,
        aliasMap,
        "criterion",
      ),
      assessment: evaluation.assessment,
      basis: evaluation.basis,
      rationale: evaluation.rationale,
      sourceRefs: sourceRefs(evaluation.sourceAliases, aliasMap),
    })),
    scenarioRankings: extraction.scenarioRankings.map((ranking) => ({
      scenarioId: aliasToObjectId(
        ranking.scenarioAlias,
        aliasMap,
        "scenario",
      ),
      applicable: ranking.applicable,
      ...(ranking.notApplicableReason
        ? { notApplicableReason: ranking.notApplicableReason }
        : {}),
      orderedOptionIds: ranking.orderedOptionAliases.map((alias) =>
        aliasToObjectId(alias, aliasMap, "option"),
      ),
      rationale: ranking.rationale,
      uncertainties: ranking.uncertainties ?? [],
      sourceRefs: sourceRefs(ranking.sourceAliases, aliasMap),
    })),
    rules: extraction.rules.map((rule) => ({
      id: rule.id,
      when: {
        scenarioIds: rule.when.scenarioAliases.map((alias) =>
          aliasToObjectId(alias, aliasMap, "scenario"),
        ),
        conditionText: rule.when.conditionText,
      },
      then: {
        optionIds: rule.then.optionAliases.map((alias) =>
          aliasToObjectId(alias, aliasMap, "option"),
        ),
        mode: rule.then.mode,
      },
      uncertainties: rule.uncertainties ?? [],
      sourceRefs: sourceRefs(rule.sourceAliases, aliasMap),
    })),
    missingEvidence: (extraction.missingEvidence ?? []).map((gap) => ({
      ...(gap.optionAlias
        ? {
            optionId: optionalAliasToObjectId(
              gap.optionAlias,
              aliasMap,
              "option",
            ),
          }
        : {}),
      ...(gap.criterionAlias
        ? {
            criterionId: optionalAliasToObjectId(
              gap.criterionAlias,
              aliasMap,
              "criterion",
            ),
          }
        : {}),
      ...(gap.scenarioAlias
        ? {
            scenarioId: optionalAliasToObjectId(
              gap.scenarioAlias,
              aliasMap,
              "scenario",
            ),
          }
        : {}),
      reason: gap.reason,
    })),
    assumptions: extraction.assumptions ?? [],
  };
}

export function normalizeDecisionAnalysis(analysis: DecisionAnalysis): {
  analysis: DecisionAnalysis;
  warnings: string[];
} {
  let downgraded = 0;
  const evaluations = analysis.evaluations.map((evaluation) => {
    if (
      evaluation.basis !== "unknown" &&
      evaluation.sourceRefs.length === 0
    ) {
      downgraded += 1;
      return {
        ...evaluation,
        assessment: "unknown" as const,
        basis: "unknown" as const,
      };
    }
    return evaluation;
  });
  return {
    analysis: { ...analysis, evaluations },
    warnings:
      downgraded > 0
        ? [
            `${downgraded} unsourced evaluation(s) were treated as unknown.`,
          ]
        : [],
  };
}

export function validateDecisionAnalysis(
  decision: Decision,
  analysis: DecisionAnalysis,
): string[] {
  const optionIds = new Set(decision.frame.optionObjectIds);
  const criterionIds = new Set(decision.frame.criterionObjectIds);
  const scenarioIds = new Set(decision.frame.scenarioObjectIds);
  const warnings: string[] = [];

  const pairKeys = new Set<string>();
  let unknownEvaluations = 0;
  for (const evaluation of analysis.evaluations) {
    if (!optionIds.has(evaluation.optionId)) {
      throw new DecisionAnalysisError(
        "ANALYSIS_INVALID",
        "Decision analysis evaluated an option outside the frame",
        502,
      );
    }
    if (!criterionIds.has(evaluation.criterionId)) {
      throw new DecisionAnalysisError(
        "ANALYSIS_INVALID",
        "Decision analysis evaluated a criterion outside the frame",
        502,
      );
    }
    const key = `${evaluation.optionId}\u001f${evaluation.criterionId}`;
    if (pairKeys.has(key)) {
      throw new DecisionAnalysisError(
        "ANALYSIS_INVALID",
        "Decision analysis duplicated an Option × Criterion cell",
        502,
      );
    }
    pairKeys.add(key);
    if (evaluation.assessment === "unknown") unknownEvaluations += 1;
  }
  for (const optionId of decision.frame.optionObjectIds) {
    for (const criterionId of decision.frame.criterionObjectIds) {
      if (!pairKeys.has(`${optionId}\u001f${criterionId}`)) {
        throw new DecisionAnalysisError(
          "ANALYSIS_INVALID",
          "Decision analysis is missing an Option × Criterion cell",
          502,
        );
      }
    }
  }

  const rankingScenarioIds = new Set<string>();
  for (const ranking of analysis.scenarioRankings) {
    if (!scenarioIds.has(ranking.scenarioId)) {
      throw new DecisionAnalysisError(
        "ANALYSIS_INVALID",
        "Decision analysis ranked a scenario outside the frame",
        502,
      );
    }
    if (rankingScenarioIds.has(ranking.scenarioId)) {
      throw new DecisionAnalysisError(
        "ANALYSIS_INVALID",
        "Decision analysis duplicated a scenario ranking",
        502,
      );
    }
    rankingScenarioIds.add(ranking.scenarioId);
    if (ranking.applicable) {
      if (
        ranking.orderedOptionIds.length !== optionIds.size ||
        new Set(ranking.orderedOptionIds).size !== optionIds.size ||
        ranking.orderedOptionIds.some((id) => !optionIds.has(id))
      ) {
        throw new DecisionAnalysisError(
          "ANALYSIS_INVALID",
          "Decision analysis must rank every option exactly once in an applicable scenario",
          502,
        );
      }
    } else if (!ranking.notApplicableReason?.trim()) {
      throw new DecisionAnalysisError(
        "ANALYSIS_INVALID",
        "A non-applicable scenario needs a reason",
        502,
      );
    }
  }
  for (const scenarioId of decision.frame.scenarioObjectIds) {
    if (!rankingScenarioIds.has(scenarioId)) {
      throw new DecisionAnalysisError(
        "ANALYSIS_INVALID",
        "Decision analysis is missing a scenario ranking",
        502,
      );
    }
  }

  const ruleIds = new Set<string>();
  for (const rule of analysis.rules) {
    if (ruleIds.has(rule.id)) {
      throw new DecisionAnalysisError(
        "ANALYSIS_INVALID",
        "Decision analysis duplicated a rule id",
        502,
      );
    }
    ruleIds.add(rule.id);
    if (rule.then.optionIds.some((id) => !optionIds.has(id))) {
      throw new DecisionAnalysisError(
        "ANALYSIS_INVALID",
        "Decision rule references an option outside the frame",
        502,
      );
    }
    if (rule.when.scenarioIds.some((id) => !scenarioIds.has(id))) {
      throw new DecisionAnalysisError(
        "ANALYSIS_INVALID",
        "Decision rule references a scenario outside the frame",
        502,
      );
    }
    if (rule.sourceRefs.length === 0) {
      warnings.push(`Rule ${rule.id} has no evidence source.`);
    }
  }

  if (unknownEvaluations > 0) {
    warnings.push(
      `${unknownEvaluations} Option × Criterion cell(s) are marked unknown.`,
    );
  }
  if (decision.frame.evidenceObjectIds.length === 0) {
    warnings.push("The decision frame has no evidence cards.");
  }
  if (analysis.missingEvidence.length > 0) {
    warnings.push(
      `${analysis.missingEvidence.length} evidence gap(s) were reported.`,
    );
  }
  return warnings;
}

function resolveSourceUserMessageIds(
  deps: DecisionAnalysisDependencies,
  decision: Decision,
  requested: string[] | undefined,
): string[] {
  const messages = deps.listMessages(decision.primaryDiscussionId);
  const byId = new Map(messages.map((message) => [message.id, message]));
  const unique = [...new Set(requested ?? [])];
  if (unique.length > 0) {
    for (const id of unique) {
      const message = byId.get(id);
      if (!message) {
        throw new DecisionAnalysisError(
          "INVALID_REFERENCE",
          "Decision analysis source message not found",
          400,
        );
      }
      if (message.role !== "user") {
        throw new DecisionAnalysisError(
          "VALIDATION_FAILED",
          "Decision analysis sources must be user messages",
          400,
        );
      }
    }
    return unique.slice(0, 4);
  }

  const latestUser = [...messages]
    .reverse()
    .find((message) => message.role === "user");
  if (!latestUser) {
    throw new DecisionAnalysisError(
      "VALIDATION_FAILED",
      "The decision discussion has no user message to cite",
      400,
    );
  }
  return [latestUser.id];
}

export function createDecisionAnalysisService(
  deps: DecisionAnalysisDependencies,
) {
  return async function analyzeDecision(
    input: DecisionAnalysisRequest,
    signal?: AbortSignal,
  ): Promise<DecisionAnalysisDraft> {
    const decision = deps.getDecision(input.decisionId);
    if (!decision) {
      throw new DecisionAnalysisError(
        "NOT_FOUND",
        "Decision not found",
        404,
      );
    }
    if (decision.archivedAt) {
      throw new DecisionAnalysisError(
        "INVALID_REFERENCE",
        "Archived decisions cannot be analyzed",
        400,
      );
    }
    if (decision.frame.revision !== input.expectedFrameRevision) {
      throw new DecisionAnalysisError(
        "STALE_FRAME",
        "Decision frame changed; refresh before analyzing",
        409,
      );
    }

    const sourceUserMessageIds = resolveSourceUserMessageIds(
      deps,
      decision,
      input.sourceUserMessageIds,
    );
    const { request, aliasMap, members } = buildDecisionAnalysisRequest(
      decision,
      deps,
    );
    request.requestId = input.requestId;
    const inputSnapshot: DecisionAnalysisInputSnapshot = {
      frameRevision: decision.frame.revision,
      members,
      sourceUserMessageIds,
      contextBuilderVersion: DECISION_ANALYSIS_VERSION,
      promptVersion: DECISION_ANALYSIS_VERSION,
    };
    const inputHash = await computeDecisionAnalysisInputHash({
      decisionId: decision.id,
      frameRevision: decision.frame.revision,
      composition: decision.frame.composition,
      ...(decision.frame.compositionNotes
        ? { compositionNotes: decision.frame.compositionNotes }
        : {}),
      members,
      sourceMessageIds: sourceUserMessageIds,
    });

    const extraction = await deps.analyze(request, signal);
    const mapped = mapDecisionAnalysisExtraction(extraction, aliasMap);
    const normalized = normalizeDecisionAnalysis(mapped);
    const warnings = [
      ...normalized.warnings,
      ...validateDecisionAnalysis(decision, normalized.analysis),
    ];
    return {
      decisionId: decision.id,
      frameRevision: decision.frame.revision,
      inputHash,
      inputSnapshot,
      analysis: normalized.analysis,
      warnings,
      ...(deps.model ? { model: deps.model } : {}),
    };
  };
}
