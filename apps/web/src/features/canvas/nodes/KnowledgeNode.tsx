import { memo } from "react";
import { Handle, Position, type NodeProps, type Node } from "@xyflow/react";
import type { KnowledgeNodeData } from "../adapter/projector";
import { MarkdownPreview } from "../../knowledge/preview/MarkdownPreview";
import {
  objectTypeAccent,
  objectTypeIcon,
  objectTypeLabelKey,
} from "../../knowledge/object-type-meta";
import { useCanvasUI } from "../../../state/canvas-ui";
import { useI18n } from "../../../i18n";
import { KnowledgeNodeEditor } from "./KnowledgeNodeEditor";

function KnowledgeNodeComponent({
  data,
  selected,
}: NodeProps<Node<KnowledgeNodeData, "knowledge">>) {
  const { t } = useI18n();
  const editingPlacementId = useCanvasUI((s) => s.editingPlacementId);
  const setEditingPlacement = useCanvasUI((s) => s.setEditingPlacement);
  const editing = editingPlacementId === data.placementId;
  const Icon = objectTypeIcon(data.objectType);
  const accent = objectTypeAccent(data.objectType);

  return (
    <div
      className={`knowledge-node type-${data.objectType}${selected ? " selected" : ""}${editing ? " knowledge-node--editing" : ""}`}
      style={{ ["--node-accent" as string]: accent }}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="node-handle"
        isConnectable
      />

      {editing ? (
        <>
          <div className="knowledge-node__drag-strip" title={t("inline.dragHint")}>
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
            <div className="knowledge-node__type-row">
              <span className="knowledge-node__type-icon" aria-hidden>
                <Icon />
              </span>
              <span className="knowledge-node__type">
                {t(objectTypeLabelKey(data.objectType))}
              </span>
            </div>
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
