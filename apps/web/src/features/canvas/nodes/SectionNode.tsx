import { memo } from "react";
import { type NodeProps, type Node } from "@xyflow/react";
import type { SectionNodeData } from "../adapter/projector";

function SectionNodeComponent({
  data,
  selected,
}: NodeProps<Node<SectionNodeData, "section">>) {
  return (
    <div className={`section-node${selected ? " selected" : ""}`}>
      <div className="flex items-center gap-2">
        <span
          className="section-node__dot"
          style={{ background: data.color ?? "var(--muted-foreground)" }}
          aria-hidden
        />
        <div className="section-node__title">{data.title}</div>
      </div>
    </div>
  );
}

export const SectionNode = memo(SectionNodeComponent);
