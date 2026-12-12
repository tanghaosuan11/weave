import {
  BoxSelect,
  ChevronsDownUp,
  Link2Off,
  Paperclip,
} from "lucide-react";
import { dispatch } from "../../app/commands";
import { describeCommandError } from "../../app/command-result";
import { useCanvasUI } from "../../state/canvas-ui";
import { useI18n } from "../../i18n";
import { useBoardSnapshot } from "./hooks/use-board-snapshot";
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
  const { snapshot } = useBoardSnapshot(boardId);
  const selectedPlacementIds = useCanvasUI((s) => s.selectedPlacementIds);
  const selectedSectionIds = useCanvasUI((s) => s.selectedSectionIds);
  const setEditingObject = useCanvasUI((s) => s.setEditingObject);
  const setLastError = useCanvasUI((s) => s.setLastError);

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

  return (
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
  );
}
