import type { Node, NodeProps } from "@xyflow/react";
import { useI18n } from "../../../i18n";
import {
  objectTypeAccent,
  objectTypeIcon,
  objectTypeLabelKey,
} from "../../knowledge/object-type-meta";
import { CardShell } from "./card/CardShell";
import { Badge } from "@/components/ui/badge";
import type { DraftKnowledgeNodeData } from "../draft-preview";

export function DraftKnowledgeNode({
  data,
}: NodeProps<Node<DraftKnowledgeNodeData, "draftKnowledge">>) {
  const { t } = useI18n();
  const Icon = objectTypeIcon(data.objectType);
  const accent = objectTypeAccent(data.objectType);

  return (
    <CardShell
      objectType={data.objectType}
      accent={accent}
      className="h-full cursor-default border-2 border-dashed border-primary/35 bg-card/80 shadow-none"
    >
      <div className="flex min-h-0 flex-col p-3">
        <div className="flex min-w-0 items-center gap-1.5">
          <Icon className="size-3 shrink-0" style={{ color: accent }} />
          <span
            className="truncate text-[0.6rem] font-semibold tracking-wide uppercase"
            style={{ color: accent }}
          >
            {t(objectTypeLabelKey(data.objectType))}
          </span>
          <Badge
            variant="outline"
            className="ml-auto h-auto shrink-0 rounded border-dashed border-primary/30 px-1 py-0 text-[0.55rem] font-normal text-primary/80"
          >
            {t("draftPreview.candidate")}
          </Badge>
        </div>
        <h3 className="mt-1 line-clamp-2 text-sm font-semibold leading-snug">
          {data.title}
        </h3>
        {data.body.trim() && (
          <p className="mt-1 line-clamp-4 text-[0.72rem] leading-relaxed text-muted-foreground">
            {data.body}
          </p>
        )}
      </div>
    </CardShell>
  );
}
