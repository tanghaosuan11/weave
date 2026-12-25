import type * as React from "react";
import { cn } from "@/lib/utils";
import { DropdownMenuContent } from "./dropdown-menu";

type DropdownContentProps = React.ComponentProps<typeof DropdownMenuContent>;

export type WeaveMenuSize = "compact" | "standard" | "content";

const SIZE_CLASSES: Record<WeaveMenuSize, string> = {
  compact: "min-w-[172px] max-w-[210px]",
  standard: "min-w-[220px] max-w-[250px]",
  content: "min-w-[272px] max-w-[320px] rounded-[10px]",
};

/** Weave menu surface with explicit compact / standard / content sizing. */
export function WeaveDropdownContent({
  size = "standard",
  className,
  ...props
}: DropdownContentProps & { size?: WeaveMenuSize }) {
  return (
    <DropdownMenuContent
      {...props}
      className={cn(SIZE_CLASSES[size], className)}
    />
  );
}
