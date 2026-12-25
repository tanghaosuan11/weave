import type { ReactNode } from "react";
import { useI18n } from "../../i18n";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { X } from "lucide-react";

interface UtilityDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  children: ReactNode;
  className?: string;
}

/**
 * Temporary right-side utility surface shared by History and Revisit. Keeps
 * the existing Sheet behavior (focus/Esc/portal) while matching the workspace
 * panel's quiet surface, border and 56px header.
 */
export function UtilityDrawer({
  open,
  onOpenChange,
  title,
  description,
  children,
  className,
}: UtilityDrawerProps) {
  const { t } = useI18n();
  const closeLabel = t("panel.close");

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        showCloseButton={false}
        overlayClassName="!top-[54px] !bg-[rgba(35,40,35,0.10)] !backdrop-blur-none"
        className="!top-[54px] !bottom-0 !h-auto !w-[min(420px,92vw)] gap-0 border-l border-[color:var(--panel-border)] !bg-[var(--panel)] p-0 !shadow-none sm:!max-w-none"
      >
        <SheetTitle className="sr-only">{title}</SheetTitle>
        <SheetDescription className="sr-only">{description}</SheetDescription>
        <div className="flex h-full min-h-0 flex-col">
          <div className="flex h-14 shrink-0 items-center gap-3 border-b border-[color:var(--panel-border)]/70 pr-3 pl-4">
            <div className="min-w-0 flex-1">
              <h2 className="truncate text-[13px] leading-tight font-semibold tracking-[-0.012em]">
                {title}
              </h2>
              <p className="mt-0.5 truncate text-[10.5px] leading-tight text-muted-foreground">
                {description}
              </p>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              className="size-7 shrink-0 rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
              aria-label={closeLabel}
              title={closeLabel}
              onClick={() => onOpenChange(false)}
            >
              <X className="size-3.5" />
            </Button>
          </div>
          <div
            className={cn(
              "flex min-h-0 flex-1 flex-col overflow-hidden",
              className,
            )}
          >
            {children}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
