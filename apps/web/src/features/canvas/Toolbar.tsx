import {
  DEFAULT_CARD_HEIGHT,
  DEFAULT_CARD_WIDTH,
  findPlacementPosition,
  type KnowledgeObjectType,
} from "@thinking/core";
import { useRef } from "react";
import {
  AlignHorizontalDistributeCenter,
  Bot,
  BoxSelect,
  CalendarClock,
  Eye,
  FileDown,
  FileUp,
  History as HistoryIcon,
  Languages,
  Maximize2,
  MoreHorizontal,
  Network,
  Pencil,
  PenLine,
  Plus,
  Redo2,
  Scaling,
  Sparkles,
  Undo2,
} from "lucide-react";
import { dispatch, performUndo, performRedo } from "../../app/commands";
import { describeCommandError } from "../../app/command-result";
import { useCanvasUI } from "../../state/canvas-ui";
import { LOCALES, useI18n } from "../../i18n";
import { api, downloadJson } from "../../infrastructure/http/api";
import {
  OBJECT_TYPES,
  objectTypeIcon,
  objectTypeLabelKey,
} from "../knowledge/object-type-meta";
import { planBoardTidy } from "./layout/tidy-board";
import { planBoardReadingLayout } from "./layout/board-reading-layout";
import { useBoardSnapshot } from "./hooks/use-board-snapshot";
import { useHistoryState } from "../../hooks/use-history-state";
import { historyShortcutPlatform } from "../../app/history-shortcuts";
import { historyCommandLabel } from "../history/history-description";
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
import { Separator } from "@/components/ui/separator";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

interface ToolbarProps {
  boardTitle?: string;
  onRenameBoard?: () => void;
}

export function Toolbar({ boardTitle, onRenameBoard }: ToolbarProps) {
  const { t, locale, setLocale } = useI18n();
  const workspaceId = useCanvasUI((s) => s.workspaceId);
  const boardId = useCanvasUI((s) => s.activeBoardId);
  const { snapshot, setSnapshot, refresh } = useBoardSnapshot(boardId);
  const setWorkspace = useCanvasUI((s) => s.setWorkspace);
  const setActiveBoard = useCanvasUI((s) => s.setActiveBoard);
  const bumpDataVersion = useCanvasUI((s) => s.bumpDataVersion);
  const setLastError = useCanvasUI((s) => s.setLastError);
  const agentOpen = useCanvasUI((s) => s.agentOpen);
  const setAgentOpen = useCanvasUI((s) => s.setAgentOpen);
  const discussionOpen = useCanvasUI((s) => s.discussionOpen);
  const setDiscussionOpen = useCanvasUI((s) => s.setDiscussionOpen);
  const setQuickCaptureOpen = useCanvasUI((s) => s.setQuickCaptureOpen);
  const setRevisitOpen = useCanvasUI((s) => s.setRevisitOpen);
  const setHistoryOpen = useCanvasUI((s) => s.setHistoryOpen);
  const requestFitView = useCanvasUI((s) => s.requestFitView);
  const requestZoomReset = useCanvasUI((s) => s.requestZoomReset);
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

  async function createCard(type: KnowledgeObjectType) {
    if (!workspaceId || !boardId || !snapshot) return;
    const existingRects = [
      ...snapshot.placements.map((p) => ({
        x: p.placement.x,
        y: p.placement.y,
        width: p.placement.width,
        height: p.placement.height,
      })),
      ...snapshot.sections.map((s) => ({
        x: s.x,
        y: s.y,
        width: s.width,
        height: s.height,
      })),
    ];
    const size = { width: DEFAULT_CARD_WIDTH, height: DEFAULT_CARD_HEIGHT };
    const position = findPlacementPosition({
      preferredPosition: { x: 120, y: 120 },
      size,
      existingRects,
    });

    const details =
      type === "evidence"
        ? {
            kind: "evidence" as const,
            evidence: { sourceKind: "other" as const },
          }
        : { kind: "none" as const };

    const result = await dispatch({
      type: "create_object_and_place",
      workspaceId,
      boardId,
      input: {
        type,
        title: t("toolbar.newObjectTitle", {
          type: t(objectTypeLabelKey(type)),
        }),
        body: "",
        details,
      },
      rect: { ...position, ...size },
    });
    if (!result.ok) {
      setLastError(describeCommandError(result.error));
    }
  }

  async function createSection() {
    if (!boardId || !snapshot) return;
    const existingRects = snapshot.placements.map((p) => ({
      x: p.placement.x,
      y: p.placement.y,
      width: p.placement.width,
      height: p.placement.height,
    }));
    const size = { width: 480, height: 320 };
    const position = findPlacementPosition({
      preferredPosition: { x: 80, y: 80 },
      size,
      existingRects,
    });
    const result = await dispatch({
      type: "create_section",
      boardId,
      title: t("toolbar.sectionDefaultTitle"),
      rect: { ...position, ...size },
      color: "#6b7280",
    });
    if (!result.ok) setLastError(describeCommandError(result.error));
  }

  async function doUndo() {
    if (!workspaceId) return;
    await performUndo(workspaceId);
  }

  async function doRedo() {
    if (!workspaceId) return;
    await performRedo(workspaceId);
  }

  async function tidyBoard() {
    if (!snapshot || snapshot.placements.length === 0) return;
    useCanvasUI.getState().clearReadingLayoutPreview();
    const collapsed = new Set(
      snapshot.sections.filter((s) => s.collapsed).map((s) => s.id),
    );
    const cards = snapshot.placements
      .filter(
        (p) =>
          !p.placement.sectionId || !collapsed.has(p.placement.sectionId),
      )
      .map((p) => ({
        id: p.placement.id,
        width: p.placement.width,
        height: p.placement.height,
        sectionId: p.placement.sectionId,
        x: p.placement.x,
        y: p.placement.y,
      }));
    const planned = planBoardTidy({
      cards,
      sections: snapshot.sections
        .filter((s) => !s.collapsed)
        .map((s) => ({
          id: s.id,
          x: s.x,
          y: s.y,
          width: s.width,
          height: s.height,
        })),
    });

    const moves = snapshot.placements.flatMap((p) => {
      const next = planned.get(p.placement.id);
      if (!next) return [];
      if (next.x === p.placement.x && next.y === p.placement.y) return [];
      return [
        {
          placementId: p.placement.id,
          expectedRevision: p.placement.revision,
          position: next,
        },
      ];
    });
    if (moves.length === 0) return;

    setSnapshot((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        placements: prev.placements.map((item) => {
          const next = planned.get(item.placement.id);
          if (!next) return item;
          return {
            ...item,
            placement: {
              ...item.placement,
              x: next.x,
              y: next.y,
            },
          };
        }),
      };
    });

    const result = await dispatch({
      type: "move_placements",
      moves,
    });
    if (!result.ok) {
      setLastError(describeCommandError(result.error));
    }
  }

  async function semanticLayout() {
    if (!snapshot || snapshot.placements.length === 0) return;
    const selectedIds = new Set(
      useCanvasUI.getState().selectedPlacementIds,
    );
    const degree = new Map<string, number>();
    for (const relation of snapshot.relations) {
      degree.set(
        relation.sourceObjectId,
        (degree.get(relation.sourceObjectId) ?? 0) + 1,
      );
      degree.set(
        relation.targetObjectId,
        (degree.get(relation.targetObjectId) ?? 0) + 1,
      );
    }
    const questionIds = new Set(
      snapshot.placements
        .filter((item) => item.object.type === "question")
        .map((item) => item.object.id),
    );
    const incomingQuestionPartOf = (objectId: string) =>
      snapshot.relations.filter(
        (relation) =>
          relation.type === "part_of" &&
          relation.targetObjectId === objectId &&
          questionIds.has(relation.sourceObjectId),
      ).length;
    const byRootPriority = (
      a: (typeof snapshot.placements)[number],
      b: (typeof snapshot.placements)[number],
    ) =>
      incomingQuestionPartOf(b.object.id) -
        incomingQuestionPartOf(a.object.id) ||
      (degree.get(b.object.id) ?? 0) - (degree.get(a.object.id) ?? 0) ||
      a.placement.y - b.placement.y ||
      a.placement.x - b.placement.x;

    const questions = snapshot.placements
      .filter((item) => item.object.type === "question")
      .sort(byRootPriority);
    const root =
      questions.find((item) => selectedIds.has(item.placement.id)) ??
      questions[0] ??
      snapshot.placements
        .filter((item) => selectedIds.has(item.placement.id))
        .sort(byRootPriority)[0] ??
      [...snapshot.placements].sort(byRootPriority)[0];
    if (!root) {
      setLastError(t("canvas.layoutNoSpace"));
      return;
    }

    const planned = planBoardReadingLayout({
      placements: snapshot.placements.map((item) => ({
        id: item.placement.id,
        objectId: item.placement.objectId,
        sectionId: item.placement.sectionId,
        x: item.placement.x,
        y: item.placement.y,
        width: item.placement.width,
        height: item.placement.height,
        objectType: item.object.type,
        title: item.object.title,
      })),
      relations: snapshot.relations,
      sections: snapshot.sections,
      rootPlacementId: root.placement.id,
      maxColumnHeight: 1400,
    });
    if (!planned) {
      setLastError(t("canvas.layoutNoSpace"));
      return;
    }
    useCanvasUI.getState().setReadingLayoutPreview({
      boardId: snapshot.board.id,
      rootPlacementId: root.placement.id,
      placements: Object.fromEntries(planned.placements),
      sections: Object.fromEntries(planned.sections),
      bounds: planned.bounds,
    });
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

  return (
    <header className="relative z-20 flex h-12 items-center gap-2.5 border-b border-border/80 bg-card/95 px-3 backdrop-blur-sm">
      <div className="flex min-w-0 items-center gap-2">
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
            className="max-w-[16rem] truncate text-[0.78rem] font-semibold tracking-tight"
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

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" size="sm" className="h-7 px-2 text-xs">
              <Plus data-icon="inline-start" />
              {t("toolbar.add")}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="start"
            className="min-w-48 text-xs"
          >
            {OBJECT_TYPES.map((type) => {
              const Icon = objectTypeIcon(type);
              return (
                <DropdownMenuItem
                  key={type}
                  className="gap-2"
                  onSelect={() => void createCard(type)}
                >
                  <Icon className="size-3.5 opacity-70" />
                  {t(objectTypeLabelKey(type))}
                </DropdownMenuItem>
              );
            })}
            <DropdownMenuSeparator />
            <DropdownMenuItem
              className="gap-2"
              onSelect={() => void createSection()}
            >
              <BoxSelect className="size-3.5 opacity-70" />
              {t("toolbar.addSection")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        <Button
          type="button"
          variant="outline"
          size="sm"
          className="ml-0.5 h-7 rounded-md px-2 text-xs"
          disabled={!boardId}
          onClick={() => setQuickCaptureOpen(true)}
        >
          <PenLine data-icon="inline-start" />
          {t("quickCapture.open")}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 gap-1.5 px-2 text-xs"
          disabled={!boardId}
          onClick={() => setRevisitOpen(true)}
        >
          <CalendarClock />
          {t("revisit.open")}
        </Button>
        <Button
          type="button"
          variant={agentOpen ? "secondary" : "ghost"}
          size="sm"
          className="h-7 gap-1.5 px-2 text-xs"
          disabled={!boardId}
          aria-expanded={agentOpen}
          onClick={() => setAgentOpen(!agentOpen)}
        >
          <Bot />
          {t("toolbar.agent")}
        </Button>
      </div>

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

        <Separator orientation="vertical" className="mx-0.5 h-5" />

        <Button
          type="button"
          variant={discussionOpen ? "secondary" : "outline"}
          size="sm"
          className="h-7 px-2 text-xs"
          aria-label={
            discussionOpen ? t("toolbar.hideAi") : t("toolbar.showAi")
          }
          onClick={() => setDiscussionOpen(!discussionOpen)}
        >
          <Sparkles data-icon="inline-start" />
          {t("toolbar.ai")}
        </Button>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={t("toolbar.view")}
            >
              <Eye />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-44 text-xs">
            <DropdownMenuLabel>{t("toolbar.view")}</DropdownMenuLabel>
            <DropdownMenuItem
              className="gap-2"
              onSelect={() => requestFitView()}
            >
              <Maximize2 className="size-3.5 opacity-70" />
              {t("toolbar.fitView")}
            </DropdownMenuItem>
            <DropdownMenuItem
              className="gap-2"
              onSelect={() => requestZoomReset()}
            >
              <Scaling className="size-3.5 opacity-70" />
              {t("toolbar.zoom100")}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              className="gap-2"
              disabled={!snapshot || snapshot.placements.length === 0}
              onSelect={() => void tidyBoard()}
            >
              <AlignHorizontalDistributeCenter className="size-3.5 opacity-70" />
              {t("toolbar.tidyBoard")}
            </DropdownMenuItem>
            <DropdownMenuItem
              className="gap-2"
              disabled={!snapshot || snapshot.placements.length < 2}
              onSelect={() => void semanticLayout()}
            >
              <Network className="size-3.5 opacity-70" />
              {t("toolbar.semanticLayout")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={t("toolbar.more")}
            >
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-44 text-xs">
            <DropdownMenuItem
              className="gap-2"
              onSelect={() => setHistoryOpen(true)}
            >
              <HistoryIcon className="size-3.5 opacity-70" />
              {t("toolbar.history")}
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
