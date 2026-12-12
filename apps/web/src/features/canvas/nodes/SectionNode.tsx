import { memo } from "react";
import { type NodeProps, type Node } from "@xyflow/react";
import { Layers } from "lucide-react";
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
          ? `linear-gradient(160deg, color-mix(in srgb, ${data.color} 22%, transparent), color-mix(in srgb, ${data.color} 8%, transparent))`
          : undefined,
        borderColor: data.color
          ? `color-mix(in srgb, ${data.color} 55%, transparent)`
          : undefined,
      }}
    >
      <div className="flex items-center gap-2">
        <Layers className="size-3.5 opacity-55" aria-hidden />
        <div className="section-node__title">{data.title}</div>
      </div>
    </div>
  );
}

export const SectionNode = memo(SectionNodeComponent);
