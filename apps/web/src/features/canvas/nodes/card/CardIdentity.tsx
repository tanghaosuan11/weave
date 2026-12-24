import type { ReactNode } from "react";
import type { KnowledgeObjectType } from "@thinking/core";
import { useI18n } from "../../../../i18n";
import {
  objectTypeAccent,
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
 * Low-noise identity line: semantic dot + type label + necessary status.
 * Type color is confined to the dot and short label; no tinted header block.
 */
export function CardIdentity({
  objectType,
  status,
  children,
  className,
}: CardIdentityProps) {
  const { t } = useI18n();
  const accent = objectTypeAccent(objectType);

  return (
    <div className={cn("flex min-w-0 items-center gap-2", className)}>
      <span
        aria-hidden
        className="size-[7px] shrink-0 rounded-full"
        style={{ backgroundColor: accent }}
      />
      <span
        className="shrink-0 text-[0.6rem] leading-none font-semibold tracking-[0.075em] uppercase"
        style={{ color: accent }}
      >
        {t(objectTypeLabelKey(objectType))}
      </span>
      {status && (
        <span className="min-w-0 truncate text-[0.66rem] leading-none font-normal text-[color:var(--card-meta)]">
          {status}
        </span>
      )}
      {children && (
        <span className="flex shrink-0 items-center gap-1.5">{children}</span>
      )}
    </div>
  );
}
