import { useContext, useMemo, useState } from "react";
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
import { CanvasGestureContext } from "../gesture-context";
import type { RoutedRelationData } from "../routing/apply-routes";
import {
  pathMidpoint,
  pointsToRoundedPath,
} from "../routing/path-simplifier";
import {
  REVIEW_FINDING_ICON,
  reviewFindingLabelKey,
} from "../../review/review-finding-meta";
import { relationTypeLabelKey } from "../../knowledge/object-type-meta";
import {
  relationColor,
  relationLineStyle,
} from "../routing/edge-style";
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

export function RelationEdge({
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
  markerEnd,
  selected,
}: EdgeProps<Edge<RoutedRelationData>>) {
  const { t } = useI18n();
  const [traceOpen, setTraceOpen] = useState(false);
  const setSelection = useCanvasUI((s) => s.setSelection);
  const requestFocusPlacements = useCanvasUI((s) => s.requestFocusPlacements);
  const hoveredPlacementId = useCanvasUI((s) => s.hoveredPlacementId);
  const hoveredEdgeId = useCanvasUI((s) => s.hoveredEdgeId);
  const selectionIncident = useCanvasUI(
    (s) =>
      s.selectedPlacementIds.includes(source) ||
      s.selectedPlacementIds.includes(target),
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
  const activeGestureNodeIds = useContext(CanvasGestureContext);
  const relationPresentation = useContext(RelationPresentationContext);
  const sectionFocus = useContext(SectionFocusContext);
  const following =
    activeGestureNodeIds.has(source) || activeGestureNodeIds.has(target);
  const edgeHovered = hoveredEdgeId === id;
  const incident =
    hoveredPlacementId === source || hoveredPlacementId === target;
  const dimmed =
    hoveredPlacementId !== null && !incident && !selected && !edgeHovered;
  const relationType = data?.relationType ?? "related_to";
  const edgePresentation = resolveEdgePresentation(
    relationPresentation,
    { id, source, target, relationType },
    hoveredPlacementId,
    Boolean(data?.draftChange),
  );
  const sectionRole = sectionFocus.active
    ? sectionFocus.edgeRoles.get(id)
    : undefined;
  const densityStyle = resolveEdgeDensityStyle({
    density: edgeDensityForViewMode(
      relationPresentation.edgeDensity,
      relationPresentation.mode,
    ),
    state: sectionRole ? "focus" : edgePresentation,
    prioritized:
      selected ||
      edgeHovered ||
      incident ||
      selectionIncident ||
      Boolean(data?.draftChange),
  });
  const focusMode = relationPresentation.mode === "focus";
  const symmetric = relationType === "related_to";
  const relationLine = relationLineStyle(relationType);
  const strokeColor = data?.draftChange
    ? "var(--primary)"
    : relationColor(relationType);
  const baseOpacity =
    sectionRole === "boundary"
      ? 0.98
      : sectionRole === "internal"
        ? 0.74
        : edgePresentation === "focus"
          ? 0.95
          : focusMode
            ? symmetric
              ? 0.5
              : 0.68
            : symmetric
              ? 0.46
              : 0.82;
  const opacity =
    (dimmed
      ? 0.16
      : selected || edgeHovered
        ? 1
        : incident
          ? 0.95
          : data?.routeDegraded
            ? 0.5
            : baseOpacity) * densityStyle.opacityScale;
  const baseStrokeWidth =
    sectionRole === "boundary"
      ? Math.max(1.35, relationLine.width + 0.2)
      : sectionRole === "internal"
        ? Math.max(1.05, relationLine.width)
        : edgePresentation === "focus"
          ? relationLine.width + 0.1
          : focusMode
            ? Math.max(0.95, relationLine.width * 0.92)
            : relationLine.width;
  const strokeWidth =
    (selected
      ? Math.max(1.8, baseStrokeWidth + 0.45)
      : edgeHovered
        ? Math.max(1.65, baseStrokeWidth + 0.35)
        : incident
          ? baseStrokeWidth + 0.2
          : data?.routeDegraded
            ? Math.max(0.8, baseStrokeWidth * 0.8)
            : baseStrokeWidth) * densityStyle.widthScale;
  const showLabel =
    !data?.draftChange &&
    !dimmed &&
    (selected ||
      edgeHovered ||
      (focusMode &&
        relationType !== "related_to" &&
        relationPresentation.edgeDensity === "full"));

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

  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        markerEnd={markerEnd}
        vectorEffect="non-scaling-stroke"
        style={{
          stroke: strokeColor,
          strokeWidth: data?.draftChange ? 1.8 : strokeWidth,
          strokeDasharray: data?.draftChange
            ? "6 4"
            : data?.reviewStatus === "challenged"
              ? "5 4"
              : relationLine.dash,
          strokeLinecap: "round",
          strokeLinejoin: "round",
          opacity,
        }}
      />
      {showLabel && (
        <EdgeLabelRenderer>
          <div
            className="nodrag nopan pointer-events-none absolute z-10 max-w-64 -translate-x-1/2 -translate-y-1/2 rounded-md border border-border/70 bg-card/95 px-1.5 py-0.5 text-center text-[0.6rem] leading-snug text-muted-foreground shadow-sm backdrop-blur-sm"
            style={{
              transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
            }}
          >
            <span className="font-medium text-foreground">
              {t(relationTypeLabelKey(relationType))}
            </span>
            {selected && data?.statement && (
              <span className="mt-0.5 block line-clamp-2">
                {data.statement}
              </span>
            )}
            {selected && (
              <span className="nodrag nopan pointer-events-auto mt-0.5 flex flex-wrap items-center justify-center gap-1">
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
      {data?.draftChange && (
        <EdgeLabelRenderer>
          <div
            className="nodrag nopan pointer-events-none absolute rounded-full border border-dashed border-primary/30 bg-card/95 px-1.5 py-0.5 text-[0.58rem] text-primary/80"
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
                  className="inline-flex items-center gap-0.5 rounded-full border border-primary/20 bg-card px-1.5 py-0.5 text-[0.6rem] font-medium text-primary shadow-xs"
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
