import { memo } from "react";
import { type NodeProps, type Node } from "@xyflow/react";
import type { SectionNodeData } from "../adapter/projector";

function SectionNodeComponent({
  data,
  selected,
}: NodeProps<Node<SectionNodeData, "section">>) {
  return (
    <div
      className={`section-node${selected ? " selected" : ""}`}
      style={{
        background: data.color
          ? `color-mix(in srgb, ${data.color} 18%, transparent)`
          : undefined,
        borderColor: data.color ?? undefined,
      }}
    >
      <div className="section-node__title">{data.title}</div>
    </div>
  );
}

export const SectionNode = memo(SectionNodeComponent);
