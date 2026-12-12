import type { ReactNode } from "react";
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

/** Shared chrome for all knowledge cards — selection, accent rail, drag cursor. */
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
      style={{ ["--node-accent" as string]: accent }}
      data-id={dataId}
    >
      {children}
    </div>
  );
}
