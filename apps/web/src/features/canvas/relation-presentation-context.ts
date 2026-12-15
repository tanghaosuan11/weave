import { createContext } from "react";
import type { RelationPresentationResult } from "./presentation/relation-visibility";

export const EMPTY_RELATION_PRESENTATION: RelationPresentationResult = {
  mode: "overview",
  focusPlacementId: null,
  focusDepth: 1,
  enabledTypes: new Set(),
  edgeDensity: "full",
  edgeStates: new Map(),
  focusNodeIds: new Set(),
};

export const RelationPresentationContext =
  createContext<RelationPresentationResult>(EMPTY_RELATION_PRESENTATION);
