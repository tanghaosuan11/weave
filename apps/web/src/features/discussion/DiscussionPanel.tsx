import { useEffect, useMemo, useRef, useState } from "react";
import type {
  AIProposalDraft,
  AITaskMode,
  Discussion,
  Message,
  AIProposalRecord,
} from "@thinking/core";
import { Bot, SendHorizontal, Sparkles, User } from "lucide-react";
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
    <aside className="flex min-h-0 flex-col gap-3 rounded-2xl border border-border/80 bg-card/75 p-4 shadow-[0_10px_30px_oklch(0.35_0.03_168/0.05)] backdrop-blur-xl max-[1100px]:max-h-[42vh]">
      <header className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <div className="grid size-8 place-items-center rounded-xl bg-primary/10 text-primary">
            <Sparkles className="size-3.5" />
          </div>
          <h2 className="font-heading text-lg font-semibold tracking-tight">
            {t("discussion.title")}
          </h2>
        </div>
        <div className="flex gap-0.5 rounded-xl bg-muted/80 p-0.5">
          <Button
            type="button"
            size="xs"
            variant={mode === "answer" ? "default" : "ghost"}
            className="rounded-lg"
            onClick={() => setMode("answer")}
          >
            {t("discussion.modeAnswer")}
          </Button>
          <Button
            type="button"
            size="xs"
            variant={mode === "propose" ? "default" : "ghost"}
            className="rounded-lg"
            onClick={() => setMode("propose")}
          >
            {t("discussion.modePropose")}
          </Button>
        </div>
      </header>

      <ScrollArea className="min-h-0 flex-1">
        <div className="grid gap-2.5 pr-3">
          {messages.length === 0 && !streamingText && (
            <div className="rounded-2xl border border-dashed border-border/80 bg-muted/30 px-4 py-8 text-center text-sm text-muted-foreground">
              {t("discussion.empty")}
            </div>
          )}
          {messages.map((message) => (
            <MessageBubble key={message.id} message={message} />
          ))}
          {streamingText && (
            <div className="rounded-2xl border border-border/70 bg-card p-3 shadow-xs">
              <div className="mb-1.5 flex items-center gap-1.5 text-[0.65rem] font-medium tracking-wide text-muted-foreground uppercase">
                <Bot className="size-3" />
                {t("discussion.roleAssistant")}
              </div>
              <div className="whitespace-pre-wrap text-sm leading-relaxed">
                {streamingText}
              </div>
              <div className="mt-1.5 text-xs text-primary/80">
                {t("discussion.streaming")}
              </div>
            </div>
          )}
        </div>
      </ScrollArea>

      {proposals
        .filter((p) => p.status === "pending" || p.status === "partially_applied")
        .map((proposal) => (
          <ProposalReview key={proposal.id} proposalId={proposal.id} />
        ))}

      <footer className="grid gap-2 rounded-xl border border-border/70 bg-background/50 p-2.5">
        <Textarea
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder={
            mode === "propose"
              ? t("discussion.placeholderPropose")
              : t("discussion.placeholder")
          }
          rows={3}
          className="min-h-20 resize-none border-0 bg-transparent shadow-none focus-visible:ring-0"
        />
        <div className="flex justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="rounded-lg"
            disabled={busy}
            onClick={() => abortRef.current?.abort()}
          >
            {t("discussion.cancel")}
          </Button>
          <Button
            type="button"
            size="sm"
            className="rounded-lg"
            disabled={busy}
            onClick={() => void send()}
          >
            {busy ? (
              t("discussion.thinking")
            ) : (
              <>
                <SendHorizontal data-icon="inline-start" />
                {t("discussion.send")}
              </>
            )}
          </Button>
        </div>
      </footer>
    </aside>
  );
}

function MessageBubble({ message }: { message: Message }) {
  const { t } = useI18n();
  const isUser = message.role === "user";
  return (
    <div
      className={cn(
        "rounded-2xl border p-3 shadow-xs",
        isUser
          ? "border-primary/15 bg-primary/6"
          : "border-border/70 bg-card",
      )}
    >
      <div className="mb-1.5 flex items-center gap-1.5 text-[0.65rem] font-medium tracking-wide text-muted-foreground uppercase">
        {isUser ? <User className="size-3" /> : <Bot className="size-3" />}
        {isUser ? t("discussion.roleUser") : t("discussion.roleAssistant")}
      </div>
      <div className="whitespace-pre-wrap text-sm leading-relaxed">
        {message.content ||
          (message.role === "assistant" && message.status === "streaming"
            ? "…"
            : "")}
      </div>
      {message.role === "assistant" && message.status !== "complete" && (
        <div className="mt-1.5 text-xs text-muted-foreground">{message.status}</div>
      )}
    </div>
  );
}
