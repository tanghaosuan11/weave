import type { PointerEvent as ReactPointerEvent } from "react";
import { Bot, FileText, MessageSquare, X } from "lucide-react";
import type { MessageKey } from "../../i18n/messages/en";
import { useI18n } from "../../i18n";
import { useCanvasUI, type RightDockTab } from "../../state/canvas-ui";
import { DiscussionPanel } from "../../features/discussion/DiscussionPanel";
import { ObjectEditorPanel } from "../../features/knowledge/editor/ObjectEditorPanel";
import { AgentPanel } from "../../features/agent/AgentPanel";
import { cn } from "@/lib/utils";

const TABS: Array<{
  tab: RightDockTab;
  labelKey: MessageKey;
  Icon: typeof MessageSquare;
}> = [
  { tab: "discussion", labelKey: "dock.discussion", Icon: MessageSquare },
  { tab: "inspector", labelKey: "dock.inspector", Icon: FileText },
  { tab: "agent", labelKey: "dock.agent", Icon: Bot },
];

/**
 * Unified right context Dock. Discussion, Object Inspector and Agent share one
 * width, tab row and close behavior. All three panels stay mounted (inactive
 * ones are hidden) so switching tabs never drops conversation drafts, editor
 * state or running Agent results.
 */
export function WorkspaceDock() {
  const { t } = useI18n();
  const tab = useCanvasUI((s) => s.rightDockTab);
  const width = useCanvasUI((s) => s.discussionWidth);
  const setWidth = useCanvasUI((s) => s.setDiscussionWidth);
  const openRightDock = useCanvasUI((s) => s.openRightDock);
  const closeRightDock = useCanvasUI((s) => s.closeRightDock);

  function startResize(event: ReactPointerEvent<HTMLDivElement>) {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = width;
    const onMove = (moveEvent: PointerEvent) => {
      setWidth(startWidth + (startX - moveEvent.clientX));
    };
    const onUp = () => {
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
      {tab && (
        <div
          className="fixed inset-0 z-40 bg-black/20 backdrop-blur-[1px] min-[1200px]:hidden"
          aria-hidden
          onClick={() => closeRightDock()}
        />
      )}
      <aside
        className={cn(
          "relative z-30 flex h-full min-h-0 min-w-[360px] shrink-0 flex-col overflow-hidden border-l border-border/80 bg-card",
          "max-[1439px]:max-w-[400px] max-[1199px]:fixed max-[1199px]:inset-y-0 max-[1199px]:right-0 max-[1199px]:z-50 max-[1199px]:!w-[min(92vw,420px)] max-[1199px]:min-w-0 max-[1199px]:!max-w-none max-[1199px]:shadow-2xl",
          tab ? "flex" : "hidden",
        )}
        style={{ width }}
      >
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label={t("dock.resize")}
          className="absolute top-0 left-0 z-10 h-full w-1 -translate-x-1/2 cursor-col-resize bg-transparent hover:bg-[color:var(--canvas-selection)]/35 max-[1199px]:hidden"
          onPointerDown={startResize}
        />

        <div className="flex h-10 shrink-0 items-center gap-1 border-b border-border/80 px-2">
          <div
            className="flex min-w-0 flex-1 items-center gap-0.5"
            role="tablist"
            aria-label={t("dock.tabs")}
          >
            {TABS.map(({ tab: item, labelKey, Icon }) => {
              const active = tab === item;
              return (
                <button
                  key={item}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    if (active) closeRightDock();
                    else openRightDock(item);
                  }}
                  className={cn(
                    "inline-flex h-8 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-md px-2 text-xs transition-colors",
                    active
                      ? "bg-muted/75 font-medium text-foreground"
                      : "text-muted-foreground hover:bg-muted/40 hover:text-foreground",
                  )}
                >
                  <Icon className="size-3.5 shrink-0" />
                  <span className="truncate">{t(labelKey)}</span>
                </button>
              );
            })}
          </div>
          <button
            type="button"
            aria-label={t("dock.close")}
            title={t("dock.close")}
            className="grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            onClick={() => closeRightDock()}
          >
            <X className="size-3.5" />
          </button>
        </div>

        <div className="relative min-h-0 flex-1 overflow-hidden">
          <div
            className={cn(
              "h-full min-h-0 flex-col",
              tab === "discussion" ? "flex" : "hidden",
            )}
          >
            <DiscussionPanel embedded />
          </div>
          <div
            className={cn(
              "h-full min-h-0 flex-col",
              tab === "inspector" ? "flex" : "hidden",
            )}
          >
            <ObjectEditorPanel />
          </div>
          <div
            className={cn(
              "h-full min-h-0 flex-col",
              tab === "agent" ? "flex" : "hidden",
            )}
          >
            <AgentPanel />
          </div>
        </div>
      </aside>
    </>
  );
}
