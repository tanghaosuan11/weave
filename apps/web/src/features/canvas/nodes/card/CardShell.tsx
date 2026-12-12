import type { CSSProperties, ReactNode } from "react";
import type { KnowledgeObjectType } from "@thinking/core";
import { cn } from "@/lib/utils";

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
 * Shared card chrome.
 * The surface stays paper-white; type only colors the small icon + label.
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
    <div
      className={cn(
        "knowledge-node",
        `type-${objectType}`,
        selected && "selected",
        focused && "knowledge-node--focused",
        className,
      )}
      style={{ ["--node-accent"]: accent } as CSSProperties}
      data-id={dataId}
    >
      {children}
    </div>
  );
}
