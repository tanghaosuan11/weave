import {
  useCallback,
  useEffect,
  useRef,
  type PointerEvent as ReactPointerEvent,
} from "react";

/** Pixels of pointer travel before a press is treated as drag, not edit. */
export const EDIT_DRAG_THRESHOLD_PX = 5;

export interface EditPointerGateHandlers {
  onPointerDown: (event: ReactPointerEvent) => void;
}

/**
 * Distinguishes "click to edit" from "press to drag" on canvas card surfaces.
 *
 * While idle (not editing), content must NOT use `nodrag` / stopPropagation.
 * This gate records the press; if the pointer moves past the threshold before
 * release, it stays a drag. Only a near-stationary release calls `onEditIntent`.
 */
export function useEditPointerGate(onEditIntent: (point: {
  clientX: number;
  clientY: number;
}) => void): EditPointerGateHandlers {
  const onEditRef = useRef(onEditIntent);
  onEditRef.current = onEditIntent;

  const origin = useRef<{ x: number; y: number } | null>(null);
  const dragged = useRef(false);
  const activePointer = useRef<number | null>(null);

  const clear = useCallback(() => {
    origin.current = null;
    dragged.current = false;
    activePointer.current = null;
  }, []);

  useEffect(() => {
    function onMove(event: PointerEvent) {
      if (activePointer.current !== event.pointerId || !origin.current) return;
      const dx = event.clientX - origin.current.x;
      const dy = event.clientY - origin.current.y;
      if (dx * dx + dy * dy >= EDIT_DRAG_THRESHOLD_PX * EDIT_DRAG_THRESHOLD_PX) {
        dragged.current = true;
      }
    }

    function onUp(event: PointerEvent) {
      if (activePointer.current !== event.pointerId) return;
      const wasDrag = dragged.current;
      const point = { clientX: event.clientX, clientY: event.clientY };
      clear();
      if (!wasDrag && event.button === 0) {
        onEditRef.current(point);
      }
    }

    function onCancel(event: PointerEvent) {
      if (activePointer.current !== event.pointerId) return;
      clear();
    }

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
    };
  }, [clear]);

  const onPointerDown = useCallback((event: ReactPointerEvent) => {
    if (event.button !== 0) return;
    // Let React Flow receive this press for node dragging.
    origin.current = { x: event.clientX, y: event.clientY };
    dragged.current = false;
    activePointer.current = event.pointerId;
  }, []);

  return { onPointerDown };
}
