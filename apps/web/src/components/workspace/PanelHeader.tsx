import type { ReactNode } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "../../i18n";
import { cn } from "@/lib/utils";

interface PanelHeaderProps {
  icon?: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  trailing?: ReactNode;
  onClose?: () => void;
  closeLabel?: string;
  className?: string;
}

/**
 * Shared 56px header structure for right-hand workspace panels. Business
 * identity and actions stay in each panel; only sizing and spacing are shared.
 */
export function PanelHeader({
  icon,
  title,
  subtitle,
  trailing,
  onClose,
  closeLabel,
  className,
}: PanelHeaderProps) {
  const { t } = useI18n();
  const resolvedCloseLabel = closeLabel ?? t("panel.close");

  return (
    <div
      className={cn(
        "flex h-14 shrink-0 items-center gap-2 border-b border-[color:var(--panel-border)]/70 px-4 pr-3",
        className,
      )}
    >
      {icon != null && (
        <span className="grid size-[18px] shrink-0 place-items-center">
          {icon}
        </span>
      )}
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-2 text-[13px] leading-tight font-semibold tracking-[-0.012em] text-foreground">
          {title}
        </div>
        {subtitle != null && (
          <p className="mt-0.5 truncate text-[10.5px] leading-tight font-normal text-muted-foreground">
            {subtitle}
          </p>
        )}
      </div>
      {trailing}
      {onClose && (
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={resolvedCloseLabel}
          title={resolvedCloseLabel}
          className="size-7 shrink-0 rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
          onClick={onClose}
        >
          <X className="size-3.5" />
        </Button>
      )}
    </div>
  );
}
