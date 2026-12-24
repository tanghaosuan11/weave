import { useState } from "react";
import type { Board } from "@thinking/core";
import {
  ChevronDown,
  List,
  ListTree,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Plus,
  X,
} from "lucide-react";
import { useI18n } from "../../i18n";
import { CardNavigator } from "../../features/canvas/CardNavigator";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface WorkspaceSidebarProps {
  boards: Board[];
  boardId: string | null;
  boardTitle?: string;
  collapsed: boolean;
  onToggleCollapsed: (collapsed: boolean) => void;
  onSelectBoard: (boardId: string) => void;
  onCreateBoard: () => void;
  onRenameBoard: (boardId: string) => void;
  /** Mobile drawer close affordance; desktop sidebar leaves this undefined. */
  onClose?: () => void;
  /** Compact rail (900–1199px) opens the full sidebar in an overlay. */
  onOpenOverlay?: () => void;
  className?: string;
}

/**
 * One quiet navigation column: workspace + boards on top, the current board's
 * object navigator below. No second fixed navigator lives inside the canvas.
 */
export function WorkspaceSidebar({
  boards,
  boardId,
  boardTitle,
  collapsed,
  onToggleCollapsed,
  onSelectBoard,
  onCreateBoard,
  onRenameBoard,
  onClose,
  onOpenOverlay,
  className,
}: WorkspaceSidebarProps) {
  const { t } = useI18n();
  const [boardsOpen, setBoardsOpen] = useState(true);
  const expandFromRail = onOpenOverlay ?? (() => onToggleCollapsed(false));

  if (collapsed && !onClose) {
    return (
      <aside
        className={cn(
          "flex h-full w-14 shrink-0 flex-col items-center gap-1.5 border-r border-sidebar-border bg-sidebar py-2",
          className,
        )}
      >
        <div
          className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary text-xs font-semibold tracking-tight text-primary-foreground shadow-sm"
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
          onClick={expandFromRail}
        >
          <PanelLeftOpen className="size-4" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="text-muted-foreground"
          aria-label={t("board.railTitle")}
          title={t("board.railTitle")}
          onClick={expandFromRail}
        >
          <ListTree className="size-4" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="text-muted-foreground"
          aria-label={t("cardNavigator.title")}
          title={t("cardNavigator.title")}
          onClick={expandFromRail}
        >
          <List className="size-4" />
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
        "flex h-full w-[264px] max-[1439px]:w-[240px] shrink-0 flex-col overflow-hidden border-r border-sidebar-border bg-sidebar",
        className,
      )}
    >
      <div className="flex h-[52px] shrink-0 items-center gap-2 px-3">
        <div
          className="grid size-7 shrink-0 place-items-center rounded-md bg-primary text-xs font-semibold tracking-tight text-primary-foreground shadow-sm"
          aria-hidden
        >
          W
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[0.78rem] font-semibold tracking-tight">
            {t("app.brand")}
          </div>
          <div className="truncate text-[0.64rem] text-muted-foreground">
            {t("app.brandSub")}
          </div>
        </div>
        {onClose ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="shrink-0 text-muted-foreground"
            aria-label={t("sidebar.close")}
            title={t("sidebar.close")}
            onClick={onClose}
          >
            <X className="size-3.5" />
          </Button>
        ) : (
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="shrink-0 text-muted-foreground"
            aria-label={t("sidebar.collapse")}
            title={t("sidebar.collapse")}
            onClick={() => onToggleCollapsed(true)}
          >
            <PanelLeftClose className="size-3.5" />
          </Button>
        )}
      </div>

      <div className="flex h-8 shrink-0 items-center gap-1.5 border-b border-sidebar-border px-3">
        <span className="truncate text-[0.7rem] font-medium text-foreground/85">
          {t("workspace.mine")}
        </span>
        <ChevronDown className="size-3 text-muted-foreground/60" />
      </div>

      <div className="shrink-0 px-2 py-2">
        <div className="flex h-6 items-center gap-1 px-1.5">
          <button
            type="button"
            className="flex min-w-0 flex-1 items-center gap-1 rounded text-[0.6rem] font-semibold tracking-[0.08em] text-muted-foreground/80 uppercase"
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
        </div>
        {boardsOpen && (
          <div className="mt-1 max-h-40 overflow-y-auto">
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
                        "relative h-7 min-w-0 flex-1 truncate rounded-md px-2.5 text-left text-xs transition-colors",
                        active
                          ? "bg-muted/75 font-medium text-foreground"
                          : "text-muted-foreground hover:bg-muted/55 hover:text-foreground",
                      )}
                    >
                      <span
                        aria-hidden
                        className={cn(
                          "absolute top-1.5 bottom-1.5 left-0 w-[2px] rounded-full bg-[color:var(--canvas-selection)] transition-opacity",
                          active ? "opacity-100" : "opacity-0",
                        )}
                      />
                      <span className="block truncate">{board.title}</span>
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
          </div>
        )}
      </div>

      <div className="flex min-h-0 flex-1 flex-col border-t border-sidebar-border">
        <div className="shrink-0 px-3 pt-2.5 pb-2">
          <p className="text-[0.58rem] font-semibold tracking-[0.08em] text-muted-foreground/75 uppercase">
            {t("sidebar.currentCanvas")}
          </p>
          <p
            className="mt-0.5 truncate text-xs font-semibold text-foreground/90"
            title={boardTitle}
          >
            {boardTitle || t("board.mainTitle")}
          </p>
        </div>
        <CardNavigator className="min-h-0 flex-1" />
      </div>
    </aside>
  );
}
