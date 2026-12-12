import { memo } from "react";
import { Handle, Position, type NodeProps, type Node } from "@xyflow/react";
import type { KnowledgeNodeData } from "../adapter/projector";
import { MarkdownPreview } from "../../knowledge/preview/MarkdownPreview";

function KnowledgeNodeComponent({
  data,
  selected,
}: NodeProps<Node<KnowledgeNodeData, "knowledge">>) {
  return (
    <div className={`knowledge-node type-${data.objectType}${selected ? " selected" : ""}`}>
      <Handle type="target" position={Position.Left} className="node-handle" />
      <div className="knowledge-node__header nodrag">
        <span className="knowledge-node__type">{data.objectType}</span>
        <strong className="knowledge-node__title">{data.title}</strong>
      </div>
      {!data.collapsed && (
        <div className="knowledge-node__body nodrag">
          <MarkdownPreview text={data.preview} />
        </div>
      )}
      <Handle type="source" position={Position.Right} className="node-handle" />
    </div>
  );
}

export const KnowledgeNode = memo(KnowledgeNodeComponent);
