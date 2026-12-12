import { useEffect, useState } from "react";
import type { Board } from "@thinking/core";
import { FileDown, FileUp, Plus, Sparkles } from "lucide-react";
import { api, downloadJson } from "../infrastructure/http/api";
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
import { Separator } from "@/components/ui/separator";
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
  const discussionOpen = useCanvasUI((s) => s.discussionOpen);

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

  async function handleExport() {
    if (!workspaceId) return;
    const envelope = await api.exportWorkspace(workspaceId);
    downloadJson(`weave-workspace-${workspaceId.slice(0, 8)}.json`, envelope);
  }

  async function handleImport(file: File) {
    const text = await file.text();
    const parsed = JSON.parse(text) as unknown;
    const boot = await api.importWorkspace(parsed);
    setWorkspace(boot.workspace.id);
    setActiveBoard(boot.board.id);
    bumpDataVersion();
  }

  if (!ready) {
    return (
      <div className="grid h-full place-items-center gap-3 text-muted-foreground">
        <div className="grid size-12 place-items-center rounded-2xl bg-primary/10 text-primary">
          <Sparkles className="size-5 animate-pulse" />
        </div>
        <p className="text-sm">{t("app.boot")}</p>
      </div>
    );
  }

  return (
    <TooltipProvider>
      <div className="flex h-full flex-col">
        <Toolbar />
        <div
          className={cn(
            "grid min-h-0 flex-1 gap-0 p-3 pt-2 max-[1100px]:grid-cols-1 max-[1100px]:grid-rows-[auto_minmax(0,1fr)_auto]",
            discussionOpen
              ? "grid-cols-[13.5rem_minmax(0,1fr)_21rem_22rem] max-[1400px]:grid-cols-[12rem_minmax(0,1fr)_19rem_20rem]"
              : "grid-cols-[13.5rem_minmax(0,1fr)_21rem] max-[1400px]:grid-cols-[12rem_minmax(0,1fr)_19rem]",
          )}
        >
          <aside className="flex min-h-0 flex-col gap-3 rounded-2xl border border-sidebar-border/80 bg-sidebar/75 p-3 shadow-[0_10px_30px_oklch(0.35_0.03_168/0.05)] backdrop-blur-xl max-[1100px]:max-h-40 max-[1100px]:flex-row max-[1100px]:items-stretch">
            <div className="flex items-center justify-between px-1 max-[1100px]:flex-col max-[1100px]:items-start">
              <div className="text-[0.68rem] font-medium tracking-[0.14em] text-muted-foreground uppercase">
                {t("board.railTitle")}
              </div>
            </div>
            <ScrollArea className="min-h-0 flex-1">
              <ul className="grid gap-1 pr-2 max-[1100px]:grid-flow-col max-[1100px]:auto-cols-[9rem]">
                {boards.map((board) => {
                  const active = board.id === boardId;
                  return (
                    <li key={board.id}>
                      <button
                        type="button"
                        onClick={() => setActiveBoard(board.id)}
                        className={cn(
                          "w-full rounded-xl px-3 py-2.5 text-left text-sm transition-all",
                          active
                            ? "bg-primary text-primary-foreground shadow-sm"
                            : "text-sidebar-foreground hover:bg-sidebar-accent",
                        )}
                      >
                        <span className="line-clamp-2 font-medium leading-snug">
                          {board.title}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </ScrollArea>
            <Separator className="max-[1100px]:hidden" />
            <div className="grid gap-1.5 max-[1100px]:ml-auto max-[1100px]:w-40">
              <Button
                type="button"
                size="sm"
                className="rounded-xl"
                onClick={() => void createBoard()}
              >
                <Plus data-icon="inline-start" />
                {t("board.new")}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="rounded-xl bg-card/40"
                onClick={() => void handleExport()}
              >
                <FileDown data-icon="inline-start" />
                {t("board.export")}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="rounded-xl bg-card/40"
                asChild
              >
                <label className="cursor-pointer">
                  <FileUp data-icon="inline-start" />
                  {t("board.import")}
                  <input
                    type="file"
                    accept="application/json,.json"
                    hidden
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) void handleImport(file);
                      e.currentTarget.value = "";
                    }}
                  />
                </label>
              </Button>
            </div>
          </aside>

          <main className="board-main min-h-0 min-w-0 px-2 max-[1100px]:px-0 max-[1100px]:py-2">
            <BoardCanvas />
          </main>

          <ObjectEditorPanel />
          <DiscussionPanel />
        </div>
        <Toaster richColors position="bottom-right" closeButton />
      </div>
    </TooltipProvider>
  );
}
