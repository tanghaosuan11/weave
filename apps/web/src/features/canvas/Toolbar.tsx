import {
  DEFAULT_CARD_HEIGHT,
  DEFAULT_CARD_WIDTH,
  findPlacementPosition,
  type KnowledgeObjectType,
} from "@thinking/core";
import {
  Languages,
  PanelRightClose,
  PanelRightOpen,
  Redo2,
  Undo2,
} from "lucide-react";
import { dispatch, undo, redo } from "../../app/commands";
import { describeCommandError } from "../../app/command-result";
import { useCanvasUI } from "../../state/canvas-ui";
import { LOCALES, useI18n } from "../../i18n";
import { useBoardSnapshot } from "./hooks/use-board-snapshot";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

const OBJECT_TYPES: KnowledgeObjectType[] = [
  "note",
  "question",
  "claim",
  "evidence",
  "fact",
  "hypothesis",
  "conclusion",
];

export function Toolbar() {
  const { t, locale, setLocale } = useI18n();
  const workspaceId = useCanvasUI((s) => s.workspaceId);
  const boardId = useCanvasUI((s) => s.activeBoardId);
  const { snapshot } = useBoardSnapshot(boardId);
  const selectedPlacementIds = useCanvasUI((s) => s.selectedPlacementIds);
  const selectedSectionIds = useCanvasUI((s) => s.selectedSectionIds);
  const setEditingObject = useCanvasUI((s) => s.setEditingObject);
  const setLastError = useCanvasUI((s) => s.setLastError);
  const discussionOpen = useCanvasUI((s) => s.discussionOpen);
  const setDiscussionOpen = useCanvasUI((s) => s.setDiscussionOpen);

  const selectedPlacement =
    snapshot && selectedPlacementIds[0]
      ? snapshot.placements.find((p) => p.placement.id === selectedPlacementIds[0])
      : undefined;
  const selectedSection =
    snapshot && selectedSectionIds[0]
      ? snapshot.sections.find((s) => s.id === selectedSectionIds[0])
      : undefined;

  async function createCard(type: KnowledgeObjectType) {
    if (!workspaceId || !boardId || !snapshot) return;
    const existingRects = [
      ...snapshot.placements.map((p) => ({
        x: p.placement.x,
        y: p.placement.y,
        width: p.placement.width,
        height: p.placement.height,
      })),
      ...snapshot.sections.map((s) => ({
        x: s.x,
        y: s.y,
        width: s.width,
        height: s.height,
      })),
    ];
    const size = { width: DEFAULT_CARD_WIDTH, height: DEFAULT_CARD_HEIGHT };
    const position = findPlacementPosition({
      preferredPosition: { x: 120, y: 120 },
      size,
      existingRects,
    });

    const details =
      type === "evidence"
        ? {
            kind: "evidence" as const,
            evidence: { sourceKind: "other" as const },
          }
        : { kind: "none" as const };

    const result = await dispatch({
      type: "create_object_and_place",
      workspaceId,
      boardId,
      input: {
        type,
        title: t("toolbar.newObjectTitle", { type }),
        body: "",
        details,
      },
      rect: { ...position, ...size },
    });
    if (!result.ok) {
      setLastError(describeCommandError(result.error));
      return;
    }
    const objectId =
      result.value.result &&
      typeof result.value.result === "object" &&
      result.value.result !== null &&
      "objectId" in result.value.result
        ? String((result.value.result as { objectId: string }).objectId)
        : null;
    if (objectId) setEditingObject(objectId);
  }

  async function createSection() {
    if (!boardId || !snapshot) return;
    const existingRects = snapshot.placements.map((p) => ({
      x: p.placement.x,
      y: p.placement.y,
      width: p.placement.width,
      height: p.placement.height,
    }));
    const size = { width: 480, height: 320 };
    const position = findPlacementPosition({
      preferredPosition: { x: 80, y: 80 },
      size,
      existingRects,
    });
    const result = await dispatch({
      type: "create_section",
      boardId,
      title: t("toolbar.sectionDefaultTitle"),
      rect: { ...position, ...size },
      color: "#2f6f5e",
    });
    if (!result.ok) setLastError(describeCommandError(result.error));
  }

  async function doUndo() {
    if (!workspaceId) return;
    const result = await undo(workspaceId);
    if (!result.ok) setLastError(describeCommandError(result.error));
  }

  async function doRedo() {
    if (!workspaceId) return;
    const result = await redo(workspaceId);
    if (!result.ok) setLastError(describeCommandError(result.error));
  }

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

  function editSelected() {
    if (selectedPlacement) setEditingObject(selectedPlacement.object.id);
  }

  return (
    <header className="flex items-center justify-between gap-3 border-b border-border/80 bg-card/75 px-4 py-2.5 backdrop-blur-md">
      <div className="min-w-[9rem]">
        <div className="text-lg leading-none font-semibold tracking-tight">
          {t("app.brand")}
        </div>
        <div className="mt-0.5 text-xs text-muted-foreground">
          {t("app.brandSub")}
        </div>
      </div>

      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
        {OBJECT_TYPES.map((type) => (
          <Button
            key={type}
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void createCard(type)}
          >
            {t("toolbar.newObject", { type })}
          </Button>
        ))}
        <Button type="button" variant="secondary" size="sm" onClick={() => void createSection()}>
          {t("toolbar.addSection")}
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={editSelected}
          disabled={!selectedPlacement}
        >
          {t("toolbar.edit")}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void toggleSectionCollapse()}
          disabled={!selectedSection}
        >
          {t("toolbar.toggleSection")}
        </Button>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void assignSelectedToSection()}
              disabled={!selectedPlacement || !selectedSection}
            >
              {t("toolbar.assignSection")}
            </Button>
          </TooltipTrigger>
          <TooltipContent>{t("toolbar.assignSectionHint")}</TooltipContent>
        </Tooltip>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void leaveSection()}
          disabled={!selectedPlacement?.placement.sectionId}
        >
          {t("toolbar.leaveSection")}
        </Button>
        <Separator orientation="vertical" className="mx-1 h-6" />
        <Button type="button" variant="ghost" size="icon-sm" onClick={() => void doUndo()}>
          <Undo2 />
          <span className="sr-only">{t("toolbar.undo")}</span>
        </Button>
        <Button type="button" variant="ghost" size="icon-sm" onClick={() => void doRedo()}>
          <Redo2 />
          <span className="sr-only">{t("toolbar.redo")}</span>
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={() => setDiscussionOpen(!discussionOpen)}
        >
          {discussionOpen ? <PanelRightClose /> : <PanelRightOpen />}
          <span className="sr-only">
            {discussionOpen ? t("toolbar.hideAi") : t("toolbar.showAi")}
          </span>
        </Button>
        <Select
          value={locale}
          onValueChange={(value) => {
            if (value === "en" || value === "zh") setLocale(value);
          }}
        >
          <SelectTrigger size="sm" className="w-[7.5rem]" aria-label={t("toolbar.locale")}>
            <Languages className="size-3.5 opacity-70" />
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {LOCALES.map((code) => (
              <SelectItem key={code} value={code}>
                {code === "zh" ? t("locale.zh") : t("locale.en")}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </header>
  );
}
