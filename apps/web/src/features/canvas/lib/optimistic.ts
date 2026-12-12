import type {
  BoardSnapshot,
  CardHeightMode,
  Rect,
  SectionId,
} from "@thinking/core";

export function applyPlacementMove(
  snapshot: BoardSnapshot,
  placementId: string,
  position: { x: number; y: number },
): BoardSnapshot {
  return {
    ...snapshot,
    placements: snapshot.placements.map((item) =>
      item.placement.id === placementId
        ? {
            ...item,
            placement: {
              ...item.placement,
              x: position.x,
              y: position.y,
            },
          }
        : item,
    ),
  };
}

export function applyPlacementResize(
  snapshot: BoardSnapshot,
  placementId: string,
  rect: Rect,
  heightMode: CardHeightMode,
  revision?: string,
): BoardSnapshot {
  return {
    ...snapshot,
    placements: snapshot.placements.map((item) =>
      item.placement.id === placementId
        ? {
            ...item,
            placement: {
              ...item.placement,
              x: rect.x,
              y: rect.y,
              width: rect.width,
              height: rect.height,
              heightMode,
              ...(revision ? { revision } : {}),
            },
          }
        : item,
    ),
  };
}

export function applyPlacementSection(
  snapshot: BoardSnapshot,
  placementId: string,
  sectionId: SectionId | null,
): BoardSnapshot {
  return {
    ...snapshot,
    placements: snapshot.placements.map((item) =>
      item.placement.id === placementId
        ? {
            ...item,
            placement: {
              ...item.placement,
              sectionId,
            },
          }
        : item,
    ),
  };
}

export function applySectionMove(
  snapshot: BoardSnapshot,
  sectionId: string,
  position: { x: number; y: number },
): BoardSnapshot {
  const section = snapshot.sections.find((s) => s.id === sectionId);
  if (!section) return snapshot;
  const dx = position.x - section.x;
  const dy = position.y - section.y;
  return {
    ...snapshot,
    sections: snapshot.sections.map((s) =>
      s.id === sectionId ? { ...s, x: position.x, y: position.y } : s,
    ),
    placements: snapshot.placements.map((item) =>
      item.placement.sectionId === sectionId
        ? {
            ...item,
            placement: {
              ...item.placement,
              x: item.placement.x + dx,
              y: item.placement.y + dy,
            },
          }
        : item,
    ),
  };
}
