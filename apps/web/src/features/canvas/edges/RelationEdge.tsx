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
import { relationTypeLabelKey } from "../../knowledge/object-type-meta";
import { useI18n } from "../../../i18n";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export function RelationEdge({
  id,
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
  const routePoints = data?.routePoints;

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

  const label = data?.relationType
    ? t(relationTypeLabelKey(data.relationType))
    : "";

  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        markerEnd={markerEnd}
        style={{
          stroke: selected
            ? "color-mix(in oklch, var(--primary) 58%, var(--muted-foreground))"
            : "color-mix(in oklch, var(--muted-foreground) 38%, transparent)",
          strokeWidth: selected ? 1.55 : 1.15,
          strokeLinecap: "round",
          strokeLinejoin: "round",
          opacity: data?.routeDegraded ? 0.7 : 0.9,
        }}
      />
      <EdgeLabelRenderer>
        <div
          className="nodrag nopan absolute"
          style={{
            transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
          }}
        >
          {label ? (
            <Badge
              variant="secondary"
              className={cn(
                "pointer-events-none rounded-full px-1.5 py-0 text-[0.62rem] font-medium tracking-wide transition-opacity",
                selected ? "opacity-100" : "opacity-0",
              )}
            >
              {label}
            </Badge>
          ) : null}
        </div>
      </EdgeLabelRenderer>
    </>
  );
}
