import type { ReactNode } from "react";
import type { KnowledgeObjectType } from "@thinking/core";
import { useI18n } from "../../../../i18n";
import {
  objectTypeAccent,
  objectTypeIcon,
  objectTypeLabelKey,
} from "../../../knowledge/object-type-meta";
import { cn } from "@/lib/utils";

interface CardIdentityProps {
  objectType: KnowledgeObjectType;
  status?: ReactNode;
  children?: ReactNode;
  className?: string;
}

/**
 * Type Signature identity: icon + type label + necessary status.
 * Type color stays in the icon tile and label; status stays neutral.
 */
export function CardIdentity({
  objectType,
  status,
  children,
  className,
}: CardIdentityProps) {
  const { t } = useI18n();
  const accent = objectTypeAccent(objectType);
  const TypeIcon = objectTypeIcon(objectType);

  return (
    <div className={cn("flex min-w-0 items-center gap-2", className)}>
      <span
        aria-hidden
        className="grid size-[26px] shrink-0 place-items-center rounded-[8px]"
        style={{
          color: accent,
          backgroundColor: `color-mix(in srgb, ${accent} 12%, var(--card))`,
        }}
      >
        <TypeIcon className="size-[15px]" />
      </span>
      <span
        className="shrink-0 text-[0.75rem] leading-[1.2] font-[650] whitespace-nowrap"
        style={{ color: accent }}
      >
        {t(objectTypeLabelKey(objectType))}
      </span>
      {status && (
        <span className="min-w-0 truncate text-[0.66rem] leading-[1.2] font-normal whitespace-nowrap text-[color:var(--card-meta)]">
          {status}
        </span>
      )}
      {children && (
        <span className="flex shrink-0 items-center gap-1.5">{children}</span>
      )}
    </div>
  );
}
