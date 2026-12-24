import { useRef } from "react";
import {
  FileDown,
  FileUp,
  History as HistoryIcon,
  CalendarClock,
  Languages,
  MessageSquare,
  MoreHorizontal,
  PanelLeft,
  Pencil,
  PenLine,
  Bot,
  Redo2,
  Undo2,
} from "lucide-react";
import { api, downloadJson } from "../../infrastructure/http/api";
import { performRedo, performUndo } from "../commands";
import { useCanvasUI } from "../../state/canvas-ui";
import { useHistoryState } from "../../hooks/use-history-state";
import { useI18n, LOCALES } from "../../i18n";
import { historyCommandLabel } from "../../features/history/history-description";
import { historyShortcutPlatform } from "../history-shortcuts";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

interface WorkspaceHeaderProps {
  boardTitle?: string;
  onRenameBoard?: () => void;
  onOpenSidebar: () => void;
}

/**
 * Workspace-level header only: breadcrumb, undo/redo, capture, dock toggle
 * and low-frequency board tools. Canvas creation / relation / layout controls
 * live on CanvasToolbar.
 */
export function WorkspaceHeader({
  boardTitle,
  onRenameBoard,
  onOpenSidebar,
}: WorkspaceHeaderProps) {
  const { t, locale, setLocale } = useI18n();
  const workspaceId = useCanvasUI((s) => s.workspaceId);
  const setWorkspace = useCanvasUI((s) => s.setWorkspace);
  const setActiveBoard = useCanvasUI((s) => s.setActiveBoard);
  const bumpDataVersion = useCanvasUI((s) => s.bumpDataVersion);
  const setLastError = useCanvasUI((s) => s.setLastError);
  const setQuickCaptureOpen = useCanvasUI((s) => s.setQuickCaptureOpen);
  const setRevisitOpen = useCanvasUI((s) => s.setRevisitOpen);
  const setHistoryOpen = useCanvasUI((s) => s.setHistoryOpen);
  const rightDockTab = useCanvasUI((s) => s.rightDockTab);
  const openRightDock = useCanvasUI((s) => s.openRightDock);
  const closeRightDock = useCanvasUI((s) => s.closeRightDock);
  const historyState = useHistoryState(workspaceId);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const shortcutPlatform = historyShortcutPlatform();
  const undoShortcut = shortcutPlatform === "mac" ? "⌘Z" : "Ctrl+Z";
  const redoShortcut =
    shortcutPlatform === "mac" ? "⇧⌘Z / ⌘Y" : "Ctrl+Shift+Z / Ctrl+Y";
  const undoLabel = historyState.undoEntry
    ? historyCommandLabel(historyState.undoEntry.commandType, t)
    : null;
  const redoLabel = historyState.redoEntry
    ? historyCommandLabel(historyState.redoEntry.commandType, t)
    : null;
  const activeBoardTitle = boardTitle?.trim() || t("board.mainTitle");
  const discussionActive = rightDockTab === "discussion";

  async function doUndo() {
    if (!workspaceId) return;
    await performUndo(workspaceId);
  }

  async function doRedo() {
    if (!workspaceId) return;
    await performRedo(workspaceId);
  }

  async function handleExport() {
    if (!workspaceId) return;
    const envelope = await api.exportWorkspace(workspaceId);
    downloadJson(`weave-workspace-${workspaceId.slice(0, 8)}.json`, envelope);
  }

  async function handleImport(file: File) {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as unknown;
      const boot = await api.importWorkspace(parsed);
      setWorkspace(boot.workspace.id);
      setActiveBoard(boot.board.id);
      bumpDataVersion();
    } catch (error) {
      setLastError(
        error instanceof Error ? error.message : t("error.bootstrapFailed"),
      );
    }
  }

  return (
    <header className="relative z-20 flex h-[52px] shrink-0 items-center gap-2 border-b border-border/80 bg-card/95 px-4 backdrop-blur-sm">
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        className="shrink-0 text-muted-foreground min-[900px]:hidden"
        aria-label={t("sidebar.mobileOpen")}
        title={t("sidebar.mobileOpen")}
        onClick={onOpenSidebar}
      >
        <PanelLeft className="size-4" />
      </Button>

      <nav
        className="flex min-w-0 items-center gap-1.5 text-xs"
        aria-label={activeBoardTitle}
      >
        <span className="hidden truncate text-[0.68rem] text-muted-foreground sm:inline">
          {t("workspace.mine")}
        </span>
        <span className="hidden text-border sm:inline" aria-hidden>
          /
        </span>
        <span
          className="max-w-[16rem] truncate text-[0.88rem] font-semibold tracking-tight"
          title={activeBoardTitle}
        >
          {activeBoardTitle}
        </span>
        {onRenameBoard && (
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="size-6 shrink-0 text-muted-foreground hover:text-foreground"
            aria-label={t("board.rename")}
            title={t("board.rename")}
            onClick={onRenameBoard}
          >
            <Pencil className="size-3" />
          </Button>
        )}
      </nav>

      <div className="flex-1" />

      <div className="flex shrink-0 items-center gap-1">
        <div className="flex items-center rounded-md border border-border/80 bg-muted/40 p-0.5">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                disabled={!historyState.canUndo}
                aria-label={`${t("toolbar.undo")} (${undoShortcut})`}
                onClick={() => void doUndo()}
              >
                <Undo2 />
                <span className="sr-only">{t("toolbar.undo")}</span>
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              {undoLabel
                ? `${t("toolbar.undo")}: ${undoLabel} (${undoShortcut})`
                : `${t("toolbar.undo")} (${undoShortcut})`}
            </TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                disabled={!historyState.canRedo}
                aria-label={`${t("toolbar.redo")} (${redoShortcut})`}
                onClick={() => void doRedo()}
              >
                <Redo2 />
                <span className="sr-only">{t("toolbar.redo")}</span>
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              {redoLabel
                ? `${t("toolbar.redo")}: ${redoLabel} (${redoShortcut})`
                : `${t("toolbar.redo")} (${redoShortcut})`}
            </TooltipContent>
          </Tooltip>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7 rounded-md px-2 text-xs max-[520px]:px-1.5"
          disabled={!workspaceId}
          aria-label={t("quickCapture.open")}
          title={t("quickCapture.open")}
          onClick={() => setQuickCaptureOpen(true)}
        >
          <PenLine data-icon="inline-start" />
          <span className="max-[520px]:hidden">{t("quickCapture.open")}</span>
        </Button>

        <Button
          type="button"
          variant={discussionActive ? "secondary" : "ghost"}
          size="sm"
          className="h-7 gap-1.5 px-2 text-xs"
          disabled={!workspaceId}
          aria-pressed={discussionActive}
          aria-label={t("dock.discussion")}
          title={t("dock.discussion")}
          onClick={() => {
            if (discussionActive) closeRightDock();
            else openRightDock("discussion");
          }}
        >
          <MessageSquare />
          <span className="max-[1020px]:hidden">{t("dock.discussion")}</span>
        </Button>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={t("toolbar.more")}
              title={t("toolbar.more")}
            >
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-44 text-xs">
            <DropdownMenuItem
              className="gap-2"
              disabled={!workspaceId}
              onSelect={() => setRevisitOpen(true)}
            >
              <CalendarClock className="size-3.5 opacity-70" />
              {t("revisit.open")}
            </DropdownMenuItem>
            <DropdownMenuItem
              className="gap-2"
              onSelect={() => setHistoryOpen(true)}
            >
              <HistoryIcon className="size-3.5 opacity-70" />
              {t("toolbar.history")}
            </DropdownMenuItem>
            <DropdownMenuItem
              className="gap-2"
              disabled={!workspaceId}
              onSelect={() => openRightDock("agent")}
            >
              <Bot className="size-3.5 opacity-70" />
              {t("toolbar.agent")}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              className="gap-2"
              onSelect={() => void handleExport()}
            >
              <FileDown className="size-3.5 opacity-70" />
              {t("board.export")}
            </DropdownMenuItem>
            <DropdownMenuItem
              className="gap-2"
              onSelect={() => importInputRef.current?.click()}
            >
              <FileUp className="size-3.5 opacity-70" />
              {t("board.import")}
            </DropdownMenuItem>
            <input
              ref={importInputRef}
              type="file"
              accept="application/json,.json"
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleImport(file);
                e.currentTarget.value = "";
              }}
            />
            <DropdownMenuSeparator />
            <DropdownMenuLabel className="flex items-center gap-1.5">
              <Languages className="size-3.5 opacity-60" />
              {t("toolbar.locale")}
            </DropdownMenuLabel>
            <DropdownMenuRadioGroup
              value={locale}
              onValueChange={(value) => {
                if (value === "en" || value === "zh") setLocale(value);
              }}
            >
              {LOCALES.map((code) => (
                <DropdownMenuRadioItem key={code} value={code}>
                  {code === "zh" ? t("locale.zh") : t("locale.en")}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
