import type {
  RelationEdgeState,
  RelationViewMode,
} from "./relation-visibility";

export type EdgeDensity = "full" | "balanced" | "compact";

export const COMPACT_EDGE_ZOOM_THRESHOLD = 0.55;
export const BALANCED_EDGE_ZOOM_THRESHOLD = 0.85;

/** Bucket the viewport zoom into a small set of edge-density levels. */
export function edgeDensityForZoom(zoom: number): EdgeDensity {
  if (!Number.isFinite(zoom)) return "full";
  if (zoom < COMPACT_EDGE_ZOOM_THRESHOLD) return "compact";
  if (zoom < BALANCED_EDGE_ZOOM_THRESHOLD) return "balanced";
  return "full";
}

/**
 * All view modes respect zoom density. Dense boards should show all network
 * edges when zoomed in, but progressively soften/hide secondary edges when
 * zoomed out so the whole graph does not turn into a hairball.
 */
export function edgeDensityForViewMode(
  density: EdgeDensity,
  _mode: RelationViewMode,
): EdgeDensity {
  return density;
}

export interface EdgeDensityStyle {
  hidden: boolean;
  opacityScale: number;
  widthScale: number;
}

const FULL_STYLE: EdgeDensityStyle = {
  hidden: false,
  opacityScale: 1,
  widthScale: 1,
};

export interface EdgeDensityInput {
  density: EdgeDensity;
  state: RelationEdgeState;
  /** Hovered, selected, edited or otherwise locally important edge. */
  prioritized: boolean;
}

/**
 * Reduce edge density at overview zooms without removing semantic focus.
 *
 * - `balanced`: secondary edges remain visible but softer and thinner.
 * - `compact`: secondary edges are hidden; focus/preview/local edges remain.
 */
export function resolveEdgeDensityStyle(
  input: EdgeDensityInput,
): EdgeDensityStyle {
  if (input.state === "hidden") {
    return { ...FULL_STYLE, hidden: true };
  }
  if (
    input.density === "full" ||
    input.prioritized ||
    input.state === "focus" ||
    input.state === "preview"
  ) {
    return FULL_STYLE;
  }
  if (input.state !== "normal") return FULL_STYLE;
  if (input.density === "balanced") {
    return { hidden: false, opacityScale: 0.6, widthScale: 0.85 };
  }
  return { ...FULL_STYLE, hidden: true };
}
