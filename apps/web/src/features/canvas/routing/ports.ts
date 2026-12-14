import type { Point, Rect } from "./types";

export type PortSide = "left" | "right" | "top" | "bottom";

/** A normalized position along one side of a node. */
export interface LogicalPort {
  side: PortSide;
  /** 0 = top/left end, 1 = bottom/right end. */
  offset: number;
}

export interface EdgePorts {
  source: LogicalPort;
  target: LogicalPort;
  /**
   * Presentation-only curve direction for parallel/reciprocal edges.
   * -1 / 1 bow to opposite sides; omitted for ordinary single edges.
   */
  bend?: -1 | 0 | 1;
}

export interface PortNode {
  id: string;
  rect: Rect;
}

export interface PortEdge {
  id: string;
  source: string;
  target: string;
}

export interface PortAllocationOptions {
  /** Defaults to all four sides, chosen from relative node direction. */
  sides?: PortSide[];
  minOffset?: number;
  maxOffset?: number;
  /**
   * Previous ports keyed by edge id. Existing edges keep their offsets when
   * possible, so adding/removing one relation does not shuffle a whole side.
   */
  previousPorts?: ReadonlyMap<string, EdgePorts>;
}

export const DEFAULT_PORT_SIDES: PortSide[] = [
  "left",
  "right",
  "top",
  "bottom",
];
const DEFAULT_MIN_OFFSET = 0.15;
const DEFAULT_MAX_OFFSET = 0.85;

function rectCenter(rect: Rect): Point {
  return {
    x: rect.x + rect.width / 2,
    y: rect.y + rect.height / 2,
  };
}

function clampOffset(
  offset: number,
  minOffset: number,
  maxOffset: number,
): number {
  return Math.min(maxOffset, Math.max(minOffset, offset));
}

function pickSide(
  from: Rect,
  to: Rect,
  sides: PortSide[],
): PortSide {
  const a = rectCenter(from);
  const b = rectCenter(to);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const horizontal = Math.abs(dx) >= Math.abs(dy);

  if (horizontal && sides.includes("left") && sides.includes("right")) {
    return dx >= 0 ? "right" : "left";
  }
  if (!horizontal && sides.includes("top") && sides.includes("bottom")) {
    return dy >= 0 ? "bottom" : "top";
  }

  // Fall back to the first available axis / direction.
  if (sides.includes("left") || sides.includes("right")) {
    return dx >= 0 ? "right" : "left";
  }
  return dy >= 0 ? "bottom" : "top";
}

interface PortSlot {
  edgeId: string;
  role: "source" | "target";
  side: PortSide;
  otherCenterX: number;
  otherCenterY: number;
  otherId: string;
}

function slotSort(a: PortSlot, b: PortSlot): number {
  const vertical = a.side === "left" || a.side === "right";
  const primaryA = vertical ? a.otherCenterY : a.otherCenterX;
  const primaryB = vertical ? b.otherCenterY : b.otherCenterX;
  const secondaryA = vertical ? a.otherCenterX : a.otherCenterY;
  const secondaryB = vertical ? b.otherCenterX : b.otherCenterY;
  return (
    primaryA - primaryB ||
    secondaryA - secondaryB ||
    a.otherId.localeCompare(b.otherId) ||
    a.edgeId.localeCompare(b.edgeId) ||
    a.role.localeCompare(b.role)
  );
}

/**
 * Deterministic logical ports for every relation.
 *
 * Real React Flow handles stay at the side centers for connection creation.
 * These ports are presentation geometry: they are derived from the board
 * layout and never persisted into the Relation domain object.
 */
export function allocatePorts(
  nodes: PortNode[],
  edges: PortEdge[],
  options: PortAllocationOptions = {},
): Map<string, EdgePorts> {
  const sides = options.sides ?? DEFAULT_PORT_SIDES;
  const minOffset = options.minOffset ?? DEFAULT_MIN_OFFSET;
  const maxOffset = options.maxOffset ?? DEFAULT_MAX_OFFSET;
  const nodeById = new Map(nodes.map((node) => [node.id, node.rect]));

  const groups = new Map<string, PortSlot[]>();
  for (const edge of edges) {
    const sourceRect = nodeById.get(edge.source);
    const targetRect = nodeById.get(edge.target);
    if (!sourceRect || !targetRect) continue;
    const sourceSide = pickSide(sourceRect, targetRect, sides);
    const targetSide = pickSide(targetRect, sourceRect, sides);
    const sourceCenter = rectCenter(sourceRect);
    const targetCenter = rectCenter(targetRect);

    const sourceKey = `${edge.source}:${sourceSide}`;
    const targetKey = `${edge.target}:${targetSide}`;
    const sourceGroup = groups.get(sourceKey) ?? [];
    const targetGroup = groups.get(targetKey) ?? [];
    sourceGroup.push({
      edgeId: edge.id,
      role: "source",
      side: sourceSide,
      otherCenterX: targetCenter.x,
      otherCenterY: targetCenter.y,
      otherId: edge.target,
    });
    targetGroup.push({
      edgeId: edge.id,
      role: "target",
      side: targetSide,
      otherCenterX: sourceCenter.x,
      otherCenterY: sourceCenter.y,
      otherId: edge.source,
    });
    groups.set(sourceKey, sourceGroup);
    groups.set(targetKey, targetGroup);
  }

  const offsets = new Map<string, number>();
  const range = maxOffset - minOffset;
  const previousPorts = options.previousPorts;
  for (const [key, slots] of groups) {
    slots.sort(slotSort);
    const count = slots.length;
    const evenly = (index: number) =>
      count === 1
        ? 0.5
        : minOffset + (range * (index + 1)) / (count + 1);

    let values = slots.map((slot, index) => {
      const previous = previousPorts?.get(slot.edgeId)?.[slot.role];
      return previous && previous.side === slot.side
        ? clampOffset(previous.offset, minOffset, maxOffset)
        : evenly(index);
    });

    if (previousPorts && count > 1) {
      // Keep existing offsets but enforce a small gap and ordering. Newly
      // inserted edges absorb most of the adjustment during the two passes.
      const gap = Math.min(0.05, range / (count + 1));
      for (let index = 1; index < count; index += 1) {
        values[index] = Math.max(values[index]!, values[index - 1]! + gap);
      }
      if (values[count - 1]! > maxOffset) {
        values[count - 1] = maxOffset;
        for (let index = count - 2; index >= 0; index -= 1) {
          values[index] = Math.min(
            values[index]!,
            values[index + 1]! - gap,
          );
        }
      }
      if (values[0]! < minOffset) {
        values = slots.map((_slot, index) => evenly(index));
      }
    }

    slots.forEach((slot, index) => {
      offsets.set(`${key}:${slot.edgeId}`, values[index]!);
    });
  }

  const result = new Map<string, EdgePorts>();
  const pairGroups = new Map<string, string[]>();
  for (const edge of edges) {
    const sourceRect = nodeById.get(edge.source);
    const targetRect = nodeById.get(edge.target);
    if (!sourceRect || !targetRect) continue;
    const sourceSide = pickSide(sourceRect, targetRect, sides);
    const targetSide = pickSide(targetRect, sourceRect, sides);
    result.set(edge.id, {
      source: {
        side: sourceSide,
        offset:
          offsets.get(`${edge.source}:${sourceSide}:${edge.id}`) ?? 0.5,
      },
      target: {
        side: targetSide,
        offset:
          offsets.get(`${edge.target}:${targetSide}:${edge.id}`) ?? 0.5,
      },
    });
    const pairKey = [edge.source, edge.target].sort().join("|");
    const group = pairGroups.get(pairKey) ?? [];
    group.push(edge.id);
    pairGroups.set(pairKey, group);
  }

  // Parallel and reciprocal relations share a corridor. Give them opposite
  // bows so their paths do not sit on top of each other.
  for (const group of pairGroups.values()) {
    if (group.length < 2) continue;
    group.sort();
    group.forEach((edgeId, index) => {
      const ports = result.get(edgeId);
      if (ports) ports.bend = index % 2 === 0 ? 1 : -1;
    });
  }

  return result;
}

/** Absolute point of a logical port on a node rectangle. */
export function portPoint(rect: Rect, port: LogicalPort): Point {
  const offset = Math.min(1, Math.max(0, port.offset));
  switch (port.side) {
    case "left":
      return { x: rect.x, y: rect.y + rect.height * offset };
    case "right":
      return { x: rect.x + rect.width, y: rect.y + rect.height * offset };
    case "top":
      return { x: rect.x + rect.width * offset, y: rect.y };
    case "bottom":
      return { x: rect.x + rect.width * offset, y: rect.y + rect.height };
  }
}
