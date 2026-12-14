import type { Node, NodeProps } from "@xyflow/react";
import { useI18n } from "../../../i18n";
import type { DraftSectionNodeData } from "../draft-preview";

export function DraftSectionNode({
  data,
}: NodeProps<Node<DraftSectionNodeData, "draftSection">>) {
  const { t } = useI18n();
  return (
    <div className="h-full w-full rounded-xl border-2 border-dashed border-primary/25 bg-primary/[0.025] p-3">
      <div className="flex items-center gap-2">
        <span className="truncate text-xs font-semibold text-primary/80">
          {data.title}
        </span>
        <span className="shrink-0 rounded border border-dashed border-primary/25 px-1 py-0 text-[0.55rem] text-primary/70">
          {t("draftPreview.candidateSection")}
        </span>
      </div>
    </div>
  );
}
