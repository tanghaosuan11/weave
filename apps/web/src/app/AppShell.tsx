import { useEffect, useState } from "react";
import type { Board } from "@thinking/core";
import { FileDown, FileUp, Plus } from "lucide-react";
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
      <div className="grid h-full place-items-center text-muted-foreground">
        {t("app.boot")}
      </div>
    );
  }

  return (
    <TooltipProvider>
      <div className="flex h-full flex-col">
        <Toolbar />
        <div
          className={cn(
            "grid min-h-0 flex-1 max-[1100px]:grid-cols-[10rem_minmax(0,1fr)] max-[1100px]:grid-rows-[minmax(0,1fr)_auto_auto]",
            discussionOpen
              ? "grid-cols-[13rem_minmax(0,1fr)_20rem_22rem]"
              : "grid-cols-[13rem_minmax(0,1fr)_20rem]",
          )}
        >
          <aside className="flex min-h-0 flex-col gap-3 border-r border-sidebar-border bg-sidebar/80 p-3 backdrop-blur-md">
            <div className="px-1 text-[0.7rem] font-medium tracking-[0.12em] text-muted-foreground uppercase">
              {t("board.railTitle")}
            </div>
            <ScrollArea className="min-h-0 flex-1">
              <ul className="grid gap-1 pr-2">
                {boards.map((board) => (
                  <li key={board.id}>
                    <Button
                      type="button"
                      variant={board.id === boardId ? "default" : "ghost"}
                      size="sm"
                      className={cn(
                        "h-auto w-full justify-start px-2.5 py-2 text-left whitespace-normal",
                        board.id === boardId && "shadow-sm",
                      )}
                      onClick={() => setActiveBoard(board.id)}
                    >
                      {board.title}
                    </Button>
                  </li>
                ))}
              </ul>
            </ScrollArea>
            <Separator />
            <div className="grid gap-1.5">
              <Button type="button" size="sm" onClick={() => void createBoard()}>
                <Plus data-icon="inline-start" />
                {t("board.new")}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void handleExport()}
              >
                <FileDown data-icon="inline-start" />
                {t("board.export")}
              </Button>
              <Button type="button" variant="outline" size="sm" asChild>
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
          <main className="board-main min-h-0 min-w-0">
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
