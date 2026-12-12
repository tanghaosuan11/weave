import {
  DEFAULT_CARD_HEIGHT,
  DEFAULT_CARD_WIDTH,
  RELATION_TYPES,
  findPlacementPosition,
  type KnowledgeObjectType,
} from "@thinking/core";
import { dispatch, undo, redo } from "../../app/commands";
import { useCanvasUI } from "../../state/canvas-ui";
import { useBoardSnapshot } from "./hooks/use-board-snapshot";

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
  const workspaceId = useCanvasUI((s) => s.workspaceId);
  const boardId = useCanvasUI((s) => s.activeBoardId);
  const snapshot = useBoardSnapshot(boardId);
  const pendingRelationType = useCanvasUI((s) => s.pendingRelationType);
  const setPendingRelationType = useCanvasUI((s) => s.setPendingRelationType);
  const selectedPlacementIds = useCanvasUI((s) => s.selectedPlacementIds);
  const selectedSectionIds = useCanvasUI((s) => s.selectedSectionIds);
  const setEditingObject = useCanvasUI((s) => s.setEditingObject);
  const setLastError = useCanvasUI((s) => s.setLastError);
  const discussionOpen = useCanvasUI((s) => s.discussionOpen);
  const setDiscussionOpen = useCanvasUI((s) => s.setDiscussionOpen);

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
        title: `New ${type}`,
        body: "",
        details,
      },
      rect: { ...position, ...size },
    });
    if (!result.ok) {
      setLastError(result.error.message);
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
      title: "Section",
      rect: { ...position, ...size },
      color: "#7a8f6a",
    });
    if (!result.ok) setLastError(result.error.message);
  }

  async function doUndo() {
    if (!workspaceId) return;
    const result = await undo(workspaceId);
    if (!result.ok) setLastError(result.error.message);
  }

  async function doRedo() {
    if (!workspaceId) return;
    const result = await redo(workspaceId);
    if (!result.ok) setLastError(result.error.message);
  }

  async function toggleSectionCollapse() {
    if (!snapshot || selectedSectionIds.length === 0) return;
    const section = snapshot.sections.find((s) => s.id === selectedSectionIds[0]);
    if (!section) return;
    const result = await dispatch({
      type: "update_section",
      sectionId: section.id,
      expectedRevision: section.revision,
      patch: { collapsed: !section.collapsed },
    });
    if (!result.ok) setLastError(result.error.message);
  }

  function editSelected() {
    if (!snapshot || selectedPlacementIds.length === 0) return;
    const item = snapshot.placements.find(
      (p) => p.placement.id === selectedPlacementIds[0],
    );
    if (item) setEditingObject(item.object.id);
  }

  return (
    <div className="toolbar">
      <div className="toolbar__brand">
        <span className="brand-mark">Weave</span>
        <span className="brand-sub">thinking workspace</span>
      </div>
      <div className="toolbar__group">
        {OBJECT_TYPES.map((type) => (
          <button key={type} type="button" onClick={() => void createCard(type)}>
            + {type}
          </button>
        ))}
        <button type="button" onClick={() => void createSection()}>
          + section
        </button>
      </div>
      <div className="toolbar__group">
        <label>
          Relation
          <select
            value={pendingRelationType}
            onChange={(e) =>
              setPendingRelationType(
                e.target.value as (typeof RELATION_TYPES)[number],
              )
            }
          >
            {RELATION_TYPES.map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
          </select>
        </label>
        <button type="button" onClick={editSelected} disabled={!selectedPlacementIds.length}>
          Edit
        </button>
        <button
          type="button"
          onClick={() => void toggleSectionCollapse()}
          disabled={!selectedSectionIds.length}
        >
          Toggle section
        </button>
        <button type="button" onClick={() => void doUndo()}>
          Undo
        </button>
        <button type="button" onClick={() => void doRedo()}>
          Redo
        </button>
        <button type="button" onClick={() => setDiscussionOpen(!discussionOpen)}>
          {discussionOpen ? "Hide AI" : "Show AI"}
        </button>
      </div>
    </div>
  );
}
