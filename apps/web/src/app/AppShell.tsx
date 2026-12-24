import { useEffect, useState } from "react";
import type { Board } from "@thinking/core";
import { PanelLeftClose, PanelLeftOpen, Pencil, Plus, Sparkles } from "lucide-react";
import { api } from "../infrastructure/http/api";
import { useCanvasUI } from "../state/canvas-ui";
import { BoardCanvas } from "../features/canvas/BoardCanvas";
import { Toolbar } from "../features/canvas/Toolbar";
import { BoardRenameDialog } from "../features/board/BoardRenameDialog";
import { ObjectEditorPanel } from "../features/knowledge/editor/ObjectEditorPanel";
import { DiscussionPanel } from "../features/discussion/DiscussionPanel";
import { AgentPanel } from "../features/agent/AgentPanel";
import { QuickCaptureDialog } from "../features/quick-capture/QuickCaptureDialog";
import { RevisitPanel } from "../features/revisit/RevisitPanel";
import { HistoryPanel } from "../features/history/HistoryPanel";
import { dispatch } from "./commands";
import { useHistoryShortcuts } from "./history-shortcuts";
import { describeCommandError } from "./command-result";
import { useRemoteQuery } from "../hooks/use-remote-list";
import { useI18n } from "../i18n";
import { ConfirmProvider } from "../components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import {
  loadActiveBoardPreference,
  resolveActiveBoardId,
} from "../state/active-board-preference";

const SIDEBAR_COLLAPSED_KEY = "weave.sidebar.collapsed";

function loadSidebarCollapsed(): boolean {
  try {
    return window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "1";
  } catch {
    return false;
  }
}

function saveSidebarCollapsed(collapsed: boolean) {
  try {
    window.localStorage.setItem(
      SIDEBAR_COLLAPSED_KEY,
      collapsed ? "1" : "0",
    );
  } catch {
    // Best-effort preference; storage can be unavailable.
  }
}

const BOARD_TINTS = [
  "bg-emerald-500/12 text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300",
  "bg-sky-500/12 text-sky-700 dark:bg-sky-400/15 dark:text-sky-300",
  "bg-amber-500/14 text-amber-700 dark:bg-amber-400/15 dark:text-amber-300",
  "bg-rose-500/10 text-rose-700 dark:bg-rose-400/15 dark:text-rose-300",
  "bg-violet-500/10 text-violet-700 dark:bg-violet-400/15 dark:text-violet-300",
  "bg-slate-500/12 text-slate-600 dark:bg-slate-400/15 dark:text-slate-300",
];

function boardInitial(title: string): string {
  const first = Array.from(title.trim())[0];
  return first ? first.toUpperCase() : "#";
}

function boardTint(id: string): string {
  let hash = 0;
  for (let index = 0; index < id.length; index += 1) {
    hash = (hash * 31 + id.charCodeAt(index)) >>> 0;
  }
  return BOARD_TINTS[hash % BOARD_TINTS.length]!;
}

export function AppShell() {
  const { t } = useI18n();
  const [ready, setReady] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(
    loadSidebarCollapsed,
  );
  const [renameBoardId, setRenameBoardId] = useState<string | null>(null);
  const workspaceId = useCanvasUI((s) => s.workspaceId);
  const boardId = useCanvasUI((s) => s.activeBoardId);
  const setWorkspace = useCanvasUI((s) => s.setWorkspace);
  const setActiveBoard = useCanvasUI((s) => s.setActiveBoard);
  const lastError = useCanvasUI((s) => s.lastError);
  const setLastError = useCanvasUI((s) => s.setLastError);
  const bumpDataVersion = useCanvasUI((s) => s.bumpDataVersion);
  useHistoryShortcuts();

  const boards = useRemoteQuery<Board[]>(
    workspaceId,
    async () => {
      const data = await api.getWorkspace();
      return data.boards;
    },
    [],
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const boot = await api.bootstrap();
      if (cancelled) return;
      let workspaceBoards: Board[] | null = null;
      try {
        workspaceBoards = (await api.getWorkspace()).boards;
      } catch {
        // Bootstrap already has a safe default; board-list validation is an
        // enhancement, not a requirement for first paint.
      }
      if (cancelled) return;
      const boardId = workspaceBoards
        ? resolveActiveBoardId({
            preference: loadActiveBoardPreference(),
            workspaceId: boot.workspace.id,
            boards: workspaceBoards,
            fallbackBoardId: boot.board.id,
          })
        : boot.board.id;
      setWorkspace(boot.workspace.id);
      setActiveBoard(boardId);
      bumpDataVersion();
      setReady(true);
    })().catch((error: unknown) => {
      setLastError(
        error instanceof Error ? error.message : t("error.bootstrapFailed"),
      );
    });
    return () => {
      cancelled = true;
    };
  }, [setWorkspace, setActiveBoard, setLastError, bumpDataVersion, t]);

  useEffect(() => {
    if (!lastError) return;
    toast.error(lastError, {
      action: {
        label: t("app.dismiss"),
        onClick: () => setLastError(null),
      },
    });
    setLastError(null);
  }, [lastError, setLastError, t]);

  function updateSidebarCollapsed(collapsed: boolean) {
    setSidebarCollapsed(collapsed);
    saveSidebarCollapsed(collapsed);
  }

  async function createBoard() {
    if (!workspaceId) return;
    const result = await dispatch({
      type: "create_board",
      workspaceId,
      title: t("board.titleFallback", { n: boards.length + 1 }),
    });
    if (!result.ok) {
      setLastError(describeCommandError(result.error));
      return;
    }
    const id =
      result.value.result &&
      typeof result.value.result === "object" &&
      result.value.result !== null &&
      "boardId" in result.value.result
        ? String((result.value.result as { boardId: string }).boardId)
        : null;
    if (id) setActiveBoard(id);
  }

  const activeBoard = boards.find((board) => board.id === boardId);
  const activeBoardTitle = activeBoard?.title;
  const renameBoard =
    boards.find((board) => board.id === renameBoardId) ?? null;

  if (!ready) {
    return (
      <div className="grid h-full place-items-center gap-2 text-muted-foreground">
        <Sparkles className="size-5 animate-pulse text-primary/70" />
        <p className="text-sm">{t("app.boot")}</p>
      </div>
    );
  }

  return (
    <TooltipProvider>
      <ConfirmProvider>
        <div className="flex h-full bg-background">
          <aside
            className={cn(
              "flex shrink-0 flex-col border-r border-sidebar-border bg-sidebar transition-[width] duration-200 max-[900px]:hidden",
              sidebarCollapsed ? "w-12 items-center" : "w-52",
            )}
          >
            {sidebarCollapsed ? (
              <div className="flex h-full w-full flex-col items-center gap-2 py-2">
                <div
                  className="grid size-7 shrink-0 place-items-center rounded-md bg-primary text-xs font-semibold tracking-tight text-primary-foreground shadow-sm"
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
                  onClick={() => updateSidebarCollapsed(false)}
                >
                  <PanelLeftOpen className="size-4" />
                </Button>
                <div className="mt-auto">
                  <Button
                    type="button"
                    variant="outline"
                    size="icon-sm"
                    className="border-dashed text-muted-foreground hover:text-foreground"
                    aria-label={t("board.new")}
                    title={t("board.new")}
                    onClick={() => void createBoard()}
                  >
                    <Plus className="size-3.5" />
                  </Button>
                </div>
              </div>
            ) : (
              <>
                <div className="flex h-12 items-center gap-2 px-3">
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
                    <div className="truncate text-[0.65rem] text-muted-foreground">
                      {t("app.brandSub")}
                    </div>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    className="shrink-0 text-muted-foreground"
                    aria-label={t("sidebar.collapse")}
                    title={t("sidebar.collapse")}
                    onClick={() => updateSidebarCollapsed(true)}
                  >
                    <PanelLeftClose className="size-3.5" />
                  </Button>
                </div>

                <Separator />

                <div className="flex min-h-0 flex-1 flex-col gap-3 px-2.5 py-3">
                  <div className="space-y-1">
                    <p className="px-2 text-[0.62rem] font-semibold tracking-[0.08em] text-muted-foreground/80 uppercase">
                      {t("workspace.section")}
                    </p>
                    <div className="rounded-md bg-muted/50 px-2 py-1.5 text-xs font-medium">
                      {t("workspace.mine")}
                    </div>
                  </div>

                  <div className="flex min-h-0 flex-1 flex-col gap-1">
                    <p className="px-2 text-[0.62rem] font-semibold tracking-[0.08em] text-muted-foreground/80 uppercase">
                      {t("board.railTitle")}
                    </p>
                    <ScrollArea className="min-h-0 flex-1">
                      <ul className="grid min-w-0 gap-0.5 pr-1">
                        {boards.map((board) => {
                          const active = board.id === boardId;
                          return (
                            <li
                              key={board.id}
                              className="group/board flex min-w-0 items-center gap-0.5"
                            >
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                aria-current={active ? "page" : undefined}
                                onClick={() => setActiveBoard(board.id)}
                                className={cn(
                                  "h-7 min-w-0 flex-1 justify-start gap-2 rounded-md px-2 text-xs font-normal",
                                  active
                                    ? "bg-primary/10 text-primary shadow-xs hover:bg-primary/15 hover:text-primary"
                                    : "text-muted-foreground hover:bg-muted/70 hover:text-foreground",
                                )}
                              >
                                <span
                                  aria-hidden
                                  className={cn(
                                    "grid size-4 shrink-0 place-items-center rounded-[5px] text-[0.55rem] font-semibold",
                                    active
                                      ? "bg-primary text-primary-foreground shadow-xs"
                                      : boardTint(board.id),
                                  )}
                                >
                                  {boardInitial(board.title)}
                                </span>
                                <span className="min-w-0 flex-1 truncate text-left">
                                  {board.title}
                                </span>
                              </Button>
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
                                onClick={() => setRenameBoardId(board.id)}
                              >
                                <Pencil className="size-3" />
                              </Button>
                            </li>
                          );
                        })}
                      </ul>
                    </ScrollArea>
                  </div>
                </div>

                <div className="border-t border-sidebar-border p-2.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 w-full justify-start gap-1.5 border-dashed text-xs font-normal text-muted-foreground hover:text-foreground"
                    onClick={() => void createBoard()}
                  >
                    <Plus data-icon="inline-start" />
                    {t("board.new")}
                  </Button>
                </div>
              </>
            )}
          </aside>

        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <Toolbar
            boardTitle={activeBoardTitle}
            onRenameBoard={
              activeBoard ? () => setRenameBoardId(activeBoard.id) : undefined
            }
          />
          <main className="board-main min-h-0 min-w-0 flex-1">
            <BoardCanvas />
          </main>
        </div>

        <ObjectEditorPanel />
        <DiscussionPanel />
        <QuickCaptureDialog />
        <RevisitPanel />
        <HistoryPanel boards={boards} />
        <AgentPanel />
        <BoardRenameDialog
          open={renameBoard !== null}
          board={renameBoard}
          onOpenChange={(next) => {
            if (!next) setRenameBoardId(null);
          }}
        />
        <Toaster richColors position="bottom-right" closeButton />
        </div>
      </ConfirmProvider>
    </TooltipProvider>
  );
}
