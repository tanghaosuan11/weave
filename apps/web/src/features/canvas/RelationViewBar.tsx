import {
  RELATION_TYPES,
  type RelationType,
} from "@thinking/core";
import {
  ChevronDown,
  Crosshair,
  Eye,
  Filter,
  GitBranch,
  Network,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { useI18n } from "../../i18n";
import { useCanvasUI } from "../../state/canvas-ui";
import { useBoardSnapshot } from "./hooks/use-board-snapshot";
import { relationTypeLabelKey } from "../knowledge/object-type-meta";
import { relationColor } from "./routing/edge-style";
import { planBoardRootedBranchLayout } from "./layout/board-rooted-branch-layout";
import { applyLayoutPlan } from "./layout/apply-layout-plan";
import type { RelationViewMode } from "./presentation/relation-visibility";
import type { MessageKey } from "../../i18n/messages/en";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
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

export function RelationViewBar() {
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

  async function arrangeBranches() {
    if (!snapshot || !focusPlacementId) return;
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
    await applyLayoutPlan({
      snapshot,
      planned: plan.positions,
      focusPlacementIds: [...plan.positions.keys()],
      setSnapshot,
      refresh,
      setLastError,
      requestFocusPlacements,
      moveFailedMessage: t("canvas.moveFailed"),
    });
  }

  const activeMode = MODES.find((item) => item.mode === mode) ?? MODES[0]!;
  const ModeIcon = activeMode.icon;
  const focusedPlacement =
    focusPlacementId && snapshot
      ? snapshot.placements.find(
          (item) => item.placement.id === focusPlacementId,
        )
      : undefined;
  const filtered = enabledTypes.length < RELATION_TYPES.length;

  return (
    <div className="pointer-events-auto absolute top-3 left-3 z-20 flex max-w-[calc(100%-1.5rem)] flex-col items-start gap-1.5">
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
                <span
                  className="size-2 shrink-0 rounded-full"
                  style={{ backgroundColor: relationColor(type) }}
                  aria-hidden
                />
                {t(relationTypeLabelKey(type))}
              </DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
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

          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!focusPlacementId}
            title={t("relationView.branchLayoutHint")}
            className="h-7 gap-1 rounded-lg bg-card/95 px-2 text-[0.65rem] shadow-sm backdrop-blur-sm"
            onClick={() => void arrangeBranches()}
          >
            <GitBranch className="size-3.5 opacity-80" />
            {t("relationView.branchLayout")}
          </Button>
        </div>
      )}
    </div>
  );
}
