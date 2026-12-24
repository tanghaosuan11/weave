import type { AIContext, BuildContextInput } from "../ports/ai.js";
import {
  knowledgeObjectsOf,
  knowledgeRelationsOf,
  type BoardSnapshot,
} from "../ports/repositories.js";
import type { DecisionFrame, DecisionFrameRole, OptionComposition } from "../../domain/decision/types.js";
import type { DiscussionOutcome } from "../../domain/discussion/outcome.js";
import type {
  ContextBodyOmission,
  DiscussionContextSnapshot,
  DiscussionScope,
  Message,
} from "../../domain/discussion/types.js";
import {
  activeObjectAnnotations,
  resolveObjectDetails,
  type KnowledgeObject,
  type KnowledgeObjectDetails,
} from "../../domain/knowledge/types.js";
import type { Relation, RelationType } from "../../domain/relation/types.js";
import { searchBoardObjects } from "./board-search.js";
import {
  MAX_OUTCOMES,
  MAX_OUTCOME_BUDGET,
  MAX_OUTCOME_CHARS,
  selectOutcomesForContext,
} from "./outcome-context.js";

const MAX_ROOT_OR_PINNED_BODY = 8_000;
const MAX_TURN_REFERENCE_BODY = 80_000;
const MAX_SEARCH_RESULT_BODY = 4_000;
const MAX_RELATED_BODY = 1_200;
const MAX_CONTEXT_CHARS = 84_800;
const MAX_RELATED_BODY_BUDGET = 12 * MAX_RELATED_BODY;
const MAX_FOCUS = 24;
const MAX_RELATED = 12;
const MAX_SECOND_HOP = 6;
const MAX_RELATIONS = 100;
const MAX_MESSAGES = 8;
const MAX_ANNOTATION_CHARS = 2_000;
const MAX_ANNOTATIONS = 3;
const MAX_ANNOTATION_BUDGET = 12_000;
const MAX_MESSAGE_CHARS = 8_000;
export const DISCUSSION_CONTEXT_RESOLVER_VERSION = "discussion-context-v10";
const CONTEXT_BUILDER_VERSION = DISCUSSION_CONTEXT_RESOLVER_VERSION;

export interface ResolveDiscussionContextLimits {
  maxTurnReferenceBodyChars?: number;
  maxRootOrPinnedBodyChars?: number;
  maxSearchResultBodyChars?: number;
  maxRelatedBodyChars?: number;
  maxContextChars?: number;
  maxRelatedBodyBudgetChars?: number;
  maxAnnotationChars?: number;
  maxAnnotationBudgetChars?: number;
  maxMessageChars?: number;
}

export interface ResolveDiscussionContextOptions {
  limits?: ResolveDiscussionContextLimits;
}

export const DEFAULT_DISCUSSION_CONTEXT_LIMITS = {
  maxTurnReferenceBodyChars: MAX_TURN_REFERENCE_BODY,
  maxRootOrPinnedBodyChars: MAX_ROOT_OR_PINNED_BODY,
  maxSearchResultBodyChars: MAX_SEARCH_RESULT_BODY,
  maxRelatedBodyChars: MAX_RELATED_BODY,
  maxContextChars: MAX_CONTEXT_CHARS,
  maxRelatedBodyBudgetChars: MAX_RELATED_BODY_BUDGET,
  maxAnnotationChars: MAX_ANNOTATION_CHARS,
  maxAnnotationBudgetChars: MAX_ANNOTATION_BUDGET,
  maxMessageChars: MAX_MESSAGE_CHARS,
} as const;

interface ResolvedDiscussionContextLimits {
  maxTurnReferenceBodyChars: number;
  maxRootOrPinnedBodyChars: number;
  maxSearchResultBodyChars: number;
  maxRelatedBodyChars: number;
  maxContextChars: number;
  maxRelatedBodyBudgetChars: number;
  maxAnnotationChars: number;
  maxAnnotationBudgetChars: number;
  maxMessageChars: number;
  bodyCapByRole: Record<IncludedAs, number>;
}

function resolveContextLimits(
  limits: ResolveDiscussionContextLimits | undefined,
): ResolvedDiscussionContextLimits {
  const normalized = (value: number | undefined, fallback: number) =>
    Number.isFinite(value)
      ? Math.max(0, Math.floor(value as number))
      : fallback;
  const maxTurnReferenceBodyChars = normalized(
    limits?.maxTurnReferenceBodyChars,
    MAX_TURN_REFERENCE_BODY,
  );
  const maxRootOrPinnedBodyChars = normalized(
    limits?.maxRootOrPinnedBodyChars,
    MAX_ROOT_OR_PINNED_BODY,
  );
  const maxSearchResultBodyChars = normalized(
    limits?.maxSearchResultBodyChars,
    MAX_SEARCH_RESULT_BODY,
  );
  const maxRelatedBodyChars = normalized(
    limits?.maxRelatedBodyChars,
    MAX_RELATED_BODY,
  );
  const maxContextChars = normalized(limits?.maxContextChars, MAX_CONTEXT_CHARS);
  const maxRelatedBodyBudgetChars = Math.min(
    normalized(
      limits?.maxRelatedBodyBudgetChars,
      MAX_RELATED_BODY_BUDGET,
    ),
    maxContextChars,
  );
  const maxAnnotationChars = normalized(
    limits?.maxAnnotationChars,
    MAX_ANNOTATION_CHARS,
  );
  const maxAnnotationBudgetChars = normalized(
    limits?.maxAnnotationBudgetChars,
    MAX_ANNOTATION_BUDGET,
  );
  const maxMessageChars = normalized(
    limits?.maxMessageChars,
    MAX_MESSAGE_CHARS,
  );
  return {
    maxTurnReferenceBodyChars,
    maxRootOrPinnedBodyChars,
    maxSearchResultBodyChars,
    maxRelatedBodyChars,
    maxContextChars,
    maxRelatedBodyBudgetChars,
    maxAnnotationChars,
    maxAnnotationBudgetChars,
    maxMessageChars,
    bodyCapByRole: {
      turn_reference: maxTurnReferenceBodyChars,
      pinned: maxRootOrPinnedBodyChars,
      root: maxRootOrPinnedBodyChars,
      search_result: maxSearchResultBodyChars,
      related: maxRelatedBodyChars,
    },
  };
}

const RELATION_PRIORITY: Record<RelationType, number> = {
  supports: 0,
  contradicts: 1,
  depends_on: 2,
  part_of: 3,
  causes: 4,
  related_to: 5,
};

export type IncludedAs =
  | "root"
  | "pinned"
  | "turn_reference"
  | "related"
  | "search_result";

interface BuiltObject {
  object: KnowledgeObject;
  includedAs: IncludedAs;
  bodyExcerpt: string;
  details: KnowledgeObjectDetails;
  annotations: Array<{
    text: string;
    origin: KnowledgeObject["origin"];
    createdAt: number;
    editedAt?: number;
  }>;
}

const FOCUS_BODY_CAP_BY_ROLE: Record<IncludedAs, number> = {
  turn_reference: MAX_TURN_REFERENCE_BODY,
  pinned: MAX_ROOT_OR_PINNED_BODY,
  root: MAX_ROOT_OR_PINNED_BODY,
  search_result: MAX_SEARCH_RESULT_BODY,
  related: MAX_RELATED_BODY,
};

const FOCUS_ROLE_BUDGET_ORDER: IncludedAs[] = [
  "turn_reference",
  "pinned",
  "root",
  "search_result",
  "related",
];

/**
 * Allocate the focus body budget by role priority, fairly within a role group.
 * Explicit references get the largest cap, pinned/root cards stay readable,
 * and leftover budget flows to lower-priority roles.
 */
export function allocateFocusBodyBudgets(
  items: Array<{ object: KnowledgeObject; includedAs: IncludedAs }>,
  totalBudget: number = MAX_CONTEXT_CHARS,
  capsByRole: Partial<Record<IncludedAs, number>> = {},
): Map<string, number> {
  const result = new Map<string, number>();
  let remaining = Math.max(0, totalBudget);

  for (const role of FOCUS_ROLE_BUDGET_ORDER) {
    const group = items.filter((item) => item.includedAs === role);
    if (group.length === 0) continue;
    const roleCap = capsByRole[role] ?? FOCUS_BODY_CAP_BY_ROLE[role];
    const caps = group.map((item) =>
      Math.min(
        item.object.body.text.trim().length,
        roleCap,
      ),
    );
    const wanted = caps.reduce((sum, cap) => sum + cap, 0);
    let groupRemaining = Math.min(remaining, wanted);
    const allocated = group.map(() => 0);
    let active = group.map((_, index) => index);

    while (groupRemaining > 0 && active.length > 0) {
      const share = Math.floor(groupRemaining / active.length);
      if (share <= 0) break;
      let progressed = false;
      const nextActive: number[] = [];
      for (const index of active) {
        const want = caps[index] ?? 0;
        const current = allocated[index] ?? 0;
        const add = Math.min(share, Math.max(0, want - current));
        if (add > 0) {
          allocated[index] = current + add;
          groupRemaining -= add;
          progressed = true;
        }
        if ((allocated[index] ?? 0) < want) nextActive.push(index);
      }
      active = nextActive;
      if (!progressed) break;
    }

    let used = 0;
    group.forEach((item, index) => {
      const value = allocated[index] ?? 0;
      result.set(item.object.id, value);
      used += value;
    });
    remaining = Math.max(0, remaining - used);
  }

  return result;
}

function excerpt(text: string, max = MAX_ROOT_OR_PINNED_BODY): string {
  const trimmed = text.trim();
  if (trimmed.length <= max) return trimmed;
  return `${trimmed.slice(0, max)}…[truncated]`;
}

function buildBodyExcerpt(
  text: string,
  maxChars: number,
): {
  text: string;
  originalChars: number;
  includedChars: number;
  truncated: boolean;
} {
  const trimmed = text.trim();
  const originalChars = trimmed.length;
  const limit = Math.max(0, Math.min(maxChars, originalChars));
  if (limit >= originalChars) {
    return {
      text: trimmed,
      originalChars,
      includedChars: originalChars,
      truncated: false,
    };
  }
  return {
    text:
      limit > 0
        ? `${trimmed.slice(0, limit)}…[truncated]`
        : "",
    originalChars,
    includedChars: limit,
    truncated: true,
  };
}

function uniqueIds(ids: string[]): string[] {
  return [...new Set(ids)];
}

function resolveScope(input: BuildContextInput): DiscussionScope {
  if (input.scope) return input.scope;
  if (input.selectedObjectIds.length > 0) {
    return { kind: "selection", objectIds: input.selectedObjectIds };
  }
  if (input.visibleObjectIds && input.visibleObjectIds.length > 0) {
    return { kind: "selection", objectIds: input.visibleObjectIds };
  }
  return { kind: "open" };
}

function scopeRootIds(scope: DiscussionScope): string[] {
  return scope.kind === "inquiry"
    ? scope.rootObjectIds
    : scope.kind === "selection"
      ? scope.objectIds
      : [];
}

/**
 * Pick one-hop neighbors and, for inquiry scope, one bounded second hop
 * along supports/contradicts. The second hop only starts from the direct
 * head that will actually be included, so evidence never arrives without
 * the claim that led to it.
 */
export function selectRelatedIds({
  relations,
  focusIdSet,
  directOrder,
  objectTypeById,
  scopeKind,
}: {
  relations: Array<
    Pick<Relation, "sourceObjectId" | "targetObjectId" | "type">
  >;
  focusIdSet: Set<string>;
  directOrder: string[];
  objectTypeById: Map<string, KnowledgeObject["type"]>;
  scopeKind: DiscussionScope["kind"];
}): {
  relatedIds: string[];
  omittedEvidenceObjectIds: string[];
  truncatedIds: string[];
} {
  const directHead =
    scopeKind === "inquiry"
      ? directOrder.slice(0, MAX_RELATED - MAX_SECOND_HOP)
      : directOrder.slice(0, MAX_RELATED);
  const directHeadSet = new Set(directHead);
  const directCandidateSet = new Set(directOrder);
  const secondHopCandidates: string[] = [];
  if (scopeKind === "inquiry" && directHead.length > 0) {
    const seen = new Set<string>();
    for (const relation of relations) {
      if (relation.type !== "supports" && relation.type !== "contradicts") {
        continue;
      }
      const sourceInHead = directHeadSet.has(relation.sourceObjectId);
      const targetInHead = directHeadSet.has(relation.targetObjectId);
      if (!sourceInHead && !targetInHead) continue;
      const neighbor = sourceInHead
        ? relation.targetObjectId
        : relation.sourceObjectId;
      if (
        focusIdSet.has(neighbor) ||
        directCandidateSet.has(neighbor) ||
        seen.has(neighbor)
      ) {
        continue;
      }
      if (objectTypeById.get(neighbor) !== "evidence") continue;
      seen.add(neighbor);
      secondHopCandidates.push(neighbor);
    }
  }
  const secondHopCap = Math.max(0, MAX_RELATED - directHead.length);
  const secondHopIds = secondHopCandidates.slice(0, secondHopCap);
  const secondHopOverflow = secondHopCandidates.slice(secondHopCap);
  const secondHopSet = new Set(secondHopIds);
  const remainingDirect = directOrder.filter(
    (id) => !directHeadSet.has(id) && !secondHopSet.has(id),
  );
  const relatedOrder = [...directHead, ...secondHopIds, ...remainingDirect];
  const relatedIds = relatedOrder.slice(0, MAX_RELATED);
  const truncatedIds = [...relatedOrder.slice(MAX_RELATED), ...secondHopOverflow];
  const omittedEvidenceObjectIds = uniqueIds(
    truncatedIds.filter((id) => objectTypeById.get(id) === "evidence"),
  );
  return { relatedIds, omittedEvidenceObjectIds, truncatedIds };
}

function selectFocusIds(
  snapshot: BoardSnapshot,
  input: {
    scope: DiscussionScope;
    selectedObjectIds: string[];
    pinnedObjectIds: string[];
    userPrompt: string;
    decisionFrame?: DecisionFrame;
  },
): {
  roleById: Map<string, IncludedAs>;
  focusIds: string[];
  truncatedFocusIds: string[];
} {
  const roleById = new Map<string, IncludedAs>();
  const addRole = (ids: string[], role: IncludedAs) => {
    for (const id of ids) {
      if (!roleById.has(id)) roleById.set(id, role);
    }
  };
  if (input.decisionFrame) {
    addRole([input.decisionFrame.questionObjectId], "root");
    addRole(
      [
        ...input.decisionFrame.optionObjectIds,
        ...input.decisionFrame.criterionObjectIds,
        ...input.decisionFrame.scenarioObjectIds,
        ...input.decisionFrame.evidenceObjectIds,
      ],
      "pinned",
    );
  }
  addRole(uniqueIds(scopeRootIds(input.scope)), "root");
  addRole(input.pinnedObjectIds, "pinned");
  addRole(input.selectedObjectIds, "turn_reference");
  if (input.scope.kind === "open") {
    addRole(
      searchBoardObjects(snapshot, input.userPrompt).map(
        (object) => object.id,
      ),
      "search_result",
    );
  }

  const focusOrder = [...roleById.keys()];
  return {
    roleById,
    focusIds: focusOrder.slice(0, MAX_FOCUS),
    truncatedFocusIds: focusOrder.slice(MAX_FOCUS),
  };
}

function relatedRelationPriority(
  relation: Pick<Relation, "type" | "reviewStatus" | "origin">,
): number {
  const base = RELATION_PRIORITY[relation.type] ?? 5;
  const reviewPenalty =
    relation.reviewStatus === "endorsed"
      ? 0
      : relation.reviewStatus === "challenged"
        ? 3
        : 2;
  const originPenalty = relation.origin?.type === "ai" ? 1 : 0;
  return base + reviewPenalty + originPenalty;
}

export function selectRelatedIdsForFocus(
  snapshot: BoardSnapshot,
  focusIdSet: Set<string>,
  scopeKind: DiscussionScope["kind"],
): {
  relatedIds: string[];
  omittedEvidenceObjectIds: string[];
  truncatedIds: string[];
} {
  const relatedCandidates = new Map<
    string,
    { objectId: string; priority: number }
  >();
  const knowledgeRelations = knowledgeRelationsOf(snapshot);
  for (const relation of knowledgeRelations) {
    // Scope/structural parent links must not pull sibling branches into a
    // focused discussion. Cross-scope material has to be added explicitly.
    if (relation.type === "part_of") continue;
    const sourceIsFocus = focusIdSet.has(relation.sourceObjectId);
    const targetIsFocus = focusIdSet.has(relation.targetObjectId);
    if (!sourceIsFocus && !targetIsFocus) continue;
    const neighbor = sourceIsFocus
      ? relation.targetObjectId
      : relation.sourceObjectId;
    if (focusIdSet.has(neighbor)) continue;
    const priority = relatedRelationPriority(relation);
    const existing = relatedCandidates.get(neighbor);
    if (!existing || priority < existing.priority) {
      relatedCandidates.set(neighbor, { objectId: neighbor, priority });
    }
  }
  const directOrder = [...relatedCandidates.values()]
    .sort(
      (a, b) =>
        a.priority - b.priority || a.objectId.localeCompare(b.objectId),
    )
    .map((item) => item.objectId);
  const objectTypeById = new Map(
    knowledgeObjectsOf(snapshot).map((object) => [object.id, object.type]),
  );
  return selectRelatedIds({
    relations: knowledgeRelations,
    focusIdSet,
    directOrder,
    objectTypeById,
    scopeKind,
  });
}

export interface ContextManifestRoleCount {
  role: IncludedAs;
  count: number;
}

export interface ContextManifestDecision {
  id: string;
  composition: OptionComposition;
  optionCount: number;
  criterionCount: number;
  scenarioCount: number;
  evidenceCount: number;
  total: number;
  included: number;
}

export interface ContextManifest {
  scopeKind: DiscussionScope["kind"];
  focusCount: number;
  relatedCount: number;
  truncatedCount: number;
  /** Objects that will be included but have body text truncated by role caps/budget. */
  truncatedBodyCount: number;
  omittedEvidenceCount: number;
  unresolvedCount: number;
  roles: ContextManifestRoleCount[];
  tagHints: Array<{ tag: string; count: number }>;
  decision?: ContextManifestDecision;
}

/**
 * A synchronous preview of the objects a turn will include. It mirrors the
 * focus/related selection used by build(), but only reads the board snapshot;
 * objects that are not on the board are reported as unresolved and loaded at
 * send time.
 */
export function buildContextManifest(
  snapshot: BoardSnapshot,
  input: {
    userPrompt: string;
    selectedObjectIds: string[];
    scope?: DiscussionScope;
    pinnedObjectIds?: string[];
    turnReferenceIds?: string[];
    decision?: { id: string; frame: DecisionFrame };
  },
): ContextManifest {
  const scope = resolveScope({
    ...input,
    boardId: snapshot.board.id,
    discussionId: "manifest",
    selectedObjectIds: input.selectedObjectIds,
  });
  const selectedObjectIds = uniqueIds(
    input.turnReferenceIds ?? input.selectedObjectIds,
  );
  const pinnedObjectIds = uniqueIds(input.pinnedObjectIds ?? []);
  const { roleById, focusIds, truncatedFocusIds } = selectFocusIds(
    snapshot,
    {
      scope,
      selectedObjectIds,
      pinnedObjectIds,
      userPrompt: input.userPrompt,
      decisionFrame: input.decision?.frame,
    },
  );
  const objectById = new Map(
    knowledgeObjectsOf(snapshot).map((object) => [object.id, object]),
  );
  const unresolvedIds = focusIds.filter((id) => !objectById.has(id));
  const availableFocusIds = focusIds.filter((id) => objectById.has(id));
  const { relatedIds, omittedEvidenceObjectIds, truncatedIds } =
    selectRelatedIdsForFocus(snapshot, new Set(availableFocusIds), scope.kind);
  const availableRelatedIds = relatedIds.filter((id) =>
    objectById.has(id),
  );
  const included = [
    ...availableFocusIds,
    ...availableRelatedIds,
  ]
    .map((id) => objectById.get(id))
    .filter((object): object is KnowledgeObject => Boolean(object));

  const focusItems = availableFocusIds
    .map((id) => {
      const object = objectById.get(id);
      if (!object) return null;
      return {
        object,
        includedAs: roleById.get(id) ?? ("turn_reference" as IncludedAs),
      };
    })
    .filter(
      (item): item is { object: KnowledgeObject; includedAs: IncludedAs } =>
        Boolean(item),
    );
  const relatedReserveChars = Math.min(
    MAX_RELATED_BODY_BUDGET,
    availableRelatedIds.length * MAX_RELATED_BODY,
  );
  const previewFocusBudgets = allocateFocusBodyBudgets(
    focusItems,
    Math.max(0, MAX_CONTEXT_CHARS - relatedReserveChars),
    FOCUS_BODY_CAP_BY_ROLE,
  );
  const truncatedBodyCount =
    focusItems.filter(
      (item) =>
        item.object.body.text.trim().length >
        (previewFocusBudgets.get(item.object.id) ?? 0),
    ).length +
    availableRelatedIds.filter(
      (id) =>
        (objectById.get(id)?.body.text.trim().length ?? 0) >
        MAX_RELATED_BODY,
    ).length;

  const roleCounts = new Map<IncludedAs, number>();
  for (const id of availableFocusIds) {
    const role = roleById.get(id) ?? "turn_reference";
    roleCounts.set(role, (roleCounts.get(role) ?? 0) + 1);
  }
  if (availableRelatedIds.length > 0) {
    roleCounts.set("related", availableRelatedIds.length);
  }

  const tagCounts = new Map<string, number>();
  for (const object of included) {
    for (const tag of uniqueIds(object.tags)) {
      tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
    }
  }

  const frame = input.decision?.frame;
  const decision = frame
    ? {
        id: input.decision!.id,
        composition: frame.composition,
        optionCount: frame.optionObjectIds.length,
        criterionCount: frame.criterionObjectIds.length,
        scenarioCount: frame.scenarioObjectIds.length,
        evidenceCount: frame.evidenceObjectIds.length,
        total:
          1 +
          frame.optionObjectIds.length +
          frame.criterionObjectIds.length +
          frame.scenarioObjectIds.length +
          frame.evidenceObjectIds.length,
        included: [
          frame.questionObjectId,
          ...frame.optionObjectIds,
          ...frame.criterionObjectIds,
          ...frame.scenarioObjectIds,
          ...frame.evidenceObjectIds,
        ].filter((id) => objectById.has(id)).length,
      }
    : undefined;

  return {
    scopeKind: scope.kind,
    focusCount: availableFocusIds.length,
    relatedCount: availableRelatedIds.length,
    truncatedCount: truncatedFocusIds.length + truncatedIds.length,
    truncatedBodyCount,
    omittedEvidenceCount: omittedEvidenceObjectIds.length,
    unresolvedCount: unresolvedIds.length,
    roles: [...roleCounts.entries()]
      .map(([role, count]) => ({ role, count }))
      .sort((a, b) => b.count - a.count),
    tagHints: [...tagCounts.entries()]
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag))
      .slice(0, 5),
    ...(decision ? { decision } : {}),
  };
}

export interface ResolveDiscussionContextDeps {
  snapshot: BoardSnapshot;
  messages: Message[];
  outcomes: DiscussionOutcome[];
  loadObject?: (
    id: string,
  ) => Promise<KnowledgeObject | null> | KnowledgeObject | null;
}

export interface PreparedDiscussionContext {
  contextHash: string;
  requestHash: string;
  resolverVersion: string;
  context: AIContext;
  snapshot: DiscussionContextSnapshot;
}

export async function resolveDiscussionContext(
  input: BuildContextInput,
  deps: ResolveDiscussionContextDeps,
  options: ResolveDiscussionContextOptions = {},
): Promise<{ context: AIContext; snapshot: DiscussionContextSnapshot }> {
    const limits = resolveContextLimits(options.limits);
    const snapshot = deps.snapshot;
    if (snapshot.board.id !== input.boardId) {
      throw new Error("Context snapshot board does not match input board");
    }
    const scope = resolveScope(input);
    const turnReferenceIds = uniqueIds(
      input.turnReferenceIds ?? input.selectedObjectIds,
    );
    const pinnedObjectIds = uniqueIds(input.pinnedObjectIds ?? []);
    const { roleById, focusIds, truncatedFocusIds } = selectFocusIds(
      snapshot,
      {
        scope,
        selectedObjectIds: turnReferenceIds,
        pinnedObjectIds,
        userPrompt: input.userPrompt,
        decisionFrame: input.decision?.frame,
      },
    );
    const truncatedObjectIds = [...truncatedFocusIds];

    const decisionRoleById = new Map<string, DecisionFrameRole>();
    if (input.decision) {
      const frame = input.decision.frame;
      decisionRoleById.set(frame.questionObjectId, "question");
      for (const id of frame.optionObjectIds) {
        decisionRoleById.set(id, "option");
      }
      for (const id of frame.criterionObjectIds) {
        decisionRoleById.set(id, "criterion");
      }
      for (const id of frame.scenarioObjectIds) {
        decisionRoleById.set(id, "scenario");
      }
      for (const id of frame.evidenceObjectIds) {
        decisionRoleById.set(id, "evidence");
      }
    }

    const objectById = new Map(
      knowledgeObjectsOf(snapshot).map((object) => [object.id, object]),
    );
    const loadObject = async (id: string): Promise<KnowledgeObject | null> => {
      const inBoard = objectById.get(id);
      if (inBoard) return inBoard;
      if (!deps.loadObject) return null;
      try {
        return await deps.loadObject(id);
      } catch {
        return null;
      }
    };

    const focusObjects: Array<{ object: KnowledgeObject; includedAs: IncludedAs }> =
      [];
    for (const id of focusIds) {
      const object = await loadObject(id);
      if (object) {
        focusObjects.push({
          object,
          includedAs: roleById.get(id) ?? "turn_reference",
        });
      } else {
        truncatedObjectIds.push(id);
      }
    }

    const focusIdSet = new Set(focusObjects.map(({ object }) => object.id));
    const {
      relatedIds,
      omittedEvidenceObjectIds,
      truncatedIds,
    } = selectRelatedIdsForFocus(snapshot, focusIdSet, scope.kind);
    truncatedObjectIds.push(...truncatedIds);

    const relatedObjects: Array<{
      object: KnowledgeObject;
      includedAs: IncludedAs;
    }> = [];
    for (const id of relatedIds) {
      const object = await loadObject(id);
      if (object) {
        relatedObjects.push({ object, includedAs: "related" });
      } else {
        truncatedObjectIds.push(id);
      }
    }

    const includedObjects = [...focusObjects, ...relatedObjects];
    const includedIdSet = new Set(
      includedObjects.map(({ object }) => object.id),
    );
    const includedRelations = knowledgeRelationsOf(snapshot)
      .filter(
        (relation) =>
          includedIdSet.has(relation.sourceObjectId) &&
          includedIdSet.has(relation.targetObjectId),
      )
      .slice(0, MAX_RELATIONS);

    let budget = limits.maxContextChars;
    let annotationBudget = limits.maxAnnotationBudgetChars;
    const truncatedFields: Array<{
      objectId: string;
      field: "body" | "annotation";
    }> = [];
    const bodyOmissions: ContextBodyOmission[] = [];
    const contextAnnotations = (object: KnowledgeObject) => {
      const annotations: BuiltObject["annotations"] = [];
      const active = activeObjectAnnotations(object);
      if (active.length > MAX_ANNOTATIONS) {
        truncatedFields.push({ objectId: object.id, field: "annotation" });
      }
      for (const annotation of active.slice(-MAX_ANNOTATIONS)) {
        if (annotationBudget <= 0) {
          truncatedFields.push({ objectId: object.id, field: "annotation" });
          break;
        }
        const text = excerpt(
          annotation.text,
          Math.min(limits.maxAnnotationChars, annotationBudget),
        );
        if (!text) {
          truncatedFields.push({ objectId: object.id, field: "annotation" });
          continue;
        }
        if (text.endsWith("…[truncated]")) {
          truncatedFields.push({ objectId: object.id, field: "annotation" });
        }
        annotationBudget -= text.length;
        annotations.push({
          text,
          origin: annotation.origin,
          createdAt: annotation.createdAt,
          ...(annotation.editedAt !== undefined
            ? { editedAt: annotation.editedAt }
            : {}),
        });
      }
      return annotations;
    };
    const buildObject = (
      item: { object: KnowledgeObject; includedAs: IncludedAs },
      maxBody: number,
    ): BuiltObject => {
      const limit = Math.min(maxBody, Math.max(0, budget));
      const body = buildBodyExcerpt(item.object.body.text, limit);
      if (body.truncated) {
        truncatedFields.push({ objectId: item.object.id, field: "body" });
        const roleCap = limits.bodyCapByRole[item.includedAs];
        bodyOmissions.push({
          objectId: item.object.id,
          revision: item.object.revision,
          role: item.includedAs,
          originalChars: body.originalChars,
          includedChars: body.includedChars,
          omittedRanges: [
            { start: body.includedChars, end: body.originalChars },
          ],
          reason:
            limit < roleCap ? "context_budget" : "role_limit",
        });
      }
      budget -= body.text.length;
      return {
        object: item.object,
        includedAs: item.includedAs,
        bodyExcerpt: body.text,
        details: resolveObjectDetails(item.object.type, item.object.details),
        annotations: contextAnnotations(item.object),
      };
    };

    const relatedReserveChars = Math.min(
      limits.maxRelatedBodyBudgetChars,
      relatedObjects.length * limits.maxRelatedBodyChars,
    );
    const focusBodyBudgets = allocateFocusBodyBudgets(
      focusObjects,
      Math.max(0, limits.maxContextChars - relatedReserveChars),
      limits.bodyCapByRole,
    );
    const builtFocus = focusObjects.map((item) =>
      buildObject(item, focusBodyBudgets.get(item.object.id) ?? 0),
    );
    const builtRelated = relatedObjects.map((item) =>
      buildObject(item, limits.maxRelatedBodyChars),
    );
    const builtAll = [...builtFocus, ...builtRelated];

    const allMessages = deps.messages.filter(
      (message) => message.role === "user" || message.status === "complete",
    );
    const outcomeSelection = selectOutcomesForContext(deps.outcomes);
    let messageSource = allMessages;
    if (input.summary) {
      const coveredIndex = allMessages.findIndex(
        (message) => message.id === input.summary!.coveredThroughMessageId,
      );
      if (coveredIndex >= 0) {
        messageSource = allMessages.slice(coveredIndex + 1);
      }
    }
    const messageLimit = Math.max(0, input.historyMessageLimit ?? MAX_MESSAGES);
    const includedMessages =
      messageLimit > 0 ? messageSource.slice(-messageLimit) : [];
    const omittedMessageIds = messageSource
      .slice(0, Math.max(0, messageSource.length - messageLimit))
      .map((message) => message.id);
    const contentTruncatedMessageIds = includedMessages
      .filter((message) => message.content.length > limits.maxMessageChars)
      .map((message) => message.id);
    const truncatedMessageIds = uniqueIds([
      ...omittedMessageIds,
      ...contentTruncatedMessageIds,
    ]).slice(0, 100);
    const usedBodyChars = builtAll.reduce(
      (sum, item) => sum + item.bodyExcerpt.length,
      0,
    );
    const usedAnnotationChars = builtAll.reduce(
      (sum, item) =>
        sum +
        (item.annotations?.reduce(
          (annotationSum, annotation) =>
            annotationSum + annotation.text.length,
          0,
        ) ?? 0),
      0,
    );
    const usedMessageChars = includedMessages.reduce(
      (sum, message) =>
        sum + Math.min(message.content.length, limits.maxMessageChars),
      0,
    );
    const uniqueTruncatedFields = [
      ...new Map(
        truncatedFields.map((field) => [
          `${field.objectId}:${field.field}`,
          field,
        ]),
      ).values(),
    ].slice(0, 100);

    const context: AIContext = {
      board: {
        id: snapshot.board.id,
        title: snapshot.board.title,
        revision: snapshot.board.revision,
      },
      scopeKind: scope.kind,
      ...(input.decision
        ? {
            decision: {
              id: input.decision.id,
              frameRevision: input.decision.frame.revision,
              composition: input.decision.frame.composition,
              ...(input.decision.frame.compositionNotes
                ? {
                    compositionNotes:
                      input.decision.frame.compositionNotes,
                  }
                : {}),
            },
          }
        : {}),
      ...(input.summary
        ? {
            summary: {
              overview: input.summary.overview,
              userAsserted: input.summary.userAsserted.map(
                (claim) => claim.text,
              ),
              aiSuggested: input.summary.aiSuggested.map(
                (claim) => claim.text,
              ),
              unresolved: input.summary.unresolved.map(
                (claim) => claim.text,
              ),
            },
          }
        : {}),
      keptOutcomes: outcomeSelection.included.map(({ outcome, text }) => ({
        id: outcome.id,
        revision: outcome.revision,
        kind: outcome.kind,
        text,
        origin: outcome.origin,
        keptBy: outcome.keptBy,
        keptAt: outcome.keptAt,
        sourceMessageIds: outcome.sourceMessageIds,
        capturedFrom: outcome.capturedFrom,
      })),
      selectedObjects: builtFocus.map(
        ({ object, includedAs, bodyExcerpt, details, annotations }) => ({
          id: object.id,
          revision: object.revision,
          includedAs,
          type: object.type,
          title: object.title,
          tags: object.tags,
          decisionRole: decisionRoleById.get(object.id),
          bodyExcerpt,
          details,
          origin: object.origin,
          annotations,
        }),
      ),
      relatedObjects: builtRelated.map(
        ({ object, includedAs, bodyExcerpt, details, annotations }) => ({
          id: object.id,
          revision: object.revision,
          includedAs,
          type: object.type,
          title: object.title,
          tags: object.tags,
          decisionRole: decisionRoleById.get(object.id),
          bodyExcerpt,
          details,
          origin: object.origin,
          annotations,
        }),
      ),
      relations: includedRelations.map((relation) => ({
        id: relation.id,
        revision: relation.revision,
        sourceObjectId: relation.sourceObjectId,
        targetObjectId: relation.targetObjectId,
        type: relation.type,
        ...(relation.statement !== undefined
          ? { statement: relation.statement }
          : {}),
        reviewStatus: relation.reviewStatus,
        origin: relation.origin,
      })),
      recentMessages: includedMessages.map((message) => ({
        role: message.role,
        content: message.content.slice(0, limits.maxMessageChars),
      })),
    };

    const discussionSnapshot: DiscussionContextSnapshot = {
      boardId: snapshot.board.id,
      selectedObjectIds: turnReferenceIds,
      scope,
      pinnedObjectIds,
      turnReferenceIds,
      includedObjects: builtAll.map(({ object, includedAs }) => ({
        objectId: object.id,
        revision: object.revision,
        includedAs,
      })),
      objects: builtAll.map(
        ({ object, bodyExcerpt, details, annotations }) => ({
          objectId: object.id,
          revision: object.revision,
          type: object.type,
          title: object.title,
          tags: object.tags,
          decisionRole: decisionRoleById.get(object.id),
          excerpt: bodyExcerpt,
          origin: object.origin,
          details,
          annotations,
        }),
      ),
      ...(bodyOmissions.length > 0
        ? { omissions: bodyOmissions.slice(0, 100) }
        : {}),
      relations: context.relations.map((relation) => ({
        relationId: relation.id,
        revision: relation.revision,
        sourceObjectId: relation.sourceObjectId,
        targetObjectId: relation.targetObjectId,
        type: relation.type,
        ...(relation.statement !== undefined
          ? { statement: relation.statement }
          : {}),
        reviewStatus: relation.reviewStatus,
        origin: relation.origin,
      })),
      recentMessages: includedMessages.map((message) => ({
        messageId: message.id,
        role: message.role,
        content: message.content.slice(0, limits.maxMessageChars),
      })),
      outcomes: outcomeSelection.included.map(
        ({ outcome, text, truncated }) => ({
          outcomeId: outcome.id,
          revision: outcome.revision,
          kind: outcome.kind,
          text,
          origin: outcome.origin,
          keptBy: outcome.keptBy,
          keptAt: outcome.keptAt,
          sourceMessageIds: outcome.sourceMessageIds,
          capturedFrom: outcome.capturedFrom,
          ...(truncated ? { truncated: true } : {}),
        }),
      ),
      budget: {
        maxObjects: MAX_FOCUS + MAX_RELATED,
        maxMessages: messageLimit,
        contextCharLimit: limits.maxContextChars,
        truncatedObjectIds: uniqueIds(truncatedObjectIds).slice(0, 100),
        truncatedMessageIds,
        maxFocusObjects: MAX_FOCUS,
        maxRelatedObjects: MAX_RELATED,
        maxBodyChars: limits.maxContextChars,
        maxRelatedBodyChars: limits.maxRelatedBodyChars,
        maxAnnotationChars: limits.maxAnnotationBudgetChars,
        maxMessageChars: limits.maxMessageChars,
        maxOutcomes: MAX_OUTCOMES,
        maxOutcomeChars: MAX_OUTCOME_CHARS,
        maxOutcomeBudget: MAX_OUTCOME_BUDGET,
        usedBodyChars,
        usedAnnotationChars,
        usedMessageChars,
        usedOutcomeChars: outcomeSelection.usedChars,
        truncatedOutcomeIds: outcomeSelection.truncatedOutcomeIds.slice(
          0,
          100,
        ),
        truncatedFields: uniqueTruncatedFields,
        omittedEvidenceObjectIds,
      },
      ...(input.summary ? { summary: input.summary } : {}),
      ...(input.decision
        ? {
            decisionId: input.decision.id,
            decisionFrameRevision: input.decision.frame.revision,
            decisionComposition: input.decision.frame.composition,
            ...(input.decision.frame.compositionNotes
              ? {
                  decisionCompositionNotes:
                    input.decision.frame.compositionNotes,
                }
              : {}),
          }
        : {}),
      boardRevision: snapshot.board.updatedAt,
      boardRevisionId: snapshot.board.revision,
      boardUpdatedAt: snapshot.board.updatedAt,
      contextBuilderVersion: CONTEXT_BUILDER_VERSION,
      createdAt: Date.now(),
    };

    return { context, snapshot: discussionSnapshot };
}
