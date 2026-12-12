import { memo } from "react";
import { type NodeProps, type Node } from "@xyflow/react";
import type { SectionNodeData } from "../adapter/projector";
import { cn } from "@/lib/utils";

function SectionNodeComponent({
  data,
  selected,
}: NodeProps<Node<SectionNodeData, "section">>) {
  return (
    <div
      className={cn(
        "h-full w-full rounded-xl border border-border/80 bg-muted/40 px-3.5 py-3 shadow-none",
        selected && "outline outline-1.5 outline-offset-2 outline-primary/35",
      )}
    >
      <div className="flex items-center gap-2">
        <span
          className="size-1.5 shrink-0 rounded-full opacity-75"
          style={{ background: data.color ?? "var(--muted-foreground)" }}
          aria-hidden
        />
        <div className="text-xs font-semibold tracking-tight text-muted-foreground">
          {data.title}
        </div>
      </div>
    </div>
  );
}

export const SectionNode = memo(SectionNodeComponent);
