import {
  DEFAULT_CARD_HEIGHT,
  DEFAULT_CARD_WIDTH,
  RELATION_TYPES,
  findPlacementPosition,
  type KnowledgeObjectType,
  type RelationType,
} from "@thinking/core";
import {
  AlignHorizontalDistributeCenter,
  BoxSelect,
  Eye,
  EyeOff,
  Filter,
  Hand,
  List,
  Maximize2,
  Minus,
  MoreHorizontal,
  MousePointer2,
  Network,
  Plus,
  Scaling,
} from "lucide-react";
import { useReactFlow, useViewport } from "@xyflow/react";
import { dispatch } from "../../app/commands";
import { describeCommandError } from "../../app/command-result";
import { useCanvasUI } from "../../state/canvas-ui";
import { useI18n } from "../../i18n";
import {
  OBJECT_TYPES,
  objectTypeAccent,
  objectTypeIcon,
  objectTypeLabelKey,
  relationTypeLabelKey,
} from "../knowledge/object-type-meta";
import { useBoardSnapshot } from "./hooks/use-board-snapshot";
import { planBoardTidy } from "./layout/tidy-board";
import { planBoardReadingLayout } from "./layout/board-reading-layout";
import {
  EDGE_DEFAULT_COLOR,
  relationLineStyle,
} from "./routing/edge-style";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

const CANVAS_MIN_ZOOM = 0.12;
const CANVAS_MAX_ZOOM = 2;

/**
 * Lightweight bottom-left canvas toolbar. Creation, relation filters, layout
 * and zoom live here instead of the workspace header.
 */
export function CanvasToolbar() {
  const { t } = useI18n();
  const workspaceId = useCanvasUI((s) => s.workspaceId);
  const boardId = useCanvasUI((s) => s.activeBoardId);
  const activeTool = useCanvasUI((s) => s.activeTool);
  const setActiveTool = useCanvasUI((s) => s.setActiveTool);
  const cardNavigatorOpen = useCanvasUI((s) => s.cardNavigatorOpen);
  const toggleCardNavigator = useCanvasUI((s) => s.toggleCardNavigator);
  const enabledRelationTypes = useCanvasUI((s) => s.enabledRelationTypes);
  const toggleRelationType = useCanvasUI((s) => s.toggleRelationType);
  const evidenceLayerVisible = useCanvasUI((s) => s.evidenceLayerVisible);
  const setEvidenceLayerVisible = useCanvasUI(
    (s) => s.setEvidenceLayerVisible,
  );
  const setLastError = useCanvasUI((s) => s.setLastError);
  const { snapshot, setSnapshot } = useBoardSnapshot(boardId);
  const { fitView, getViewport, setViewport } = useReactFlow();
  const { zoom } = useViewport();

  const hasEvidence = Boolean(
    snapshot?.placements.some((item) => item.object.type === "evidence"),
  );
  const filteredRelationTypes =
    enabledRelationTypes.length < RELATION_TYPES.length;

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
            placement: { ...item.placement, x: next.x, y: next.y },
          };
        }),
      };
    });
    const result = await dispatch({ type: "move_placements", moves });
    if (!result.ok) setLastError(describeCommandError(result.error));
  }

  function semanticLayout() {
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

  function zoomBy(factor: number) {
    const current = getViewport();
    void setViewport(
      {
        ...current,
        zoom: Math.min(
          CANVAS_MAX_ZOOM,
          Math.max(CANVAS_MIN_ZOOM, current.zoom * factor),
        ),
      },
      { duration: 120 },
    );
  }

  const toolClass =
    "size-6 rounded-[6px] text-muted-foreground hover:text-foreground [&_svg]:size-3.5";

  return (
    <div
      className="pointer-events-auto absolute bottom-4 left-4 z-30 flex h-9 items-center gap-0.5 rounded-[10px] border border-[color:var(--panel-border)] bg-card/95 p-1 shadow-[0_4px_16px_rgba(29,43,67,0.06)] backdrop-blur-md"
      role="toolbar"
      aria-label={t("canvasToolbar.toolbar")}
    >
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={t("canvasToolbar.select")}
            aria-pressed={activeTool === "select"}
            className={cn(toolClass, activeTool === "select" && "bg-muted")}
            onClick={() => setActiveTool("select")}
          >
            <MousePointer2 />
          </Button>
        </TooltipTrigger>
        <TooltipContent>{t("canvasToolbar.select")} (V)</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={t("canvasToolbar.pan")}
            aria-pressed={activeTool === "pan"}
            className={cn(toolClass, activeTool === "pan" && "bg-muted")}
            onClick={() => setActiveTool("pan")}
          >
            <Hand />
          </Button>
        </TooltipTrigger>
        <TooltipContent>{t("canvasToolbar.pan")} (H)</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={t("canvasToolbar.navigator")}
            aria-pressed={cardNavigatorOpen}
            className={cn(
              toolClass,
              cardNavigatorOpen && "bg-muted text-foreground",
            )}
            onClick={() => toggleCardNavigator()}
          >
            <List />
          </Button>
        </TooltipTrigger>
        <TooltipContent>{t("canvasToolbar.navigator")} (⌘K)</TooltipContent>
      </Tooltip>

      <span className="mx-0.5 h-3.5 w-px bg-border/80" aria-hidden />

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={t("canvasToolbar.add")}
            className={cn(toolClass, "text-primary hover:text-primary")}
          >
            <Plus />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" side="top" className="min-w-48 text-xs">
          {OBJECT_TYPES.map((type) => {
            const Icon = objectTypeIcon(type);
            const accent = objectTypeAccent(type);
            return (
              <DropdownMenuItem
                key={type}
                className="gap-2"
                onSelect={() => void createCard(type)}
              >
                <span
                  className="grid size-5 shrink-0 place-items-center rounded-md"
                  style={{
                    color: accent,
                    backgroundColor: `color-mix(in srgb, ${accent} 12%, var(--card))`,
                  }}
                >
                  <Icon className="size-3" />
                </span>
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

      <DropdownMenu>
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={t("relationView.filter")}
                aria-pressed={filteredRelationTypes}
                className={cn(
                  toolClass,
                  "relative",
                  filteredRelationTypes && "bg-muted text-foreground",
                )}
              >
                <Filter />
                {filteredRelationTypes && (
                  <span
                    className="absolute top-1 right-1 size-1.5 rounded-full bg-primary"
                    aria-hidden
                  />
                )}
              </Button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent>{t("relationView.filter")}</TooltipContent>
        </Tooltip>
        <DropdownMenuContent
          align="start"
          side="top"
          className="min-w-40 text-[11px]"
        >
          <DropdownMenuLabel className="text-[11px]">
            {t("relationView.types")}
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          {RELATION_TYPES.map((type: RelationType) => {
            const style = relationLineStyle(type);
            return (
              <DropdownMenuCheckboxItem
                key={type}
                checked={enabledRelationTypes.includes(type)}
                className="gap-2 py-1 text-[11px]"
                onSelect={(event) => event.preventDefault()}
                onCheckedChange={() => toggleRelationType(type)}
              >
                <svg
                  width="16"
                  height="6"
                  viewBox="0 0 16 6"
                  aria-hidden
                  className="shrink-0"
                >
                  <line
                    x1="1"
                    y1="3"
                    x2="15"
                    y2="3"
                    stroke={EDGE_DEFAULT_COLOR}
                    strokeWidth={style.width}
                    strokeLinecap="round"
                  />
                </svg>
                {t(relationTypeLabelKey(type))}
              </DropdownMenuCheckboxItem>
            );
          })}
        </DropdownMenuContent>
      </DropdownMenu>

      <span className="mx-0.5 h-3.5 w-px bg-border/80" aria-hidden />

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={t("canvasToolbar.layout")}
            className={toolClass}
          >
            <AlignHorizontalDistributeCenter />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" side="top" className="min-w-48 text-xs">
          <DropdownMenuLabel>{t("canvasToolbar.layout")}</DropdownMenuLabel>
          <DropdownMenuItem
            className="gap-2"
            onSelect={() => {
              void fitView({
                padding: 0.18,
                minZoom: CANVAS_MIN_ZOOM,
                maxZoom: 1.2,
              });
            }}
          >
            <Maximize2 className="size-3.5 opacity-70" />
            {t("toolbar.fitView")}
          </DropdownMenuItem>
          <DropdownMenuItem
            className="gap-2"
            onSelect={() => {
              const current = getViewport();
              void setViewport(
                { x: current.x, y: current.y, zoom: 1 },
                { duration: 0 },
              );
            }}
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
            onSelect={() => semanticLayout()}
          >
            <Network className="size-3.5 opacity-70" />
            {t("toolbar.semanticLayout")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      {hasEvidence && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t("canvasToolbar.more")}
              className={toolClass}
            >
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="start"
            side="top"
            className="min-w-48 text-xs"
          >
            <DropdownMenuItem
              className="gap-2"
              onSelect={() => setEvidenceLayerVisible(!evidenceLayerVisible)}
            >
              {evidenceLayerVisible ? (
                <EyeOff className="size-3.5 opacity-70" />
              ) : (
                <Eye className="size-3.5 opacity-70" />
              )}
              {t(
                evidenceLayerVisible
                  ? "canvas.hideEvidenceLayer"
                  : "canvas.showEvidenceLayer",
              )}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}

      <span className="mx-0.5 h-3.5 w-px bg-border/80" aria-hidden />

      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={t("toolbar.zoomOut")}
            className={toolClass}
            onClick={() => zoomBy(1 / 1.2)}
          >
            <Minus />
          </Button>
        </TooltipTrigger>
        <TooltipContent>{t("toolbar.zoomOut")}</TooltipContent>
      </Tooltip>
      <span className="min-w-[30px] px-0.5 text-center text-[10px] tabular-nums text-muted-foreground">
        {Math.round(zoom * 100)}%
      </span>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={t("toolbar.zoomIn")}
            className={toolClass}
            onClick={() => zoomBy(1.2)}
          >
            <Plus />
          </Button>
        </TooltipTrigger>
        <TooltipContent>{t("toolbar.zoomIn")}</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={t("toolbar.fitView")}
            className={toolClass}
            onClick={() =>
              void fitView({
                padding: 0.18,
                minZoom: CANVAS_MIN_ZOOM,
                maxZoom: 1.2,
              })
            }
          >
            <Maximize2 />
          </Button>
        </TooltipTrigger>
        <TooltipContent>{t("toolbar.fitView")}</TooltipContent>
      </Tooltip>
    </div>
  );
}
