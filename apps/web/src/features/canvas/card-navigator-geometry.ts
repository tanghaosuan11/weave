export interface CardNavigatorRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CardNavigatorBounds {
  width: number;
  height: number;
}

export type CardNavigatorResizeDirection =
  | "n"
  | "s"
  | "e"
  | "w"
  | "ne"
  | "nw"
  | "se"
  | "sw";

export const CARD_NAVIGATOR_EDGE_MARGIN = 12;
export const CARD_NAVIGATOR_DEFAULT_INSET = 16;
export const CARD_NAVIGATOR_DEFAULT_WIDTH = 360;
export const CARD_NAVIGATOR_DEFAULT_HEIGHT = 600;
export const CARD_NAVIGATOR_MIN_WIDTH = 280;
export const CARD_NAVIGATOR_MIN_HEIGHT = 360;
const MIN_VISIBLE_SIZE = 160;

function availableMaxSize(bounds: CardNavigatorBounds): {
  maxWidth: number;
  maxHeight: number;
} {
  return {
    maxWidth: Math.max(
      MIN_VISIBLE_SIZE,
      bounds.width - CARD_NAVIGATOR_EDGE_MARGIN * 2,
    ),
    maxHeight: Math.max(
      MIN_VISIBLE_SIZE,
      bounds.height - CARD_NAVIGATOR_EDGE_MARGIN * 2,
    ),
  };
}

export function areCardNavigatorRectsEqual(
  left: CardNavigatorRect | null,
  right: CardNavigatorRect | null,
): boolean {
  if (left === right) return true;
  if (!left || !right) return false;
  return (
    left.x === right.x &&
    left.y === right.y &&
    left.width === right.width &&
    left.height === right.height
  );
}

export function normalizeCardNavigatorRect(
  value: unknown,
): CardNavigatorRect | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as Record<string, unknown>;
  const x = candidate.x;
  const y = candidate.y;
  const width = candidate.width;
  const height = candidate.height;
  if (
    typeof x !== "number" ||
    typeof y !== "number" ||
    typeof width !== "number" ||
    typeof height !== "number" ||
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  ) {
    return null;
  }
  return { x, y, width, height };
}

export function clampCardNavigatorRect(
  rect: CardNavigatorRect,
  bounds: CardNavigatorBounds,
): CardNavigatorRect {
  const margin = CARD_NAVIGATOR_EDGE_MARGIN;
  const { maxWidth, maxHeight } = availableMaxSize(bounds);
  const minWidth = Math.min(CARD_NAVIGATOR_MIN_WIDTH, maxWidth);
  const minHeight = Math.min(CARD_NAVIGATOR_MIN_HEIGHT, maxHeight);
  const width = Math.min(maxWidth, Math.max(minWidth, rect.width));
  const height = Math.min(maxHeight, Math.max(minHeight, rect.height));
  const maxX = Math.max(margin, bounds.width - width - margin);
  const maxY = Math.max(margin, bounds.height - height - margin);
  return {
    x: Math.min(maxX, Math.max(margin, rect.x)),
    y: Math.min(maxY, Math.max(margin, rect.y)),
    width,
    height,
  };
}

/** Open on the right side of the canvas, inset from the top/right edges. */
export function defaultCardNavigatorRect(
  bounds: CardNavigatorBounds,
): CardNavigatorRect {
  const margin = CARD_NAVIGATOR_EDGE_MARGIN;
  const { maxWidth, maxHeight } = availableMaxSize(bounds);
  const width = Math.min(CARD_NAVIGATOR_DEFAULT_WIDTH, maxWidth);
  const height = Math.min(CARD_NAVIGATOR_DEFAULT_HEIGHT, maxHeight);
  const rightX =
    bounds.width - width - Math.max(CARD_NAVIGATOR_DEFAULT_INSET, margin);
  const x = Math.max(margin, rightX);
  const y = Math.max(margin, CARD_NAVIGATOR_DEFAULT_INSET);
  return clampCardNavigatorRect({ x, y, width, height }, bounds);
}

export function moveCardNavigatorRect(
  start: CardNavigatorRect,
  deltaX: number,
  deltaY: number,
  bounds: CardNavigatorBounds,
): CardNavigatorRect {
  return clampCardNavigatorRect(
    {
      ...start,
      x: start.x + deltaX,
      y: start.y + deltaY,
    },
    bounds,
  );
}

export function resizeCardNavigatorRect(
  start: CardNavigatorRect,
  direction: CardNavigatorResizeDirection,
  deltaX: number,
  deltaY: number,
  bounds: CardNavigatorBounds,
): CardNavigatorRect {
  const margin = CARD_NAVIGATOR_EDGE_MARGIN;
  const { maxWidth, maxHeight } = availableMaxSize(bounds);
  const minWidth = Math.min(CARD_NAVIGATOR_MIN_WIDTH, maxWidth);
  const minHeight = Math.min(CARD_NAVIGATOR_MIN_HEIGHT, maxHeight);
  const resizeEast = direction.includes("e");
  const resizeWest = direction.includes("w");
  const resizeSouth = direction.includes("s");
  const resizeNorth = direction.includes("n");

  let left = start.x;
  let top = start.y;
  let width = start.width;
  let height = start.height;
  const right = start.x + start.width;
  const bottom = start.y + start.height;

  if (resizeEast) {
    const maxWidthFromLeft = Math.max(
      minWidth,
      bounds.width - margin - left,
    );
    width = Math.min(
      maxWidthFromLeft,
      Math.max(minWidth, start.width + deltaX),
    );
  } else if (resizeWest) {
    const maxLeft = Math.max(margin, right - minWidth);
    left = Math.min(maxLeft, Math.max(margin, start.x + deltaX));
    width = right - left;
  }

  if (resizeSouth) {
    const maxHeightFromTop = Math.max(
      minHeight,
      bounds.height - margin - top,
    );
    height = Math.min(
      maxHeightFromTop,
      Math.max(minHeight, start.height + deltaY),
    );
  } else if (resizeNorth) {
    const maxTop = Math.max(margin, bottom - minHeight);
    top = Math.min(maxTop, Math.max(margin, start.y + deltaY));
    height = bottom - top;
  }

  return clampCardNavigatorRect(
    { x: left, y: top, width, height },
    bounds,
  );
}
