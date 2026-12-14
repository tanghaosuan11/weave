import { createContext } from "react";

export const EMPTY_GESTURE_NODE_IDS: ReadonlySet<string> = new Set<string>();

/**
 * Node ids whose geometry is changing in the current gesture.
 *
 * RelationEdge uses this to switch only affected edges to live endpoints and a
 * cheap temporary curve. It deliberately contains ids, not positions; the
 * canvas keeps per-frame coordinates on the React Flow nodes.
 */
export const CanvasGestureContext =
  createContext<ReadonlySet<string>>(EMPTY_GESTURE_NODE_IDS);
