import { useEffect, useState } from "react";
import type { Board } from "@thinking/core";
import { Plus, Sparkles } from "lucide-react";
import { api } from "../infrastructure/http/api";
import { useCanvasUI } from "../state/canvas-ui";
import { BoardCanvas } from "../features/canvas/BoardCanvas";
import { Toolbar } from "../features/canvas/Toolbar";
import { ObjectEditorPanel } from "../features/knowledge/editor/ObjectEditorPanel";
import { DiscussionPanel } from "../features/discussion/DiscussionPanel";
import { dispatch } from "./commands";
import { describeCommandError } from "./command-result";
import { useRemoteQuery } from "../hooks/use-remote-list";
import { useI18n } from "../i18n";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

export function AppShell() {
  const { t } = useI18n();
  const [ready, setReady] = useState(false);
  const workspaceId = useCanvasUI((s) => s.workspaceId);
  const boardId = useCanvasUI((s) => s.activeBoardId);
  const setWorkspace = useCanvasUI((s) => s.setWorkspace);
  const setActiveBoard = useCanvasUI((s) => s.setActiveBoard);
  const lastError = useCanvasUI((s) => s.lastError);
  const setLastError = useCanvasUI((s) => s.setLastError);
  const bumpDataVersion = useCanvasUI((s) => s.bumpDataVersion);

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
      setWorkspace(boot.workspace.id);
      setActiveBoard(boot.board.id);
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

  const activeBoardTitle = boards.find((board) => board.id === boardId)?.title;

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
      <div className="flex h-full bg-background">
        <aside className="flex w-[13.5rem] shrink-0 flex-col gap-4 border-r border-sidebar-border bg-sidebar px-2.5 py-3.5 max-[900px]:hidden">
          <div className="flex items-center gap-2.5 px-1.5">
            <div
              className="grid size-7 shrink-0 place-items-center rounded-md bg-primary text-sm font-semibold text-primary-foreground"
              aria-hidden
            >
              W
            </div>
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold tracking-tight">
                {t("app.brand")}
              </div>
              <div className="truncate text-[0.65rem] text-muted-foreground">
                {t("app.brandSub")}
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-1.5 px-0.5">
            <div className="px-1.5 text-[0.62rem] font-medium tracking-[0.1em] text-muted-foreground uppercase">
              {t("workspace.section")}
            </div>
            <div className="px-1.5 text-sm font-medium">{t("workspace.mine")}</div>
          </div>

          <div className="flex min-h-0 flex-1 flex-col gap-1.5">
            <div className="px-1.5 text-[0.62rem] font-medium tracking-[0.1em] text-muted-foreground uppercase">
              {t("board.railTitle")}
            </div>
            <ScrollArea className="min-h-0 flex-1">
              <ul className="grid gap-0.5 pr-1">
                {boards.map((board) => {
                  const active = board.id === boardId;
                  return (
                    <li key={board.id}>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-current={active ? "page" : undefined}
                        onClick={() => setActiveBoard(board.id)}
                        className={cn(
                          "h-auto w-full justify-start px-2.5 py-1.5 text-left font-normal whitespace-normal",
                          active &&
                            "bg-accent text-accent-foreground hover:bg-accent",
                        )}
                      >
                        <span className="line-clamp-2 leading-snug">
                          {board.title}
                        </span>
                      </Button>
                    </li>
                  );
                })}
              </ul>
            </ScrollArea>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="justify-start"
              onClick={() => void createBoard()}
            >
              <Plus data-icon="inline-start" />
              {t("board.new")}
            </Button>
          </div>
        </aside>

        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <Toolbar boardTitle={activeBoardTitle} />
          <main className="board-main min-h-0 min-w-0 flex-1">
            <BoardCanvas />
          </main>
        </div>

        <ObjectEditorPanel />
        <DiscussionPanel />
        <Toaster richColors position="bottom-right" closeButton />
      </div>
    </TooltipProvider>
  );
}
