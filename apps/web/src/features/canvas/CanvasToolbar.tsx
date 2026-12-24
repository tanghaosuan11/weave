import {
  DEFAULT_CARD_HEIGHT,
  DEFAULT_CARD_WIDTH,
  findPlacementPosition,
  type KnowledgeObjectType,
} from "@thinking/core";
import {
  AlignHorizontalDistributeCenter,
  BoxSelect,
  ChevronDown,
  Maximize2,
  Network,
  Plus,
  Scaling,
} from "lucide-react";
import { dispatch } from "../../app/commands";
import { describeCommandError } from "../../app/command-result";
import { useCanvasUI } from "../../state/canvas-ui";
import { useI18n } from "../../i18n";
import {
  OBJECT_TYPES,
  objectTypeAccent,
  objectTypeIcon,
  objectTypeLabelKey,
} from "../knowledge/object-type-meta";
import { useBoardSnapshot } from "./hooks/use-board-snapshot";
import { planBoardTidy } from "./layout/tidy-board";
import { planBoardReadingLayout } from "./layout/board-reading-layout";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

/**
 * Canvas-level toolbar. Creation, layout and view tools stay inside the canvas
 * instead of occupying the workspace header.
 */
export function CanvasToolbar() {
  const { t } = useI18n();
  const workspaceId = useCanvasUI((s) => s.workspaceId);
  const boardId = useCanvasUI((s) => s.activeBoardId);
  const setLastError = useCanvasUI((s) => s.setLastError);
  const requestFitView = useCanvasUI((s) => s.requestFitView);
  const requestZoomReset = useCanvasUI((s) => s.requestZoomReset);
  const { snapshot, setSnapshot } = useBoardSnapshot(boardId);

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
            placement: {
              ...item.placement,
              x: next.x,
              y: next.y,
            },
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

  return (
    <div
      className="pointer-events-auto flex items-center gap-1 rounded-lg border border-border/70 bg-card/95 p-1 shadow-sm backdrop-blur-md"
      role="toolbar"
      aria-label={t("canvasToolbar.views")}
    >
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-7 gap-1.5 rounded-md px-2 text-xs"
          >
            <Plus data-icon="inline-start" />
            {t("toolbar.add")}
            <ChevronDown className="size-3 opacity-55" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="min-w-48 text-xs">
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
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-7 gap-1.5 rounded-md px-2 text-xs"
            disabled={!boardId}
          >
            <AlignHorizontalDistributeCenter data-icon="inline-start" />
            {t("canvasToolbar.layout")}
            <ChevronDown className="size-3 opacity-55" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="min-w-48 text-xs">
          <DropdownMenuLabel>{t("canvasToolbar.views")}</DropdownMenuLabel>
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
            onSelect={() => semanticLayout()}
          >
            <Network className="size-3.5 opacity-70" />
            {t("toolbar.semanticLayout")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
