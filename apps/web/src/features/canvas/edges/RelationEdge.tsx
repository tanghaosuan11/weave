import {
  BaseEdge,
  EdgeLabelRenderer,
  getSmoothStepPath,
  type EdgeProps,
  type Edge,
} from "@xyflow/react";
import type { RoutedRelationData } from "../routing/apply-routes";
import {
  pathMidpoint,
  pointsToSvgPath,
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
    path = pointsToSvgPath(routePoints);
    const mid = pathMidpoint(routePoints);
    labelX = mid.x;
    labelY = mid.y;
  } else {
    [path, labelX, labelY] = getSmoothStepPath({
      sourceX,
      sourceY,
      targetX,
      targetY,
      sourcePosition,
      targetPosition,
      borderRadius: 8,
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
          strokeWidth: selected ? 1.85 : 1.35,
          opacity: data?.routeDegraded ? 0.75 : 1,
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
