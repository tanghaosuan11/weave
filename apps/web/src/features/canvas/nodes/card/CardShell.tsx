import type { CSSProperties, ReactNode } from "react";
import type { KnowledgeObjectType } from "@thinking/core";
import { cn } from "@/lib/utils";
import { Card } from "@/components/ui/card";

interface CardShellProps {
  objectType: KnowledgeObjectType;
  accent: string;
  selected?: boolean;
  focused?: boolean;
  /** Flat proposal surface: no elevation shadow. */
  flat?: boolean;
  children: ReactNode;
  className?: string;
  "data-id"?: string;
}

/**
 * Editorial canvas card surface — paper-like, quiet border, light shadow.
 * Type color is intentionally not painted on the shell (only identity dot/text).
 */
export function CardShell({
  objectType,
  accent,
  selected,
  focused,
  flat = false,
  children,
  className,
  "data-id": dataId,
}: CardShellProps) {
  return (
    <Card
      className={cn(
        "knowledge-node group/card relative h-auto min-w-0 w-full max-w-full cursor-grab gap-0 !overflow-visible rounded-[13px] border border-[color:var(--card-border)] bg-card text-card-foreground transition-[border-color,box-shadow] duration-150 select-none",
        flat ? "!shadow-none" : "!shadow-[var(--card-shadow)]",
        `type-${objectType}`,
        selected &&
          "selected border-[color:var(--canvas-selection)] ring-2 ring-[color:var(--canvas-selection-ring)]",
        focused &&
          "knowledge-node--focused cursor-default border-[color:var(--canvas-selection)] ring-2 ring-[color:var(--canvas-selection-ring)]",
        !flat &&
          !selected &&
          !focused &&
          "hover:border-[color:var(--card-border-hover)] hover:!shadow-[var(--card-shadow-hover)]",
        !flat && "active:cursor-grabbing",
        className,
      )}
      style={{ ["--node-accent"]: accent } as CSSProperties}
      data-id={dataId}
    >
      {children}
    </Card>
  );
}
