import { useEffect, useMemo, useState } from "react";
import {
  buildProposalFromDiscussionSynthesis,
  type DiscussionCrystallizationItem,
  type KnowledgeObjectType,
  type Message,
  type Revision,
} from "@thinking/core";
import { LoaderCircle, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { api } from "../../infrastructure/http/api";
import { dispatch } from "../../app/commands";
import { describeCommandError } from "../../app/command-result";
import { useCanvasUI } from "../../state/canvas-ui";
import { useI18n } from "../../i18n";
import {
  objectTypeIcon,
  objectTypeLabelKey,
} from "../knowledge/object-type-meta";
import { requestDiscussionCrystallization } from "./crystallization-gateway";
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
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

interface CrystallizeExistingObject {
  objectId: string;
  type: KnowledgeObjectType;
  title: string;
  revision: Revision;
  body?: string;
  annotationTexts?: string[];
}

interface CrystallizeDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  boardId: string | null;
  discussionId: string | null;
  selectedText: string;
  selectedMessageIds: string[];
  messages: Message[];
  existingObjects: CrystallizeExistingObject[];
  boardRevision: Revision | null;
  onCreated: (objectIds: string[]) => void;
}

interface Candidate extends DiscussionCrystallizationItem {
  selected: boolean;
}

export function CrystallizeDialog({
  open,
  onOpenChange,
  boardId,
  discussionId,
  selectedText,
  selectedMessageIds,
  messages,
  existingObjects,
  boardRevision,
  onCreated,
}: CrystallizeDialogProps) {
  const { t } = useI18n();
  const setLastError = useCanvasUI((s) => s.setLastError);
  const [items, setItems] = useState<Candidate[]>([]);
  const [requestMessages, setRequestMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const contextMessages = useMemo(() => {
    const eligible = messages.filter(
      (message) => message.role === "user" || message.status === "complete",
    );
    const selected = eligible.filter((message) =>
      selectedMessageIds.includes(message.id),
    );
    const recent = eligible.slice(-8);
    const byId = new Map(
      [...selected, ...recent].map((message) => [message.id, message]),
    );
    return [...byId.values()];
  }, [messages, selectedMessageIds]);

  useEffect(() => {
    if (!open || !boardId || !discussionId || !selectedText.trim()) return;
    const controller = new AbortController();
    let timedOut = false;
    const timeout = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 240_000);
    setLoading(true);
    setError(null);
    setItems([]);
    setRequestMessages(contextMessages);
    void requestDiscussionCrystallization(
      {
        requestId: crypto.randomUUID(),
        boardId,
        discussionId,
        selectedText: selectedText.trim(),
        messages: contextMessages.map((message) => ({
          messageId: message.id,
          role: message.role,
          content: message.content,
        })),
        existingObjects: existingObjects.slice(0, 12).map((object) => ({
          objectId: object.objectId,
          type: object.type,
          title: object.title,
        })),
      },
      controller.signal,
    )
      .then((extraction) => {
        if (controller.signal.aborted) return;
        setItems(
          extraction.items.map((item) => ({ ...item, selected: true })),
        );
      })
      .catch((cause) => {
        if (controller.signal.aborted && !timedOut) return;
        setError(
          timedOut
            ? t("crystallize.timeout")
            : cause instanceof Error
              ? cause.message
              : t("crystallize.error"),
        );
      })
      .finally(() => {
        window.clearTimeout(timeout);
        if (!controller.signal.aborted || timedOut) setLoading(false);
      });
    return () => {
      window.clearTimeout(timeout);
      controller.abort();
      setLoading(false);
    };
    // existingObjects is captured when the dialog opens; depending on the
    // array would refetch on every parent render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, boardId, discussionId, selectedText, contextMessages, t]);

  const selectedItems = items.filter((item) => item.selected);

  function updateItem(
    index: number,
    patch: Partial<Pick<Candidate, "title" | "body" | "selected">>,
  ) {
    setItems((current) =>
      current.map((item, itemIndex) =>
        itemIndex === index ? { ...item, ...patch } : item,
      ),
    );
  }

  async function createCards() {
    if (
      !boardId ||
      !discussionId ||
      !boardRevision ||
      selectedItems.length === 0 ||
      creating
    ) {
      return;
    }
    setCreating(true);
    setError(null);
    try {
      const extraction = {
        items: selectedItems.map((item) => ({
          type: item.type,
          title: item.title.trim(),
          body: item.body.trim(),
          sourceMessageIndexes: item.sourceMessageIndexes,
        })),
        relations: [],
        openQuestions: [],
      };
      const { draft, operationSources } =
        buildProposalFromDiscussionSynthesis({
          extraction,
          discussionId,
          messages: requestMessages.map((message) => ({
            messageId: message.id,
          })),
          existingObjects: existingObjects.map((object) => ({
            objectId: object.objectId,
            type: object.type,
            title: object.title,
            body: object.body,
            annotationTexts: object.annotationTexts,
          })),
          summary: t("crystallize.proposalSummary", {
            count: selectedItems.length,
          }),
        });
      const operationIds = draft.operations.map((operation) => operation.opId);
      const created = await dispatch({
        type: "create_discussion_proposal",
        discussionId,
        draft,
        operationSources,
        baseBoardRevision: boardRevision,
        baseObjectRevisions: existingObjects.map((object) => ({
          objectId: object.objectId,
          revision: object.revision,
        })),
      });
      if (!created.ok) {
        setLastError(describeCommandError(created.error));
        return;
      }
      const proposalId = readResultString(
        created.value.result,
        "proposalId",
      );
      if (!proposalId) {
        setError(t("crystallize.error"));
        return;
      }
      const applied = await dispatch({
        type: "apply_proposal",
        proposalId,
        operationIds,
      });
      if (!applied.ok) {
        setLastError(describeCommandError(applied.error));
        return;
      }
      const proposal = await api.getProposal(proposalId);
      const candidateByKey = new Map(
        selectedItems.map((item) => [
          `${item.type}\u0000${item.title.trim()}`,
          item,
        ]),
      );
      const touchedObjectIds = new Set<string>();
      for (const operation of proposal.draft.operations) {
        if (operation.type === "append_object_annotation") {
          touchedObjectIds.add(operation.target.objectId);
          continue;
        }
        if (operation.type !== "create_object") continue;
        const objectId = proposal.operationStates.find(
          (state) => state.opId === operation.opId,
        )?.resolvedEntityId;
        if (!objectId) continue;
        touchedObjectIds.add(objectId);
        const candidate = candidateByKey.get(
          `${operation.object.type}\u0000${operation.object.title}`,
        );
        if (!candidate) continue;
        const object = await api.getObject(objectId);
        const updated = await dispatch({
          type: "update_object",
          objectId,
          expectedRevision: object.revision,
          patch: {
            revisit: {
              assumptions: candidate.assumptions,
              ...(candidate.revisitWhen
                ? { when: candidate.revisitWhen }
                : {}),
              ...(candidate.rationale
                ? { rationale: candidate.rationale }
                : {}),
            },
          },
        });
        if (!updated.ok) {
          setLastError(describeCommandError(updated.error));
        }
      }
      const objectIds = [...touchedObjectIds];
      toast.success(
        t("crystallize.created", { count: objectIds.length }),
      );
      onOpenChange(false);
      onCreated(objectIds);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : t("crystallize.error"),
      );
    } finally {
      setCreating(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-hidden sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="size-4 text-primary" />
            {t("crystallize.title")}
          </DialogTitle>
          <DialogDescription>
            {t("crystallize.description")}
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-[58vh] overflow-y-auto pr-1">
          {loading ? (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-dashed border-border px-3 py-6 text-sm text-muted-foreground">
              <div className="flex items-center gap-2">
                <LoaderCircle className="size-4 animate-spin" />
                {t("crystallize.loading")}
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onOpenChange(false)}
              >
                {t("common.cancel")}
              </Button>
            </div>
          ) : error ? (
            <div className="grid gap-2 rounded-xl border border-destructive/30 bg-destructive/5 p-3">
              <p className="text-sm">{error}</p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="justify-self-start"
                onClick={() => onOpenChange(false)}
              >
                {t("crystallize.close")}
              </Button>
            </div>
          ) : items.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border px-3 py-8 text-center text-sm text-muted-foreground">
              {t("crystallize.empty")}
            </p>
          ) : (
            <div className="grid gap-2.5">
              <p className="rounded-lg bg-muted/40 px-2.5 py-1.5 text-xs leading-relaxed text-muted-foreground">
                {t("crystallize.selectedText")}：{selectedText.slice(0, 180)}
              </p>
              {items.map((item, index) => {
                const Icon = objectTypeIcon(item.type);
                return (
                  <div
                    key={`${item.title}-${index}`}
                    className="grid gap-2 rounded-xl border border-border bg-card p-3"
                  >
                    <div className="flex items-start gap-2.5">
                      <input
                        type="checkbox"
                        className="mt-1 size-4 shrink-0 rounded border-border accent-primary"
                        checked={item.selected}
                        onChange={(event) =>
                          updateItem(index, {
                            selected: event.target.checked,
                          })
                        }
                      />
                      <div className="grid min-w-0 flex-1 gap-1.5">
                        <div className="flex items-center gap-1.5">
                          <Badge
                            variant="outline"
                            className="gap-1 rounded-md px-1.5 text-[0.62rem] uppercase tracking-wide"
                          >
                            <Icon className="size-3" />
                            {t(objectTypeLabelKey(item.type))}
                          </Badge>
                          <span className="text-[0.68rem] text-muted-foreground">
                            {t("crystallize.rationale")}：{item.rationale}
                          </span>
                        </div>
                        <Input
                          value={item.title}
                          maxLength={160}
                          onChange={(event) =>
                            updateItem(index, { title: event.target.value })
                          }
                        />
                        <Textarea
                          value={item.body}
                          rows={3}
                          className="min-h-16 resize-none text-sm"
                          onChange={(event) =>
                            updateItem(index, { body: event.target.value })
                          }
                        />
                        {item.assumptions.length > 0 && (
                          <p className="text-[0.68rem] leading-relaxed text-muted-foreground">
                            {t("crystallize.assumptions")}：
                            {item.assumptions.join("；")}
                          </p>
                        )}
                        {item.revisitWhen && (
                          <p className="text-[0.68rem] leading-relaxed text-muted-foreground">
                            {t("crystallize.revisitWhen")}：
                            {item.revisitWhen}
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <DialogFooter className="gap-2 sm:justify-between">
          <p className="text-xs text-muted-foreground">
            {t("crystallize.editHint")}
          </p>
          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={creating}
              onClick={() => onOpenChange(false)}
            >
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              disabled={
                loading ||
                creating ||
                selectedItems.length === 0 ||
                selectedItems.some((item) => !item.title.trim())
              }
              onClick={() => void createCards()}
            >
              {creating ? (
                <LoaderCircle
                  data-icon="inline-start"
                  className="animate-spin"
                />
              ) : (
                <Sparkles data-icon="inline-start" />
              )}
              {creating
                ? t("crystallize.creating")
                : t("crystallize.create", {
                    count: selectedItems.length,
                  })}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function readResultString(value: unknown, key: string): string | null {
  if (!value || typeof value !== "object" || !(key in value)) return null;
  const field = (value as Record<string, unknown>)[key];
  return typeof field === "string" ? field : null;
}
