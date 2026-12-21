import { useEffect, useState } from "react";
import type { AnnotationTrace, TraceItem } from "@thinking/core";
import { History, LoaderCircle, MessageSquare, PencilLine } from "lucide-react";
import { api } from "../../infrastructure/http/api";
import { useI18n, type MessageKey } from "../../i18n";
import { SourceMessagesButton } from "./SourceMessagesButton";
import { ProposalInputDependencies } from "./ProposalInputDependencies";
import { useTraceNavigation } from "./use-trace-navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

function formatTime(timestamp: number | undefined, locale: string) {
  if (timestamp === undefined) return null;
  return new Intl.DateTimeFormat(locale === "zh" ? "zh-CN" : "en", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(timestamp);
}

const NOTICE_KEYS: Record<string, MessageKey> = {
  object_modified: "trace.notice.objectModified",
  entity_modified: "trace.notice.entityModified",
  missing_content_sources: "trace.notice.missingSources",
  missing_generation_proposal: "trace.notice.missingProposal",
};

export function AnnotationDetailDialog({
  open,
  onOpenChange,
  objectId,
  annotationId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  objectId: string;
  annotationId: string;
}) {
  const { t, locale } = useI18n();
  const navigation = useTraceNavigation();
  const [trace, setTrace] = useState<AnnotationTrace | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !annotationId) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setTrace(null);
    void api
      .getAnnotationTrace(objectId, annotationId)
      .then((next) => {
        if (!cancelled) setTrace(next);
      })
      .catch(() => {
        if (!cancelled) setError(t("trace.loadFailed"));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, objectId, annotationId]);

  const contentSources =
    trace?.contentOrigins.flatMap((item) =>
      item.source.discussionId && item.source.messageId
        ? [
            {
              kind: "discussion_message" as const,
              discussionId: item.source.discussionId,
              messageId: item.source.messageId,
            },
          ]
        : [],
    ) ?? [];

  function openGeneration(item: TraceItem) {
    onOpenChange(false);
    void navigation.openMessage(item.source);
  }

  const changeLabel = (change: string | undefined) =>
    change === "edited"
      ? t("trace.change.edited")
      : change === "removed"
        ? t("trace.change.removed")
        : t("trace.change.created");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[80vh] gap-3 overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <History className="size-4 text-primary" />
            {t("trace.annotationTitle")}
          </DialogTitle>
          <DialogDescription>
            {trace
              ? t("trace.annotationOf", { title: trace.subject.objectTitle })
              : t("trace.hint")}
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="flex items-center gap-2 rounded-lg border border-border/70 bg-card/70 px-3 py-8 text-sm text-muted-foreground">
            <LoaderCircle className="size-4 animate-spin" />
            {t("trace.loading")}
          </div>
        ) : error ? (
          <p className="rounded-lg border border-destructive/25 bg-destructive/5 px-3 py-4 text-xs text-destructive">
            {error}
          </p>
        ) : trace ? (
          <div className="grid gap-3">
            <div className="grid gap-1.5 rounded-lg border border-border/70 bg-muted/20 p-2.5">
              <div className="flex flex-wrap items-center gap-1.5 text-[0.62rem] text-muted-foreground">
                <Badge variant="outline" className="rounded-full">
                  {trace.subject.removedAt
                    ? t("trace.change.removed")
                    : trace.subject.editedAt
                      ? t("trace.change.edited")
                      : t("trace.change.created")}
                </Badge>
                {trace.subject.createdAt !== undefined && (
                  <span>
                    {t("trace.annotationCreatedAt", {
                      time: formatTime(trace.subject.createdAt, locale) ?? "",
                    })}
                  </span>
                )}
                {trace.subject.editedAt !== undefined && (
                  <span>
                    {t("trace.annotationEditedAt", {
                      time: formatTime(trace.subject.editedAt, locale) ?? "",
                    })}
                  </span>
                )}
                {trace.subject.removedAt !== undefined && (
                  <span>
                    {t("trace.annotationRemovedAt", {
                      time: formatTime(trace.subject.removedAt, locale) ?? "",
                    })}
                  </span>
                )}
              </div>
              <p className="whitespace-pre-wrap text-[0.72rem] leading-relaxed">
                {trace.subject.text}
              </p>
              {trace.subject.originalText && (
                <details className="text-[0.65rem] text-muted-foreground">
                  <summary className="cursor-pointer">
                    {t("trace.originalText")}
                  </summary>
                  <p className="mt-1 whitespace-pre-wrap">
                    {trace.subject.originalText}
                  </p>
                </details>
              )}
              <span className="text-[0.58rem] text-muted-foreground/60">
                {t("trace.annotationRevision", {
                  revision: trace.subject.objectRevision.slice(0, 8),
                })}
              </span>
            </div>

            {trace.notices.length > 0 && (
              <div className="grid gap-1 rounded-lg border border-amber-500/25 bg-amber-500/[0.04] px-2.5 py-2 text-[0.65rem] leading-relaxed text-amber-800 dark:text-amber-300">
                {trace.notices.map((notice) => (
                  <p key={notice.code}>
                    {t(NOTICE_KEYS[notice.code] ?? "trace.hint")}
                  </p>
                ))}
              </div>
            )}

            <section className="grid gap-1.5">
              <h3 className="text-xs font-semibold">
                {t("trace.contentOrigins")}
              </h3>
              {contentSources.length > 0 ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  <SourceMessagesButton
                    sources={contentSources}
                    variant="outline"
                  />
                  <span className="text-[0.62rem] text-muted-foreground">
                    {t("trace.contentOriginsHint")}
                  </span>
                </div>
              ) : (
                <p className="text-[0.68rem] text-muted-foreground">
                  {t("trace.contentOriginsEmpty")}
                </p>
              )}
            </section>

            <section className="grid gap-1.5">
              <h3 className="text-xs font-semibold">
                {t("trace.generation")}
              </h3>
              {trace.generation.length === 0 ? (
                <p className="text-[0.68rem] text-muted-foreground">
                  {t("trace.generationEmpty")}
                </p>
              ) : (
                trace.generation.map((item) => (
                  <div
                    key={item.id}
                    className="grid gap-1 rounded-lg border border-border/70 bg-card/60 p-2.5"
                  >
                    <div className="flex flex-wrap items-center gap-1.5 text-[0.62rem] text-muted-foreground">
                      <span className="font-medium text-foreground/80">
                        {t("trace.generatedBy")}
                      </span>
                      {item.source.discussionTitle && (
                        <span>
                          {t("trace.inDiscussion", {
                            title: item.source.discussionTitle,
                          })}
                        </span>
                      )}
                    </div>
                    {item.source.excerpt && (
                      <p className="line-clamp-2 text-[0.68rem] text-muted-foreground">
                        {item.source.excerpt}
                      </p>
                    )}
                    <ProposalInputDependencies
                      dependencies={item.source.inputDependencies}
                    />
                    {item.source.messageId && (
                      <div className="flex justify-end">
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          onClick={() => openGeneration(item)}
                        >
                          <MessageSquare data-icon="inline-start" />
                          {t("trace.openReply")}
                        </Button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </section>

            <section className="grid gap-1.5">
              <h3 className="text-xs font-semibold">
                {t("trace.modifications")}
              </h3>
              {trace.modifications.length === 0 ? (
                <p className="text-[0.68rem] text-muted-foreground">
                  {t("trace.modificationsEmpty")}
                </p>
              ) : (
                trace.modifications.map((item) => (
                  <div
                    key={item.id}
                    className="grid gap-1 rounded-lg border border-border/70 bg-card/60 p-2.5"
                  >
                    <div className="flex flex-wrap items-center gap-1.5 text-[0.62rem] text-muted-foreground">
                      <PencilLine className="size-3" />
                      <span className="font-medium text-foreground/80">
                        {changeLabel(item.source.change)}
                      </span>
                      {item.source.timestamp !== undefined && (
                        <span>{formatTime(item.source.timestamp, locale)}</span>
                      )}
                    </div>
                    {item.source.excerpt && (
                      <p className="line-clamp-2 text-[0.68rem] text-muted-foreground">
                        {item.source.excerpt}
                      </p>
                    )}
                    {item.source.originalExcerpt && (
                      <details className="text-[0.62rem] text-muted-foreground/80">
                        <summary className="cursor-pointer">
                          {t("trace.originalText")}
                        </summary>
                        <p className="mt-1 whitespace-pre-wrap">
                          {item.source.originalExcerpt}
                        </p>
                      </details>
                    )}
                  </div>
                ))
              )}
            </section>
          </div>
        ) : null}

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
          >
            {t("trace.close")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
