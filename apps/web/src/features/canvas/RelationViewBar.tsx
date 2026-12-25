import { useMemo } from "react";
import {
  RELATION_TYPES,
  type BoardSnapshot,
  type RelationType,
} from "@thinking/core";
import {
  BoxSelect,
  Check,
  ChevronDown,
  Crosshair,
  Eye,
  Filter,
  GitBranch,
  Layers,
  Network,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { dispatch } from "../../app/commands";
import { describeCommandError } from "../../app/command-result";
import { useI18n } from "../../i18n";
import { useCanvasUI } from "../../state/canvas-ui";
import { useBoardSnapshot } from "./hooks/use-board-snapshot";
import {
  objectTypeAccent,
  objectTypeIcon,
  relationTypeLabelKey,
} from "../knowledge/object-type-meta";
import {
  EDGE_DEFAULT_COLOR,
  relationLineStyle,
} from "./routing/edge-style";
import { planBoardRootedBranchLayout } from "./layout/board-rooted-branch-layout";
import { applyLayoutPlan } from "./layout/apply-layout-plan";
import { computeSectionBoundaryRegions } from "./presentation/section-focus";
import type { RelationViewMode } from "./presentation/relation-visibility";
import type { MessageKey } from "../../i18n/messages/en";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

const MODES: Array<{
  mode: RelationViewMode;
  icon: LucideIcon;
  labelKey: MessageKey;
}> = [
  { mode: "overview", icon: Eye, labelKey: "relationView.overview" },
  { mode: "focus", icon: Crosshair, labelKey: "relationView.focus" },
  { mode: "network", icon: Network, labelKey: "relationView.network" },
];

export function RelationViewBar({
  onClose,
}: { onClose?: () => void } = {}) {
  const { t } = useI18n();
  const boardId = useCanvasUI((s) => s.activeBoardId);
  const { snapshot, setSnapshot, refresh } = useBoardSnapshot(boardId);
  const mode = useCanvasUI((s) => s.relationViewMode);
  const focusPlacementId = useCanvasUI((s) => s.relationFocusPlacementId);
  const focusDepth = useCanvasUI((s) => s.relationFocusDepth);
  const enabledTypes = useCanvasUI((s) => s.enabledRelationTypes);
  const setMode = useCanvasUI((s) => s.setRelationViewMode);
  const clearFocus = useCanvasUI((s) => s.clearRelationFocus);
  const setDepth = useCanvasUI((s) => s.setRelationFocusDepth);
  const toggleType = useCanvasUI((s) => s.toggleRelationType);
  const setLastError = useCanvasUI((s) => s.setLastError);
  const requestFocusPlacements = useCanvasUI(
    (s) => s.requestFocusPlacements,
  );
  const setSelection = useCanvasUI((s) => s.setSelection);
  const branchPreview = useCanvasUI((s) => s.branchLayoutPreview);
  const setBranchPreview = useCanvasUI(
    (s) => s.setBranchLayoutPreview,
  );
  const clearBranchPreview = useCanvasUI(
    (s) => s.clearBranchLayoutPreview,
  );
  const setAppliedBranchLayout = useCanvasUI(
    (s) => s.setAppliedBranchLayout,
  );
  const focusedSectionId = useCanvasUI((s) => s.focusedSectionId);
  const cardNavigatorOpen = useCanvasUI((s) => s.cardNavigatorOpen);
  const toggleFocusedSection = useCanvasUI(
    (s) => s.toggleFocusedSection,
  );
  const setFocusedSection = useCanvasUI((s) => s.setFocusedSection);
  const preview =
    branchPreview && branchPreview.boardId === boardId
      ? branchPreview
      : null;

  function previewBranches() {
    if (!snapshot || !focusPlacementId || !boardId) return;
    const plan = planBoardRootedBranchLayout({
      placements: snapshot.placements,
      relations: snapshot.relations,
      sections: snapshot.sections,
      rootPlacementId: focusPlacementId,
      focusDepth,
      enabledRelationTypes: enabledTypes,
    });
    if (!plan) {
      toast.info(t("relationView.branchUnavailable"));
      return;
    }
    const placementById = new Map(
      snapshot.placements.map((item) => [
        item.placement.id,
        item.placement,
      ]),
    );
    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    for (const [id, point] of plan.positions) {
      const placement = placementById.get(id);
      if (!placement) continue;
      minX = Math.min(minX, point.x);
      minY = Math.min(minY, point.y);
      maxX = Math.max(maxX, point.x + placement.width);
      maxY = Math.max(maxY, point.y + placement.height);
    }
    setBranchPreview({
      boardId,
      rootPlacementId: focusPlacementId,
      positions: Object.fromEntries(
        [...plan.positions.entries()].map(([id, point]) => [
          id,
          { x: point.x, y: point.y },
        ]),
      ),
      branches: Object.fromEntries(plan.branches.entries()),
      bounds: {
        x: minX,
        y: minY,
        width: Math.max(0, maxX - minX),
        height: Math.max(0, maxY - minY),
      },
    });
  }

  async function expandSection(section: BoardSnapshot["sections"][number]) {
    const result = await dispatch({
      type: "update_section",
      sectionId: section.id,
      expectedRevision: section.revision,
      patch: { collapsed: false },
    });
    if (!result.ok) {
      setLastError(describeCommandError(result.error));
      if (result.error.code === "REVISION_CONFLICT") await refresh();
    }
  }

  async function applyBranchPreview() {
    if (!snapshot || !preview) return;
    const planned = new Map(
      Object.entries(preview.positions).map(([id, point]) => [
        id,
        { x: point.x, y: point.y },
      ]),
    );
    const result = await applyLayoutPlan({
      snapshot,
      planned,
      focusPlacementIds: [...planned.keys()],
      setSnapshot,
      refresh,
      setLastError,
      requestFocusPlacements,
      moveFailedMessage: t("canvas.moveFailed"),
    });
    if (result !== "failed") setAppliedBranchLayout(preview);
    clearBranchPreview();
  }

  const activeMode = MODES.find((item) => item.mode === mode) ?? MODES[0]!;
  const ModeIcon = activeMode.icon;
  const focusedPlacement =
    focusPlacementId && snapshot
      ? snapshot.placements.find(
          (item) => item.placement.id === focusPlacementId,
        )
      : undefined;
  const focusedSection =
    focusedSectionId && snapshot
      ? snapshot.sections.find((section) => section.id === focusedSectionId)
      : undefined;
  const boundaryRegions = useMemo(() => {
    if (!snapshot || !focusedSectionId) return [];
    return computeSectionBoundaryRegions(
      {
        placements: snapshot.placements,
        relations: snapshot.relations,
        sections: snapshot.sections,
        enabledRelationTypes: enabledTypes,
      },
      focusedSectionId,
    );
  }, [snapshot, focusedSectionId, enabledTypes]);
  const placementById = useMemo(
    () =>
      new Map(
        (snapshot?.placements ?? []).map((item) => [
          item.placement.id,
          item,
        ]),
      ),
    [snapshot],
  );
  const regionBreakdown = (counts: Record<RelationType, number>) =>
    RELATION_TYPES.map((type) =>
      counts[type] > 0
        ? `${t(relationTypeLabelKey(type))} ${counts[type]}`
        : null,
    )
      .filter((part): part is string => Boolean(part))
      .join(" · ");
  const filtered = enabledTypes.length < RELATION_TYPES.length;

  return (
    <div
      className={cn(
        "pointer-events-auto absolute top-3 z-20 flex flex-col items-start gap-1.5",
        cardNavigatorOpen
          ? "left-[354px] max-w-[calc(100%-366px)]"
          : "left-3 max-w-[calc(100%-1.5rem)]",
      )}
    >
      <div className="flex items-center gap-1.5">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label={t("relationView.label")}
              className="h-7 gap-1.5 rounded-lg bg-card/95 px-2 text-[0.68rem] shadow-sm backdrop-blur-sm"
            >
              <ModeIcon className="size-3.5 opacity-80" />
              {t(activeMode.labelKey)}
              <ChevronDown className="size-3 opacity-55" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="min-w-44 text-xs">
            <DropdownMenuLabel>{t("relationView.label")}</DropdownMenuLabel>
            <DropdownMenuRadioGroup
              value={mode}
              onValueChange={(value) => {
                setMode(value as RelationViewMode);
              }}
            >
              {MODES.map((item) => {
                const Icon = item.icon;
                return (
                  <DropdownMenuRadioItem
                    key={item.mode}
                    value={item.mode}
                    className="gap-2"
                  >
                    <Icon className="size-3.5 opacity-70" />
                    {t(item.labelKey)}
                  </DropdownMenuRadioItem>
                );
              })}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label={t("relationView.filter")}
              title={t("relationView.filter")}
              className={cn(
                "h-7 gap-1 rounded-lg bg-card/95 px-2 text-[0.65rem] shadow-sm backdrop-blur-sm",
                filtered && "border-primary/35 text-primary",
              )}
            >
              <Filter className="size-3.5" />
              {filtered && (
                <span>
                  {enabledTypes.length}/{RELATION_TYPES.length}
                </span>
              )}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="min-w-44 text-xs">
            <DropdownMenuLabel>{t("relationView.types")}</DropdownMenuLabel>
            <DropdownMenuSeparator />
            {RELATION_TYPES.map((type: RelationType) => (
              <DropdownMenuCheckboxItem
                key={type}
                checked={enabledTypes.includes(type)}
                className="gap-2"
                onSelect={(event) => event.preventDefault()}
                onCheckedChange={() => toggleType(type)}
              >
                {(() => {
                  const style = relationLineStyle(type);
                  return (
                    <svg
                      width="20"
                      height="8"
                      viewBox="0 0 20 8"
                      aria-hidden
                      className="shrink-0"
                    >
                      <line
                        x1="1"
                        y1="4"
                        x2="19"
                        y2="4"
                        stroke={EDGE_DEFAULT_COLOR}
                        strokeWidth={style.width}
                        strokeLinecap="round"
                      />
                    </svg>
                  );
                })()}
                {t(relationTypeLabelKey(type))}
              </DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label={t("relationView.close")}
            title={t("relationView.close")}
            className="grid size-7 shrink-0 place-items-center rounded-lg border border-border/70 bg-card/95 text-muted-foreground shadow-sm backdrop-blur-sm transition-colors hover:text-foreground"
          >
            <X className="size-3.5" />
          </button>
        )}
      </div>

      {mode === "focus" && (
        <div className="flex max-w-full flex-wrap items-center gap-1.5">
          {focusedPlacement ? (
            <div className="flex h-7 max-w-52 items-center gap-1 rounded-lg border border-border/70 bg-card/95 px-2 text-[0.68rem] shadow-sm backdrop-blur-sm">
              <Crosshair className="size-3 shrink-0 text-primary/80" />
              <span
                className="min-w-0 truncate font-medium"
                title={focusedPlacement.object.title}
              >
                {focusedPlacement.object.title}
              </span>
              <button
                type="button"
                aria-label={t("relationView.clearFocus")}
                title={t("relationView.clearFocus")}
                className="ml-0.5 grid size-4 shrink-0 place-items-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
                onClick={() => clearFocus()}
              >
                <X className="size-3" />
              </button>
            </div>
          ) : (
            <span className="inline-flex h-7 items-center rounded-lg border border-dashed border-border/70 bg-card/90 px-2 text-[0.65rem] text-muted-foreground shadow-sm backdrop-blur-sm">
              {t("relationView.focusHint")}
            </span>
          )}

          <div className="flex h-7 items-center rounded-lg border border-border/70 bg-card/95 p-0.5 text-[0.65rem] shadow-sm backdrop-blur-sm">
            {([1, 2] as const).map((depth) => (
              <button
                key={depth}
                type="button"
                aria-pressed={focusDepth === depth}
                onClick={() => setDepth(depth)}
                className={cn(
                  "rounded-md px-1.5 py-0.5 transition-colors",
                  focusDepth === depth
                    ? "bg-muted font-medium text-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {t(
                  depth === 1
                    ? "relationView.depthOne"
                    : "relationView.depthTwo",
                )}
              </button>
            ))}
          </div>

          {preview ? (
            <div className="flex h-7 items-center gap-1 rounded-lg border border-primary/35 bg-card/95 p-0.5 text-[0.65rem] shadow-sm backdrop-blur-sm">
              <span className="inline-flex items-center gap-1 px-1.5 text-muted-foreground">
                <Eye className="size-3" />
                {t("relationView.branchPreview")}
              </span>
              <Button
                type="button"
                size="xs"
                className="h-6 gap-1 rounded-md px-1.5 text-[0.62rem]"
                onClick={() => void applyBranchPreview()}
              >
                <Check className="size-3" />
                {t("relationView.applyLayout")}
              </Button>
              <button
                type="button"
                aria-label={t("relationView.cancelPreview")}
                title={t("relationView.cancelPreview")}
                className="grid size-6 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                onClick={() => clearBranchPreview()}
              >
                <X className="size-3" />
              </button>
            </div>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!focusPlacementId}
              title={t("relationView.branchLayoutHint")}
              className="h-7 gap-1 rounded-lg bg-card/95 px-2 text-[0.65rem] shadow-sm backdrop-blur-sm"
              onClick={() => previewBranches()}
            >
              <GitBranch className="size-3.5 opacity-80" />
              {t("relationView.branchLayout")}
            </Button>
          )}
        </div>
      )}

      {focusedSection && (
        <div className="flex max-w-full flex-wrap items-center gap-1.5">
          <div className="flex h-7 max-w-96 items-center gap-1 rounded-lg border border-primary/35 bg-card/95 px-2 text-[0.68rem] shadow-sm backdrop-blur-sm">
            <Layers className="size-3 shrink-0 text-primary/80" />
            <span className="shrink-0 text-muted-foreground">
              {t("section.focusPrefix")}
            </span>
            <span
              className="min-w-0 truncate font-medium"
              title={focusedSection.title}
            >
              {focusedSection.title}
            </span>
            {focusedSection.collapsed && (
              <>
                <span className="shrink-0 text-[0.58rem] text-muted-foreground">
                  {t("section.focusCollapsedHint")}
                </span>
                <button
                  type="button"
                  aria-label={t("section.expandNamed", {
                    title: focusedSection.title,
                  })}
                  title={t("section.expandNamed", {
                    title: focusedSection.title,
                  })}
                  className="grid size-4 shrink-0 place-items-center rounded text-primary/80 hover:bg-muted hover:text-primary"
                  onClick={() => void expandSection(focusedSection)}
                >
                  <ChevronDown className="size-3" />
                </button>
              </>
            )}
            <button
              type="button"
              aria-label={t("section.clearFocus")}
              title={t("section.clearFocus")}
              className="ml-0.5 grid size-4 shrink-0 place-items-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
              onClick={() => toggleFocusedSection(focusedSection.id)}
            >
              <X className="size-3" />
            </button>
          </div>
          {boundaryRegions.length > 0 && (
            <div
              aria-label={t("section.connectedRegions")}
              className="flex min-h-7 max-w-full flex-wrap items-center gap-0.5 rounded-lg border border-border/70 bg-card/95 p-0.5 text-[0.62rem] shadow-sm backdrop-blur-sm"
            >
              {boundaryRegions.map((region) => {
                const breakdown = regionBreakdown(region.counts);
                if (region.sectionId === null) {
                  return (
                    <DropdownMenu key="free">
                      <DropdownMenuTrigger asChild>
                        <button
                          type="button"
                          title={`${t("section.regionFree")} · ${breakdown}`}
                          aria-label={t("section.browseFreeCards")}
                          className="inline-flex h-6 shrink-0 items-center gap-1 rounded-md px-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                        >
                          {t("section.regionFree")}
                          <span className="tabular-nums opacity-70">
                            {region.relationCount}
                          </span>
                          <ChevronDown className="size-2.5 opacity-60" />
                        </button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent
                        align="start"
                        className="min-w-48 max-w-72 text-xs"
                      >
                        <DropdownMenuLabel>
                          {t("section.regionFree")}
                        </DropdownMenuLabel>
                        <DropdownMenuItem
                          className="gap-2"
                          onSelect={() => {
                            const ids = region.endpoints
                              .map((endpoint) => endpoint.placementId)
                              .filter((id) => placementById.has(id));
                            if (ids.length === 0) return;
                            setSelection(ids);
                            requestFocusPlacements(ids);
                          }}
                        >
                          <BoxSelect className="size-3.5 shrink-0 opacity-70" />
                          <span>
                            {t("section.selectAllFreeCards", {
                              count: region.endpoints.length,
                            })}
                          </span>
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        {region.endpoints.map((endpoint) => {
                          const item = placementById.get(
                            endpoint.placementId,
                          );
                          if (!item) return null;
                          const Icon = objectTypeIcon(item.object.type);
                          const accent = objectTypeAccent(item.object.type);
                          return (
                            <DropdownMenuItem
                              key={endpoint.placementId}
                              className="gap-2"
                              onSelect={() => {
                                setSelection([endpoint.placementId]);
                                requestFocusPlacements([
                                  endpoint.placementId,
                                ]);
                              }}
                            >
                              <Icon
                                className="size-3.5 shrink-0 opacity-80"
                                style={{ color: accent }}
                              />
                              <span className="min-w-0 flex-1 truncate">
                                {item.object.title || t("card.untitled")}
                              </span>
                              <span className="shrink-0 text-[0.55rem] text-muted-foreground">
                                {regionBreakdown(endpoint.counts)}
                              </span>
                            </DropdownMenuItem>
                          );
                        })}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  );
                }
                const target = snapshot?.sections.find(
                  (section) => section.id === region.sectionId,
                );
                if (!target) return null;
                return (
                  <div
                    key={region.sectionId}
                    className="inline-flex h-6 max-w-48 shrink-0 items-center rounded-md text-muted-foreground"
                  >
                    <button
                      type="button"
                      title={`${t("section.focusNeighbor", {
                        title: target.title,
                      })} · ${breakdown}`}
                      onClick={() => setFocusedSection(target.id)}
                      className="inline-flex h-6 max-w-36 shrink-0 items-center gap-1 rounded-md px-1.5 transition-colors hover:bg-muted hover:text-foreground"
                    >
                      <span
                        className="size-1.5 shrink-0 rounded-full opacity-80"
                        style={{
                          background: target.color ?? "var(--muted-foreground)",
                        }}
                        aria-hidden
                      />
                      <span className="truncate">{target.title}</span>
                      <span className="tabular-nums opacity-70">
                        {region.relationCount}
                      </span>
                    </button>
                    {target.collapsed && (
                      <button
                        type="button"
                        aria-label={t("section.expandNamed", {
                          title: target.title,
                        })}
                        title={t("section.expandNamed", {
                          title: target.title,
                        })}
                        onClick={() => void expandSection(target)}
                        className="grid h-6 w-5 shrink-0 place-items-center rounded-md border-l border-border/50 text-primary/75 transition-colors hover:bg-muted hover:text-primary"
                      >
                        <ChevronDown className="size-3" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
