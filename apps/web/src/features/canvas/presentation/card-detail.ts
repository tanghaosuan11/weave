import type { EdgeDensity } from "./edge-density";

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
