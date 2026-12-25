import {
  memo,
  useContext,
  useMemo,
  type MouseEvent as ReactMouseEvent,
} from "react";
import { RELATION_TYPES, type RelationType } from "@thinking/core";
import { type NodeProps, type Node } from "@xyflow/react";
import { ChevronDown, ChevronRight } from "lucide-react";
import type { SectionNodeData } from "../adapter/projector";
import { dispatch } from "../../../app/commands";
import { describeCommandError } from "../../../app/command-result";
import { useI18n } from "../../../i18n";
import { useCanvasUI } from "../../../state/canvas-ui";
import { relationTypeLabelKey } from "../../knowledge/object-type-meta";
import { relationColor } from "../routing/edge-style";
import { recordCanvasNodeRender } from "../debug/canvas-perf";
import { SectionFocusContext } from "../section-focus-context";
import { cn } from "@/lib/utils";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

function countItems(
  counts: Record<RelationType, number>,
): Array<{ type: RelationType; count: number }> {
  return RELATION_TYPES.map((type) => ({ type, count: counts[type] })).filter(
    (item) => item.count > 0,
  );
}

function SectionNodeComponent({
  data,
  selected,
}: NodeProps<Node<SectionNodeData, "section">>) {
  recordCanvasNodeRender("section");
  const { t } = useI18n();
  const setLastError = useCanvasUI((s) => s.setLastError);
  const toggleFocusedSection = useCanvasUI((s) => s.toggleFocusedSection);
  const sectionFocus = useContext(SectionFocusContext);
  const isFocusedSection =
    sectionFocus.active && sectionFocus.focusedSectionId === data.sectionId;
  const isConnectedSection =
    sectionFocus.active && sectionFocus.relatedSectionIds.has(data.sectionId);
  const sectionFocusDimmed =
    sectionFocus.active && !isFocusedSection && !isConnectedSection;
  const summary = data.relationSummary;
  const internalItems = useMemo(
    () => countItems(summary.internal),
    [summary.internal],
  );
  const boundaryItems = useMemo(
    () => countItems(summary.boundary),
    [summary.boundary],
  );

  async function toggleCollapsed(event: ReactMouseEvent) {
    event.stopPropagation();
    const result = await dispatch({
      type: "update_section",
      sectionId: data.sectionId,
      expectedRevision: data.sectionRevision,
      patch: { collapsed: !data.collapsed },
    });
    if (!result.ok) {
      setLastError(describeCommandError(result.error));
      if (result.error.code === "REVISION_CONFLICT") {
        useCanvasUI.getState().bumpDataVersion();
      }
    }
  }

  const internalBreakdown =
    internalItems
      .map(({ type, count }) => `${t(relationTypeLabelKey(type))} ${count}`)
      .join(" · ") || t("section.noRelations");
  const boundaryBreakdown =
    boundaryItems
      .map(({ type, count }) => `${t(relationTypeLabelKey(type))} ${count}`)
      .join(" · ") || t("section.noRelations");

  return (
    <div
      className={cn(
        "h-full w-full rounded-xl border px-3.5 py-3 shadow-none transition-[opacity,filter] duration-150",
        data.collapsed ? "bg-muted/55" : "bg-muted/40",
        isFocusedSection ? "border-primary/60 ring-2 ring-primary/15" : "border-border/80",
        isConnectedSection && "border-primary/40 ring-1 ring-primary/10",
        selected && "outline outline-1.5 outline-offset-2 outline-primary/35",
        sectionFocusDimmed &&
          !selected &&
          "opacity-45 saturate-50",
      )}
    >
      <div className="flex min-w-0 items-center gap-2">
        <span
          className="size-1.5 shrink-0 rounded-full opacity-75"
          style={{ background: data.color ?? "var(--muted-foreground)" }}
          aria-hidden
        />
        <div className="min-w-0 flex-1 truncate text-xs font-semibold tracking-tight text-muted-foreground">
          {data.title}
        </div>
        {summary.cardCount > 0 && (
          <Tooltip>
            <TooltipTrigger asChild>
              <div className="nodrag nopan flex shrink-0 cursor-default items-center gap-1 text-[0.58rem] text-muted-foreground">
                <span className="rounded-md bg-card/65 px-1.5 py-0.5">
                  {t("section.cardCount", { count: summary.cardCount })}
                </span>
                {summary.internalTotal > 0 && (
                  <span className="rounded-md bg-card/55 px-1.5 py-0.5">
                    {t("section.internalRelations", {
                      count: summary.internalTotal,
                    })}
                  </span>
                )}
                {summary.boundaryTotal > 0 && (
                  <button
                    type="button"
                    aria-pressed={isFocusedSection}
                    aria-label={t("section.focusRelations")}
                    title={t(
                      isFocusedSection
                        ? "section.clearFocus"
                        : "section.focusRelations",
                    )}
                    onPointerDown={(event) => event.stopPropagation()}
                    onClick={(event) => {
                      event.stopPropagation();
                      toggleFocusedSection(data.sectionId);
                    }}
                    className={cn(
                      "nodrag nopan rounded-md border border-border/60 bg-card/80 px-1.5 py-0.5 text-foreground/75 transition-colors hover:border-primary/40 hover:text-foreground",
                      isFocusedSection &&
                        "border-primary/50 bg-primary/10 text-primary",
                    )}
                  >
                    {t("section.boundaryRelations", {
                      count: summary.boundaryTotal,
                    })}
                  </button>
                )}
              </div>
            </TooltipTrigger>
            <TooltipContent side="bottom" className="max-w-64">
              <div className="grid gap-1 text-xs">
                <span className="font-medium">
                  {t("section.relationsTooltip")}
                </span>
                <span>
                  {t("section.internalBreakdown", {
                    breakdown: internalBreakdown,
                  })}
                </span>
                <span>
                  {t("section.boundaryBreakdown", {
                    breakdown: boundaryBreakdown,
                  })}
                </span>
                {summary.boundaryTotal > 0 && (
                  <span className="text-muted-foreground">
                    {t("section.boundaryRegionCount", {
                      count: summary.boundaryRegionCount,
                    })}
                  </span>
                )}
              </div>
            </TooltipContent>
          </Tooltip>
        )}
        <button
          type="button"
          aria-label={t(
            data.collapsed ? "section.expand" : "section.collapse",
          )}
          title={t(data.collapsed ? "section.expand" : "section.collapse")}
          aria-expanded={!data.collapsed}
          className="nodrag nopan grid size-5 shrink-0 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-card/80 hover:text-foreground"
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => void toggleCollapsed(event)}
        >
          {data.collapsed ? (
            <ChevronRight className="size-3.5" />
          ) : (
            <ChevronDown className="size-3.5" />
          )}
        </button>
      </div>

      {data.collapsed && summary.cardCount > 0 && (
        <div className="nodrag nopan mt-2.5 grid gap-1.5 rounded-lg border border-dashed border-border/70 bg-card/55 p-2 text-[0.6rem] text-muted-foreground">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-medium text-foreground/75">
              {t("section.collapsedHidden", { count: summary.cardCount })}
            </span>
            {summary.internalTotal > 0 && (
              <span>
                {t("section.internalRelations", {
                  count: summary.internalTotal,
                })}
              </span>
            )}
            {summary.boundaryTotal > 0 && (
              <span>
                {t("section.boundaryRelations", {
                  count: summary.boundaryTotal,
                })}
              </span>
            )}
          </div>
          {internalItems.length > 0 && (
            <div className="flex flex-wrap items-center gap-1">
              <span className="text-[0.55rem] tracking-wide uppercase opacity-70">
                {t("section.internalLabel")}
              </span>
              {internalItems.map(({ type, count }) => (
                <span
                  key={type}
                  className="inline-flex items-center gap-1 rounded bg-muted/70 px-1 py-0.5 text-foreground/75"
                >
                  <span
                    className="size-1.5 rounded-full"
                    style={{ backgroundColor: relationColor(type) }}
                    aria-hidden
                  />
                  <span>{t(relationTypeLabelKey(type))}</span>
                  <span className="tabular-nums opacity-70">{count}</span>
                </span>
              ))}
            </div>
          )}
          {boundaryItems.length > 0 && (
            <div className="flex flex-wrap items-center gap-1">
              <span className="text-[0.55rem] tracking-wide uppercase opacity-70">
                {t("section.boundaryLabel")}
              </span>
              {boundaryItems.map(({ type, count }) => (
                <span
                  key={type}
                  className="inline-flex items-center gap-1 rounded border border-border/60 bg-card/85 px-1 py-0.5 text-foreground/80"
                >
                  <span
                    className="size-1.5 rounded-full"
                    style={{ backgroundColor: relationColor(type) }}
                    aria-hidden
                  />
                  <span>{t(relationTypeLabelKey(type))}</span>
                  <span className="tabular-nums opacity-70">{count}</span>
                </span>
              ))}
              <span className="text-[0.55rem] opacity-70">
                {t("section.boundaryRegionCount", {
                  count: summary.boundaryRegionCount,
                })}
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export const SectionNode = memo(SectionNodeComponent);
