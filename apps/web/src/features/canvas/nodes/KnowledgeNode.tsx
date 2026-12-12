import { memo } from "react";
import { Handle, Position, type NodeProps, type Node } from "@xyflow/react";
import type { KnowledgeNodeData } from "../adapter/projector";
import { MarkdownPreview } from "../../knowledge/preview/MarkdownPreview";
import { useCanvasUI } from "../../../state/canvas-ui";
import { KnowledgeNodeEditor } from "./KnowledgeNodeEditor";

function KnowledgeNodeComponent({
  data,
  selected,
}: NodeProps<Node<KnowledgeNodeData, "knowledge">>) {
  const editingPlacementId = useCanvasUI((s) => s.editingPlacementId);
  const setEditingPlacement = useCanvasUI((s) => s.setEditingPlacement);
  const editing = editingPlacementId === data.placementId;

  return (
    <div
      className={`knowledge-node type-${data.objectType}${selected ? " selected" : ""}${editing ? " knowledge-node--editing" : ""}`}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="node-handle"
        isConnectable
      />

      {editing ? (
        <>
          {/* Thin strip without nodrag — card remains draggable while editing. */}
          <div className="knowledge-node__drag-strip" title="Drag">
            <span />
            <span />
            <span />
          </div>
          <KnowledgeNodeEditor
            objectId={data.objectId}
            objectType={data.objectType}
            onClose={() => setEditingPlacement(null)}
          />
        </>
      ) : (
        <>
          <div className="knowledge-node__header">
            <span className="knowledge-node__type">{data.objectType}</span>
            <strong className="knowledge-node__title">{data.title}</strong>
          </div>
          {!data.collapsed && (
            <div className="knowledge-node__body">
              <MarkdownPreview text={data.preview} />
            </div>
          )}
        </>
      )}

      <Handle
        type="source"
        position={Position.Right}
        className="node-handle"
        isConnectable
      />
    </div>
  );
}

export const KnowledgeNode = memo(KnowledgeNodeComponent);
