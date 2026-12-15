import { useMemo, useState } from "react";
import { toast } from "sonner";
import {
  BoxSelect,
  ChevronsDownUp,
  GitCompare,
  Layers,
  Link2Off,
  Orbit,
  Paperclip,
} from "lucide-react";
import {
  CompareDialog,
  type CompareObject,
} from "../comparison/CompareDialog";
import { dispatch } from "../../app/commands";
import { describeCommandError } from "../../app/command-result";
import { useCanvasUI } from "../../state/canvas-ui";
import { useI18n } from "../../i18n";
import { useBoardSnapshot } from "./hooks/use-board-snapshot";
import {
  layoutEligiblePlacementIds,
  planBoardRelationLayout,
} from "./layout/board-relation-layout";
import type { RelationLayoutMode } from "./layout/relation-layout";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

/**
 * Floating selection actions near the canvas — keeps the top toolbar stable.
 */
export function CanvasContextBar() {
  const { t } = useI18n();
  const boardId = useCanvasUI((s) => s.activeBoardId);
  const { snapshot, setSnapshot, refresh } = useBoardSnapshot(boardId);
  const selectedPlacementIds = useCanvasUI((s) => s.selectedPlacementIds);
  const selectedSectionIds = useCanvasUI((s) => s.selectedSectionIds);
  const setEditingObject = useCanvasUI((s) => s.setEditingObject);
  const setLastError = useCanvasUI((s) => s.setLastError);
  const requestFocusPlacements = useCanvasUI(
    (s) => s.requestFocusPlacements,
  );
  const [compareOpen, setCompareOpen] = useState(false);

  const compareObjects = useMemo<CompareObject[]>(() => {
    if (!snapshot) return [];
    return selectedPlacementIds
      .map((id) =>
        snapshot.placements.find((item) => item.placement.id === id),
      )
      .filter((item): item is NonNullable<typeof item> => Boolean(item))
      .map(({ object }) => ({
        objectId: object.id,
        revision: object.revision,
        type: object.type,
        title: object.title,
        bodyExcerpt: object.body.text.slice(0, 2000),
      }));
  }, [snapshot, selectedPlacementIds]);
  const canCompare =
    compareObjects.length >= 2 && compareObjects.length <= 4;

  const layoutPlacementIds = useMemo(() => {
    if (!snapshot) return [];
    return layoutEligiblePlacementIds(
      snapshot.placements,
      selectedPlacementIds,
    );
  }, [snapshot, selectedPlacementIds]);
  const canLayout = layoutPlacementIds.length >= 2;

  const selectedPlacement =
    snapshot && selectedPlacementIds[0]
      ? snapshot.placements.find((p) => p.placement.id === selectedPlacementIds[0])
      : undefined;
  const selectedSection =
    snapshot && selectedSectionIds[0]
      ? snapshot.sections.find((s) => s.id === selectedSectionIds[0])
      : undefined;

  if (!selectedPlacement && !selectedSection) return null;

  async function toggleSectionCollapse() {
    if (!selectedSection) return;
    const result = await dispatch({
      type: "update_section",
      sectionId: selectedSection.id,
      expectedRevision: selectedSection.revision,
      patch: { collapsed: !selectedSection.collapsed },
    });
    if (!result.ok) setLastError(describeCommandError(result.error));
  }

  async function assignSelectedToSection() {
    if (!selectedPlacement || !selectedSection) return;
    if (selectedPlacement.placement.sectionId === selectedSection.id) return;
    const result = await dispatch({
      type: "assign_placement_to_section",
      placementId: selectedPlacement.placement.id,
      expectedRevision: selectedPlacement.placement.revision,
      sectionId: selectedSection.id,
    });
    if (!result.ok) setLastError(describeCommandError(result.error));
  }

  async function leaveSection() {
    if (!selectedPlacement?.placement.sectionId) return;
    const result = await dispatch({
      type: "assign_placement_to_section",
      placementId: selectedPlacement.placement.id,
      expectedRevision: selectedPlacement.placement.revision,
      sectionId: null,
    });
    if (!result.ok) setLastError(describeCommandError(result.error));
  }

  async function applyRelationLayout(mode: RelationLayoutMode) {
    if (!snapshot) return;
    const planned = planBoardRelationLayout({
      placements: snapshot.placements,
      relations: snapshot.relations,
      sections: snapshot.sections,
      selectedPlacementIds: layoutPlacementIds,
      mode,
    });
    if (!planned) {
      toast.info(t("canvas.layoutNoSpace"));
      return;
    }
    const moves = layoutPlacementIds.flatMap((id) => {
      const item = snapshot.placements.find(
        (entry) => entry.placement.id === id,
      );
      const next = planned.get(id);
      if (!item || !next) return [];
      if (
        next.x === item.placement.x &&
        next.y === item.placement.y
      ) {
        return [];
      }
      return [
        {
          placementId: id,
          expectedRevision: item.placement.revision,
          position: next,
        },
      ];
    });
    if (moves.length === 0) return;

    setSnapshot((previous) => {
      if (!previous) return previous;
      return {
        ...previous,
        placements: previous.placements.map((item) => {
          const next = planned.get(item.placement.id);
          if (!next) return item;
          return {
            ...item,
            placement: {
              ...item.placement,
              x: next.x,
              y: next.y,
            },
          };
        }),
      };
    });

    try {
      // Existing command schema accepts at most 200 moves per batch.
      for (let start = 0; start < moves.length; start += 200) {
        const result = await dispatch({
          type: "move_placements",
          moves: moves.slice(start, start + 200),
        });
        if (!result.ok) {
          setSnapshot(snapshot);
          setLastError(describeCommandError(result.error));
          if (result.error.code === "REVISION_CONFLICT") await refresh();
          return;
        }
      }
      // Dense boards may require shifting the rigid layout to free space;
      // follow the subgraph so the result is not applied off-screen.
      requestFocusPlacements(layoutPlacementIds);
    } catch {
      setSnapshot(snapshot);
      setLastError(t("canvas.moveFailed"));
      await refresh();
    }
  }

  return (
    <>
      <div
        className="absolute top-3 left-1/2 z-15 flex -translate-x-1/2 items-center gap-0.5 rounded-lg border border-border/70 bg-card/95 p-1 shadow-sm backdrop-blur-md"
        role="toolbar"
      >
      {selectedPlacement && (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={() => setEditingObject(selectedPlacement.object.id)}
            >
              <Paperclip />
              <span className="sr-only">{t("toolbar.attachments")}</span>
            </Button>
          </TooltipTrigger>
          <TooltipContent>{t("toolbar.attachments")}</TooltipContent>
        </Tooltip>
      )}
      {compareObjects.length > 0 && (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              aria-disabled={!canCompare}
              aria-label={
                canCompare
                  ? t("toolbar.compareCount", {
                      count: compareObjects.length,
                    })
                  : t("toolbar.compareRangeHint", {
                      count: compareObjects.length,
                    })
              }
              className={!canCompare ? "opacity-50" : undefined}
              onClick={() => {
                if (!canCompare) {
                  toast.info(
                    t("toolbar.compareRangeHint", {
                      count: compareObjects.length,
                    }),
                  );
                  return;
                }
                setCompareOpen(true);
              }}
            >
              <GitCompare />
              {t("toolbar.compareCount", {
                count: compareObjects.length,
              })}
            </Button>
          </TooltipTrigger>
          <TooltipContent>
            {canCompare
              ? t("toolbar.compare")
              : t("toolbar.compareRangeHint", {
                  count: compareObjects.length,
                })}
          </TooltipContent>
        </Tooltip>
      )}
      {canLayout && (
        <>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={t("toolbar.layoutLayered")}
                onClick={() => void applyRelationLayout("layered")}
              >
                <Layers />
                <span className="sr-only">{t("toolbar.layoutLayered")}</span>
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t("toolbar.layoutLayeredHint")}</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={t("toolbar.layoutRadial")}
                onClick={() => void applyRelationLayout("radial")}
              >
                <Orbit />
                <span className="sr-only">{t("toolbar.layoutRadial")}</span>
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t("toolbar.layoutRadialHint")}</TooltipContent>
          </Tooltip>
        </>
      )}
      {selectedSection && (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={() => void toggleSectionCollapse()}
            >
              <ChevronsDownUp />
              <span className="sr-only">{t("toolbar.toggleSection")}</span>
            </Button>
          </TooltipTrigger>
          <TooltipContent>{t("toolbar.toggleSection")}</TooltipContent>
        </Tooltip>
      )}
      {selectedPlacement && selectedSection && (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={() => void assignSelectedToSection()}
            >
              <BoxSelect />
              <span className="sr-only">{t("toolbar.assignSection")}</span>
            </Button>
          </TooltipTrigger>
          <TooltipContent>{t("toolbar.assignSectionHint")}</TooltipContent>
        </Tooltip>
      )}
      {selectedPlacement?.placement.sectionId && (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={() => void leaveSection()}
            >
              <Link2Off />
              <span className="sr-only">{t("toolbar.leaveSection")}</span>
            </Button>
          </TooltipTrigger>
          <TooltipContent>{t("toolbar.leaveSection")}</TooltipContent>
        </Tooltip>
      )}
      </div>
      {boardId && (
        <CompareDialog
          open={compareOpen}
          onOpenChange={setCompareOpen}
          boardId={boardId}
          objects={compareObjects}
        />
      )}
    </>
  );
}
