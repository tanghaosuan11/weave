import type { ObjectId } from "../../domain/common/types.js";

export interface BranchPathRelation {
  sourceObjectId: string;
  targetObjectId: string;
  type: string;
}

export interface BranchPathInput {
  anchorObjectId: ObjectId | string;
  availableObjectIds: Iterable<string>;
  relations: ReadonlyArray<BranchPathRelation>;
}

export interface BranchPath {
  /** Root -> ... -> anchor. Empty when the anchor is not on this board. */
  pathObjectIds: string[];
  parentObjectId: string | null;
  /** Other children of the same parent (option siblings). */
  siblingObjectIds: string[];
  childObjectIds: string[];
}

/**
 * Derive a branch path from `part_of` relations.
 *
 * `part_of` is stored as child --part_of--> parent, matching the board tree
 * used by CardNavigator. Unknown or cross-board endpoints are ignored so the
 * helper is safe to call from both command handlers and UI snapshots.
 */
export function resolveBranchPath(input: BranchPathInput): BranchPath {
  const available = new Set(input.availableObjectIds);
  const empty: BranchPath = {
    pathObjectIds: [],
    parentObjectId: null,
    siblingObjectIds: [],
    childObjectIds: [],
  };
  if (!available.has(input.anchorObjectId)) return empty;

  const childrenByParent = new Map<string, string[]>();
  const parentByChild = new Map<string, string>();
  for (const relation of input.relations) {
    if (relation.type !== "part_of") continue;
    const child = relation.sourceObjectId;
    const parent = relation.targetObjectId;
    if (child === parent) continue;
    if (!available.has(child) || !available.has(parent)) continue;
    const children = childrenByParent.get(parent) ?? [];
    if (!children.includes(child)) children.push(child);
    childrenByParent.set(parent, children);
    if (!parentByChild.has(child)) parentByChild.set(child, parent);
  }

  const chain: string[] = [input.anchorObjectId];
  const seen = new Set<string>([input.anchorObjectId]);
  let cursor = input.anchorObjectId;
  while (parentByChild.has(cursor)) {
    const parent = parentByChild.get(cursor)!;
    if (seen.has(parent)) break;
    seen.add(parent);
    chain.push(parent);
    cursor = parent;
  }
  chain.reverse();

  const parentObjectId = parentByChild.get(input.anchorObjectId) ?? null;
  const siblingObjectIds = parentObjectId
    ? (childrenByParent.get(parentObjectId) ?? []).filter(
        (id) => id !== input.anchorObjectId,
      )
    : [];
  const childObjectIds = childrenByParent.get(input.anchorObjectId) ?? [];

  return {
    pathObjectIds: chain,
    parentObjectId,
    siblingObjectIds,
    childObjectIds,
  };
}
