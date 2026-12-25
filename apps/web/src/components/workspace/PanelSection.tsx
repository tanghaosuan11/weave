import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

interface PanelSectionProps {
  title?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}

/** Natural section rhythm for panels: spacing + a quiet rule, no nested card. */
export function PanelSection({
  title,
  action,
  children,
  className,
}: PanelSectionProps) {
  return (
    <section
      className={cn(
        "min-w-0 border-t border-[color:var(--panel-border)]/70 pt-3.5",
        className,
      )}
    >
      {(title != null || action != null) && (
        <div className="mb-1.5 flex min-w-0 items-center justify-between gap-2">
          {title != null && (
            <span className="text-[10.5px] font-semibold tracking-[0.075em] text-muted-foreground uppercase">
              {title}
            </span>
          )}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}
