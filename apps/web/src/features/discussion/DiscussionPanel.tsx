import { useEffect, useMemo, useRef, useState } from "react";
import type {
  AIProposalDraft,
  AITaskMode,
  Discussion,
  Message,
  AIProposalRecord,
} from "@thinking/core";
import { dispatch } from "../../app/commands";
import { describeCommandError } from "../../app/command-result";
import { useCanvasUI } from "../../state/canvas-ui";
import { contextBuilder } from "./context-builder";
import { httpAIGateway } from "../../infrastructure/http/ai-gateway";
import { useBoardSnapshot } from "../canvas/hooks/use-board-snapshot";
import { ProposalReview } from "../proposal/ProposalReview";
import { api } from "../../infrastructure/http/api";
import { useRemoteQuery } from "../../hooks/use-remote-list";
import { useI18n } from "../../i18n";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

export function DiscussionPanel() {
  const { t } = useI18n();
  const open = useCanvasUI((s) => s.discussionOpen);
  const boardId = useCanvasUI((s) => s.activeBoardId);
  const workspaceId = useCanvasUI((s) => s.workspaceId);
  const discussionId = useCanvasUI((s) => s.activeDiscussionId);
  const setActiveDiscussionId = useCanvasUI((s) => s.setActiveDiscussionId);
  const selectedPlacementIds = useCanvasUI((s) => s.selectedPlacementIds);
  const setLastError = useCanvasUI((s) => s.setLastError);
  const { snapshot } = useBoardSnapshot(boardId);

  const [prompt, setPrompt] = useState("");
  const [mode, setMode] = useState<AITaskMode>("answer");
  const [streamingText, setStreamingText] = useState("");
  const [busy, setBusy] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const discussions = useRemoteQuery<Discussion[]>(
    boardId,
    () => api.listDiscussions(boardId!),
    [],
  );
  const messages = useRemoteQuery<Message[]>(
    discussionId,
    () => api.listMessages(discussionId!),
    [],
  );
  const proposals = useRemoteQuery<AIProposalRecord[]>(
    discussionId,
    () => api.listProposals(discussionId!),
    [],
  );

  useEffect(() => {
    if (!discussionId && discussions.length > 0) {
      setActiveDiscussionId(discussions[0]!.id);
    }
  }, [discussionId, discussions, setActiveDiscussionId]);

  const selectedObjectIds = useMemo(() => {
    if (!snapshot) return [];
    return snapshot.placements
      .filter((p) => selectedPlacementIds.includes(p.placement.id))
      .map((p) => p.object.id);
  }, [snapshot, selectedPlacementIds]);

  if (!open) return null;

  async function ensureDiscussion(): Promise<string | null> {
    if (discussionId) return discussionId;
    if (!boardId) return null;
    const result = await dispatch({
      type: "create_discussion",
      boardId,
      title: t("discussion.defaultTitle"),
    });
    if (!result.ok) {
      setLastError(describeCommandError(result.error));
      return null;
    }
    const id =
      result.value.result &&
      typeof result.value.result === "object" &&
      result.value.result !== null &&
      "discussionId" in result.value.result
        ? String((result.value.result as { discussionId: string }).discussionId)
        : null;
    if (id) setActiveDiscussionId(id);
    return id;
  }

  async function send() {
    if (!boardId || !workspaceId || !prompt.trim() || busy) return;
    const activeId = await ensureDiscussion();
    if (!activeId) return;

    setBusy(true);
    setStreamingText("");
    const requestId = crypto.randomUUID();
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const { context, snapshot: contextSnapshot } = await contextBuilder.build({
        boardId,
        discussionId: activeId,
        userPrompt: prompt,
        selectedObjectIds,
      });

      const userResult = await dispatch({
        type: "append_user_message",
        discussionId: activeId,
        content: prompt,
        contextSnapshot,
      });
      if (!userResult.ok) {
        setLastError(describeCommandError(userResult.error));
        return;
      }

      const startResult = await dispatch({
        type: "start_assistant_turn",
        discussionId: activeId,
        requestId,
      });
      if (!startResult.ok) {
        setLastError(describeCommandError(startResult.error));
        return;
      }
      const messageId =
        startResult.value.result &&
        typeof startResult.value.result === "object" &&
        startResult.value.result !== null &&
        "messageId" in startResult.value.result
          ? String((startResult.value.result as { messageId: string }).messageId)
          : null;
      if (!messageId) {
        setLastError(t("discussion.missingMessageId"));
        return;
      }

      let full = "";
      let draft: AIProposalDraft | undefined;
      let failed: { code: string; message: string } | null = null;

      for await (const event of httpAIGateway.streamTurn(
        {
          requestId,
          mode,
          prompt,
          context,
          boardId,
          discussionId: activeId,
        },
        controller.signal,
      )) {
        if (event.type === "delta") {
          full += event.text;
          setStreamingText(full);
        } else if (event.type === "proposal_draft") {
          draft = event.draft;
          if (!full && draft.response) {
            full = draft.response;
            setStreamingText(full);
          }
        } else if (event.type === "error") {
          failed = { code: event.code, message: event.message };
        }
      }

      if (failed) {
        await dispatch({
          type: "fail_assistant_turn",
          messageId,
          status: "error",
          errorCode: failed.code,
          finalContent: full || failed.message,
        });
        setLastError(failed.message);
      } else {
        await dispatch({
          type: "complete_assistant_turn",
          messageId,
          content: full || draft?.response || "",
          provider: "openai-compatible",
          ...(draft
            ? {
                proposal: {
                  boardId,
                  draft,
                  baseBoardRevision: context.board.revision,
                  baseObjectRevisions: context.selectedObjects.map((o) => ({
                    objectId: o.id,
                    revision: o.revision,
                  })),
                },
              }
            : {}),
        });
      }
      setPrompt("");
    } catch (error) {
      setLastError(
        error instanceof Error ? error.message : t("discussion.sendFailed"),
      );
    } finally {
      setBusy(false);
      setStreamingText("");
      abortRef.current = null;
    }
  }

  return (
    <aside className="flex min-h-0 flex-col gap-3 border-l border-border bg-card/80 p-4 backdrop-blur-md max-[1100px]:max-h-[40vh] max-[1100px]:border-t max-[1100px]:border-l-0">
      <header className="flex items-center justify-between gap-3">
        <h2 className="text-base font-semibold tracking-tight">
          {t("discussion.title")}
        </h2>
        <div className="flex gap-1 rounded-lg bg-muted p-0.5">
          <Button
            type="button"
            size="xs"
            variant={mode === "answer" ? "default" : "ghost"}
            onClick={() => setMode("answer")}
          >
            {t("discussion.modeAnswer")}
          </Button>
          <Button
            type="button"
            size="xs"
            variant={mode === "propose" ? "default" : "ghost"}
            onClick={() => setMode("propose")}
          >
            {t("discussion.modePropose")}
          </Button>
        </div>
      </header>

      <ScrollArea className="min-h-0 flex-1">
        <div className="grid gap-2.5 pr-3">
          {messages.map((message) => (
            <div
              key={message.id}
              className={cn(
                "rounded-xl border border-border bg-card p-3 shadow-xs",
                message.role === "user" && "border-primary/20 bg-primary/5",
              )}
            >
              <div className="mb-1 font-mono text-[0.65rem] tracking-wide text-muted-foreground uppercase">
                {message.role}
              </div>
              <div className="whitespace-pre-wrap text-sm">
                {message.content ||
                  (message.role === "assistant" &&
                  message.status === "streaming"
                    ? "…"
                    : "")}
              </div>
              {message.role === "assistant" && message.status !== "complete" && (
                <div className="mt-1 text-xs text-muted-foreground">
                  {message.status}
                </div>
              )}
            </div>
          ))}
          {streamingText && (
            <div className="rounded-xl border border-border bg-card p-3 shadow-xs">
              <div className="mb-1 font-mono text-[0.65rem] tracking-wide text-muted-foreground uppercase">
                assistant
              </div>
              <div className="whitespace-pre-wrap text-sm">{streamingText}</div>
              <div className="mt-1 text-xs text-muted-foreground">streaming</div>
            </div>
          )}
        </div>
      </ScrollArea>

      {proposals
        .filter((p) => p.status === "pending" || p.status === "partially_applied")
        .map((proposal) => (
          <ProposalReview key={proposal.id} proposalId={proposal.id} />
        ))}

      <footer className="grid gap-2">
        <Textarea
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder={
            mode === "propose"
              ? t("discussion.placeholderPropose")
              : t("discussion.placeholder")
          }
          rows={3}
          className="min-h-20 resize-none"
        />
        <div className="flex justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => abortRef.current?.abort()}
          >
            {t("discussion.cancel")}
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={busy}
            onClick={() => void send()}
          >
            {busy ? t("discussion.thinking") : t("discussion.send")}
          </Button>
        </div>
      </footer>
    </aside>
  );
}
