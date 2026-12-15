import type { CSSProperties, ReactNode } from "react";
import type { KnowledgeObjectType } from "@thinking/core";
import { cn } from "@/lib/utils";
import { Card } from "@/components/ui/card";

interface CardShellProps {
  objectType: KnowledgeObjectType;
  accent: string;
  selected?: boolean;
  focused?: boolean;
  children: ReactNode;
  className?: string;
  "data-id"?: string;
}

/**
 * Canvas knowledge card surface — shadcn Card + RF marker class for handles.
 */
export function CardShell({
  objectType,
  accent,
  selected,
  focused,
  children,
  className,
  "data-id": dataId,
}: CardShellProps) {
  return (
    <Card
      className={cn(
        "knowledge-node group/card relative h-auto min-h-30 w-full max-w-full min-w-0 cursor-grab gap-0 overflow-visible select-none shadow-xs transition-[border-color,box-shadow]",
        `type-${objectType}`,
        selected && "selected border-primary/45 shadow-sm ring-2 ring-primary/12",
        focused &&
          "knowledge-node--focused cursor-default border-primary/45 shadow-sm ring-2 ring-primary/12",
        !selected &&
          !focused &&
          "hover:border-primary/20 hover:shadow-sm",
        "active:cursor-grabbing",
        className,
      )}
      style={{ ["--node-accent"]: accent } as CSSProperties}
      data-id={dataId}
    >
      <span
        aria-hidden
        className="pointer-events-none absolute inset-y-3 left-0 w-[3px] rounded-r-full"
        style={{ backgroundColor: accent }}
      />
      {children}
    </Card>
  );
}
