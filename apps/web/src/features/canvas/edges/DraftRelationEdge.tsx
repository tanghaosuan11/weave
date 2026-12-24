import {
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  type Edge,
  type EdgeProps,
} from "@xyflow/react";
import { useI18n } from "../../../i18n";
import { relationTypeLabelKey } from "../../knowledge/object-type-meta";
import type { DraftRelationEdgeData } from "../draft-preview";

export function DraftRelationEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  data,
}: EdgeProps<Edge<DraftRelationEdgeData>>) {
  const { t } = useI18n();
  const [path, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
    curvature: 0.22,
  });

  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        style={{
          stroke: "var(--canvas-selection)",
          strokeWidth: 1.6,
          strokeDasharray: "6 4",
          strokeLinecap: "round",
          opacity: 0.72,
          pointerEvents: "none",
        }}
      />
      <EdgeLabelRenderer>
        <div
          className="nodrag nopan pointer-events-none absolute flex items-center gap-1 rounded-md border border-dashed border-[color:var(--canvas-selection)] bg-card/92 px-2 py-0.5 text-[0.6rem] text-[color:var(--canvas-selection)] backdrop-blur-[2px]"
          style={{
            transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
          }}
        >
          {data ? t(relationTypeLabelKey(data.relationType)) : null}
          <span className="text-[0.55rem] text-[color:var(--card-meta)]">
            {t("draftPreview.candidate")}
          </span>
        </div>
      </EdgeLabelRenderer>
    </>
  );
}
