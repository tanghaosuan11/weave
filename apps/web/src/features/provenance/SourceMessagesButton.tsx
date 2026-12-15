import { useEffect, useMemo, useState } from "react";
import type { Discussion, KnowledgeSource, Message } from "@thinking/core";
import { LoaderCircle, MessageSquare } from "lucide-react";
import { api } from "../../infrastructure/http/api";
import { useCanvasUI } from "../../state/canvas-ui";
import { useI18n } from "../../i18n";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface SourceMessagesButtonProps {
  sources: KnowledgeSource[];
  label?: string;
  size?: "xs" | "sm";
  variant?: "ghost" | "outline";
  className?: string;
}

/**
 * Lazy source-message explorer. The button is cheap; discussion/message data
 * is fetched only when the user opens it.
 */
export function SourceMessagesButton({
  sources,
  label,
  size = "xs",
  variant = "ghost",
  className,
}: SourceMessagesButtonProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const uniqueSources = useMemo(() => {
    const seen = new Set<string>();
    return sources.filter((source) => {
      const key = `${source.discussionId}:${source.messageId}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [sources]);
  if (uniqueSources.length === 0) return null;

  return (
    <>
      <Button
        type="button"
        size={size}
        variant={variant}
        className={className}
        onClick={(event) => {
          event.stopPropagation();
          setOpen(true);
        }}
      >
        <MessageSquare data-icon="inline-start" />
        {label ?? t("sourceMessages.button", { count: uniqueSources.length })}
      </Button>
      <SourceMessagesDialog
        open={open}
        onOpenChange={setOpen}
        sources={uniqueSources}
      />
    </>
  );
}

function SourceMessagesDialog({
  open,
  onOpenChange,
  sources,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sources: KnowledgeSource[];
}) {
  const { t } = useI18n();
  const activeBoardId = useCanvasUI((s) => s.activeBoardId);
  const setActiveBoard = useCanvasUI((s) => s.setActiveBoard);
  const setEditingObject = useCanvasUI((s) => s.setEditingObject);
  const setActiveDiscussionId = useCanvasUI(
    (s) => s.setActiveDiscussionId,
  );
  const setDiscussionOpen = useCanvasUI((s) => s.setDiscussionOpen);
  const requestDiscussionFocus = useCanvasUI(
    (s) => s.requestDiscussionFocus,
  );
  const [details, setDetails] = useState<
    Record<
      string,
      { discussion: Discussion | null; message: Message | null }
    >
  >({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sourceKey = sources
    .map((source) => `${source.discussionId}:${source.messageId}`)
    .join("|");

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    const discussionIds = [
      ...new Set(sources.map((source) => source.discussionId)),
    ];
    void Promise.all(
      discussionIds.map(async (discussionId) => {
        const [discussion, messages] = await Promise.all([
          api.getDiscussion(discussionId).catch(() => null),
          api.listMessages(discussionId).catch(() => []),
        ]);
        return { discussionId, discussion, messages };
      }),
    )
      .then((results) => {
        if (cancelled) return;
        const next: typeof details = {};
        for (const source of sources) {
          const result = results.find(
            (item) => item.discussionId === source.discussionId,
          );
          next[`${source.discussionId}:${source.messageId}`] = {
            discussion: result?.discussion ?? null,
            message:
              result?.messages.find(
                (message) => message.id === source.messageId,
              ) ?? null,
          };
        }
        setDetails(next);
      })
      .catch(() => {
        if (!cancelled) setError(t("sourceMessages.failed"));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // sourceKey captures the source set; component data is immutable here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, sourceKey]);

  async function openMessage(source: KnowledgeSource) {
    const key = `${source.discussionId}:${source.messageId}`;
    const detail = details[key];
    const discussion =
      detail?.discussion ??
      (await api.getDiscussion(source.discussionId).catch(() => null));
    if (!discussion) return;
    onOpenChange(false);
    setEditingObject(null);
    if (discussion.boardId !== activeBoardId) {
      setActiveBoard(discussion.boardId);
    }
    setActiveDiscussionId(discussion.id);
    setDiscussionOpen(true);
    requestDiscussionFocus(discussion.id, source.messageId);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[80vh] gap-3 overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <MessageSquare className="size-4 text-primary" />
            {t("sourceMessages.title")}
          </DialogTitle>
          <DialogDescription>{t("sourceMessages.hint")}</DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="flex items-center gap-2 rounded-lg border border-border/70 bg-card/70 px-3 py-8 text-sm text-muted-foreground">
            <LoaderCircle className="size-4 animate-spin" />
            {t("sourceMessages.loading")}
          </div>
        ) : error ? (
          <p className="rounded-lg border border-destructive/25 bg-destructive/5 px-3 py-4 text-xs text-destructive">
            {error}
          </p>
        ) : (
          <div className="grid gap-2">
            {sources.map((source) => {
              const key = `${source.discussionId}:${source.messageId}`;
              const detail = details[key];
              return (
                <div
                  key={key}
                  className="grid gap-1 rounded-lg border border-border/70 bg-card/60 p-2.5"
                >
                  <div className="flex flex-wrap items-center gap-1.5 text-[0.62rem] text-muted-foreground">
                    <span className="font-medium text-foreground/80">
                      {detail?.discussion?.title ??
                        t("sourceMessages.untitledDiscussion")}
                    </span>
                    {detail?.message && (
                      <span>
                        {detail.message.role === "user"
                          ? t("discussion.roleUser")
                          : t("discussion.roleAssistant")}
                      </span>
                    )}
                  </div>
                  {detail?.message ? (
                    <p className="line-clamp-3 text-[0.68rem] leading-relaxed text-muted-foreground">
                      {detail.message.content}
                    </p>
                  ) : (
                    <p className="text-[0.68rem] text-muted-foreground">
                      {t("sourceMessages.unavailable")}
                    </p>
                  )}
                  <div className="flex justify-end">
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      disabled={!detail?.message}
                      onClick={() => void openMessage(source)}
                    >
                      <MessageSquare data-icon="inline-start" />
                      {t("sourceMessages.open")}
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
          >
            {t("sourceMessages.close")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
