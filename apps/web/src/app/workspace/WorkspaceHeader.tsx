import { useRef } from "react";
import {
  Bot,
  CalendarClock,
  FileDown,
  FileUp,
  History as HistoryIcon,
  Languages,
  MessageSquare,
  MoreHorizontal,
  PanelLeft,
  Pencil,
  PenLine,
  Redo2,
  Search,
  Undo2,
} from "lucide-react";
import { api, downloadJson } from "../../infrastructure/http/api";
import { performRedo, performUndo } from "../commands";
import { useCanvasUI } from "../../state/canvas-ui";
import { useHistoryState } from "../../hooks/use-history-state";
import { LOCALES, useI18n } from "../../i18n";
import { historyCommandLabel } from "../../features/history/history-description";
import { historyShortcutPlatform } from "../history-shortcuts";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { WeaveDropdownContent } from "@/components/ui/weave-dropdown";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

interface WorkspaceHeaderProps {
  boardTitle?: string;
  onRenameBoard?: () => void;
  onOpenSidebar: () => void;
}

/**
 * Lightweight workspace app bar (54px). Only workspace-level operations live
 * here: breadcrumb, undo/redo, global object search and low-frequency menus.
 * Canvas tools belong to CanvasToolbar inside the canvas.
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
  const activeAuxPanel = useCanvasUI((s) => s.activeAuxPanel);
  const openAuxPanel = useCanvasUI((s) => s.openAuxPanel);
  const closeAuxPanel = useCanvasUI((s) => s.closeAuxPanel);
  const openCardNavigator = useCanvasUI((s) => s.openCardNavigator);
  const historyState = useHistoryState(workspaceId);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const shortcutPlatform = historyShortcutPlatform();
  const undoShortcut = shortcutPlatform === "mac" ? "⌘Z" : "Ctrl+Z";
  const redoShortcut =
    shortcutPlatform === "mac" ? "⇧⌘Z / ⌘Y" : "Ctrl+Shift+Z / Ctrl+Y";
  const searchShortcut =
    shortcutPlatform === "mac" ? "⌘K" : "Ctrl K";
  const undoLabel = historyState.undoEntry
    ? historyCommandLabel(historyState.undoEntry.commandType, t)
    : null;
  const redoLabel = historyState.redoEntry
    ? historyCommandLabel(historyState.redoEntry.commandType, t)
    : null;
  const activeBoardTitle = boardTitle?.trim() || t("board.mainTitle");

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

  const modeButtonClass =
    "size-[30px] rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground";
  const activeModeClass =
    "bg-[color-mix(in_srgb,var(--primary)_9%,var(--card))] text-primary hover:bg-[color-mix(in_srgb,var(--primary)_12%,var(--card))] hover:text-primary";

  return (
    <header className="relative z-20 flex h-[54px] shrink-0 items-center gap-2 bg-[var(--canvas-bg)] px-4">
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        className="shrink-0 text-muted-foreground min-[960px]:hidden"
        aria-label={t("sidebar.mobileOpen")}
        title={t("sidebar.mobileOpen")}
        onClick={onOpenSidebar}
      >
        <PanelLeft className="size-4" />
      </Button>

      <div
        className="grid size-[26px] shrink-0 place-items-center rounded-[7px] bg-primary text-[13px] font-bold tracking-[-0.02em] text-primary-foreground"
        aria-hidden
      >
        W
      </div>
      <span className="shrink-0 text-[14px] font-semibold tracking-[-0.015em]">
        {t("app.brand")}
      </span>

      <nav
        className="ml-1 flex min-w-0 items-center gap-2 text-xs"
        aria-label={activeBoardTitle}
      >
        <span className="text-border" aria-hidden>
          /
        </span>
        <span className="hidden truncate text-[12px] text-muted-foreground sm:inline">
          {t("workspace.mine")}
        </span>
        <span className="hidden text-border sm:inline" aria-hidden>
          /
        </span>
        <span
          className="max-w-[360px] truncate text-[13px] font-semibold tracking-[-0.01em]"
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
        <div className="flex items-center gap-0.5">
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

        <button
          type="button"
          onClick={() => openCardNavigator()}
          className="ml-1 hidden h-[30px] w-[224px] items-center gap-2 rounded-lg border border-[color:var(--panel-border)] bg-card/60 px-2.5 text-left text-[12px] text-muted-foreground transition-colors hover:bg-card hover:text-foreground md:flex"
          aria-label={t("workspace.searchPlaceholder")}
          title={`${t("workspace.searchPlaceholder")} (${searchShortcut})`}
        >
          <Search className="size-3.5 shrink-0 opacity-70" />
          <span className="min-w-0 flex-1 truncate">
            {t("workspace.searchPlaceholder")}
          </span>
          <span className="shrink-0 rounded-[5px] border border-border bg-card px-1.5 py-0.5 text-[10.5px] leading-none text-muted-foreground">
            {searchShortcut}
          </span>
        </button>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          className="md:hidden"
          aria-label={t("workspace.searchPlaceholder")}
          title={t("workspace.searchPlaceholder")}
          onClick={() => openCardNavigator()}
        >
          <Search />
        </Button>

        <div className="ml-0.5 flex items-center gap-0.5 border-l border-[color:var(--panel-border)]/80 pl-1.5">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                disabled={!workspaceId}
                aria-label={t("workspace.quickCapture")}
                className={modeButtonClass}
                onClick={() => setQuickCaptureOpen(true)}
              >
                <PenLine className="size-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t("workspace.quickCapture")}</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                disabled={!workspaceId}
                aria-label={t("discussion.title")}
                aria-pressed={activeAuxPanel === "discussion"}
                className={cn(
                  modeButtonClass,
                  activeAuxPanel === "discussion" && activeModeClass,
                )}
                onClick={() => {
                  if (activeAuxPanel === "discussion") closeAuxPanel();
                  else openAuxPanel("discussion");
                }}
              >
                <MessageSquare className="size-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t("discussion.title")}</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                disabled={!workspaceId}
                aria-label={t("agent.title")}
                aria-pressed={activeAuxPanel === "agent"}
                className={cn(
                  modeButtonClass,
                  activeAuxPanel === "agent" && activeModeClass,
                )}
                onClick={() => {
                  if (activeAuxPanel === "agent") closeAuxPanel();
                  else openAuxPanel("agent");
                }}
              >
                <Bot className="size-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t("agent.title")}</TooltipContent>
          </Tooltip>
        </div>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="size-[30px] rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
              aria-label={t("workspace.menuLabel")}
              title={t("workspace.menuLabel")}
            >
              <MoreHorizontal className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <WeaveDropdownContent
            align="end"
            sideOffset={6}
            size="standard"
            className="w-[232px] max-w-[232px]"
          >
            <DropdownMenuLabel>{t("workspace.groupWorkspace")}</DropdownMenuLabel>
            <DropdownMenuItem
              disabled={!workspaceId}
              onSelect={() => setHistoryOpen(true)}
            >
              <HistoryIcon className="size-3.5" />
              {t("toolbar.history")}
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={!workspaceId}
              onSelect={() => setRevisitOpen(true)}
            >
              <CalendarClock className="size-3.5" />
              {t("revisit.open")}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>{t("workspace.groupData")}</DropdownMenuLabel>
            <DropdownMenuItem
              onSelect={() => importInputRef.current?.click()}
            >
              <FileUp className="size-3.5" />
              {t("workspace.import")}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => void handleExport()}>
              <FileDown className="size-3.5" />
              {t("workspace.export")}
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
            <DropdownMenuLabel>
              {t("workspace.groupPreferences")}
            </DropdownMenuLabel>
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                <Languages className="size-3.5" />
                <span>{t("workspace.language")}</span>
                <span className="ml-auto text-[10.5px] text-muted-foreground">
                  {locale === "zh" ? t("locale.zh") : t("locale.en")}
                </span>
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="min-w-[148px]">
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
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          </WeaveDropdownContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
