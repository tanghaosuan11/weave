import type { Dispatch, SetStateAction } from "react";
import type { BoardSnapshot } from "@thinking/core";
import { dispatch } from "../../../app/commands";
import { describeCommandError } from "../../../app/command-result";
import type { Point } from "../routing/types";

export type ApplyLayoutPlanResult = "applied" | "unchanged" | "failed";

export interface ApplyLayoutPlanInput {
  snapshot: BoardSnapshot;
  planned: Map<string, Point>;
  focusPlacementIds: string[];
  setSnapshot: Dispatch<SetStateAction<BoardSnapshot | null | undefined>>;
  refresh: () => Promise<void>;
  setLastError: (message: string | null) => void;
  requestFocusPlacements: (placementIds: string[]) => void;
  moveFailedMessage: string;
}

/**
 * Optimistically apply a pure layout plan through the existing batched
 * `move_placements` command.
 */
export async function applyLayoutPlan(
  input: ApplyLayoutPlanInput,
): Promise<ApplyLayoutPlanResult> {
  const moves: Array<{
    placementId: string;
    expectedRevision: string;
    position: Point;
  }> = [];
  for (const [placementId, next] of input.planned) {
    const item = input.snapshot.placements.find(
      (entry) => entry.placement.id === placementId,
    );
    if (!item) continue;
    if (
      next.x === item.placement.x &&
      next.y === item.placement.y
    ) {
      continue;
    }
    moves.push({
      placementId,
      expectedRevision: item.placement.revision,
      position: next,
    });
  }
  if (moves.length === 0) return "unchanged";

  input.setSnapshot((previous) => {
    if (!previous) return previous;
    return {
      ...previous,
      placements: previous.placements.map((item) => {
        const next = input.planned.get(item.placement.id);
        if (!next) return item;
        return {
          ...item,
          placement: {
            ...item.placement,
            x: next.x,
            y: next.y,
          },
        };
      }),
    };
  });

  try {
    // Existing command schema accepts at most 200 moves per batch.
    for (let start = 0; start < moves.length; start += 200) {
      const result = await dispatch({
        type: "move_placements",
        moves: moves.slice(start, start + 200),
      });
      if (!result.ok) {
        input.setSnapshot(input.snapshot);
        input.setLastError(describeCommandError(result.error));
        if (result.error.code === "REVISION_CONFLICT") await input.refresh();
        return "failed";
      }
    }
    const focusIds =
      input.focusPlacementIds.length > 0
        ? input.focusPlacementIds
        : moves.map((move) => move.placementId);
    input.requestFocusPlacements(focusIds);
    return "applied";
  } catch {
    input.setSnapshot(input.snapshot);
    input.setLastError(input.moveFailedMessage);
    await input.refresh();
    return "failed";
  }
}
