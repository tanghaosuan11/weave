import type {
  KnowledgeObjectType,
  RevisitReview,
  RevisitReviewOutcome,
} from "@thinking/core";
import { useI18n, type MessageKey } from "../../i18n";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export interface RevisitHistoryEntry {
  objectTitle: string;
  objectType: KnowledgeObjectType;
  review: RevisitReview;
}

interface RevisitHistoryDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  entries: RevisitHistoryEntry[];
}

const OUTCOME_LABEL: Record<RevisitReviewOutcome, MessageKey> = {
  still_valid: "revisit.outcome.still_valid",
  condition_changed: "revisit.outcome.condition_changed",
  invalidated: "revisit.outcome.invalidated",
};

export function RevisitHistoryDialog({
  open,
  onOpenChange,
  entries,
}: RevisitHistoryDialogProps) {
  const { t, locale } = useI18n();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("revisit.historyTitle")}</DialogTitle>
          <DialogDescription>
            {t("revisit.historyCount", { count: entries.length })}
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-[60vh] overflow-y-auto pr-1">
          {entries.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border px-3 py-8 text-center text-sm text-muted-foreground">
              {t("revisit.historyEmpty")}
            </p>
          ) : (
            <div className="grid gap-2">
              {entries.map(({ objectTitle, review }) => (
                <article
                  key={review.id}
                  className="grid gap-1.5 rounded-xl border border-border bg-card p-3"
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge variant="outline" className="rounded-full">
                      {t(OUTCOME_LABEL[review.outcome])}
                    </Badge>
                    <span className="text-[0.65rem] text-muted-foreground">
                      {formatDate(review.reviewedAt, locale)}
                    </span>
                  </div>
                  <h3 className="text-sm font-semibold leading-snug">
                    {objectTitle}
                  </h3>
                  {review.note && (
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      {review.note}
                    </p>
                  )}
                  {review.nextReviewAt !== undefined && (
                    <p className="text-[0.65rem] text-muted-foreground">
                      {t("revisit.nextReviewAt")}：
                      {formatDate(review.nextReviewAt, locale)}
                    </p>
                  )}
                </article>
              ))}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function formatDate(timestamp: number, locale: string): string {
  return new Intl.DateTimeFormat(locale === "zh" ? "zh-CN" : "en", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(timestamp);
}
