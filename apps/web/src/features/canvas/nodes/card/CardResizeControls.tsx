import { useEffect, useRef, useState } from "react";
import {
  NodeResizer,
  type OnResize,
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
  data: KnowledgeNodeData;
}

/**
 * Selected-card resize handles. Transient rect only during drag;
 * one resize_placement command on pointer up.
 */
export function CardResizeControls({
  nodeId,
  selected,
  focused,
  collapsed,
  data,
}: CardResizeControlsProps) {
  const setResizingRect = useCanvasUI((s) => s.setResizingRect);
  const clearResizingRect = useCanvasUI((s) => s.clearResizingRect);
  const bumpDataVersion = useCanvasUI((s) => s.bumpDataVersion);
  const setLastError = useCanvasUI((s) => s.setLastError);
  const hasTransient = useCanvasUI((s) =>
    Boolean(s.resizingRects[data.placementId]),
  );
  const [awaitingPersist, setAwaitingPersist] = useState(false);
  const knownRevisionRef = useRef(data.placementRevision);
  const startRef = useRef<{
    height: number;
    heightMode: CardHeightMode;
    revision: string;
  } | null>(null);

  useEffect(() => {
    knownRevisionRef.current = data.placementRevision;
  }, [data.placementRevision]);

  useEffect(() => {
    if (awaitingPersist && !hasTransient) {
      setAwaitingPersist(false);
    }
  }, [awaitingPersist, hasTransient]);

  const visible = Boolean(
    selected && !focused && !collapsed && !awaitingPersist,
  );

  const onResizeStart: OnResizeStart = (_event, params) => {
    startRef.current = {
      height: params.height,
      heightMode: data.heightMode,
      revision: knownRevisionRef.current,
    };
    setResizingRect(data.placementId, clampRect(roundRect(params)));
  };

  const onResize: OnResize = (_event, params) => {
    setResizingRect(data.placementId, clampRect(roundRect(params)));
  };

  const onResizeEnd: OnResizeEnd = (_event, params) => {
    const start = startRef.current;
    startRef.current = null;
    const rect = clampRect(roundRect(params));
    setResizingRect(data.placementId, rect);
    setAwaitingPersist(true);

    const heightChanged =
      start != null &&
      Math.abs(rect.height - start.height) >= HEIGHT_CHANGE_EPS;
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
        clearResizingRect(data.placementId);
        setAwaitingPersist(false);
        setLastError(describeCommandError(result.error));
        bumpDataVersion();
        return;
      }
      const nextRevision = readResultString(result.value, "revision");
      if (nextRevision) knownRevisionRef.current = nextRevision;
      // Keep transient until BoardCanvas snapshot matches, then clear.
      bumpDataVersion();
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
      handleClassName="!size-2 !rounded-sm !border !border-primary/50 !bg-card"
      lineClassName="!border-primary/35"
      onResizeStart={onResizeStart}
      onResize={onResize}
      onResizeEnd={onResizeEnd}
    />
  );
}
