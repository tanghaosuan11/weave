import { useMemo, useState } from "react";
import {
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  type EdgeProps,
  type Edge,
} from "@xyflow/react";
import type { RelationReviewStatus } from "@thinking/core";
import { Check, LoaderCircle, ShieldAlert } from "lucide-react";
import type { RoutedRelationData } from "../routing/apply-routes";
import {
  pathMidpoint,
  pointsToRoundedPath,
} from "../routing/path-simplifier";
import {
  relationReviewStatusKey,
  relationTypeLabelKey,
} from "../../knowledge/object-type-meta";
import {
  REVIEW_FINDING_ICON,
  reviewFindingLabelKey,
} from "../../review/review-finding-meta";
import { useReviewLens } from "../../review/review-lens";
import { useI18n } from "../../../i18n";
import { dispatch } from "../../../app/commands";
import { describeCommandError } from "../../../app/command-result";
import { useCanvasUI } from "../../../state/canvas-ui";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
  const setLastError = useCanvasUI((s) => s.setLastError);
  const bumpDataVersion = useCanvasUI((s) => s.bumpDataVersion);
  const setSelection = useCanvasUI((s) => s.setSelection);
  const requestFocusPlacements = useCanvasUI((s) => s.requestFocusPlacements);
  const lensReview = useReviewLens((s) => s.review);
  const lensVisible = useReviewLens((s) => s.visible);
  const dismissedFindings = useReviewLens((s) => s.dismissed);
  const [saving, setSaving] = useState(false);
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

  async function review(status: RelationReviewStatus) {
    if (!data || saving || data.reviewStatus === status) return;
    setSaving(true);
    try {
      const result = await dispatch({
        type: "update_relation",
        relationId: data.relationId,
        expectedRevision: data.relationRevision,
        patch: { reviewStatus: status },
      });
      if (!result.ok) {
        setLastError(describeCommandError(result.error));
        if (result.error.code === "REVISION_CONFLICT") {
          bumpDataVersion();
        }
      }
    } finally {
      setSaving(false);
    }
  }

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
          strokeDasharray:
            data?.reviewStatus === "challenged" ? "5 4" : undefined,
          strokeLinecap: "round",
          strokeLinejoin: "round",
          opacity: data?.routeDegraded ? 0.7 : 0.9,
        }}
      />
      {selected && data && (
        <EdgeLabelRenderer>
          <div
            className="nodrag nopan pointer-events-auto absolute"
            style={{
              transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
            }}
            onMouseDown={(event) => event.stopPropagation()}
            onClick={(event) => event.stopPropagation()}
          >
            <div className="w-56 rounded-xl border border-border bg-card p-2 text-card-foreground shadow-md">
              <div className="flex items-center gap-1.5">
                <Badge
                  variant="secondary"
                  className="h-auto rounded px-1.5 py-0 text-[0.62rem] font-medium"
                >
                  {t(relationTypeLabelKey(data.relationType))}
                </Badge>
                <Badge
                  variant={
                    data.reviewStatus === "challenged"
                      ? "destructive"
                      : data.reviewStatus === "endorsed"
                        ? "default"
                        : "secondary"
                  }
                  className="h-auto rounded px-1.5 py-0 text-[0.62rem] font-medium"
                >
                  {t(relationReviewStatusKey(data.reviewStatus))}
                </Badge>
              </div>
              {data.statement && (
                <p className="mt-1 line-clamp-2 text-[0.65rem] leading-relaxed text-muted-foreground">
                  {data.statement}
                </p>
              )}
              <div className="mt-1.5 flex justify-end gap-1">
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  className="rounded-md"
                  disabled={saving || data.reviewStatus === "endorsed"}
                  onClick={() => void review("endorsed")}
                >
                  {saving ? (
                    <LoaderCircle
                      data-icon="inline-start"
                      className="animate-spin"
                    />
                  ) : (
                    <Check data-icon="inline-start" />
                  )}
                  {t("relation.review.endorse")}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  className="rounded-md"
                  disabled={saving || data.reviewStatus === "challenged"}
                  onClick={() => void review("challenged")}
                >
                  <ShieldAlert data-icon="inline-start" />
                  {t("relation.review.challenge")}
                </Button>
              </div>
            </div>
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
