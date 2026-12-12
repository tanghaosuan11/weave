import {
  DEFAULT_CARD_HEIGHT,
  DEFAULT_CARD_WIDTH,
  findPlacementPosition,
  type KnowledgeObjectType,
} from "@thinking/core";
import {
  Languages,
  Layers,
  LayoutGrid,
  Link2Off,
  MoreHorizontal,
  Paperclip,
  Plus,
  Redo2,
  Sparkles,
  SquareStack,
  Undo2,
} from "lucide-react";
import { dispatch, undo, redo } from "../../app/commands";
import { describeCommandError } from "../../app/command-result";
import { useCanvasUI } from "../../state/canvas-ui";
import { LOCALES, useI18n } from "../../i18n";
import {
  OBJECT_TYPES,
  objectTypeIcon,
  objectTypeLabelKey,
} from "../knowledge/object-type-meta";
import { planBoardTidy } from "./layout/tidy-board";
import { useBoardSnapshot } from "./hooks/use-board-snapshot";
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
import { cn } from "@/lib/utils";

interface ToolbarProps {
  boardTitle?: string;
}

export function Toolbar({ boardTitle }: ToolbarProps) {
  const { t, locale, setLocale } = useI18n();
  const workspaceId = useCanvasUI((s) => s.workspaceId);
  const boardId = useCanvasUI((s) => s.activeBoardId);
  const { snapshot, setSnapshot } = useBoardSnapshot(boardId);
  const selectedPlacementIds = useCanvasUI((s) => s.selectedPlacementIds);
  const selectedSectionIds = useCanvasUI((s) => s.selectedSectionIds);
  const setEditingObject = useCanvasUI((s) => s.setEditingObject);
  const setLastError = useCanvasUI((s) => s.setLastError);
  const discussionOpen = useCanvasUI((s) => s.discussionOpen);
  const setDiscussionOpen = useCanvasUI((s) => s.setDiscussionOpen);

  const selectedPlacement =
    snapshot && selectedPlacementIds[0]
      ? snapshot.placements.find((p) => p.placement.id === selectedPlacementIds[0])
      : undefined;
  const selectedSection =
    snapshot && selectedSectionIds[0]
      ? snapshot.sections.find((s) => s.id === selectedSectionIds[0])
      : undefined;
  const hasContextActions = Boolean(selectedPlacement || selectedSection);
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
    const result = await undo(workspaceId);
    if (!result.ok) setLastError(describeCommandError(result.error));
  }

  async function doRedo() {
    if (!workspaceId) return;
    const result = await redo(workspaceId);
    if (!result.ok) setLastError(describeCommandError(result.error));
  }

  async function toggleSectionCollapse() {
    if (!selectedSection) return;
    const result = await dispatch({
      type: "update_section",
      sectionId: selectedSection.id,
      expectedRevision: selectedSection.revision,
      patch: { collapsed: !selectedSection.collapsed },
    });
    if (!result.ok) setLastError(describeCommandError(result.error));
  }

  async function assignSelectedToSection() {
    if (!selectedPlacement || !selectedSection) return;
    if (selectedPlacement.placement.sectionId === selectedSection.id) return;
    const result = await dispatch({
      type: "assign_placement_to_section",
      placementId: selectedPlacement.placement.id,
      expectedRevision: selectedPlacement.placement.revision,
      sectionId: selectedSection.id,
    });
    if (!result.ok) setLastError(describeCommandError(result.error));
  }

  async function leaveSection() {
    if (!selectedPlacement?.placement.sectionId) return;
    const result = await dispatch({
      type: "assign_placement_to_section",
      placementId: selectedPlacement.placement.id,
      expectedRevision: selectedPlacement.placement.revision,
      sectionId: null,
    });
    if (!result.ok) setLastError(describeCommandError(result.error));
  }

  function openAttachments() {
    if (selectedPlacement) setEditingObject(selectedPlacement.object.id);
  }

  async function tidyBoard() {
    if (!snapshot || snapshot.placements.length === 0) return;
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

  return (
    <header className="relative z-20 flex h-12 items-center gap-2 border-b border-border/80 bg-card/90 px-3 backdrop-blur-md">
      <div className="flex min-w-0 items-center gap-2">
        <div
          className="grid size-7 place-items-center rounded-md bg-primary text-primary-foreground"
          aria-hidden
        >
          <span className="text-sm leading-none font-semibold">W</span>
        </div>
        <div className="hidden truncate text-sm font-semibold tracking-tight sm:block">
          {t("app.brand")}
        </div>
      </div>

      <Separator orientation="vertical" className="mx-1 hidden h-5 sm:block" />

      <div className="flex min-w-0 items-center gap-1.5">
        <div
          className="max-w-[16rem] truncate text-sm font-medium text-foreground/85"
          title={activeBoardTitle}
        >
          {activeBoardTitle}
        </div>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" size="sm" className="ml-1 rounded-md">
              <Plus data-icon="inline-start" />
              {t("toolbar.add")}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="min-w-48 rounded-lg">
            {OBJECT_TYPES.map((type) => {
              const Icon = objectTypeIcon(type);
              return (
                <DropdownMenuItem
                  key={type}
                  className="gap-2 rounded-md"
                  onSelect={() => void createCard(type)}
                >
                  <Icon className="size-3.5 opacity-70" />
                  {t(objectTypeLabelKey(type))}
                </DropdownMenuItem>
              );
            })}
            <DropdownMenuSeparator />
            <DropdownMenuItem
              className="gap-2 rounded-md"
              onSelect={() => void createSection()}
            >
              <SquareStack className="size-3.5 opacity-70" />
              {t("toolbar.addSection")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <div className="flex-1" />

      {hasContextActions && (
        <>
          <Separator orientation="vertical" className="mx-0.5 h-5" />
          <div className="flex items-center gap-0.5">
            {selectedPlacement && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={openAttachments}
                  >
                    <Paperclip />
                    <span className="sr-only">{t("toolbar.attachments")}</span>
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{t("toolbar.attachments")}</TooltipContent>
              </Tooltip>
            )}
            {selectedSection && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => void toggleSectionCollapse()}
                  >
                    <Layers />
                    <span className="sr-only">{t("toolbar.toggleSection")}</span>
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{t("toolbar.toggleSection")}</TooltipContent>
              </Tooltip>
            )}
            {selectedPlacement && selectedSection && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => void assignSelectedToSection()}
                  >
                    <SquareStack />
                    <span className="sr-only">{t("toolbar.assignSection")}</span>
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{t("toolbar.assignSectionHint")}</TooltipContent>
              </Tooltip>
            )}
            {selectedPlacement?.placement.sectionId && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => void leaveSection()}
                  >
                    <Link2Off />
                    <span className="sr-only">{t("toolbar.leaveSection")}</span>
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{t("toolbar.leaveSection")}</TooltipContent>
              </Tooltip>
            )}
          </div>
        </>
      )}

      <div className="flex shrink-0 items-center gap-0.5">
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={() => void doUndo()}
            >
              <Undo2 />
              <span className="sr-only">{t("toolbar.undo")}</span>
            </Button>
          </TooltipTrigger>
          <TooltipContent>{t("toolbar.undo")}</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={() => void doRedo()}
            >
              <Redo2 />
              <span className="sr-only">{t("toolbar.redo")}</span>
            </Button>
          </TooltipTrigger>
          <TooltipContent>{t("toolbar.redo")}</TooltipContent>
        </Tooltip>

        <Separator orientation="vertical" className="mx-1 h-5" />

        <Button
          type="button"
          variant={discussionOpen ? "secondary" : "ghost"}
          size="sm"
          aria-label={
            discussionOpen ? t("toolbar.hideAi") : t("toolbar.showAi")
          }
          className={cn(
            "gap-1.5",
            discussionOpen && "bg-accent text-accent-foreground",
          )}
          onClick={() => setDiscussionOpen(!discussionOpen)}
        >
          <Sparkles />
          {t("toolbar.ai")}
        </Button>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t("toolbar.view")}
            >
              <LayoutGrid />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-44 rounded-lg">
            <DropdownMenuLabel>{t("toolbar.view")}</DropdownMenuLabel>
            <DropdownMenuItem
              className="gap-2 rounded-md"
              disabled={!snapshot || snapshot.placements.length === 0}
              onSelect={() => void tidyBoard()}
            >
              <LayoutGrid className="size-3.5 opacity-70" />
              {t("toolbar.tidyBoard")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t("toolbar.more")}
            >
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-40 rounded-lg">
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
                <DropdownMenuRadioItem
                  key={code}
                  value={code}
                  className="rounded-md"
                >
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
