import type { CSSProperties, ReactNode } from "react";
import type { KnowledgeObjectType } from "@thinking/core";
import { objectTypeBorder } from "../../../knowledge/object-type-meta";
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

/** Shared chrome — typed accent on type row + outer border only. */
export function CardShell({
  objectType,
  accent,
  selected,
  focused,
  children,
  className,
  "data-id": dataId,
}: CardShellProps) {
  const border = objectTypeBorder(objectType);

  return (
    <div
      className={cn(
        "knowledge-node",
        `type-${objectType}`,
        selected && "selected",
        focused && "knowledge-node--focused",
        className,
      )}
      style={
        {
          ["--node-accent"]: accent,
          ["--node-border"]: border,
        } as CSSProperties
      }
      data-id={dataId}
    >
      {children}
    </div>
  );
}
