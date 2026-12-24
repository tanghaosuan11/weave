import { useEffect, useRef } from "react";
import {
  NodeResizer,
  type OnResizeEnd,
  type OnResizeStart,
} from "@xyflow/react";
import {
  MAX_CARD_HEIGHT,
  MAX_CARD_WIDTH,
  MIN_CARD_HEIGHT,
  MIN_CARD_WIDTH,
  type CardHeightMode,
  type Rect,
} from "@thinking/core";
import { dispatch } from "../../../../app/commands";
import {
  describeCommandError,
  readResultString,
} from "../../../../app/command-result";
import { useCanvasUI } from "../../../../state/canvas-ui";
import type { KnowledgeNodeData } from "../../adapter/projector";

const HEIGHT_CHANGE_EPS = 2;

function roundRect(rect: {
  x: number;
  y: number;
  width: number;
  height: number;
}): Rect {
  return {
    x: Math.round(rect.x),
    y: Math.round(rect.y),
    width: Math.round(rect.width),
    height: Math.round(rect.height),
  };
}

function clampRect(rect: Rect): Rect {
  return {
    x: rect.x,
    y: rect.y,
    width: Math.min(MAX_CARD_WIDTH, Math.max(MIN_CARD_WIDTH, rect.width)),
    height: Math.min(MAX_CARD_HEIGHT, Math.max(MIN_CARD_HEIGHT, rect.height)),
  };
}

interface CardResizeControlsProps {
  nodeId: string;
  selected?: boolean;
  focused?: boolean;
  collapsed?: boolean;
  expanded?: boolean;
  data: KnowledgeNodeData;
}

/**
 * Selected-card resize handles. Live dimensions stay on the React Flow node;
 * one resize_placement command is sent on pointer up.
 */
export function CardResizeControls({
  nodeId,
  selected,
  focused,
  collapsed,
  expanded,
  data,
}: CardResizeControlsProps) {
  const beginPlacementResize = useCanvasUI((s) => s.beginPlacementResize);
  const clearPlacementResize = useCanvasUI((s) => s.clearPlacementResize);
  const commitPlacementResize = useCanvasUI((s) => s.commitPlacementResize);
  const bumpDataVersion = useCanvasUI((s) => s.bumpDataVersion);
  const setLastError = useCanvasUI((s) => s.setLastError);
  const knownRevisionRef = useRef(data.placementRevision);
  const startRef = useRef<{
    rect: Rect;
    heightMode: CardHeightMode;
    revision: string;
  } | null>(null);

  useEffect(() => {
    knownRevisionRef.current = data.placementRevision;
  }, [data.placementRevision]);

  const visible = Boolean(selected && !focused && !collapsed && !expanded);

  const onResizeStart: OnResizeStart = (_event, params) => {
    startRef.current = {
      rect: clampRect(roundRect(params)),
      heightMode: data.heightMode,
      revision: knownRevisionRef.current,
    };
    beginPlacementResize(data.placementId);
  };

  const onResizeEnd: OnResizeEnd = (_event, params) => {
    const start = startRef.current;
    startRef.current = null;
    const rect = clampRect(roundRect(params));

    const heightChanged =
      start != null &&
      Math.abs(rect.height - start.rect.height) >= HEIGHT_CHANGE_EPS;
    const heightMode: CardHeightMode = heightChanged
      ? "fixed"
      : (start?.heightMode ?? data.heightMode);

    const expectedRevision = start?.revision ?? knownRevisionRef.current;

    void (async () => {
      const result = await dispatch({
        type: "resize_placement",
        placementId: data.placementId,
        expectedRevision,
        rect,
        heightMode,
      });
      if (!result.ok) {
        setLastError(describeCommandError(result.error));
        if (start) {
          // Restore the pre-gesture box without touching the snapshot.
          commitPlacementResize({
            placementId: data.placementId,
            rect: start.rect,
            heightMode: start.heightMode,
            revision: start.revision,
            rollback: true,
          });
        } else {
          clearPlacementResize(data.placementId);
        }
        bumpDataVersion();
        return;
      }
      const nextRevision =
        readResultString(result.value, "revision") ?? knownRevisionRef.current;
      knownRevisionRef.current = nextRevision;
      // Optimistic snapshot patch + drop gesture (BoardCanvas applies).
      commitPlacementResize({
        placementId: data.placementId,
        rect,
        heightMode,
        revision: nextRevision,
      });
    })();
  };

  return (
    <NodeResizer
      nodeId={nodeId}
      isVisible={visible}
      minWidth={MIN_CARD_WIDTH}
      minHeight={MIN_CARD_HEIGHT}
      maxWidth={MAX_CARD_WIDTH}
      maxHeight={MAX_CARD_HEIGHT}
      keepAspectRatio={false}
      autoScale
      handleClassName="!z-20 !size-2.5 !rounded-sm !border !border-[color:var(--canvas-selection)] !bg-card"
      lineClassName="!z-20 !border-[color:var(--canvas-selection)]"
      onResizeStart={onResizeStart}
      onResizeEnd={onResizeEnd}
    />
  );
}
