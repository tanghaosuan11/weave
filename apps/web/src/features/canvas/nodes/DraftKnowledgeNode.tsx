import type { Node, NodeProps } from "@xyflow/react";
import { useI18n } from "../../../i18n";
import {
  objectTypeAccent,
  objectTypeIcon,
  objectTypeLabelKey,
} from "../../knowledge/object-type-meta";
import { CardShell } from "./card/CardShell";
import type { DraftKnowledgeNodeData } from "../draft-preview";

export function DraftKnowledgeNode({
  data,
}: NodeProps<Node<DraftKnowledgeNodeData, "draftKnowledge">>) {
  const { t } = useI18n();
  const accent = objectTypeAccent(data.objectType);
  const TypeIcon = objectTypeIcon(data.objectType);

  return (
    <CardShell
      objectType={data.objectType}
      accent={accent}
      flat
      className="min-h-[150px] cursor-default border-dashed"
    >
      <div className="flex min-h-0 min-w-0 flex-col p-5">
        <div className="flex min-w-0 items-center gap-2">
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
            {t(objectTypeLabelKey(data.objectType))}
          </span>
          <span className="ml-auto shrink-0 border-l border-[color:var(--card-border)] pl-2 text-[0.62rem] leading-none text-[color:var(--card-meta)]">
            {t("draftPreview.candidate")}
          </span>
        </div>
        <h3 className="mt-3 line-clamp-2 text-[1rem] leading-[1.45] font-semibold tracking-[-0.01em] break-words text-[color:var(--card-title)] [overflow-wrap:anywhere]">
          {data.title}
        </h3>
        {data.body.trim() && (
          <p className="mt-3 line-clamp-4 text-[0.8125rem] leading-[1.75] text-[color:var(--card-body)]">
            {data.body}
          </p>
        )}
      </div>
    </CardShell>
  );
}
