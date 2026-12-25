import { useState } from "react";
import type { Board } from "@thinking/core";
import {
  ChevronDown,
  LayoutGrid,
  List,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Plus,
  X,
} from "lucide-react";
import { useCanvasUI } from "../../state/canvas-ui";
import { useI18n } from "../../i18n";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface WorkspaceSidebarProps {
  boards: Board[];
  boardId: string | null;
  collapsed: boolean;
  onToggleCollapsed: (collapsed: boolean) => void;
  onSelectBoard: (boardId: string) => void;
  onCreateBoard: () => void;
  onRenameBoard: (boardId: string) => void;
  onClose?: () => void;
  className?: string;
}

function boardGlyph(title: string): string {
  const match = Array.from(title.trim()).find((char) =>
    /[\p{L}\p{N}]/u.test(char),
  );
  return match ? match.toUpperCase() : "#";
}

/**
 * Workspace / Board navigation only. The current board's object navigator is
 * intentionally not duplicated here; it lives inside the canvas as a floating
 * Card Navigator.
 */
export function WorkspaceSidebar({
  boards,
  boardId,
  collapsed,
  onToggleCollapsed,
  onSelectBoard,
  onCreateBoard,
  onRenameBoard,
  onClose,
  className,
}: WorkspaceSidebarProps) {
  const { t } = useI18n();
  const [boardsOpen, setBoardsOpen] = useState(true);
  const cardNavigatorOpen = useCanvasUI((s) => s.cardNavigatorOpen);
  const toggleCardNavigator = useCanvasUI((s) => s.toggleCardNavigator);

  if (collapsed && !onClose) {
    return (
      <aside
        className={cn(
          "flex h-full w-14 shrink-0 flex-col items-center gap-1.5 border-r border-sidebar-border bg-sidebar py-3",
          className,
        )}
      >
        <div
          className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary text-xs font-semibold tracking-tight text-primary-foreground"
          aria-hidden
          title={t("app.brand")}
        >
          W
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="text-muted-foreground"
          aria-label={t("sidebar.expand")}
          title={t("sidebar.expand")}
          onClick={() => onToggleCollapsed(false)}
        >
          <PanelLeftOpen className="size-4" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className={cn(
            "text-muted-foreground",
            cardNavigatorOpen && "bg-muted text-foreground",
          )}
          aria-label={t("canvasToolbar.navigator")}
          aria-pressed={cardNavigatorOpen}
          title={t("canvasToolbar.navigator")}
          data-card-navigator-trigger
          onClick={() => toggleCardNavigator()}
        >
          <List className="size-4" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="text-muted-foreground"
          aria-label={t("board.railTitle")}
          title={t("board.railTitle")}
          onClick={() => onToggleCollapsed(false)}
        >
          <LayoutGrid className="size-4" />
        </Button>
        <div className="mt-auto">
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            className="border-dashed text-muted-foreground hover:text-foreground"
            aria-label={t("board.new")}
            title={t("board.new")}
            onClick={onCreateBoard}
          >
            <Plus className="size-3.5" />
          </Button>
        </div>
      </aside>
    );
  }

  return (
    <aside
      className={cn(
        "flex h-full w-[220px] shrink-0 flex-col overflow-hidden border-r border-sidebar-border/80 bg-sidebar",
        className,
      )}
    >
      <div className="flex shrink-0 flex-col gap-2.5 px-2.5 pt-2.5 pb-2">
        <div className="flex h-[34px] items-center gap-2 rounded-lg border border-sidebar-border bg-white/45 px-2 dark:bg-white/[0.035]">
          <div
            className="grid size-[22px] shrink-0 place-items-center rounded-md bg-[#e2e5df] text-[10px] font-semibold text-[#5f645e] dark:bg-white/10 dark:text-muted-foreground"
            aria-hidden
          >
            M
          </div>
          <span className="min-w-0 flex-1 truncate text-[12px] font-medium">
            {t("workspace.mine")}
          </span>
          <ChevronDown className="size-3 shrink-0 text-muted-foreground/70" />
          {onClose && (
            <button
              type="button"
              className="grid size-5 shrink-0 place-items-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
              aria-label={t("sidebar.close")}
              title={t("sidebar.close")}
              onClick={onClose}
            >
              <X className="size-3.5" />
            </button>
          )}
        </div>

        <div className="flex h-6 items-center gap-1 px-1">
          <button
            type="button"
            className="flex min-w-0 flex-1 items-center gap-1 rounded text-[10px] font-semibold tracking-[0.08em] text-muted-foreground/80 uppercase"
            aria-expanded={boardsOpen}
            onClick={() => setBoardsOpen((open) => !open)}
          >
            <ChevronDown
              className={cn(
                "size-3 transition-transform",
                !boardsOpen && "-rotate-90",
              )}
            />
            {t("board.railTitle")}
          </button>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="size-5 shrink-0 rounded text-muted-foreground hover:text-foreground"
            aria-label={t("board.new")}
            title={t("board.new")}
            onClick={onCreateBoard}
          >
            <Plus className="size-3" />
          </Button>
          {!onClose && (
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              className="hidden size-5 shrink-0 rounded text-muted-foreground hover:text-foreground min-[960px]:grid"
              aria-label={t("sidebar.collapse")}
              title={t("sidebar.collapse")}
              onClick={() => onToggleCollapsed(true)}
            >
              <PanelLeftClose className="size-3.5" />
            </Button>
          )}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        {boardsOpen && (
          <ul className="grid min-w-0 gap-0.5">
            {boards.map((board) => {
              const active = board.id === boardId;
              return (
                <li
                  key={board.id}
                  className="group/board flex min-w-0 items-center gap-0.5"
                >
                  <button
                    type="button"
                    aria-current={active ? "page" : undefined}
                    onClick={() => onSelectBoard(board.id)}
                    title={board.title}
                    className={cn(
                      "relative flex h-8 min-w-0 flex-1 items-center gap-2 rounded-[7px] px-2 text-left text-[12px] transition-colors",
                      active
                        ? "bg-sidebar-accent font-[560] text-foreground"
                        : "text-muted-foreground hover:bg-white/55 hover:text-foreground dark:hover:bg-white/[0.05]",
                    )}
                  >
                    <span
                      aria-hidden
                      className={cn(
                        "absolute top-2 bottom-2 left-0 w-[2px] rounded-full bg-[color:var(--canvas-selection)] transition-opacity",
                        active ? "opacity-100" : "opacity-0",
                      )}
                    />
                    <span
                      className={cn(
                        "grid size-[18px] shrink-0 place-items-center rounded-[5px] text-[10px] font-semibold",
                        active
                          ? "bg-[#dbe3dd] text-primary dark:bg-white/10"
                          : "bg-white/60 text-[#7e837c] dark:bg-white/[0.04] dark:text-muted-foreground",
                      )}
                      aria-hidden
                    >
                      {boardGlyph(board.title)}
                    </span>
                    <span className="min-w-0 flex-1 truncate">
                      {board.title}
                    </span>
                  </button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    className={cn(
                      "size-6 shrink-0 text-muted-foreground transition-opacity hover:text-foreground",
                      active
                        ? "opacity-70 hover:opacity-100"
                        : "opacity-0 group-hover/board:opacity-100 focus-visible:opacity-100",
                    )}
                    aria-label={t("board.rename")}
                    title={t("board.rename")}
                    onClick={() => onRenameBoard(board.id)}
                  >
                    <Pencil className="size-3" />
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="shrink-0 border-t border-sidebar-border/70 p-2">
        <button
          type="button"
          className="flex h-8 w-full items-center gap-2 rounded-[7px] px-2 text-left text-[11.5px] text-muted-foreground transition-colors hover:bg-white/55 hover:text-foreground dark:hover:bg-white/[0.05]"
          onClick={onCreateBoard}
        >
          <Plus className="size-3.5 shrink-0" />
          {t("board.new")}
        </button>
        <p className="mt-1 px-2 text-[10px] leading-[1.55] text-muted-foreground/70">
          {t("sidebar.hint")}
        </p>
      </div>
    </aside>
  );
}
