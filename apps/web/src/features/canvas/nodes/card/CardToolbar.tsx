import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

interface CardToolbarProps {
  children: ReactNode;
  className?: string;
}

/**
 * Interaction-layer overlay. Absolutely positioned so revealing actions on
 * hover or selection never changes the card's content layout or size.
 */
export function CardToolbar({ children, className }: CardToolbarProps) {
  return (
    <div
      className={cn(
        "nodrag nopan pointer-events-none absolute top-2.5 right-2.5 z-20 flex items-center gap-0.5 rounded-lg border border-[color:var(--card-border)] bg-card/95 p-0.5 opacity-0 shadow-sm backdrop-blur-sm transition-opacity duration-150 group-hover/card:pointer-events-auto group-hover/card:opacity-100 group-focus-within/card:pointer-events-auto group-focus-within/card:opacity-100 group-[.selected]/card:pointer-events-auto group-[.selected]/card:opacity-100 group-[.knowledge-node--focused]/card:pointer-events-auto group-[.knowledge-node--focused]/card:opacity-100",
        className,
      )}
    >
      {children}
    </div>
  );
}
