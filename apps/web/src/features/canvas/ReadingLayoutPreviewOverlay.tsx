import { useMemo } from "react";
import type { BoardSnapshot } from "@thinking/core";
import { useI18n } from "../../i18n";
import type { ReadingLayoutPreview } from "../../state/canvas-ui";
import { cn } from "@/lib/utils";

interface ReadingLayoutPreviewOverlayProps {
  placements: BoardSnapshot["placements"];
  sections: BoardSnapshot["sections"];
  preview: ReadingLayoutPreview;
}

/**
 * Ghost destination groups rendered inside React Flow's viewport portal.
 * Sections stay intact; their preview box and translated child cards are
 * rendered together without intercepting pointer events.
 */
export function ReadingLayoutPreviewOverlay({
  placements,
  sections,
  preview,
}: ReadingLayoutPreviewOverlayProps) {
  const { t } = useI18n();
  const placementById = useMemo(
    () => new Map(placements.map((item) => [item.placement.id, item])),
    [placements],
  );
  const sectionById = useMemo(
    () => new Map(sections.map((section) => [section.id, section])),
    [sections],
  );

  return (
    <>
      {Object.entries(preview.sections).map(([sectionId, position]) => {
        const section = sectionById.get(sectionId);
        if (!section) return null;
        const dx = position.x - section.x;
        const dy = position.y - section.y;
        const children = placements.filter(
          (item) => item.placement.sectionId === sectionId,
        );
        return (
          <div key={`section:${sectionId}`} aria-hidden>
            <div
              className="pointer-events-none absolute rounded-xl border border-dashed border-primary/60 bg-primary/[0.03] shadow-sm"
              style={{
                left: position.x,
                top: position.y,
                width: section.width,
                height: section.height,
                zIndex: 1,
              }}
            >
              <span className="absolute top-2 left-3 max-w-[calc(100%-1.5rem)] truncate text-[0.65rem] font-medium text-primary/80">
                {section.title}
              </span>
            </div>
            {children.map((item) => (
              <div
                key={`section-child:${item.placement.id}`}
                className="pointer-events-none absolute overflow-hidden rounded-lg border border-dashed border-primary/45 bg-card/80 p-1.5 text-[0.6rem] shadow-sm backdrop-blur-sm"
                style={{
                  left: item.placement.x + dx,
                  top: item.placement.y + dy,
                  width: item.placement.width,
                  height: item.placement.height,
                  zIndex: 2,
                }}
              >
                <span className="line-clamp-2 font-medium text-foreground/85">
                  {item.object.title || t("card.untitled")}
                </span>
              </div>
            ))}
          </div>
        );
      })}
      {Object.entries(preview.placements).map(([id, position]) => {
        const item = placementById.get(id);
        if (!item) return null;
        const isRoot = id === preview.rootPlacementId;
        return (
          <div
            key={`placement:${id}`}
            aria-hidden
            className={cn(
              "pointer-events-none absolute overflow-hidden rounded-xl border border-dashed bg-card/90 p-2 text-[0.65rem] shadow-md backdrop-blur-sm",
              isRoot
                ? "border-primary/80 ring-2 ring-primary/15"
                : "border-primary/55",
            )}
            style={{
              left: position.x,
              top: position.y,
              width: item.placement.width,
              height: item.placement.height,
              zIndex: 3,
            }}
          >
            <span
              className={cn(
                "mb-1 inline-block w-fit rounded-md px-1.5 py-0.5 text-[0.58rem] font-medium",
                isRoot
                  ? "bg-primary/15 text-primary"
                  : "bg-muted text-muted-foreground",
              )}
            >
              {isRoot
                ? t("relationView.branch.root")
                : t("canvas.readingLayoutPreview")}
            </span>
            <div className="line-clamp-2 font-medium text-foreground">
              {item.object.title || t("card.untitled")}
            </div>
          </div>
        );
      })}
    </>
  );
}
