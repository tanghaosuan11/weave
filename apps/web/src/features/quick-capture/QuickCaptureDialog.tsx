import { useEffect, useMemo, useRef, useState } from "react";
import {
  activeObjectAnnotations,
  buildProposalFromExtraction,
  type AIProposalDraft,
  type KnowledgeSource,
  type ObjectExtraction,
  type ObjectUpdateExtraction,
  type RelationExtraction,
} from "@thinking/core";
import { LoaderCircle, PenLine, Sparkles } from "lucide-react";
import { dispatch } from "../../app/commands";
import {
  describeCommandError,
  readResultString,
} from "../../app/command-result";
import { useCanvasUI } from "../../state/canvas-ui";
import { useI18n } from "../../i18n";
import { useBoardSnapshot } from "../canvas/hooks/use-board-snapshot";
import { contextBuilder } from "../discussion/context-builder";
import { ProposalReview } from "../proposal/ProposalReview";
import { api } from "../../infrastructure/http/api";
import {
  requestObjectExtraction,
  requestObjectUpdateExtraction,
  requestRelationExtraction,
} from "./extraction-gateway";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";

export function QuickCaptureDialog() {
  const { t } = useI18n();
  const open = useCanvasUI((s) => s.quickCaptureOpen);
  const setOpen = useCanvasUI((s) => s.setQuickCaptureOpen);
  const workspaceId = useCanvasUI((s) => s.workspaceId);
  const boardId = useCanvasUI((s) => s.activeBoardId);
  const selectedPlacementIds = useCanvasUI((s) => s.selectedPlacementIds);
  const activeDiscussionId = useCanvasUI((s) => s.activeDiscussionId);
  const setActiveDiscussionId = useCanvasUI((s) => s.setActiveDiscussionId);
  const { snapshot } = useBoardSnapshot(boardId);

  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [includeRelations, setIncludeRelations] = useState(false);
  const [includeUpdates, setIncludeUpdates] = useState(false);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [proposalId, setProposalId] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const selectedObjectIds = useMemo(() => {
    if (!snapshot) return [];
    return snapshot.placements
      .filter((item) => selectedPlacementIds.includes(item.placement.id))
      .map((item) => item.object.id);
  }, [snapshot, selectedPlacementIds]);

  useEffect(() => {
    if (open) {
      const seed = useCanvasUI.getState().quickCaptureSeed;
      setText(seed ?? "");
      if (seed !== null) {
        useCanvasUI.getState().setQuickCaptureSeed(null);
      }
      setIncludeRelations(false);
      setIncludeUpdates(false);
      setWarnings([]);
      setError(null);
      setProposalId(null);
      setBusy(false);
      return;
    }
    abortRef.current?.abort();
    setBusy(false);
  }, [open]);

  useEffect(() => {
    return () => abortRef.current?.abort();
  }, []);

  async function ensureDiscussion(): Promise<string | null> {
    if (!boardId) return null;
    if (activeDiscussionId) {
      const existing = await api
        .getDiscussion(activeDiscussionId)
        .catch(() => null);
      if (existing?.boardId === boardId) return activeDiscussionId;
      setActiveDiscussionId(null);
    }
    const result = await dispatch({
      type: "create_discussion",
      boardId,
      title: t("quickCapture.discussionTitle"),
    });
    if (!result.ok) {
      setError(describeCommandError(result.error));
      return null;
    }
    const id = readResultString(result.value, "discussionId");
    if (id) setActiveDiscussionId(id);
    return id;
  }

  async function structureThought() {
    if (!boardId || !workspaceId || !snapshot || busy) return;
    const thought = text.trim();
    if (!thought) {
      setError(t("quickCapture.empty"));
      return;
    }

    setBusy(true);
    setError(null);
    setProposalId(null);
    const controller = new AbortController();
    abortRef.current = controller;
    let assistantMessageId: string | null = null;

    try {
      const discussionId = await ensureDiscussion();
      if (!discussionId) return;

      const { context, snapshot: contextSnapshot } = await contextBuilder.build({
        boardId,
        discussionId,
        userPrompt: thought,
        selectedObjectIds,
      });

      // Existing cards the model may link to. Only indices and excerpts cross
      // the model boundary; ids stay in the client/builder.
      const relationObjects = [
        ...context.selectedObjects,
        ...context.relatedObjects,
      ]
        .slice(0, 12)
        .map((object) => ({
          objectId: object.id,
          type: object.type,
          title: object.title,
          bodyExcerpt: object.bodyExcerpt,
        }));

      // Only explicitly selected cards may receive annotations.
      const updateObjects = includeUpdates
        ? selectedObjectIds
            .map(
              (objectId) =>
                snapshot.placements.find(
                  (item) => item.object.id === objectId,
                )?.object,
            )
            .filter((object): object is NonNullable<typeof object> =>
              Boolean(object),
            )
            .slice(0, 12)
            .map((object) => ({
              objectId: object.id,
              type: object.type,
              title: object.title,
              bodyExcerpt: object.body.text.slice(0, 2000),
              annotations: activeObjectAnnotations(object)
                .slice(-3)
                .map((annotation) => annotation.text.slice(0, 1000)),
            }))
        : [];

      const userResult = await dispatch({
        type: "append_user_message",
        discussionId,
        content: thought,
        contextSnapshot,
      });
      if (!userResult.ok) {
        setError(describeCommandError(userResult.error));
        return;
      }
      const userMessageId = readResultString(userResult.value, "messageId");

      const requestId = crypto.randomUUID();
      const startResult = await dispatch({
        type: "start_assistant_turn",
        discussionId,
        requestId,
      });
      if (!startResult.ok) {
        setError(describeCommandError(startResult.error));
        return;
      }
      const messageId = readResultString(startResult.value, "messageId");
      if (!messageId) {
        setError(t("discussion.missingMessageId"));
        return;
      }
      assistantMessageId = messageId;

      let extraction: ObjectExtraction;
      try {
        extraction = await requestObjectExtraction(
          {
            requestId,
            boardId,
            sourceText: thought,
            existingObjects: [
              ...context.selectedObjects,
              ...context.relatedObjects,
            ]
              .slice(0, 12)
              .map((object) => ({
                objectId: object.id,
                type: object.type,
                title: object.title,
              })),
          },
          controller.signal,
        );
      } catch (cause) {
        if (controller.signal.aborted) {
          await dispatch({
            type: "fail_assistant_turn",
            messageId,
            status: "cancelled",
          });
          return;
        }
        const message =
          cause instanceof Error ? cause.message : t("quickCapture.error");
        await dispatch({
          type: "fail_assistant_turn",
          messageId,
          status: "error",
          errorCode: "EXTRACTION_FAILED",
          finalContent: message,
        });
        setError(message);
        return;
      }

      if (controller.signal.aborted) {
        await dispatch({
          type: "fail_assistant_turn",
          messageId,
          status: "cancelled",
        });
        return;
      }

      let relations: RelationExtraction | null = null;
      if (includeRelations) {
        try {
          relations = await requestRelationExtraction(
            {
              requestId,
              boardId,
              sourceText: thought,
              items: extraction.items,
              existingObjects: relationObjects,
            },
            controller.signal,
          );
        } catch (cause) {
          if (controller.signal.aborted) {
            await dispatch({
              type: "fail_assistant_turn",
              messageId,
              status: "cancelled",
            });
            return;
          }
          setWarnings((prev) => [
            ...prev,
            t("quickCapture.relationFailed"),
          ]);
        }
      }

      let updates: ObjectUpdateExtraction | null = null;
      if (includeUpdates && updateObjects.length > 0) {
        try {
          updates = await requestObjectUpdateExtraction(
            {
              requestId,
              boardId,
              sourceText: thought,
              objects: updateObjects,
            },
            controller.signal,
          );
        } catch (cause) {
          if (controller.signal.aborted) {
            await dispatch({
              type: "fail_assistant_turn",
              messageId,
              status: "cancelled",
            });
            return;
          }
          setWarnings((prev) => [...prev, t("quickCapture.updateFailed")]);
        }
      }

      let draft: AIProposalDraft;
      let operationSources: Record<string, KnowledgeSource[]> = {};
      try {
        const sources: KnowledgeSource[] = userMessageId
          ? [
              {
                kind: "discussion_message",
                discussionId,
                messageId: userMessageId,
              },
            ]
          : [];
        const built = buildProposalFromExtraction({
          extraction,
          relations,
          existingObjects: relationObjects.map((object) => ({
            objectId: object.objectId,
          })),
          updates,
          updateTargets: updateObjects.map((object) => ({
            objectId: object.objectId,
          })),
          summary: t("quickCapture.proposalSummary", {
            count: extraction.items.length,
          }),
          sources,
        });
        draft = built.draft;
        operationSources = built.operationSources;
      } catch (cause) {
        const message =
          cause instanceof Error ? cause.message : t("quickCapture.noProposal");
        await dispatch({
          type: "fail_assistant_turn",
          messageId,
          status: "error",
          errorCode: "EMPTY_EXTRACTION",
          finalContent: message,
        });
        setError(message);
        return;
      }

      const completeResult = await dispatch({
        type: "complete_assistant_turn",
        messageId,
        content: t("quickCapture.extracted", {
          count: extraction.items.length,
        }),
        provider: "openai-compatible",
        proposal: {
          boardId,
          draft,
          ...(Object.keys(operationSources).length > 0
            ? { operationSources }
            : {}),
          observedBoardRevision: context.board.revision,
          baseObjectRevisions: [
            ...context.selectedObjects,
            ...context.relatedObjects,
          ]
            .slice(0, 50)
            .map((object) => ({
              objectId: object.id,
              revision: object.revision,
            })),
          baseRelationRevisions: context.relations.map((relation) => ({
            relationId: relation.id,
            revision: relation.revision,
          })),
        },
      });
      if (!completeResult.ok) {
        setError(describeCommandError(completeResult.error));
        return;
      }
      const nextProposalId = readResultString(
        completeResult.value,
        "proposalId",
      );
      if (!nextProposalId) {
        setError(t("quickCapture.noProposal"));
        return;
      }
      setProposalId(nextProposalId);
    } catch (cause) {
      if (controller.signal.aborted) {
        if (assistantMessageId) {
          await dispatch({
            type: "fail_assistant_turn",
            messageId: assistantMessageId,
            status: "cancelled",
          });
        }
      } else {
        setError(
          cause instanceof Error ? cause.message : t("quickCapture.error"),
        );
      }
    } finally {
      setBusy(false);
      if (abortRef.current === controller) abortRef.current = null;
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-h-[85vh] gap-4 overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <PenLine className="size-4 text-primary" />
            {t("quickCapture.title")}
          </DialogTitle>
          <DialogDescription>{t("quickCapture.description")}</DialogDescription>
        </DialogHeader>

        {proposalId ? (
          <div className="grid gap-3">
            <p className="text-xs leading-relaxed text-muted-foreground">
              {t("quickCapture.reviewHint")}
            </p>
            {warnings.map((message) => (
              <p
                key={message}
                className="rounded-lg border border-amber-500/25 bg-amber-500/5 px-2.5 py-2 text-xs text-amber-800 dark:text-amber-300"
              >
                {message}
              </p>
            ))}
            <ProposalReview proposalId={proposalId} snapshot={snapshot} />
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setProposalId(null);
                  setText("");
                  setError(null);
                }}
              >
                {t("quickCapture.startAnother")}
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => setOpen(false)}
              >
                {t("quickCapture.close")}
              </Button>
            </div>
          </div>
        ) : (
          <div className="grid gap-3">
            <Textarea
              value={text}
              onChange={(event) => setText(event.target.value)}
              placeholder={t("quickCapture.placeholder")}
              rows={6}
              className="min-h-32 resize-none"
              disabled={busy}
            />
            <label className="flex items-center gap-2 text-xs text-muted-foreground">
              <input
                type="checkbox"
                className="size-3.5 rounded border-border accent-primary"
                checked={includeRelations}
                disabled={busy}
                onChange={(event) => setIncludeRelations(event.target.checked)}
              />
              {t("quickCapture.suggestRelations")}
            </label>
            {selectedObjectIds.length > 0 && (
              <p className="-mt-1 pl-5 text-[0.68rem] text-muted-foreground/80">
                {t("quickCapture.relationsUseSelection", {
                  count: selectedObjectIds.length,
                })}
              </p>
            )}
            {selectedObjectIds.length > 0 && (
              <>
                <label className="flex items-center gap-2 text-xs text-muted-foreground">
                  <input
                    type="checkbox"
                    className="size-3.5 rounded border-border accent-primary"
                    checked={includeUpdates}
                    disabled={busy}
                    onChange={(event) =>
                      setIncludeUpdates(event.target.checked)
                    }
                  />
                  {t("quickCapture.suggestUpdates")}
                </label>
                <p className="-mt-1 pl-5 text-[0.68rem] text-muted-foreground/80">
                  {t("quickCapture.updatesUseSelection")}
                </p>
              </>
            )}
            {error && (
              <p className="rounded-lg border border-destructive/25 bg-destructive/5 px-2.5 py-2 text-xs text-destructive">
                {error}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => setOpen(false)}
              >
                {t("quickCapture.cancel")}
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={busy || !text.trim() || !snapshot}
                onClick={() => void structureThought()}
              >
                {busy ? (
                  <LoaderCircle
                    data-icon="inline-start"
                    className="animate-spin"
                  />
                ) : (
                  <Sparkles data-icon="inline-start" />
                )}
                {busy
                  ? t("quickCapture.structuring")
                  : t("quickCapture.structure")}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
