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
    // Keep obstacle-safe waypoints, render soft elbows instead of hard 90°s.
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
      curvature: 0.25,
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
          strokeWidth: selected ? 1.7 : 1.25,
          opacity: data?.routeDegraded ? 0.7 : 0.92,
        }}
      />
      <EdgeLabelRenderer>
        <div
          className="relation-edge-label nodrag nopan"
          style={{
            transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
          }}
        >
          {label}
        </div>
      </EdgeLabelRenderer>
    </>
  );
}
