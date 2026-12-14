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
          stroke: "color-mix(in oklch, var(--primary) 55%, transparent)",
          strokeWidth: 1.6,
          strokeDasharray: "6 4",
          strokeLinecap: "round",
          opacity: 0.85,
          pointerEvents: "none",
        }}
      />
      <EdgeLabelRenderer>
        <div
          className="nodrag nopan pointer-events-none absolute flex items-center gap-1 rounded-full border border-dashed border-primary/30 bg-card/95 px-2 py-0.5 text-[0.6rem] text-primary/80 shadow-xs"
          style={{
            transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
          }}
        >
          {data ? t(relationTypeLabelKey(data.relationType)) : null}
          <span className="text-[0.55rem] text-muted-foreground">
            {t("draftPreview.candidate")}
          </span>
        </div>
      </EdgeLabelRenderer>
    </>
  );
}
