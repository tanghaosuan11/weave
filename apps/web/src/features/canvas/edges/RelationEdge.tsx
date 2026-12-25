import { memo, useContext, useMemo, useState } from "react";
import {
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  useInternalNode,
  type EdgeProps,
  type Edge,
} from "@xyflow/react";
import { History } from "lucide-react";
import { portPoint } from "../routing/ports";
import { relationCurvePath } from "../routing/curve-path";
import {
  curvePathMidpoint,
  curvePathToSvg,
} from "../routing/smooth-path";
import type { RoutedRelationData } from "../routing/apply-routes";
import {
  pathMidpoint,
  pointsToRoundedPath,
} from "../routing/path-simplifier";
import {
  REVIEW_FINDING_ICON,
  reviewFindingLabelKey,
} from "../../review/review-finding-meta";
import {
  isDirectedRelation,
  relationTypeLabelKey,
} from "../../knowledge/object-type-meta";
import { edgeLineStyle } from "../routing/edge-style";
import { recordCanvasEdgeRender } from "../debug/canvas-perf";
import { RelationPresentationContext } from "../relation-presentation-context";
import { SectionFocusContext } from "../section-focus-context";
import { resolveEdgePresentation } from "../presentation/relation-visibility";
import {
  edgeDensityForViewMode,
  resolveEdgeDensityStyle,
} from "../presentation/edge-density";
import { useReviewLens } from "../../review/review-lens";
import { useI18n } from "../../../i18n";
import { useCanvasUI } from "../../../state/canvas-ui";
import { SourceMessagesButton } from "../../provenance/SourceMessagesButton";
import { RelationDetailDialog } from "../../provenance/RelationDetailDialog";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

type InternalNode = NonNullable<ReturnType<typeof useInternalNode>>;

function liveNodeRect(node: InternalNode) {
  const width = node.measured?.width ?? node.width ?? 0;
  const height = node.measured?.height ?? node.height ?? 0;
  if (width <= 0 || height <= 0) return null;
  return {
    x: node.internals.positionAbsolute.x,
    y: node.internals.positionAbsolute.y,
    width,
    height,
  };
}

export function RelationEdgeComponent({
  id,
  source,
  target,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  data,
  selected,
}: EdgeProps<Edge<RoutedRelationData>>) {
  recordCanvasEdgeRender();
  const { t } = useI18n();
  const [traceOpen, setTraceOpen] = useState(false);
  const setSelection = useCanvasUI((s) => s.setSelection);
  const requestFocusPlacements = useCanvasUI((s) => s.requestFocusPlacements);
  const incidentHover = useCanvasUI(
    (s) => s.hoveredPlacementId === source || s.hoveredPlacementId === target,
  );
  const hasHoveredPlacement = useCanvasUI(
    (s) => s.hoveredPlacementId !== null,
  );
  const edgeHovered = useCanvasUI((s) => s.hoveredEdgeId === id);
  const selectionIncident = useCanvasUI(
    (s) =>
      s.selectedPlacementIds.includes(source) ||
      s.selectedPlacementIds.includes(target),
  );
  const hasSelection = useCanvasUI((s) => s.selectedPlacementIds.length > 0);
  const hasSelectedEdge = useCanvasUI((s) => s.hasSelectedEdge);
  const following = useCanvasUI(
    (s) =>
      s.activeGestureNodeIds.has(source) ||
      s.activeGestureNodeIds.has(target),
  );
  const lensReview = useReviewLens((s) => s.review);
  const lensVisible = useReviewLens((s) => s.visible);
  const dismissedFindings = useReviewLens((s) => s.dismissed);
  const routePoints = data?.routePoints;
  const routeCurve = data?.routeCurve;
  const sourceNode = useInternalNode(source);
  const targetNode = useInternalNode(target);
  const sourceRect = sourceNode ? liveNodeRect(sourceNode) : null;
  const targetRect = targetNode ? liveNodeRect(targetNode) : null;
  const ports = data?.ports;
  const sourcePortPoint =
    ports && sourceRect ? portPoint(sourceRect, ports.source) : null;
  const targetPortPoint =
    ports && targetRect ? portPoint(targetRect, ports.target) : null;
  const relationPresentation = useContext(RelationPresentationContext);
  const sectionFocus = useContext(SectionFocusContext);
  const relationType = data?.relationType ?? "related_to";
  const rawEdgePresentation = resolveEdgePresentation(
    relationPresentation,
    { id, source, target, relationType },
    incidentHover ? source : null,
    Boolean(data?.draftChange),
  );
  // In Overview, selecting a card reveals its immediate relations so the
  // selected state can emphasize related structure without switching modes.
  const edgePresentation =
    rawEdgePresentation === "hidden" &&
    relationPresentation.mode === "overview" &&
    (selectionIncident || selected) &&
    relationPresentation.enabledTypes.has(relationType)
      ? "normal"
      : rawEdgePresentation;
  const sectionRole = sectionFocus.active
    ? sectionFocus.edgeRoles.get(id)
    : undefined;
  const draftChange = Boolean(data?.draftChange);
  const densityStyle = resolveEdgeDensityStyle({
    density: edgeDensityForViewMode(
      relationPresentation.edgeDensity,
      relationPresentation.mode,
    ),
    state: sectionRole ? "focus" : edgePresentation,
    prioritized:
      selected ||
      edgeHovered ||
      incidentHover ||
      selectionIncident ||
      draftChange,
  });
  const focusMode = relationPresentation.mode === "focus";
  const symmetric = relationType === "related_to";

  // Current relation emphasis: selected edge, hovered edge, focus path root
  // edges, focused-section boundary, or relations incident to a selected card.
  const activeRelation =
    selected ||
    edgeHovered ||
    edgePresentation === "focus" ||
    sectionRole === "boundary" ||
    selectionIncident;
  const dimmedByHover =
    hasHoveredPlacement &&
    !incidentHover &&
    !selected &&
    !edgeHovered &&
    edgePresentation !== "focus" &&
    sectionRole !== "boundary";
  const dimmedBySelection =
    hasSelection &&
    !selectionIncident &&
    !selected &&
    !edgeHovered &&
    edgePresentation !== "focus" &&
    sectionRole !== "boundary";
  const dimmedByEdgeSelection =
    hasSelectedEdge &&
    !selected &&
    !edgeHovered &&
    edgePresentation !== "focus" &&
    sectionRole !== "boundary";
  const dimmed = dimmedByHover || dimmedBySelection || dimmedByEdgeSelection;
  const lineStyle = edgeLineStyle(activeRelation || draftChange);
  const strokeColor = lineStyle.color;
  const baseOpacity =
    sectionRole === "boundary"
      ? 0.95
      : sectionRole === "internal"
        ? 0.6
        : activeRelation
          ? 1
          : focusMode
            ? symmetric
              ? 0.45
              : 0.55
            : symmetric
              ? 0.78
              : 0.95;
  const opacity =
    (dimmed
      ? 0.14
      : selected || edgeHovered
        ? 1
        : incidentHover
          ? 0.9
          : data?.routeDegraded
            ? 0.45
            : baseOpacity) * densityStyle.opacityScale;
  const strokeWidth = lineStyle.width * densityStyle.widthScale;
  const showPathLabel =
    relationPresentation.edgeDensity === "full" &&
    (edgePresentation === "focus" || sectionRole === "boundary");
  const showLabel =
    !draftChange &&
    !dimmed &&
    (selected || edgeHovered || showPathLabel);

  const lensFindings = useMemo(() => {
    if (!lensVisible || !lensReview || !data) return [];
    return lensReview.findings.filter(
      (finding) =>
        !dismissedFindings[finding.key] &&
        finding.targets.some(
          (target) =>
            target.kind === "relation" &&
            target.relationId === data.relationId,
        ),
    );
  }, [lensVisible, lensReview, dismissedFindings, data]);
  const LensIcon =
    lensFindings.length > 0
      ? REVIEW_FINDING_ICON[lensFindings[0]!.kind]
      : null;

  if (
    (sectionFocus.active &&
      !sectionRole &&
      relationPresentation.mode !== "overview") ||
    (edgePresentation === "hidden" && !sectionRole) ||
    densityStyle.hidden
  ) {
    return null;
  }

  let path: string;
  let labelX: number;
  let labelY: number;

  if (!following && routeCurve && routeCurve.segments.length > 0) {
    path = curvePathToSvg(routeCurve);
    const mid = curvePathMidpoint(routeCurve);
    labelX = mid.x;
    labelY = mid.y;
  } else if (!following && routePoints && routePoints.length >= 2) {
    path = pointsToRoundedPath(routePoints, 20);
    const mid = pathMidpoint(routePoints);
    labelX = mid.x;
    labelY = mid.y;
  } else if (ports && sourcePortPoint && targetPortPoint) {
    const curve = relationCurvePath({
      source: sourcePortPoint,
      target: targetPortPoint,
      sourceSide: ports.source.side,
      targetSide: ports.target.side,
      bend: ports.bend,
    });
    path = curve.path;
    labelX = curve.labelX;
    labelY = curve.labelY;
  } else {
    [path, labelX, labelY] = getBezierPath({
      sourceX,
      sourceY,
      targetX,
      targetY,
      sourcePosition,
      targetPosition,
      curvature: 0.22,
    });
  }

  const directed = isDirectedRelation(relationType);
  const markerId = `weave-edge-arrow-${id.replace(/[^a-zA-Z0-9_-]/g, "_")}-${
    strokeColor === "var(--edge-active)" ? "active" : "default"
  }`;

  return (
    <>
      {directed && (
        <defs>
          <marker
            id={markerId}
            markerWidth="12"
            markerHeight="12"
            viewBox="-10 -10 20 20"
            markerUnits="strokeWidth"
            orient="auto-start-reverse"
            refX="0"
            refY="0"
          >
            <polyline
              points="-5,-4 0,0 -5,4 -5,-4"
              style={{ fill: strokeColor, stroke: strokeColor }}
              strokeWidth={1}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </marker>
        </defs>
      )}
      <BaseEdge
        id={id}
        path={path}
        markerEnd={directed ? `url(#${markerId})` : undefined}
        vectorEffect="non-scaling-stroke"
        style={{
          stroke: strokeColor,
          strokeWidth,
          strokeDasharray: draftChange
            ? "6 4"
            : data?.reviewStatus === "challenged"
              ? "5 4"
              : undefined,
          strokeLinecap: "round",
          strokeLinejoin: "round",
          opacity,
          transition:
            "stroke 150ms ease, stroke-width 150ms ease, opacity 150ms ease",
        }}
      />
      {showLabel && (
        <EdgeLabelRenderer>
          <div
            className={
              selected
                ? "nodrag nopan pointer-events-none absolute z-10 max-w-64 -translate-x-1/2 -translate-y-1/2 rounded-md border border-[color:var(--card-border)] bg-card/95 px-2 py-1 text-center text-[0.62rem] leading-snug text-[color:var(--card-meta)] shadow-sm backdrop-blur-sm"
                : "nodrag nopan pointer-events-none absolute z-10 max-w-64 -translate-x-1/2 -translate-y-1/2 rounded-md bg-card/90 px-1.5 py-0.5 text-center text-[0.62rem] leading-snug text-[color:var(--card-meta)] backdrop-blur-[2px]"
            }
            style={{
              transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
            }}
          >
            <span className="font-medium text-foreground/85">
              {t(relationTypeLabelKey(relationType))}
            </span>
            {selected && data?.statement && (
              <span className="mt-0.5 block line-clamp-2">
                {data.statement}
              </span>
            )}
            {selected && (
              <span className="nodrag nopan pointer-events-auto mt-1 flex flex-wrap items-center justify-center gap-1">
                {data?.sources && data.sources.length > 0 && (
                  <SourceMessagesButton
                    sources={data.sources}
                    variant="outline"
                    className="h-5 px-1 text-[0.55rem]"
                  />
                )}
                {data && (
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    className="h-5 px-1 text-[0.55rem]"
                    onClick={(event) => {
                      event.stopPropagation();
                      setTraceOpen(true);
                    }}
                  >
                    <History data-icon="inline-start" />
                    {t("trace.detail")}
                  </Button>
                )}
              </span>
            )}
          </div>
        </EdgeLabelRenderer>
      )}
      {draftChange && (
        <EdgeLabelRenderer>
          <div
            className="nodrag nopan pointer-events-none absolute rounded-md border border-dashed border-[color:var(--canvas-selection)] bg-card/92 px-1.5 py-0.5 text-[0.58rem] text-[color:var(--canvas-selection)] backdrop-blur-[2px]"
            style={{
              transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
            }}
          >
            {t("draftPreview.relationUpdate")}
          </div>
        </EdgeLabelRenderer>
      )}
      {!selected && data && LensIcon && lensFindings.length > 0 && (
        <EdgeLabelRenderer>
          <div
            className="nodrag nopan pointer-events-auto absolute"
            style={{
              transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
            }}
            onMouseDown={(event) => event.stopPropagation()}
            onClick={(event) => event.stopPropagation()}
          >
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  aria-label={t(reviewFindingLabelKey(lensFindings[0]!.kind))}
                  className="inline-flex items-center gap-0.5 rounded-full border border-[color:var(--card-border)] bg-card px-1.5 py-0.5 text-[0.6rem] font-medium text-[color:var(--card-meta)] shadow-xs hover:text-foreground"
                  onClick={() => {
                    setSelection([source, target]);
                    requestFocusPlacements([source, target]);
                  }}
                >
                  <LensIcon className="size-2.5" />
                  {lensFindings.length > 1 && <span>{lensFindings.length}</span>}
                </button>
              </TooltipTrigger>
              <TooltipContent className="max-w-64">
                <div className="grid gap-1">
                  {lensFindings.slice(0, 3).map((finding) => (
                    <p key={finding.key} className="text-xs leading-relaxed">
                      <span className="font-medium">
                        {t(reviewFindingLabelKey(finding.kind))}
                      </span>
                      : {finding.explanation}
                    </p>
                  ))}
                </div>
              </TooltipContent>
            </Tooltip>
          </div>
        </EdgeLabelRenderer>
      )}
      {data && (
        <RelationDetailDialog
          open={traceOpen}
          onOpenChange={setTraceOpen}
          relationId={data.relationId}
        />
      )}
    </>
  );
}

/**
 * React Flow memoizes its edge wrapper, and this boundary keeps the custom
 * edge content from re-rendering when unrelated wrappers/positions change.
 */
export const RelationEdge = memo(RelationEdgeComponent);
