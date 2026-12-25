import type { KnowledgeObjectType } from "@thinking/core";
import { Plus } from "lucide-react";
import { useI18n } from "../../i18n";
import {
  OBJECT_TYPES,
  objectTypeAccent,
  objectTypeIcon,
  objectTypeLabelKey,
} from "../knowledge/object-type-meta";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export interface CanvasMenuPoint {
  x: number;
  y: number;
}

interface CanvasContextMenuProps {
  point: CanvasMenuPoint | null;
  onOpenChange: (open: boolean) => void;
  onCreateCard: (type: KnowledgeObjectType, point: CanvasMenuPoint) => void;
}

/**
 * Canvas-only context menu. Anchored to the pointer with a zero-size trigger
 * so the normal shadcn dropdown positioning, keyboard handling, and submenus
 * still apply.
 */
export function CanvasContextMenu({
  point,
  onOpenChange,
  onCreateCard,
}: CanvasContextMenuProps) {
  const { t } = useI18n();

  return (
    <DropdownMenu
      open={point !== null}
      onOpenChange={onOpenChange}
      modal={false}
    >
      <DropdownMenuTrigger asChild>
        <span
          aria-hidden
          className="fixed size-0"
          style={point ? { left: point.x, top: point.y } : undefined}
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        sideOffset={2}
        className="min-w-[184px] p-[5px]"
        onCloseAutoFocus={(event) => event.preventDefault()}
      >
        <DropdownMenuSub>
          <DropdownMenuSubTrigger className="gap-2">
            <Plus className="size-3.5" />
            {t("toolbar.add")}
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent
            sideOffset={4}
            className="min-w-[176px]"
          >
            {OBJECT_TYPES.map((type) => {
              const Icon = objectTypeIcon(type);
              const accent = objectTypeAccent(type);
              return (
                <DropdownMenuItem
                  key={type}
                  className="gap-2"
                  onSelect={() => {
                    if (point) onCreateCard(type, point);
                  }}
                >
                  <span
                    className="grid size-[18px] shrink-0 place-items-center rounded-[6px]"
                    style={{
                      backgroundColor: `color-mix(in srgb, ${accent} 12%, var(--panel))`,
                    }}
                    aria-hidden
                  >
                    <Icon className="size-3" style={{ color: accent }} />
                  </span>
                  {t(objectTypeLabelKey(type))}
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
