import type { RelationType } from "@thinking/core";
import type { EdgeDensity } from "./edge-density";

export type RelationViewMode = "overview" | "focus" | "network";

/**
 * - `hidden`: do not render the edge at all.
 * - `preview`: temporary hover reveal in Overview mode.
 * - `focus`: directly attached to the Focus root.
 * - `normal`: visible secondary edge or Network-mode edge.
 */
export type RelationEdgeState =
  | "hidden"
  | "preview"
  | "focus"
  | "normal";

export interface PresentationEdge {
  id: string;
  source: string;
  target: string;
  relationType: RelationType;
}

export interface RelationPresentationState {
  mode: RelationViewMode;
  focusPlacementId: string | null;
  focusDepth: 1 | 2;
  enabledTypes: readonly RelationType[];
  /** Viewport zoom bucket; omitted means full detail. */
  edgeDensity?: EdgeDensity;
}

export interface RelationPresentationResult {
  mode: RelationViewMode;
  focusPlacementId: string | null;
  focusDepth: 1 | 2;
  enabledTypes: ReadonlySet<RelationType>;
  edgeDensity: EdgeDensity;
  edgeStates: ReadonlyMap<string, RelationEdgeState>;
  focusNodeIds: ReadonlySet<string>;
}

const NO_STATES: ReadonlyMap<string, RelationEdgeState> = new Map();

function hiddenResult(
  state: RelationPresentationState,
  enabledTypes: ReadonlySet<RelationType>,
  edgeDensity: EdgeDensity,
): RelationPresentationResult {
  return {
    mode: state.mode,
    focusPlacementId: state.focusPlacementId,
    focusDepth: state.focusDepth,
    enabledTypes,
    edgeDensity,
    edgeStates: NO_STATES,
    focusNodeIds: new Set(),
  };
}

/**
 * Pure relation-visibility policy.
 *
 * Projection still contains every relation; this decides which ones belong in
 * the current visual state. Routing can keep all paths mounted so hover and
 * mode switches never trigger a re-route.
 */
export function computeRelationPresentation(
  edges: PresentationEdge[],
  state: RelationPresentationState,
): RelationPresentationResult {
  const enabledTypes = new Set(state.enabledTypes);
  const edgeDensity = state.edgeDensity ?? "full";
  const edgeStates = new Map<string, RelationEdgeState>();

  if (state.mode === "overview") {
    return hiddenResult(state, enabledTypes, edgeDensity);
  }

  if (state.mode === "network") {
    for (const edge of edges) {
      edgeStates.set(
        edge.id,
        enabledTypes.has(edge.relationType) ? "normal" : "hidden",
      );
    }
    return {
      mode: state.mode,
      focusPlacementId: state.focusPlacementId,
      focusDepth: state.focusDepth,
      enabledTypes,
      edgeDensity,
      edgeStates,
      focusNodeIds: new Set(),
    };
  }

  // Focus mode: BFS over enabled relations up to the selected depth.
  const root = state.focusPlacementId;
  if (!root) return hiddenResult(state, enabledTypes, edgeDensity);

  const adjacency = new Map<string, string[]>();
  for (const edge of edges) {
    if (!enabledTypes.has(edge.relationType)) continue;
    if (edge.source === edge.target) continue;
    const sourceList = adjacency.get(edge.source) ?? [];
    sourceList.push(edge.target);
    adjacency.set(edge.source, sourceList);
    const targetList = adjacency.get(edge.target) ?? [];
    targetList.push(edge.source);
    adjacency.set(edge.target, targetList);
  }

  const distances = new Map<string, number>([[root, 0]]);
  const queue: string[] = [root];
  for (let head = 0; head < queue.length; head += 1) {
    const id = queue[head]!;
    const distance = distances.get(id)!;
    if (distance >= state.focusDepth) continue;
    for (const neighbor of adjacency.get(id) ?? []) {
      if (distances.has(neighbor)) continue;
      distances.set(neighbor, distance + 1);
      queue.push(neighbor);
    }
  }
  const focusNodeIds = new Set(distances.keys());

  for (const edge of edges) {
    if (!enabledTypes.has(edge.relationType)) {
      edgeStates.set(edge.id, "hidden");
      continue;
    }
    const sourceDistance = distances.get(edge.source);
    const targetDistance = distances.get(edge.target);
    if (sourceDistance === undefined || targetDistance === undefined) {
      edgeStates.set(edge.id, "hidden");
      continue;
    }
    const near = Math.min(sourceDistance, targetDistance);
    const far = Math.max(sourceDistance, targetDistance);
    if (far > state.focusDepth || near >= state.focusDepth) {
      edgeStates.set(edge.id, "hidden");
      continue;
    }
    edgeStates.set(
      edge.id,
      sourceDistance === 0 || targetDistance === 0 ? "focus" : "normal",
    );
  }

  return {
    mode: state.mode,
    focusPlacementId: state.focusPlacementId,
    focusDepth: state.focusDepth,
    enabledTypes,
    edgeDensity,
    edgeStates,
    focusNodeIds,
  };
}

/** Resolve per-edge visibility, including Overview's temporary hover reveal. */
export function resolveEdgePresentation(
  presentation: RelationPresentationResult,
  edge: PresentationEdge,
  hoveredPlacementId: string | null,
  forceVisible = false,
): RelationEdgeState {
  if (forceVisible) return "normal";
  const base = presentation.edgeStates.get(edge.id) ?? "hidden";
  if (base !== "hidden") return base;
  if (
    presentation.mode === "overview" &&
    hoveredPlacementId &&
    presentation.enabledTypes.has(edge.relationType) &&
    (edge.source === hoveredPlacementId ||
      edge.target === hoveredPlacementId)
  ) {
    return "preview";
  }
  return "hidden";
}
