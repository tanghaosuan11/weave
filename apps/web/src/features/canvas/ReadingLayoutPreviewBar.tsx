import type { Dispatch, SetStateAction } from "react";
import type { BoardSnapshot } from "@thinking/core";
import { Check, Eye, X } from "lucide-react";
import { useI18n } from "../../i18n";
import { useCanvasUI } from "../../state/canvas-ui";
import { applyReadingLayoutPlan } from "./layout/apply-reading-layout-plan";
import type { BoardReadingLayoutPlan } from "./layout/board-reading-layout";
import { Button } from "@/components/ui/button";

interface ReadingLayoutPreviewBarProps {
  snapshot: BoardSnapshot;
  setSnapshot: Dispatch<SetStateAction<BoardSnapshot | null | undefined>>;
  refresh: () => Promise<void>;
}

export function ReadingLayoutPreviewBar({
  snapshot,
  setSnapshot,
  refresh,
}: ReadingLayoutPreviewBarProps) {
  const { t } = useI18n();
  const preview = useCanvasUI((s) => s.readingLayoutPreview);
  const clearPreview = useCanvasUI((s) => s.clearReadingLayoutPreview);
  const setLastError = useCanvasUI((s) => s.setLastError);
  const requestFocusPlacements = useCanvasUI(
    (s) => s.requestFocusPlacements,
  );
  const requestFitView = useCanvasUI((s) => s.requestFitView);

  if (!preview || preview.boardId !== snapshot.board.id) return null;

  async function apply() {
    if (!preview) return;
    const plan: BoardReadingLayoutPlan = {
      placements: new Map(Object.entries(preview.placements)),
      sections: new Map(Object.entries(preview.sections)),
      rootPlacementId: preview.rootPlacementId,
      bounds: preview.bounds,
    };
    const result = await applyReadingLayoutPlan({
      snapshot,
      plan,
      focusPlacementIds: [preview.rootPlacementId],
      setSnapshot,
      refresh,
      setLastError,
      requestFocusPlacements,
      moveFailedMessage: t("canvas.moveFailed"),
    });
    if (result === "failed") return;
    clearPreview();
    requestFocusPlacements([preview.rootPlacementId]);
    requestFitView();
  }

  return (
    <div className="pointer-events-auto absolute top-24 left-3 z-20 flex items-center gap-2 rounded-lg border border-primary/30 bg-card/95 px-2.5 py-1.5 text-xs shadow-sm backdrop-blur-sm">
      <Eye className="size-3.5 shrink-0 text-primary" />
      <span className="font-medium">
        {t("canvas.readingLayoutPreview")}
      </span>
      <span className="text-[0.62rem] text-muted-foreground">
        {t("canvas.readingLayoutPreviewHint")}
      </span>
      <Button
        type="button"
        size="xs"
        className="h-6 gap-1 rounded-md px-1.5 text-[0.62rem]"
        onClick={() => void apply()}
      >
        <Check className="size-3" />
        {t("relationView.applyLayout")}
      </Button>
      <button
        type="button"
        aria-label={t("relationView.cancelPreview")}
        title={t("relationView.cancelPreview")}
        className="grid size-6 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
        onClick={() => clearPreview()}
      >
        <X className="size-3" />
      </button>
    </div>
  );
}
