import type { Dispatch, SetStateAction } from "react";
import type { BoardSnapshot } from "@thinking/core";
import { dispatch } from "../../../app/commands";
import { describeCommandError } from "../../../app/command-result";
import type { Point } from "../routing/types";
import type { BoardReadingLayoutPlan } from "./board-reading-layout";

export type ApplyReadingLayoutResult = "applied" | "unchanged" | "failed";

export interface ApplyReadingLayoutPlanInput {
  snapshot: BoardSnapshot;
  plan: BoardReadingLayoutPlan;
  focusPlacementIds: string[];
  setSnapshot: Dispatch<SetStateAction<BoardSnapshot | null | undefined>>;
  refresh: () => Promise<void>;
  setLastError: (message: string | null) => void;
  requestFocusPlacements: (placementIds: string[]) => void;
  moveFailedMessage: string;
}

export async function applyReadingLayoutPlan(
  input: ApplyReadingLayoutPlanInput,
): Promise<ApplyReadingLayoutResult> {
  const freeMoves: Array<{
    placementId: string;
    expectedRevision: string;
    position: Point;
  }> = [];
  for (const [placementId, next] of input.plan.placements) {
    const item = input.snapshot.placements.find(
      (entry) => entry.placement.id === placementId,
    );
    if (!item) continue;
    if (next.x === item.placement.x && next.y === item.placement.y) continue;
    freeMoves.push({
      placementId,
      expectedRevision: item.placement.revision,
      position: next,
    });
  }

  const sectionMoves: Array<{
    sectionId: string;
    expectedRevision: string;
    position: Point;
    delta: Point;
  }> = [];
  for (const [sectionId, next] of input.plan.sections) {
    const section = input.snapshot.sections.find(
      (entry) => entry.id === sectionId,
    );
    if (!section) continue;
    if (next.x === section.x && next.y === section.y) continue;
    sectionMoves.push({
      sectionId,
      expectedRevision: section.revision,
      position: next,
      delta: { x: next.x - section.x, y: next.y - section.y },
    });
  }

  if (freeMoves.length === 0 && sectionMoves.length === 0) {
    return "unchanged";
  }

  input.setSnapshot((previous) => {
    if (!previous) return previous;
    const freeById = new Map(
      freeMoves.map((move) => [move.placementId, move.position]),
    );
    const sectionById = new Map(
      sectionMoves.map((move) => [move.sectionId, move.position]),
    );
    const sectionDeltaById = new Map(
      sectionMoves.map((move) => [
        move.sectionId,
        move.delta,
      ]),
    );
    return {
      ...previous,
      sections: previous.sections.map((section) => {
        const next = sectionById.get(section.id);
        return next ? { ...section, x: next.x, y: next.y } : section;
      }),
      placements: previous.placements.map((item) => {
        const free = freeById.get(item.placement.id);
        if (free) {
          return {
            ...item,
            placement: { ...item.placement, x: free.x, y: free.y },
          };
        }
        const delta = item.placement.sectionId
          ? sectionDeltaById.get(item.placement.sectionId)
          : undefined;
        if (!delta) return item;
        return {
          ...item,
          placement: {
            ...item.placement,
            x: item.placement.x + delta.x,
            y: item.placement.y + delta.y,
          },
        };
      }),
    };
  });

  try {
    for (let start = 0; start < freeMoves.length; start += 200) {
      const result = await dispatch({
        type: "move_placements",
        moves: freeMoves.slice(start, start + 200),
      });
      if (!result.ok) {
        input.setLastError(describeCommandError(result.error));
        await input.refresh();
        return "failed";
      }
    }
    for (const move of sectionMoves) {
      const result = await dispatch({
        type: "move_section",
        sectionId: move.sectionId,
        expectedRevision: move.expectedRevision,
        position: move.position,
      });
      if (!result.ok) {
        input.setLastError(describeCommandError(result.error));
        await input.refresh();
        return "failed";
      }
    }
    if (input.focusPlacementIds.length > 0) {
      input.requestFocusPlacements(input.focusPlacementIds);
    }
    return "applied";
  } catch {
    input.setLastError(input.moveFailedMessage);
    await input.refresh();
    return "failed";
  }
}
