import { lazy, Suspense, useEffect, useState } from "react";
import type { Board } from "@thinking/core";
import { Sparkles } from "lucide-react";
import { api } from "../infrastructure/http/api";
import { useCanvasUI } from "../state/canvas-ui";
import { BoardCanvas } from "../features/canvas/BoardCanvas";
import { BoardRenameDialog } from "../features/board/BoardRenameDialog";
import { WorkspaceHeader } from "./workspace/WorkspaceHeader";
import { WorkspaceSidebar } from "./workspace/WorkspaceSidebar";
import { AuxPanelHost } from "./workspace/AuxPanelHost";

const QuickCaptureDialog = lazy(async () => {
  const module = await import("../features/quick-capture/QuickCaptureDialog");
  return { default: module.QuickCaptureDialog };
});
const RevisitPanel = lazy(async () => {
  const module = await import("../features/revisit/RevisitPanel");
  return { default: module.RevisitPanel };
});
const HistoryPanel = lazy(async () => {
  const module = await import("../features/history/HistoryPanel");
  return { default: module.HistoryPanel };
});
import { dispatch } from "./commands";
import { useHistoryShortcuts } from "./history-shortcuts";
import { describeCommandError } from "./command-result";
import { useRemoteQuery } from "../hooks/use-remote-list";
import { useI18n } from "../i18n";
import { ConfirmProvider } from "../components/confirm-dialog";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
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

export function AppShell() {
  const { t } = useI18n();
  const [ready, setReady] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(
    loadSidebarCollapsed,
  );
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [renameBoardId, setRenameBoardId] = useState<string | null>(null);
  const workspaceId = useCanvasUI((s) => s.workspaceId);
  const boardId = useCanvasUI((s) => s.activeBoardId);
  const quickCaptureOpen = useCanvasUI((s) => s.quickCaptureOpen);
  const revisitOpen = useCanvasUI((s) => s.revisitOpen);
  const historyOpen = useCanvasUI((s) => s.historyOpen);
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

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey)) return;
      if (event.key.toLowerCase() !== "k") return;
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        target.closest(
          "input, textarea, select, [contenteditable='true']",
        )
      ) {
        return;
      }
      event.preventDefault();
      useCanvasUI.getState().toggleCardNavigator();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);

  function updateSidebarCollapsed(collapsed: boolean) {
    setSidebarCollapsed(collapsed);
    saveSidebarCollapsed(collapsed);
  }

  function selectBoard(nextBoardId: string) {
    setMobileSidebarOpen(false);
    setActiveBoard(nextBoardId);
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
    if (id) {
      setMobileSidebarOpen(false);
      setActiveBoard(id);
    }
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
        <div className="flex h-full min-h-0 flex-col bg-[var(--canvas-bg)]">
          <WorkspaceHeader
            boardTitle={activeBoardTitle}
            onRenameBoard={
              activeBoard ? () => setRenameBoardId(activeBoard.id) : undefined
            }
            onOpenSidebar={() => setMobileSidebarOpen(true)}
          />

          <div className="flex min-h-0 min-w-0 flex-1">
            <WorkspaceSidebar
              boards={boards}
              boardId={boardId}
              collapsed={sidebarCollapsed}
              onToggleCollapsed={updateSidebarCollapsed}
              onSelectBoard={selectBoard}
              onCreateBoard={() => void createBoard()}
              onRenameBoard={setRenameBoardId}
              className="max-[959px]:hidden"
            />

            <div className="flex min-h-0 min-w-0 flex-1">
              <main className="board-main min-h-0 min-w-0 flex-1">
                <BoardCanvas />
              </main>
              <AuxPanelHost />
            </div>
          </div>

          {mobileSidebarOpen && (
            <div className="fixed inset-0 z-50 flex min-[960px]:hidden">
              <div
                className="absolute inset-0 bg-black/25 backdrop-blur-[1px]"
                aria-hidden
                onClick={() => setMobileSidebarOpen(false)}
              />
              <div className="relative z-10 h-full shadow-2xl">
                <WorkspaceSidebar
                  boards={boards}
                  boardId={boardId}
                  collapsed={false}
                  onToggleCollapsed={updateSidebarCollapsed}
                  onSelectBoard={selectBoard}
                  onCreateBoard={() => void createBoard()}
                  onRenameBoard={setRenameBoardId}
                  onClose={() => setMobileSidebarOpen(false)}
                />
              </div>
            </div>
          )}

          {quickCaptureOpen && (
            <Suspense fallback={null}>
              <QuickCaptureDialog />
            </Suspense>
          )}
          {revisitOpen && (
            <Suspense fallback={null}>
              <RevisitPanel />
            </Suspense>
          )}
          {historyOpen && (
            <Suspense fallback={null}>
              <HistoryPanel boards={boards} />
            </Suspense>
          )}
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
