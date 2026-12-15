import {
  buildDiscussionOutcomeCaptureKey,
  type DiscussionOutcome,
  type DiscussionSummaryClaim,
  type OutcomeCapturedFromCategory,
} from "@thinking/core";
import {
  AlertCircle,
  BookmarkPlus,
  Check,
  LoaderCircle,
  RotateCcw,
  TrendingUp,
} from "lucide-react";
import { useI18n } from "../../i18n";
import { Button } from "@/components/ui/button";
import { SourceMessagesButton } from "../provenance/SourceMessagesButton";

export interface SummarySectionProps {
  title: string;
  items: DiscussionSummaryClaim[];
  category: OutcomeCapturedFromCategory;
  discussionId: string;
  outcomesByCaptureKey: Map<string, DiscussionOutcome>;
  pendingKey: string | null;
  onKeep: (
    item: DiscussionSummaryClaim,
    category: OutcomeCapturedFromCategory,
    captureKey: string,
  ) => void;
}

export function SummarySection({
  title,
  items,
  category,
  discussionId,
  outcomesByCaptureKey,
  pendingKey,
  onKeep,
}: SummarySectionProps) {
  const { t } = useI18n();
  if (items.length === 0) return null;

  return (
    <div>
      <p className="text-[0.6rem] font-semibold tracking-[0.08em] text-muted-foreground uppercase">
        {title}
      </p>
      <ul className="mt-1 grid gap-1">
        {items.map((item, index) => {
          const captureKey = buildDiscussionOutcomeCaptureKey({
            discussionId,
            category,
            text: item.text,
            sourceMessageIds: item.sourceMessageIds,
          });
          const existing = outcomesByCaptureKey.get(captureKey);
          const hasSources = item.sourceMessageIds.length > 0;
          const blocked =
            !hasSources ||
            pendingKey !== null ||
            existing?.status === "kept" ||
            existing?.status === "promoted";
          const label = !hasSources
            ? t("discussion.outcomeSourceUnavailable")
            : existing?.status === "kept"
              ? t("discussion.outcomeKept")
              : existing?.status === "promoted"
                ? t("discussion.outcomePromoted")
                : existing?.status === "dismissed"
                  ? t("discussion.outcomeKeepAgain")
                  : t("discussion.outcomeKeep");

          return (
            <li
              key={`${index}-${item.text}`}
              className="flex items-start justify-between gap-2 text-xs leading-relaxed text-muted-foreground"
            >
              <span className="min-w-0 flex-1">• {item.text}</span>
              <span className="mt-0.5 flex shrink-0 items-center gap-1">
                {hasSources && (
                  <SourceMessagesButton
                    sources={item.sourceMessageIds.map((messageId) => ({
                      kind: "discussion_message",
                      discussionId,
                      messageId,
                    }))}
                    variant="outline"
                    className="h-6 px-1.5 text-[0.6rem]"
                  />
                )}
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  className="mt-0.5 h-6 shrink-0 gap-1 rounded-md px-1.5 text-[0.62rem] font-normal"
                  disabled={blocked}
                  title={
                    !hasSources
                      ? t("discussion.outcomeSourceUnavailableHint")
                      : undefined
                  }
                  onClick={(event) => {
                    event.stopPropagation();
                    onKeep(item, category, captureKey);
                  }}
                >
                  {pendingKey === captureKey ? (
                    <LoaderCircle className="size-2.5 animate-spin" />
                  ) : !hasSources ? (
                    <AlertCircle className="size-2.5" />
                  ) : existing?.status === "kept" ? (
                    <Check className="size-2.5" />
                  ) : existing?.status === "promoted" ? (
                    <TrendingUp className="size-2.5" />
                  ) : existing?.status === "dismissed" ? (
                    <RotateCcw className="size-2.5" />
                  ) : (
                    <BookmarkPlus className="size-2.5" />
                  )}
                  {label}
                </Button>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
