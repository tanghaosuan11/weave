import type { EdgeDensity } from "./edge-density";

/** Four-level content disclosure as the viewport zooms. */
export type CardZoomTier = "far" | "mid" | "normal" | "close";

export const CARD_FAR_ZOOM_THRESHOLD = 0.55;
export const CARD_MID_ZOOM_THRESHOLD = 0.85;
export const CARD_CLOSE_ZOOM_THRESHOLD = 1.35;

export function cardZoomTierForZoom(zoom: number): CardZoomTier {
  if (!Number.isFinite(zoom)) return "normal";
  if (zoom < CARD_FAR_ZOOM_THRESHOLD) return "far";
  if (zoom < CARD_MID_ZOOM_THRESHOLD) return "mid";
  if (zoom > CARD_CLOSE_ZOOM_THRESHOLD) return "close";
  return "normal";
}

export interface CardDetailPresentationInput {
  /** Current viewport edge-density bucket. */
  density: EdgeDensity;
  /** Section relation focus is active. */
  sectionFocusActive: boolean;
  /** Card is currently open for editing. */
  focused: boolean;
  /** Card is selected on the canvas. */
  selected: boolean;
}

/**
 * Reduce card detail only for wide-view section focus.
 *
 * Selected or focused cards always keep their full body and signals so
 * selection/inspection and editing remain uninterrupted. The body keeps its
 * layout space when reduced, avoiding card-size and routing jumps.
 */
export function shouldReduceCardDetail(
  input: CardDetailPresentationInput,
): boolean {
  return (
    input.sectionFocusActive &&
    input.density === "compact" &&
    !input.focused &&
    !input.selected
  );
}

export interface CardDetailPresentation extends CardDetailPresentationInput {
  zoomTier: CardZoomTier;
  /** Section focus reduction: body hidden but layout box preserved. */
  sectionReduced: boolean;
  /** Far zoom: identity type + title only. */
  zoomFar: boolean;
  /** Mid zoom: identity + title + short plain-text summary. */
  zoomMid: boolean;
  /** Close zoom: fuller body and metadata when the card is idle. */
  zoomClose: boolean;
  showStatus: boolean;
  showBody: boolean;
  showMetadata: boolean;
  /** Let an idle auto-height card show its complete body at close zoom. */
  unclippedBody: boolean;
}

/**
 * Resolve the editorial card disclosure state. Selected/focused cards always
 * win so inspection and editing are never hidden by zoom or section focus.
 */
export function resolveCardDetail(
  input: CardDetailPresentationInput & { zoomTier?: CardZoomTier },
): CardDetailPresentation {
  const zoomTier = input.zoomTier ?? "normal";
  const fullDetail = input.focused || input.selected;
  const sectionReduced = shouldReduceCardDetail(input);
  const zoomFar =
    !fullDetail && !sectionReduced && zoomTier === "far";
  const zoomMid =
    !fullDetail && !sectionReduced && zoomTier === "mid";
  const zoomClose =
    !fullDetail && !sectionReduced && zoomTier === "close";

  return {
    ...input,
    zoomTier,
    sectionReduced,
    zoomFar,
    zoomMid,
    zoomClose,
    showStatus: !sectionReduced && !zoomFar && !zoomMid,
    showBody: !sectionReduced && !zoomFar,
    showMetadata: !sectionReduced && !zoomFar && !zoomMid,
    unclippedBody: zoomClose,
  };
}
