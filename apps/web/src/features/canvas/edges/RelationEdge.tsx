import { useMemo } from "react";
import {
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  type EdgeProps,
  type Edge,
} from "@xyflow/react";
import type { RoutedRelationData } from "../routing/apply-routes";
import {
  pathMidpoint,
  pointsToRoundedPath,
} from "../routing/path-simplifier";
import {
  REVIEW_FINDING_ICON,
  reviewFindingLabelKey,
} from "../../review/review-finding-meta";
import { useReviewLens } from "../../review/review-lens";
import { useI18n } from "../../../i18n";
import { useCanvasUI } from "../../../state/canvas-ui";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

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
  const setSelection = useCanvasUI((s) => s.setSelection);
  const requestFocusPlacements = useCanvasUI((s) => s.requestFocusPlacements);
  const lensReview = useReviewLens((s) => s.review);
  const lensVisible = useReviewLens((s) => s.visible);
  const dismissedFindings = useReviewLens((s) => s.dismissed);
  const routePoints = data?.routePoints;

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

  let path: string;
  let labelX: number;
  let labelY: number;

  if (routePoints && routePoints.length >= 2) {
    path = pointsToRoundedPath(routePoints, 20);
    const mid = pathMidpoint(routePoints);
    labelX = mid.x;
    labelY = mid.y;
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
        style={{
          stroke: data?.draftChange
            ? "color-mix(in oklch, var(--primary) 58%, transparent)"
            : selected
              ? "color-mix(in oklch, var(--primary) 58%, var(--muted-foreground))"
              : "color-mix(in oklch, var(--muted-foreground) 38%, transparent)",
          strokeWidth: data?.draftChange ? 1.8 : selected ? 1.55 : 1.15,
          strokeDasharray: data?.draftChange
            ? "6 4"
            : data?.reviewStatus === "challenged"
              ? "5 4"
              : undefined,
          strokeLinecap: "round",
          strokeLinejoin: "round",
          opacity: data?.routeDegraded ? 0.7 : 0.9,
        }}
      />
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
    </>
  );
}
