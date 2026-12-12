import type { CSSProperties, ReactNode } from "react";
import type { KnowledgeObjectType } from "@thinking/core";
import {
  objectTypeBorder,
  objectTypeSoftFill,
} from "../../../knowledge/object-type-meta";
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

/** Shared chrome for all knowledge cards — typed tint, accent rail, selection. */
export function CardShell({
  objectType,
  accent,
  selected,
  focused,
  children,
  className,
  "data-id": dataId,
}: CardShellProps) {
  const soft = objectTypeSoftFill(objectType);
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
          ["--node-soft"]: soft,
          ["--node-border"]: border,
        } as CSSProperties
      }
      data-id={dataId}
    >
      {children}
    </div>
  );
}
