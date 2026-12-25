import {
  useEffect,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { useCanvasUI } from "../../state/canvas-ui";
import { DiscussionPanel } from "../../features/discussion/DiscussionPanel";
import { ObjectEditorPanel } from "../../features/knowledge/editor/ObjectEditorPanel";
import { AgentPanel } from "../../features/agent/AgentPanel";
import { CardNavigator } from "../../features/canvas/CardNavigator";
import { useI18n } from "../../i18n";
import { cn } from "@/lib/utils";

/**
 * Host for on-demand right-hand auxiliary panels. It only owns panel sizing,
 * desktop push / narrow-screen overlay behavior and resize dragging. Each
 * business panel keeps its own header, content structure and state.
 */
export function AuxPanelHost() {
  const { t } = useI18n();
  const active = useCanvasUI((s) => s.activeAuxPanel);
  const width = useCanvasUI((s) => s.discussionWidth);
  const setWidth = useCanvasUI((s) => s.setDiscussionWidth);
  const closeAuxPanel = useCanvasUI((s) => s.closeAuxPanel);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    if (!active) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        target.closest(
          "input, textarea, select, [contenteditable='true'], [role='dialog']",
        )
      ) {
        return;
      }
      closeAuxPanel();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [active, closeAuxPanel]);

  function startResize(event: ReactPointerEvent<HTMLDivElement>) {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = width;
    setDragging(true);
    const onMove = (moveEvent: PointerEvent) => {
      setWidth(startWidth + (startX - moveEvent.clientX));
    };
    const onUp = () => {
      setDragging(false);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  return (
    <>
      {active && (
        <div
          className="fixed top-[54px] right-0 bottom-0 left-0 z-40 bg-black/15 backdrop-blur-[1px] min-[1280px]:hidden"
          aria-hidden
          onClick={() => closeAuxPanel()}
        />
      )}
      <aside
        aria-label={t("panel.auxLabel")}
        className={cn(
          "relative z-30 h-full min-h-0 min-w-[320px] max-w-[560px] shrink-0 flex-col overflow-hidden border-l border-[color:var(--panel-border)] bg-[var(--panel)] shadow-[-8px_0_28px_rgba(29,43,67,0.025)]",
          "max-[1279px]:fixed max-[1279px]:top-[54px] max-[1279px]:right-0 max-[1279px]:bottom-0 max-[1279px]:z-50 max-[1279px]:h-auto max-[1279px]:min-w-0 max-[1279px]:max-w-[92vw] max-[1279px]:shadow-2xl",
          active ? "flex" : "hidden",
        )}
        style={{ width }}
      >
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label={t("panel.resize")}
          className={cn(
            "absolute top-0 left-0 z-10 h-full w-1 -translate-x-1/2 cursor-col-resize bg-transparent transition-colors hover:bg-[color:var(--canvas-selection)]/35 max-[1279px]:hidden",
            dragging && "bg-[color:var(--canvas-selection)]/45",
          )}
          onPointerDown={startResize}
        />
        <div
          className={cn(
            "h-full min-h-0 flex-col",
            active === "discussion" ? "flex" : "hidden",
          )}
        >
          <DiscussionPanel />
        </div>
        <div
          className={cn(
            "h-full min-h-0 flex-col",
            active === "inspector" ? "flex" : "hidden",
          )}
        >
          <ObjectEditorPanel />
        </div>
        <div
          className={cn(
            "h-full min-h-0 flex-col",
            active === "agent" ? "flex" : "hidden",
          )}
        >
          <AgentPanel />
        </div>
        <div
          className={cn(
            "h-full min-h-0 flex-col",
            active === "navigator" ? "flex" : "hidden",
          )}
        >
          <CardNavigator />
        </div>
      </aside>
    </>
  );
}
