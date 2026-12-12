import { useEffect, useMemo, useRef, useState } from "react";
import type { AIProposalDraft } from "@thinking/core";
import { LoaderCircle, PenLine, Sparkles } from "lucide-react";
import { dispatch } from "../../app/commands";
import {
  describeCommandError,
  readResultString,
} from "../../app/command-result";
import { useCanvasUI } from "../../state/canvas-ui";
import { useI18n } from "../../i18n";
import { httpAIGateway } from "../../infrastructure/http/ai-gateway";
import { useBoardSnapshot } from "../canvas/hooks/use-board-snapshot";
import { contextBuilder } from "../discussion/context-builder";
import { ProposalReview } from "../proposal/ProposalReview";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";

const QUICK_CAPTURE_INSTRUCTIONS = [
  "Quick capture: structure the raw thought below into knowledge objects.",
  "Create only what the thought directly supports. Prefer 1-4 objects.",
  "Use note for raw observations; question/claim/hypothesis only when clearly implied.",
  "Do not invent facts, evidence, sources, or citations.",
  "Place new objects on the board. Keep titles short; put detail in the body.",
  "Write summary, response, titles, and bodies in the same language as the raw thought.",
  "Relations must have clear endpoints. Return the normal proposal JSON.",
].join("\n");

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
      setText("");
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
    if (activeDiscussionId) return activeDiscussionId;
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

      let full = "";
      let draft: AIProposalDraft | undefined;
      let failed: { code: string; message: string } | null = null;
      const prompt = `${QUICK_CAPTURE_INSTRUCTIONS}\n\nRaw thought:\n${thought}`;

      for await (const event of httpAIGateway.streamTurn(
        {
          requestId,
          mode: "propose",
          prompt,
          context,
          boardId,
          discussionId,
        },
        controller.signal,
      )) {
        if (event.type === "delta") {
          full += event.text;
        } else if (event.type === "proposal_draft") {
          draft = event.draft;
          if (!full && draft.response) full = draft.response;
        } else if (event.type === "error") {
          failed = { code: event.code, message: event.message };
        }
      }

      if (controller.signal.aborted) {
        await dispatch({
          type: "fail_assistant_turn",
          messageId,
          status: "cancelled",
          finalContent: full,
        });
        return;
      }

      if (failed) {
        await dispatch({
          type: "fail_assistant_turn",
          messageId,
          status: "error",
          errorCode: failed.code,
          finalContent: full || failed.message,
        });
        setError(failed.message);
        return;
      }
      if (!draft) {
        await dispatch({
          type: "fail_assistant_turn",
          messageId,
          status: "error",
          errorCode: "NO_PROPOSAL",
          finalContent: full,
        });
        setError(t("quickCapture.noProposal"));
        return;
      }

      const completeResult = await dispatch({
        type: "complete_assistant_turn",
        messageId,
        content: full || draft.response || "",
        provider: "openai-compatible",
        proposal: {
          boardId,
          draft,
          baseBoardRevision: context.board.revision,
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
