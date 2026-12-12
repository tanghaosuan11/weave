import { memo } from "react";
import { Handle, Position, type NodeProps, type Node } from "@xyflow/react";
import type { KnowledgeNodeData } from "../adapter/projector";
import { MarkdownPreview } from "../../knowledge/preview/MarkdownPreview";

function KnowledgeNodeComponent({
  data,
  selected,
}: NodeProps<Node<KnowledgeNodeData, "knowledge">>) {
  return (
    <div
      className={`knowledge-node type-${data.objectType}${selected ? " selected" : ""}`}
    >
      <Handle type="target" position={Position.Left} className="node-handle" />
      {/* Whole card is the drag surface. Only interactive controls should use nodrag. */}
      <div className="knowledge-node__header">
        <span className="knowledge-node__type">{data.objectType}</span>
        <strong className="knowledge-node__title">{data.title}</strong>
      </div>
      {!data.collapsed && (
        <div className="knowledge-node__body">
          <MarkdownPreview text={data.preview} />
        </div>
      )}
      <Handle type="source" position={Position.Right} className="node-handle" />
    </div>
  );
}

export const KnowledgeNode = memo(KnowledgeNodeComponent);
