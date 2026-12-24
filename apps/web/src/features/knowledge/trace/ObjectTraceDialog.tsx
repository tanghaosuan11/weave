import { useEffect, useState, type ReactNode } from "react";
import type {
  ObjectTrace,
  TraceItem,
  TraceNotice,
  TraceSourceRef,
} from "@thinking/core";
import {
  ArrowDownLeft,
  ArrowUpRight,
  History,
  LoaderCircle,
  MessageSquare,
  PencilLine,
} from "lucide-react";
import { api } from "../../../infrastructure/http/api";
import { useI18n } from "../../../i18n";
import { useTraceNavigation } from "../../provenance/use-trace-navigation";
import { ProposalInputDependencies } from "../../provenance/ProposalInputDependencies";
import {
  auditActorLabel,
  historyCommandLabel,
} from "../../history/history-description";
import { objectTypeLabelKey } from "../object-type-meta";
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

interface ObjectTraceDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  objectId: string;
  objectTitle: string;
  boardId: string | null;
}

function formatTime(timestamp: number | undefined, locale: string) {
  if (timestamp === undefined) return null;
  return new Intl.DateTimeFormat(locale === "zh" ? "zh-CN" : "en", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(timestamp);
}

export function ObjectTraceDialog({
  open,
  onOpenChange,
  objectId,
  objectTitle,
  boardId,
}: ObjectTraceDialogProps) {
  const { t, locale } = useI18n();
  const navigation = useTraceNavigation();
  const [trace, setTrace] = useState<ObjectTrace | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setTrace(null);
    void api
      .getObjectTrace(objectId, boardId)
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
    // The dialog is opened for one object at a time; reload only on target.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, objectId, boardId]);

  function openMessage(source: TraceSourceRef) {
    onOpenChange(false);
    void navigation.openMessage(source);
  }

  function locateObject(targetId: string) {
    onOpenChange(false);
    navigation.locateObject(targetId);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[88vh] gap-3 overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <History className="size-4 text-primary" />
            {t("trace.title")}
          </DialogTitle>
          <DialogDescription>
            {objectTitle || t("trace.hint")}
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
            <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-border/70 bg-muted/20 px-2.5 py-2 text-[0.65rem] text-muted-foreground">
              <Badge variant="outline" className="rounded-full">
                {t(objectTypeLabelKey(trace.subject.objectType))}
              </Badge>
              <span>
                {t("trace.creator", {
                  creator: t(creatorLabelKey(trace.subject.origin)),
                })}
              </span>
              <span className="text-border">·</span>
              <span>
                {t("trace.updatedAt", {
                  time: formatTime(trace.subject.updatedAt, locale) ?? "",
                })}
              </span>
            </div>

            {trace.notices.length > 0 && (
              <div className="grid gap-1 rounded-lg border border-amber-500/25 bg-amber-500/[0.04] px-2.5 py-2 text-[0.65rem] leading-relaxed text-amber-800 dark:text-amber-300">
                {trace.notices.map((notice) => (
                  <p key={notice.code}>{noticeLabel(t, notice)}</p>
                ))}
              </div>
            )}

            <TraceGroup
              title={t("trace.contentOrigins")}
              count={trace.contentOrigins.length}
              empty={t("trace.contentOriginsEmpty")}
              hint={t("trace.contentOriginsHint")}
            >
              {trace.contentOrigins.map((item) => (
                <ContentOriginItem
                  key={item.id}
                  item={item}
                  locale={locale}
                  onOpenMessage={(source) => void openMessage(source)}
                />
              ))}
            </TraceGroup>

            <TraceGroup
              title={t("trace.generation")}
              count={trace.generation.length}
              empty={t("trace.generationEmpty")}
              hint={t("trace.generationHint")}
            >
              {trace.generation.map((item) => (
                <GenerationItem
                  key={item.id}
                  item={item}
                  locale={locale}
                  onOpenMessage={(source) => void openMessage(source)}
                />
              ))}
            </TraceGroup>

            <TraceGroup
              title={t("trace.support")}
              count={trace.support.length}
              empty={t("trace.supportEmpty")}
              hint={t("trace.supportHint")}
            >
              {trace.support.map((item) => (
                <SupportItem
                  key={item.id}
                  item={item}
                  onLocateObject={locateObject}
                />
              ))}
            </TraceGroup>

            <TraceGroup
              title={t("trace.modifications")}
              count={trace.modifications.length}
              empty={t("trace.modificationsEmpty")}
              hint={t("trace.modificationsHint")}
            >
              {trace.modifications.map((item) => (
                <ModificationItem key={item.id} item={item} />
              ))}
            </TraceGroup>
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

function creatorLabelKey(origin: ObjectTrace["subject"]["origin"]) {
  if (origin.type === "user") return "trace.creator.user" as const;
  if (origin.type === "ai") return "trace.creator.ai" as const;
  return "trace.creator.import" as const;
}

function noticeLabel(
  t: ReturnType<typeof useI18n>["t"],
  notice: TraceNotice,
): string {
  switch (notice.code) {
    case "object_modified":
      return t("trace.notice.objectModified");
    case "entity_modified":
      return t("trace.notice.entityModified");
    case "missing_content_sources":
      return t("trace.notice.missingSources", {
        count: notice.count ?? 0,
      });
    case "missing_generation_proposal":
      return t("trace.notice.missingProposal");
  }
}

function TraceGroup({
  title,
  count,
  empty,
  hint,
  children,
}: {
  title: string;
  count: number;
  empty: string;
  hint: string;
  children: ReactNode;
}) {
  return (
    <section className="grid gap-1.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <h3 className="text-xs font-semibold">{title}</h3>
        <span className="text-[0.6rem] text-muted-foreground">{count}</span>
      </div>
      {count > 0 ? (
        <>
          <p className="text-[0.62rem] leading-relaxed text-muted-foreground/80">
            {hint}
          </p>
          <div className="grid gap-1.5">{children}</div>
        </>
      ) : (
        <p className="rounded-md border border-dashed border-border/70 px-2.5 py-2 text-[0.68rem] text-muted-foreground">
          {empty}
        </p>
      )}
    </section>
  );
}

function ContentOriginItem({
  item,
  locale,
  onOpenMessage,
}: {
  item: TraceItem;
  locale: string;
  onOpenMessage: (source: TraceSourceRef) => void;
}) {
  const { t } = useI18n();
  const source = item.source;
  return (
    <div className="grid gap-1 rounded-lg border border-border/70 bg-card/60 p-2.5">
      <div className="flex flex-wrap items-center gap-1.5 text-[0.62rem] text-muted-foreground">
        <Badge variant="outline" className="rounded-full px-1.5 py-0">
          {source.messageRole === "user"
            ? t("trace.role.user")
            : t("trace.role.assistant")}
        </Badge>
        <span className="min-w-0 truncate font-medium text-foreground/80">
          {source.discussionTitle ?? t("trace.untitledDiscussion")}
        </span>
        {source.timestamp !== undefined && (
          <span>{formatTime(source.timestamp, locale)}</span>
        )}
      </div>
      {source.excerpt && (
        <p className="line-clamp-3 text-[0.68rem] leading-relaxed text-muted-foreground">
          {source.excerpt}
        </p>
      )}
      <div className="flex justify-end">
        <Button
          type="button"
          size="xs"
          variant="outline"
          onClick={() => onOpenMessage(source)}
        >
          <MessageSquare data-icon="inline-start" />
          {t("trace.openMessage")}
        </Button>
      </div>
    </div>
  );
}

function GenerationItem({
  item,
  locale,
  onOpenMessage,
}: {
  item: TraceItem;
  locale: string;
  onOpenMessage: (source: TraceSourceRef) => void;
}) {
  const { t } = useI18n();
  const source = item.source;
  return (
    <div className="grid gap-1 rounded-lg border border-border/70 bg-card/60 p-2.5">
      <div className="flex flex-wrap items-center gap-1.5 text-[0.62rem] text-muted-foreground">
        <span className="font-medium text-foreground/80">
          {t("trace.generatedBy")}
        </span>
        {source.discussionTitle && (
          <span>
            {t("trace.inDiscussion", {
              title: source.discussionTitle,
            })}
          </span>
        )}
        {source.timestamp !== undefined && (
          <span>{formatTime(source.timestamp, locale)}</span>
        )}
      </div>
      {source.excerpt && (
        <p className="line-clamp-2 text-[0.68rem] leading-relaxed text-muted-foreground">
          {source.excerpt}
        </p>
      )}
      <ProposalInputDependencies dependencies={source.inputDependencies} />
      {source.messageId && (
        <div className="flex justify-end">
          <Button
            type="button"
            size="xs"
            variant="outline"
            onClick={() => onOpenMessage(source)}
          >
            <MessageSquare data-icon="inline-start" />
            {t("trace.openReply")}
          </Button>
        </div>
      )}
    </div>
  );
}

function SupportItem({
  item,
  onLocateObject,
}: {
  item: TraceItem;
  onLocateObject: (objectId: string) => void;
}) {
  const { t } = useI18n();
  const source = item.source;
  if (!source.objectId) return null;
  const incoming = source.direction === "incoming";
  const Icon = incoming ? ArrowDownLeft : ArrowUpRight;
  return (
    <div className="grid gap-1 rounded-lg border border-border/70 bg-card/60 p-2.5">
      <div className="flex items-center gap-1.5 text-[0.68rem]">
        <Icon className="size-3 shrink-0 text-primary/80" />
        <span className="min-w-0 flex-1">
          {incoming
            ? t("trace.supportIncoming", {
                title: source.objectTitle ?? "",
              })
            : t("trace.supportOutgoing", {
                title: source.objectTitle ?? "",
              })}
        </span>
        <Button
          type="button"
          size="xs"
          variant="ghost"
          className="shrink-0"
          onClick={() => onLocateObject(source.objectId!)}
        >
          {t("trace.locateObject")}
        </Button>
      </div>
      {source.excerpt && (
        <p className="text-[0.65rem] leading-relaxed text-muted-foreground">
          {source.excerpt}
        </p>
      )}
    </div>
  );
}

function ModificationItem({ item }: { item: TraceItem }) {
  const { t } = useI18n();
  const source = item.source;
  if (source.kind === "entity_change") {
    const actionKey =
      source.action === "created"
        ? "trace.change.entityCreated"
        : source.action === "deleted"
          ? "trace.change.entityDeleted"
          : "trace.change.entityUpdated";
    const fields = source.changedFields?.join(", ") ?? "";
    const operations = source.operationIds?.join(", ") ?? "";
    return (
      <div className="grid gap-1 rounded-lg border border-border/70 bg-card/60 p-2.5">
        <div className="flex flex-wrap items-center gap-1.5 text-[0.62rem] text-muted-foreground">
          <PencilLine className="size-3" />
          <span className="font-medium text-foreground/80">
            {t(actionKey)}
          </span>
          {source.timestamp !== undefined && (
            <span>
              {new Intl.DateTimeFormat(undefined, {
                dateStyle: "medium",
                timeStyle: "short",
              }).format(source.timestamp)}
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[0.62rem] text-muted-foreground">
          {source.commandType && (
            <span>{historyCommandLabel(source.commandType, t)}</span>
          )}
          {source.actor && (
            <>
              <span aria-hidden>·</span>
              <span>{auditActorLabel(source.actor, t)}</span>
            </>
          )}
          {source.proposalId && (
            <>
              <span aria-hidden>·</span>
              <span>
                {t("trace.change.viaProposal", {
                  proposal: source.proposalId.slice(0, 8),
                })}
              </span>
            </>
          )}
          {operations && (
            <>
              <span aria-hidden>·</span>
              <span>{t("trace.change.operations", { operations })}</span>
            </>
          )}
        </div>
        {fields && (
          <p className="text-[0.68rem] leading-relaxed text-muted-foreground">
            {t("trace.change.fields", { fields })}
          </p>
        )}
      </div>
    );
  }
  const change =
    source.change === "edited"
      ? t("trace.change.edited")
      : source.change === "removed"
        ? t("trace.change.removed")
        : t("trace.change.created");
  return (
    <div className="grid gap-1 rounded-lg border border-border/70 bg-card/60 p-2.5">
      <div className="flex flex-wrap items-center gap-1.5 text-[0.62rem] text-muted-foreground">
        <PencilLine className="size-3" />
        <span className="font-medium text-foreground/80">{change}</span>
        {source.timestamp !== undefined && (
          <span>
            {new Intl.DateTimeFormat(undefined, {
              dateStyle: "medium",
              timeStyle: "short",
            }).format(source.timestamp)}
          </span>
        )}
      </div>
      {source.excerpt && (
        <p className="line-clamp-3 text-[0.68rem] leading-relaxed text-muted-foreground">
          {source.excerpt}
        </p>
      )}
      {source.originalExcerpt && (
        <details className="text-[0.62rem] text-muted-foreground/80">
          <summary className="cursor-pointer">
            {t("trace.originalText")}
          </summary>
          <p className="mt-1 whitespace-pre-wrap">{source.originalExcerpt}</p>
        </details>
      )}
    </div>
  );
}
