import { useEffect, useState } from "react";
import type { Discussion } from "@thinking/core";
import {
  AlertTriangle,
  Ban,
  Bot,
  CheckCircle2,
  ChevronDown,
  Download,
  LoaderCircle,
  MessageSquarePlus,
  Play,
  ShieldCheck,
  SlidersHorizontal,
  XCircle,
} from "lucide-react";
import { useCanvasUI } from "../../state/canvas-ui";
import { useI18n, type MessageKey } from "../../i18n";
import { useRemoteQuery } from "../../hooks/use-remote-list";
import { api } from "../../infrastructure/http/api";
import { useBoardSnapshot } from "../canvas/hooks/use-board-snapshot";
import { ProposalReview } from "../proposal/ProposalReview";
import { useConfirm } from "../../components/confirm-dialog";
import { AgentApiError, agentApi } from "./agent-gateway";
import { parseAgentResearchForm } from "./agent-form";
import { AgentResearchResultView } from "./AgentResearchResult";
import type {
  AgentReconciliationOutcomeDto,
  AgentRunRecordDto,
  AgentRunStatus,
  AgentToolInvocationDto,
  AgentToolInvocationStatus,
  AgentToolSideEffect,
} from "./agent-types";
import { PanelHeader } from "@/components/workspace/PanelHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

const EMPTY_DISCUSSIONS: Discussion[] = [];

function runStatusKey(status: AgentRunStatus): MessageKey {
  switch (status) {
    case "running":
      return "agent.status.running";
    case "completed":
      return "agent.status.completed";
    case "failed":
      return "agent.status.failed";
    case "cancelled":
      return "agent.status.cancelled";
    case "waiting_for_reconciliation":
      return "agent.status.waiting_for_reconciliation";
  }
}

function toolStatusKey(status: AgentToolInvocationStatus): MessageKey {
  switch (status) {
    case "executing":
      return "agent.tool.status.executing";
    case "succeeded":
      return "agent.tool.status.succeeded";
    case "failed":
      return "agent.tool.status.failed";
    case "denied":
      return "agent.tool.status.denied";
    case "cancelled":
      return "agent.tool.status.cancelled";
    case "outcome_unknown":
      return "agent.tool.status.outcome_unknown";
  }
}

function reconcileActionKey(
  outcome: AgentReconciliationOutcomeDto,
): MessageKey {
  switch (outcome) {
    case "succeeded":
      return "agent.reconcile.markSucceeded";
    case "failed":
      return "agent.reconcile.markFailed";
    case "not_executed":
      return "agent.reconcile.markNotExecuted";
  }
}

function reconcileOutcomeKey(
  outcome: AgentReconciliationOutcomeDto,
): MessageKey {
  switch (outcome) {
    case "succeeded":
      return "agent.reconcile.outcome.succeeded";
    case "failed":
      return "agent.reconcile.outcome.failed";
    case "not_executed":
      return "agent.reconcile.outcome.not_executed";
  }
}

type SelectedRunScope = AgentRunRecordDto["taskManifest"]["resourceScopes"][number];

function RunScopeSummary({
  scope,
  formatter,
}: {
  scope: Exclude<SelectedRunScope, { kind: "board" }>;
  formatter: Intl.DateTimeFormat;
}) {
  const { t } = useI18n();
  if (scope.kind === "repository") {
    return (
      <>
        <span className="font-medium text-foreground/80">
          {t("agent.scope.repository")} · {scope.id}
        </span>
        <span>
          {t("agent.scope.refs", {
            refs: scope.refs?.length ? scope.refs.join(", ") : "main",
          })}
        </span>
        <span>
          {t("agent.scope.paths", {
            paths: scope.paths?.length
              ? scope.paths.join(", ")
              : t("agent.scope.anyPath"),
          })}
        </span>
      </>
    );
  }
  if (scope.kind === "local_workspace") {
    return (
      <>
        <span className="font-medium text-foreground/80">
          {t("agent.scope.local_workspace")} · {scope.id}
        </span>
        <span>
          {t("agent.scope.paths", {
            paths: scope.paths?.length
              ? scope.paths.join(", ")
              : t("agent.scope.anyPath"),
          })}
        </span>
        <span>
          {scope.approval.kind === "local_workspace_read_only"
            ? t("agent.scope.approvedAt", {
                time: formatter.format(new Date(scope.approval.approvedAt)),
              })
            : t("agent.scope.authorizationRequired")}
        </span>
      </>
    );
  }
  return (
    <>
      <span className="font-medium text-foreground/80">
        {t("agent.scope.web")} ·{" "}
        {scope.domain ?? t("agent.scope.anyDomain")}
      </span>
    </>
  );
}

function sideEffectKey(sideEffect: AgentToolSideEffect): MessageKey {
  switch (sideEffect) {
    case "read":
      return "agent.tool.sideEffect.read";
    case "propose":
      return "agent.tool.sideEffect.propose";
    case "run_artifact":
      return "agent.tool.sideEffect.run_artifact";
    case "environment_write":
      return "agent.tool.sideEffect.environment_write";
    case "command_execution":
      return "agent.tool.sideEffect.command_execution";
  }
}

function RunStatusIcon({ status }: { status: AgentRunStatus }) {
  if (status === "running") {
    return <LoaderCircle className="size-3.5 animate-spin text-primary" />;
  }
  if (status === "completed") {
    return <CheckCircle2 className="size-3.5 text-emerald-600" />;
  }
  if (status === "failed") {
    return <XCircle className="size-3.5 text-destructive" />;
  }
  if (status === "waiting_for_reconciliation") {
    return <AlertTriangle className="size-3.5 text-amber-600" />;
  }
  return <Ban className="size-3.5 text-muted-foreground" />;
}

function TimelineStep({
  state,
  label,
  detail,
}: {
  state: "done" | "active" | "failed" | "pending";
  label: string;
  detail?: string;
}) {
  return (
    <li className="flex min-w-0 items-start gap-2">
      <span className="mt-0.5 grid size-3.5 shrink-0 place-items-center">
        {state === "done" ? (
          <CheckCircle2 className="size-3.5 text-emerald-600" />
        ) : state === "active" ? (
          <LoaderCircle className="size-3.5 animate-spin text-primary" />
        ) : state === "failed" ? (
          <XCircle className="size-3.5 text-destructive" />
        ) : (
          <span className="size-1.5 rounded-full border border-muted-foreground/60" />
        )}
      </span>
      <span className="min-w-0 flex-1 leading-relaxed">
        <span className="font-medium text-foreground/85">{label}</span>
        {detail && (
          <span className="ml-1.5 text-muted-foreground">{detail}</span>
        )}
      </span>
    </li>
  );
}

function downloadTranscript(filename: string, content: string) {
  const blob = new Blob([content], { type: "application/x-ndjson" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function AgentPanel() {
  const { t, locale } = useI18n();
  const confirmDialog = useConfirm();
  const open = useCanvasUI((s) => s.activeAuxPanel === "agent");
  const closeAuxPanel = useCanvasUI((s) => s.closeAuxPanel);
  const workspaceId = useCanvasUI((s) => s.workspaceId);
  const boardId = useCanvasUI((s) => s.activeBoardId);
  const activeDiscussionId = useCanvasUI((s) => s.activeDiscussionId);
  const agentLaunchSeed = useCanvasUI((s) => s.agentLaunchSeed);
  const clearAgentLaunchSeed = useCanvasUI((s) => s.clearAgentLaunchSeed);
  const { snapshot } = useBoardSnapshot(open ? boardId : null);

  const [goal, setGoal] = useState("");
  const [selectedObjectIds, setSelectedObjectIds] = useState<string[]>([]);
  const [repository, setRepository] = useState("");
  const [ref, setRef] = useState("main");
  const [pathPrefix, setPathPrefix] = useState("");
  const [localWorkspaceRoot, setLocalWorkspaceRoot] = useState("");
  const [localWorkspacePaths, setLocalWorkspacePaths] = useState("");
  const [localWorkspaceApproved, setLocalWorkspaceApproved] = useState(false);
  const [webDomains, setWebDomains] = useState("");
  const [constraints, setConstraints] = useState("");
  const [discussionId, setDiscussionId] = useState("");
  const [priorRunId, setPriorRunId] = useState("");
  const [localScopeDetailsOpen, setLocalScopeDetailsOpen] = useState(false);

  const [runs, setRuns] = useState<AgentRunRecordDto[]>([]);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [selectedRun, setSelectedRun] = useState<AgentRunRecordDto | null>(
    null,
  );
  const [invocations, setInvocations] = useState<AgentToolInvocationDto[]>([]);
  const [loadingRuns, setLoadingRuns] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [reconcileNotes, setReconcileNotes] = useState<
    Record<string, string>
  >({});
  const [reconcilingInvocationId, setReconcilingInvocationId] = useState<
    string | null
  >(null);
  const [sharingAnswer, setSharingAnswer] = useState(false);
  const [sharedAnswerMessages, setSharedAnswerMessages] = useState<
    Record<string, { discussionId: string; messageId: string }>
  >({});
  const [error, setError] = useState<string | null>(null);
  const [pollError, setPollError] = useState<string | null>(null);

  const discussions = useRemoteQuery<Discussion[]>(
    open && boardId ? `agent-discussions:${boardId}` : null,
    () => api.listDiscussions(boardId!),
    EMPTY_DISCUSSIONS,
  );

  const formatter = new Intl.DateTimeFormat(
    locale === "zh" ? "zh-CN" : "en-US",
    { dateStyle: "medium", timeStyle: "short" },
  );

  useEffect(() => {
    if (!open) return;
    setDiscussionId(activeDiscussionId ?? "");
  }, [open, boardId, activeDiscussionId]);

  useEffect(() => {
    if (!open || !agentLaunchSeed) return;
    if (boardId && agentLaunchSeed.boardId !== boardId) {
      clearAgentLaunchSeed();
      return;
    }
    setDiscussionId(agentLaunchSeed.discussionId);
    setPriorRunId(agentLaunchSeed.priorRunId ?? "");
    setSelectedObjectIds(agentLaunchSeed.objectIds.slice(0, 30));
    if (agentLaunchSeed.goal) setGoal(agentLaunchSeed.goal);
    clearAgentLaunchSeed();
  }, [open, boardId, agentLaunchSeed, clearAgentLaunchSeed]);

  useEffect(() => {
    if (!open || !workspaceId || !boardId) return;
    let cancelled = false;
    setLoadingRuns(true);
    void agentApi
      .listRuns(workspaceId, 25)
      .then((allRuns) => {
        if (cancelled) return;
        const forBoard = allRuns.filter(
          (run) => run.taskManifest.initialScope.boardId === boardId,
        );
        setRuns(forBoard);
        setSelectedRunId((current) => {
          if (current && forBoard.some((run) => run.id === current)) {
            return current;
          }
          return forBoard[0]?.id ?? null;
        });
      })
      .catch((loadError: unknown) => {
        if (!cancelled) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : t("agent.error.loadFailed"),
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingRuns(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, workspaceId, boardId, t]);

  useEffect(() => {
    if (!selectedRunId) {
      setSelectedRun(null);
      setInvocations([]);
      return;
    }
    if (selectedRun?.id === selectedRunId) return;
    const match = runs.find((run) => run.id === selectedRunId);
    if (match) setSelectedRun(match);
  }, [selectedRunId, selectedRun?.id, runs]);

  useEffect(() => {
    if (!selectedRunId) return;
    if (!open && selectedRun?.status !== "running") return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let failures = 0;
    let lastStatus: AgentRunStatus | null =
      selectedRun?.id === selectedRunId ? selectedRun.status : null;
    const pollIntervalMs = 3_000;
    const maxBackoffMs = 30_000;
    const scheduleNext = (delayMs: number) => {
      if (cancelled) return;
      timer = setTimeout(() => void tick(), delayMs);
    };
    const tick = async () => {
      try {
        const [run, invocationList] = await Promise.all([
          agentApi.getRun(selectedRunId),
          agentApi.getInvocations(selectedRunId),
        ]);
        if (cancelled) return;
        failures = 0;
        setPollError(null);
        if (lastStatus === "running" && run.status !== "running") {
          useCanvasUI.getState().bumpDataVersion();
        }
        lastStatus = run.status;
        setSelectedRun(run);
        setInvocations(invocationList);
        setRuns((previous) => {
          const rest = previous.filter((item) => item.id !== run.id);
          return [run, ...rest].sort(
            (left, right) => right.createdAt - left.createdAt,
          );
        });
        if (run.status === "running") {
          scheduleNext(pollIntervalMs);
        }
      } catch (caught: unknown) {
        if (cancelled) return;
        if (caught instanceof AgentApiError && caught.status === 404) {
          setPollError(
            caught.message || t("agent.error.loadFailed"),
          );
          return;
        }
        failures += 1;
        const retryAfterMs =
          caught instanceof AgentApiError ? caught.retryAfterMs : undefined;
        const backoffMs = Math.min(
          maxBackoffMs,
          pollIntervalMs * 2 ** Math.min(failures, 4),
        );
        setPollError(t("agent.poll.retrying"));
        scheduleNext(
          Math.max(
            pollIntervalMs,
            Math.min(maxBackoffMs, retryAfterMs ?? backoffMs),
          ),
        );
      }
    };
    setPollError(null);
    void tick();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [open, selectedRunId, t]);

  function selectRun(run: AgentRunRecordDto) {
    setSelectedRunId(run.id);
    setSelectedRun(run);
    setInvocations([]);
    setError(null);
  }

  async function startResearch() {
    setError(null);
    const parsed = parseAgentResearchForm({
      boardId,
      values: {
        goal,
        selectedObjectIds,
        repository,
        ref,
        path: pathPrefix,
        webDomains,
        localWorkspaceRoot,
        localWorkspacePaths,
        localWorkspaceApproved,
        constraints,
        discussionId,
        priorRunId,
      },
    });
    if (!parsed.ok) {
      setError(t(parsed.errorKey));
      return;
    }
    setSubmitting(true);
    try {
      const run = await agentApi.startRun(parsed.request);
      setRuns((previous) => [
        run,
        ...previous.filter((item) => item.id !== run.id),
      ]);
      setSelectedRunId(run.id);
      setSelectedRun(run);
      setInvocations([]);
      setGoal("");
      setSelectedObjectIds([]);
      setPriorRunId("");
      setLocalWorkspaceRoot("");
      setLocalWorkspacePaths("");
      setLocalWorkspaceApproved(false);
    } catch (startError: unknown) {
      setError(
        startError instanceof Error
          ? startError.message
          : t("agent.error.startFailed"),
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function cancelSelectedRun() {
    if (!selectedRun) return;
    setCancelling(true);
    setError(null);
    try {
      await agentApi.cancelRun(selectedRun.id);
    } catch (cancelError: unknown) {
      setError(
        cancelError instanceof Error
          ? cancelError.message
          : t("agent.error.cancelFailed"),
      );
    } finally {
      setCancelling(false);
    }
  }

  async function exportTranscript() {
    if (!selectedRun) return;
    const sessionRef = selectedRun.runtimeSessionRefs.find((item) =>
      /^pi:[A-Za-z0-9-]{8,128}$/.test(item),
    );
    if (!sessionRef) return;
    setExporting(true);
    setError(null);
    try {
      const exported = await agentApi.exportSession(sessionRef);
      downloadTranscript(
        `weave-agent-${selectedRun.id.slice(0, 8)}-session.jsonl`,
        exported.content,
      );
    } catch (exportError: unknown) {
      setError(
        exportError instanceof Error
          ? exportError.message
          : t("agent.error.exportFailed"),
      );
    } finally {
      setExporting(false);
    }
  }

  async function reconcileInvocation(
    invocation: AgentToolInvocationDto,
    outcome: AgentReconciliationOutcomeDto,
  ) {
    if (!selectedRun) return;
    const confirmed = await confirmDialog({
      title: t("agent.reconcile.confirmTitle", {
        tool: invocation.toolId,
      }),
      description: t("agent.reconcile.confirmHint"),
      confirmLabel: t(reconcileActionKey(outcome)),
      destructive: outcome !== "succeeded",
    });
    if (!confirmed) return;
    setReconcilingInvocationId(invocation.id);
    setError(null);
    const note = reconcileNotes[invocation.id]?.trim();
    try {
      const result = await agentApi.reconcileInvocation(selectedRun.id, {
        invocationId: invocation.id,
        outcome,
        ...(note ? { note } : {}),
      });
      setSelectedRun(result.run);
      setRuns((previous) =>
        previous.map((run) =>
          run.id === result.run.id ? result.run : run,
        ),
      );
      setInvocations((previous) =>
        previous.map((item) =>
          item.id === result.invocation.id ? result.invocation : item,
        ),
      );
      setReconcileNotes((previous) => {
        const next = { ...previous };
        delete next[invocation.id];
        return next;
      });
      useCanvasUI.getState().bumpDataVersion();
    } catch (reconcileError: unknown) {
      setError(
        reconcileError instanceof Error
          ? reconcileError.message
          : t("agent.error.reconcileFailed"),
      );
    } finally {
      setReconcilingInvocationId(null);
    }
  }

  async function shareAnswerToDiscussion() {
    if (!selectedRun) return;
    setSharingAnswer(true);
    setError(null);
    const targetDiscussionId =
      selectedRun.taskManifest.initialScope.discussionId ||
      discussionId ||
      undefined;
    try {
      const shared = await agentApi.shareAnswer(
        selectedRun.id,
        targetDiscussionId,
      );
      setSharedAnswerMessages((previous) => ({
        ...previous,
        [selectedRun.id]: {
          discussionId: shared.discussionId,
          messageId: shared.messageId,
        },
      }));
      useCanvasUI.getState().bumpDataVersion();
    } catch (shareError: unknown) {
      setError(
        shareError instanceof Error
          ? shareError.message
          : t("agent.error.shareFailed"),
      );
    } finally {
      setSharingAnswer(false);
    }
  }

  const exportableSessionRef = selectedRun?.runtimeSessionRefs.find((item) =>
    /^pi:[A-Za-z0-9-]{8,128}$/.test(item),
  );
  const shareTargetDiscussionId = selectedRun
    ? selectedRun.taskManifest.initialScope.discussionId ||
      discussionId ||
      undefined
    : undefined;
  const sharedAnswerLink = selectedRun
    ? (sharedAnswerMessages[selectedRun.id] ??
      selectedRun.resultRefs.discussionMessages?.find(
        (link) => link.discussionId === shareTargetDiscussionId,
      ))
    : undefined;
  const sharedAnswerMessageId = sharedAnswerLink?.messageId;
  const selectedRunDiscussionId =
    selectedRun?.taskManifest.initialScope.discussionId;
  const selectedRunResultMessageId =
    selectedRun?.resultRefs.discussionMessages?.find(
      (link) => link.discussionId === selectedRunDiscussionId,
    )?.messageId ?? sharedAnswerMessageId;

  function openSharedAnswerInDiscussion() {
    if (!sharedAnswerLink) return;
    const ui = useCanvasUI.getState();
    ui.openAuxPanel("discussion");
    ui.requestDiscussionFocus(
      sharedAnswerLink.discussionId,
      sharedAnswerLink.messageId,
    );
  }
  const authorizedScopes = selectedRun
    ? selectedRun.taskManifest.resourceScopes.filter(
        (scope): scope is Exclude<SelectedRunScope, { kind: "board" }> =>
          scope.kind !== "board",
      )
    : [];
  const provider =
    selectedRun?.currentAttempt.provider ??
    selectedRun?.taskManifest.runtimeRequirements?.provider;
  const model =
    selectedRun?.currentAttempt.model ??
    selectedRun?.taskManifest.runtimeRequirements?.model;
  const priorResultRuns = runs.filter(
    (run) =>
      run.status === "completed" &&
      Boolean(run.resultRefs.researchResult) &&
      run.taskManifest.initialScope.boardId === boardId &&
      run.taskManifest.initialScope.discussionId === discussionId,
  );
  const priorResultOptions = [
    ...priorResultRuns.map((run) => ({
      id: run.id,
      label: t("agent.form.priorResultOption", {
        runId: run.id.slice(0, 8),
        goal: run.taskManifest.taskGoal.slice(0, 72),
      }),
    })),
    ...(priorRunId && !priorResultRuns.some((run) => run.id === priorRunId)
      ? [
          {
            id: priorRunId,
            label: t("agent.form.priorResultOptionMissing", {
              runId: priorRunId.slice(0, 8),
            }),
          },
        ]
      : []),
  ];
  const selectedDiscussionPinnedCount =
    discussions.find((discussion) => discussion.id === discussionId)
      ?.pinnedObjectIds?.length ?? 0;
  const selectedLocalScope = selectedRun
    ? selectedRun.taskManifest.resourceScopes.find(
        (scope) => scope.kind === "local_workspace",
      )
    : undefined;
  const selectedLocalAuthorized =
    selectedLocalScope?.kind === "local_workspace" &&
    selectedLocalScope.approval.kind === "local_workspace_read_only";
  const selectedRunHasResult = Boolean(
    selectedRun &&
      (selectedRun.resultRefs.researchResult ||
        selectedRun.resultRefs.answerText ||
        selectedRun.resultRefs.proposalIds.length > 0),
  );
  const localWorkspaceRequested = localWorkspaceRoot.trim().length > 0;
  const localWorkspaceNeedsAuth =
    localWorkspaceRequested && !localWorkspaceApproved;
  const environmentSummaryParts = [
    repository.trim() ? "GitHub" : null,
    webDomains.trim() ? "Web" : null,
    localWorkspaceRequested ? t("agent.form.localWorkspaceShort") : null,
  ].filter((part): part is string => Boolean(part));
  const environmentSummary =
    environmentSummaryParts.length > 0
      ? environmentSummaryParts.join(" / ")
      : t("agent.form.environmentNone");
  const headerStatusLabel =
    selectedRun?.status === "running"
      ? t("agent.status.running")
      : localWorkspaceNeedsAuth
        ? t("agent.status.waitingAuthorization")
        : selectedRun
          ? t(runStatusKey(selectedRun.status))
          : null;
  const headerStatusTone =
    selectedRun?.status === "running"
      ? "text-primary"
      : localWorkspaceNeedsAuth
        ? "text-amber-700 dark:text-amber-300"
        : selectedRun?.status === "completed"
          ? "text-emerald-700 dark:text-emerald-300"
          : selectedRun?.status === "failed" ||
              selectedRun?.status === "waiting_for_reconciliation"
            ? "text-destructive"
            : "text-muted-foreground";
  const headerStatusDot =
    selectedRun?.status === "running"
      ? "bg-primary"
      : localWorkspaceNeedsAuth
        ? "bg-amber-500"
        : selectedRun?.status === "completed"
          ? "bg-emerald-500"
          : selectedRun?.status === "failed" ||
              selectedRun?.status === "waiting_for_reconciliation"
            ? "bg-destructive"
            : "bg-muted-foreground";

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden">
      <PanelHeader
        icon={<Bot className="size-4 text-primary" />}
        title={t("agent.title")}
        subtitle={t("agent.subtitle")}
        trailing={
          headerStatusLabel ? (
            <span
              className={cn(
                "inline-flex shrink-0 items-center gap-1.5 text-[10.5px] font-medium",
                headerStatusTone,
              )}
            >
              <span className={cn("size-1.5 rounded-full", headerStatusDot)} />
              {headerStatusLabel}
            </span>
          ) : undefined
        }
        onClose={() => closeAuxPanel()}
      />
      <ScrollArea className="min-h-0 flex-1">
        <div className="grid min-w-0 gap-0 px-[18px] pb-6 pt-1">
          <section className="grid gap-1.5 pt-3">
            <label className="grid gap-1.5 text-[10.5px] font-semibold tracking-[0.07em] text-muted-foreground uppercase">
              {t("agent.form.goal")}
              <Textarea
                value={goal}
                onChange={(event) => setGoal(event.target.value)}
                placeholder={t("agent.form.goalPlaceholder")}
                rows={3}
                className="min-h-[64px] resize-none rounded-lg border-[color:var(--panel-border)] bg-card px-2.5 py-2 text-[12.5px] leading-relaxed font-normal tracking-normal normal-case"
              />
            </label>
          </section>

          <section className="grid gap-2.5 border-t border-[color:var(--panel-border)]/70 pt-3.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[10.5px] font-semibold tracking-[0.07em] text-muted-foreground uppercase">
                {t("agent.form.scope")}
              </h3>
              {selectedObjectIds.length > 0 && (
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  className="h-6 rounded-md px-1.5 text-[10.5px]"
                  onClick={() => setSelectedObjectIds([])}
                >
                  {t("agent.form.clearContext")}
                </Button>
              )}
            </div>
            <label className="grid gap-1 text-[10.5px] font-medium text-muted-foreground">
              {t("agent.form.discussion")}
              <select
                value={discussionId}
                onChange={(event) => {
                  setDiscussionId(event.target.value);
                  setPriorRunId("");
                }}
                className="h-8 w-full min-w-0 rounded-lg border border-[color:var(--panel-border)] bg-card px-2 py-1 text-[12px] text-foreground outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                <option value="">{t("agent.form.discussionNone")}</option>
                {discussions.map((discussion) => (
                  <option key={discussion.id} value={discussion.id}>
                    {discussion.title}
                  </option>
                ))}
              </select>
              {!discussionId && (
                <span className="text-[10px] font-normal text-muted-foreground">
                  {t("agent.form.discussionHintNone")}
                </span>
              )}
            </label>
            <label className="grid gap-1 text-[10.5px] font-medium text-muted-foreground">
              {t("agent.form.priorResult")}
              <select
                value={priorRunId}
                onChange={(event) => setPriorRunId(event.target.value)}
                className="h-8 w-full min-w-0 rounded-lg border border-[color:var(--panel-border)] bg-card px-2 py-1 text-[12px] text-foreground outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                <option value="">{t("agent.form.priorResultNone")}</option>
                {priorResultOptions.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
              <span className="text-[10px] font-normal text-muted-foreground">
                {discussionId
                  ? t("agent.form.priorResultHint")
                  : t("agent.form.priorResultNeedsDiscussion")}
              </span>
            </label>
            {selectedObjectIds.length > 0 && (
              <div className="grid gap-1.5 border-t border-[color:var(--panel-border)]/60 pt-2.5">
                <span className="text-[10.5px] font-medium text-foreground/75">
                  {t("agent.form.selectedContext", {
                    count: selectedObjectIds.length,
                  })}
                </span>
                <div className="flex flex-wrap gap-1">
                  {selectedObjectIds.map((objectId) => (
                    <span
                      key={objectId}
                      className="inline-flex h-5 max-w-full items-center truncate rounded-[5px] border border-[color:var(--panel-border)] bg-card px-1.5 text-[10px] text-foreground/75"
                    >
                      {snapshot?.placements.find(
                        (item) => item.object.id === objectId,
                      )?.object.title ?? objectId.slice(0, 8)}
                    </span>
                  ))}
                </div>
                <p className="text-[10px] leading-relaxed text-muted-foreground">
                  {discussionId
                    ? t("agent.form.selectedContextHint")
                    : t("agent.form.selectedContextNeedsDiscussion")}
                </p>
              </div>
            )}
            {discussionId && selectedDiscussionPinnedCount > 0 && (
              <p className="text-[10px] leading-relaxed text-muted-foreground">
                {t("agent.form.pinnedContextHint", {
                  count: selectedDiscussionPinnedCount,
                })}
              </p>
            )}
          </section>

          {localWorkspaceRequested && (
            <section
              className={cn(
                "grid gap-2 rounded-[10px] border p-3",
                localWorkspaceApproved
                  ? "border-emerald-500/30 bg-emerald-500/[0.04]"
                  : "border-[#d8e1dc] bg-muted/25 dark:border-white/10 dark:bg-white/[0.025]",
              )}
            >
              <div className="flex items-start gap-2">
                <span
                  className={cn(
                    "grid size-7 shrink-0 place-items-center rounded-md",
                    localWorkspaceApproved
                      ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
                      : "bg-amber-500/12 text-amber-700 dark:text-amber-300",
                  )}
                >
                  <ShieldCheck className="size-3.5" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[12px] leading-tight font-semibold text-foreground/90">
                    {t("agent.form.localWorkspacePermission")}
                  </p>
                  <p className="mt-0.5 text-[10px] leading-relaxed text-muted-foreground">
                    {t("agent.form.localWorkspaceReadOnly")}
                  </p>
                </div>
              </div>
              <div className="grid gap-1 rounded-md border border-[color:var(--panel-border)]/70 bg-card px-2.5 py-2 text-[10.5px]">
                <div className="flex min-w-0 gap-2">
                  <span className="w-[82px] shrink-0 text-muted-foreground">
                    {t("agent.form.permissionRootLabel")}
                  </span>
                  <code className="min-w-0 flex-1 break-all">
                    {localWorkspaceRoot.trim()}
                  </code>
                </div>
                <div className="flex min-w-0 gap-2">
                  <span className="w-[82px] shrink-0 text-muted-foreground">
                    {t("agent.form.permissionPathsLabel")}
                  </span>
                  <span className="min-w-0 flex-1 break-all">
                    {localWorkspacePaths.trim() || t("agent.scope.anyPath")}
                  </span>
                </div>
              </div>
              {localWorkspaceApproved ? (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[10.5px] font-medium text-emerald-700 dark:text-emerald-300">
                    <CheckCircle2 className="size-3.5 shrink-0" />
                    {t("agent.form.localWorkspaceApproved")}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    className="h-7 rounded-md px-2 text-[10.5px]"
                    onClick={() => setLocalWorkspaceApproved(false)}
                  >
                    {t("agent.form.localWorkspaceRevoke")}
                  </Button>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    className="h-7 gap-1.5 rounded-md px-2 text-[10.5px]"
                    onClick={() => setLocalWorkspaceApproved(true)}
                  >
                    <ShieldCheck className="size-3.5" />
                    {t("agent.form.localWorkspaceAllowOnce")}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 rounded-md px-2 text-[10.5px]"
                    onClick={() => {
                      setLocalWorkspaceRoot("");
                      setLocalWorkspacePaths("");
                      setLocalWorkspaceApproved(false);
                      setLocalScopeDetailsOpen(false);
                    }}
                  >
                    {t("agent.form.localWorkspaceDeny")}
                  </Button>
                </div>
              )}
              <button
                type="button"
                className="inline-flex w-fit items-center gap-1 text-[10px] text-muted-foreground underline-offset-2 transition-colors hover:text-foreground hover:underline"
                onClick={() => setLocalScopeDetailsOpen((open) => !open)}
              >
                {t(
                  localScopeDetailsOpen
                    ? "agent.form.localWorkspaceHideScope"
                    : "agent.form.localWorkspaceViewScope",
                )}
              </button>
              {localScopeDetailsOpen && (
                <p className="text-[10px] leading-relaxed text-muted-foreground">
                  {t("agent.form.localWorkspaceHint")}
                </p>
              )}
            </section>
          )}

          <section className="grid gap-2 border-t border-[color:var(--panel-border)]/70 pt-3.5">
            <h3 className="text-[10.5px] font-semibold tracking-[0.07em] text-muted-foreground uppercase">
              {t("agent.form.scopeAndConstraints")}
            </h3>
            <details className="group/env border-t border-[color:var(--panel-border)]/65">
              <summary className="flex cursor-pointer list-none items-center gap-2 py-2.5 text-[11.5px] font-medium">
                <SlidersHorizontal className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="shrink-0">{t("agent.form.environment")}</span>
                <span className="min-w-0 flex-1 truncate text-right text-[10px] font-normal text-muted-foreground">
                  {environmentSummary}
                </span>
                {localWorkspaceNeedsAuth && (
                  <span className="shrink-0 rounded-full bg-amber-500/12 px-1.5 py-0.5 text-[9.5px] text-amber-700 dark:text-amber-300">
                    {t("agent.status.waitingAuthorization")}
                  </span>
                )}
                <ChevronDown className="size-3.5 shrink-0 text-muted-foreground transition-transform group-open/env:rotate-180" />
              </summary>
              <div className="grid gap-2.5 border-t border-[color:var(--panel-border)]/60 py-3">
                <div className="grid gap-2.5 sm:grid-cols-2">
                  <label className="grid gap-1 text-[10.5px] font-medium text-muted-foreground">
                    {t("agent.form.repository")}
                    <Input
                      value={repository}
                      onChange={(event) => setRepository(event.target.value)}
                      placeholder={t("agent.form.repositoryPlaceholder")}
                      className="h-7 rounded-md bg-card text-[11px] text-foreground"
                    />
                  </label>
                  <label className="grid gap-1 text-[10.5px] font-medium text-muted-foreground">
                    {t("agent.form.ref")}
                    <Input
                      value={ref}
                      onChange={(event) => setRef(event.target.value)}
                      placeholder={t("agent.form.refPlaceholder")}
                      className="h-7 rounded-md bg-card text-[11px] text-foreground"
                    />
                  </label>
                  <label className="grid gap-1 text-[10.5px] font-medium text-muted-foreground">
                    {t("agent.form.path")}
                    <Input
                      value={pathPrefix}
                      onChange={(event) => setPathPrefix(event.target.value)}
                      placeholder={t("agent.form.pathPlaceholder")}
                      className="h-7 rounded-md bg-card text-[11px] text-foreground"
                    />
                  </label>
                  <label className="grid gap-1 text-[10.5px] font-medium text-muted-foreground">
                    {t("agent.form.webDomains")}
                    <Input
                      value={webDomains}
                      onChange={(event) => setWebDomains(event.target.value)}
                      placeholder={t("agent.form.webDomainsPlaceholder")}
                      className="h-7 rounded-md bg-card text-[11px] text-foreground"
                    />
                  </label>
                </div>
                <p className="text-[10px] leading-relaxed text-muted-foreground">
                  {t("agent.form.githubSearchHint")}
                </p>
                <div className="grid gap-2 border-t border-[color:var(--panel-border)]/60 pt-2.5">
                  <div className="flex items-center gap-1.5 text-[10.5px] font-semibold text-foreground/80">
                    <ShieldCheck className="size-3.5 shrink-0 text-primary" />
                    {t("agent.form.localWorkspace")}
                  </div>
                  <label className="grid gap-1 text-[10.5px] font-medium text-muted-foreground">
                    {t("agent.form.localWorkspace")}
                    <Input
                      value={localWorkspaceRoot}
                      onChange={(event) => {
                        const next = event.target.value;
                        setLocalWorkspaceRoot(next);
                        if (next !== localWorkspaceRoot) {
                          setLocalWorkspaceApproved(false);
                        }
                        if (!next.trim()) {
                          setLocalWorkspaceApproved(false);
                          setLocalWorkspacePaths("");
                        }
                      }}
                      placeholder={t("agent.form.localWorkspacePlaceholder")}
                      className="h-7 rounded-md bg-card text-[11px] text-foreground"
                    />
                  </label>
                  <label className="grid gap-1 text-[10.5px] font-medium text-muted-foreground">
                    {t("agent.form.localWorkspacePaths")}
                    <Input
                      value={localWorkspacePaths}
                      disabled={!localWorkspaceRoot.trim()}
                      onChange={(event) => {
                        setLocalWorkspacePaths(event.target.value);
                        setLocalWorkspaceApproved(false);
                      }}
                      placeholder={
                        t("agent.form.localWorkspacePathsPlaceholder")
                      }
                      className="h-7 rounded-md bg-card text-[11px] text-foreground"
                    />
                  </label>
                </div>
              </div>
            </details>
            <details className="group/constraints border-t border-[color:var(--panel-border)]/65">
              <summary className="flex cursor-pointer list-none items-center gap-2 py-2.5 text-[11.5px] font-medium">
                <SlidersHorizontal className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="shrink-0">
                  {t("agent.form.constraintsSection")}
                </span>
                {constraints.trim() && (
                  <span className="min-w-0 flex-1 truncate text-right text-[10px] font-normal text-muted-foreground">
                    {constraints.trim().split(/\r?\n/)[0]}
                  </span>
                )}
                <ChevronDown className="size-3.5 shrink-0 text-muted-foreground transition-transform group-open/constraints:rotate-180" />
              </summary>
              <div className="border-t border-[color:var(--panel-border)]/60 py-3">
                <Textarea
                  value={constraints}
                  onChange={(event) => setConstraints(event.target.value)}
                  placeholder={t("agent.form.constraintsPlaceholder")}
                  rows={3}
                  className="min-h-16 text-xs"
                  aria-label={t("agent.form.constraints")}
                />
              </div>
            </details>
          </section>

          <p className="text-[10px] leading-relaxed text-muted-foreground">
            {t("agent.form.hint")}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              className="h-8 gap-1.5 rounded-md px-3 text-[11.5px]"
              disabled={submitting || !boardId || localWorkspaceNeedsAuth}
              onClick={() => void startResearch()}
            >
              {submitting ? (
                <LoaderCircle
                  className="animate-spin"
                  data-icon="inline-start"
                />
              ) : (
                <Play data-icon="inline-start" />
              )}
              {submitting ? t("agent.starting") : t("agent.start")}
            </Button>
            {localWorkspaceNeedsAuth && (
              <span className="text-[10.5px] text-amber-700 dark:text-amber-300">
                {t("agent.startNeedsAuthorization")}
              </span>
            )}
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-lg border border-destructive/30 bg-destructive/5 p-2.5 text-xs text-destructive"
            >
              {error}
            </div>
          )}

            {selectedRun ? (
              <section className="mt-4 grid gap-3 border-t border-[color:var(--panel-border)]/70 pt-4">
                <header className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <RunStatusIcon status={selectedRun.status} />
                      <h3 className="font-heading text-sm font-semibold">
                        {t("agent.run.title")}
                      </h3>
                      <span className="text-[10.5px] font-medium text-muted-foreground">
                        {t(runStatusKey(selectedRun.status))}
                      </span>
                    </div>
                    <p className="mt-1 break-words text-xs text-muted-foreground">
                      {selectedRun.taskManifest.taskGoal}
                    </p>
                    <p className="mt-0.5 break-all text-[0.65rem] text-muted-foreground/80">
                      {selectedRun.id.slice(0, 8)} ·{" "}
                      {selectedRun.currentAttempt.runtime}
                      {provider || model
                        ? ` · ${[provider, model].filter(Boolean).join("/")}`
                        : ""}
                    </p>
                    {selectedRun.taskManifest.priorResearchResults?.[0] && (
                      <p className="mt-0.5 break-all text-[0.65rem] text-muted-foreground">
                        {t("agent.result.priorRun", {
                          runId: selectedRun.taskManifest.priorResearchResults[0].runId.slice(
                            0,
                            8,
                          ),
                        })}
                      </p>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {selectedRun.status === "running" && (
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        disabled={cancelling}
                        onClick={() => void cancelSelectedRun()}
                      >
                        <Ban data-icon="inline-start" />
                        {t("agent.cancel")}
                      </Button>
                    )}
                    {exportableSessionRef &&
                      selectedRun.status !== "running" && (
                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          disabled={exporting}
                          onClick={() => void exportTranscript()}
                        >
                          <Download data-icon="inline-start" />
                          {t("agent.exportTranscript")}
                        </Button>
                      )}
                  </div>
                </header>

                <ol className="grid gap-1.5 border-l border-[color:var(--panel-border)]/80 py-0.5 pl-3 text-[10.5px]">
                  <TimelineStep
                    state="done"
                    label={t("agent.timeline.created")}
                    detail={formatter.format(new Date(selectedRun.createdAt))}
                  />
                  {selectedLocalScope && (
                    <TimelineStep
                      state={selectedLocalAuthorized ? "done" : "pending"}
                      label={t("agent.timeline.authorization")}
                      detail={t(
                        selectedLocalAuthorized
                          ? "agent.timeline.authorized"
                          : "agent.timeline.reauthorization",
                      )}
                    />
                  )}
                  <TimelineStep
                    state={
                      selectedRun.status === "running"
                        ? "active"
                        : selectedRun.status === "failed"
                          ? "failed"
                          : selectedRun.status === "waiting_for_reconciliation"
                            ? "pending"
                            : selectedRun.status === "completed"
                              ? "done"
                              : "pending"
                    }
                    label={t("agent.timeline.execution")}
                    detail={t(runStatusKey(selectedRun.status))}
                  />
                  <TimelineStep
                    state={selectedRunHasResult ? "done" : "pending"}
                    label={t("agent.timeline.result")}
                    detail={t(
                      selectedRunHasResult
                        ? "agent.timeline.ready"
                        : "agent.timeline.pending",
                    )}
                  />
                </ol>

                {selectedRun.failureSummary && (
                  <div
                    role="alert"
                    className="rounded-lg border border-destructive/30 bg-destructive/5 p-2.5 text-xs"
                  >
                    {selectedRun.failureSummary}
                  </div>
                )}
                {selectedRun.status === "running" && (
                  <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <LoaderCircle className="size-3.5 animate-spin" />
                    {t("agent.run.runningHint")}
                  </p>
                )}
                {pollError && (
                  <p
                    role="status"
                    className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-2 text-xs text-amber-800 dark:text-amber-300"
                  >
                    {pollError}
                  </p>
                )}
                {selectedRun.status === "waiting_for_reconciliation" && (
                  <p className="flex items-start gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/5 p-2.5 text-xs">
                    <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-amber-600" />
                    {t("agent.run.reconciliationHint")}
                  </p>
                )}
                {exportableSessionRef && (
                  <p className="break-all text-[0.65rem] text-muted-foreground">
                    {t("agent.sessionRef")}:{" "}
                    <code className="rounded bg-muted px-1 py-0.5">
                      {exportableSessionRef}
                    </code>
                  </p>
                )}
                {selectedRun.currentAttempt.usage && (
                  <p className="text-[0.65rem] text-muted-foreground">
                    {t("agent.tokens", {
                      input: selectedRun.currentAttempt.usage.inputTokens,
                      output: selectedRun.currentAttempt.usage.outputTokens,
                      cacheRead:
                        selectedRun.currentAttempt.usage.cacheReadTokens,
                      total: selectedRun.currentAttempt.usage.totalTokens,
                    })}
                  </p>
                )}
                {authorizedScopes.length > 0 && (
                  <section className="grid gap-1.5 border-t border-[color:var(--panel-border)]/60 pt-2.5">
                    <h4 className="text-xs font-semibold">
                      {t("agent.scopes")}
                    </h4>
                    <ul className="grid gap-1">
                      {authorizedScopes.map((scope, index) => (
                        <li
                          key={`${scope.kind}:${index}`}
                          className="flex flex-wrap items-center gap-1.5 text-[0.65rem] text-muted-foreground"
                        >
                          <RunScopeSummary
                            scope={scope}
                            formatter={formatter}
                          />
                        </li>
                      ))}
                    </ul>
                  </section>
                )}

                {selectedRun.resultRefs.researchResult && (
                  <section className="grid gap-2 border-t border-[color:var(--panel-border)]/60 pt-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h4 className="text-xs font-semibold">
                        {t("agent.result.title")}
                      </h4>
                      <Badge variant="outline" className="text-[0.6rem]">
                        {t("agent.result.entry", {
                          runId: selectedRun.id.slice(0, 8),
                        })}
                      </Badge>
                    </div>
                    <AgentResearchResultView
                      result={selectedRun.resultRefs.researchResult}
                      context={{
                        runId: selectedRun.id,
                        ...(selectedRunDiscussionId
                          ? { discussionId: selectedRunDiscussionId }
                          : {}),
                        ...(selectedRunResultMessageId
                          ? { focusMessageId: selectedRunResultMessageId }
                          : {}),
                        ...(selectedRun.resultRefs.evidenceRecords
                          ? {
                              evidenceRecords:
                                selectedRun.resultRefs.evidenceRecords,
                            }
                          : {}),
                      }}
                    />
                  </section>
                )}

                {selectedRun.resultRefs.answerText && (
                  <section className="grid gap-1.5 border-t border-[color:var(--panel-border)]/60 pt-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="text-xs font-semibold">
                        {t("agent.answer")}
                      </h4>
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        disabled={
                          !shareTargetDiscussionId ||
                          sharingAnswer ||
                          Boolean(sharedAnswerMessageId)
                        }
                        onClick={() => void shareAnswerToDiscussion()}
                      >
                        {sharedAnswerMessageId ? (
                          <CheckCircle2 data-icon="inline-start" />
                        ) : sharingAnswer ? (
                          <LoaderCircle
                            data-icon="inline-start"
                            className="animate-spin"
                          />
                        ) : (
                          <MessageSquarePlus data-icon="inline-start" />
                        )}
                        {sharedAnswerMessageId
                          ? t("agent.answerShared")
                          : sharingAnswer
                            ? t("agent.sharingAnswer")
                            : t("agent.shareAnswer")}
                      </Button>
                    </div>
                    {!shareTargetDiscussionId && (
                      <p className="text-[0.65rem] text-muted-foreground">
                        {t("agent.shareAnswerNeedsDiscussion")}
                      </p>
                    )}
                    {sharedAnswerLink && (
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <p className="text-[0.65rem] text-muted-foreground">
                          {t("agent.answerSharedHint")}
                        </p>
                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          onClick={openSharedAnswerInDiscussion}
                        >
                          {t("agent.openSharedAnswer")}
                        </Button>
                      </div>
                    )}
                    <div className="whitespace-pre-wrap break-words text-sm leading-relaxed">
                      {selectedRun.resultRefs.answerText}
                    </div>
                  </section>
                )}

                {(selectedRun.resultRefs.evidenceRecords?.length ?? 0) > 0 ? (
                  <section className="grid gap-1.5">
                    <h4 className="text-xs font-semibold">
                      {t("agent.evidence")}
                    </h4>
                    <ul className="grid gap-1.5">
                      {selectedRun.resultRefs.evidenceRecords!.map((record) => (
                        <li
                          key={record.ref}
                          className="grid gap-1 border-t border-[color:var(--panel-border)]/60 pt-2"
                        >
                          <code className="block break-all rounded bg-muted px-1.5 py-1 text-[0.65rem]">
                            {record.ref}
                          </code>
                          <div className="flex flex-wrap items-center gap-1.5 text-[0.62rem] text-muted-foreground">
                            <span>{record.toolId}</span>
                            <span>· {record.sourceType}</span>
                            {record.revision && (
                              <span title={record.revision}>
                                · {record.revision.slice(0, 12)}
                              </span>
                            )}
                            <span>
                              ·{" "}
                              {formatter.format(new Date(record.observedAt))}
                            </span>
                            {record.truncated && (
                              <Badge
                                variant="outline"
                                className="text-[0.6rem]"
                              >
                                {t("agent.evidence.truncated")}
                              </Badge>
                            )}
                            {record.excerptTruncated && (
                              <Badge
                                variant="outline"
                                className="text-[0.6rem]"
                              >
                                {t("agent.evidence.excerptTruncated")}
                              </Badge>
                            )}
                          </div>
                          {record.excerpt && (
                            <p className="whitespace-pre-wrap break-words rounded bg-muted/40 px-1.5 py-1 font-mono text-[0.62rem] text-muted-foreground">
                              {record.excerpt}
                            </p>
                          )}
                        </li>
                      ))}
                    </ul>
                  </section>
                ) : (
                  selectedRun.resultRefs.evidenceRefs.length > 0 && (
                    <section className="grid gap-1.5">
                      <h4 className="text-xs font-semibold">
                        {t("agent.evidence")}
                      </h4>
                      <ul className="grid gap-1">
                        {selectedRun.resultRefs.evidenceRefs.map((ref) => (
                          <li key={ref}>
                            <code className="block break-all rounded bg-muted px-1.5 py-1 text-[0.65rem]">
                              {ref}
                            </code>
                          </li>
                        ))}
                      </ul>
                    </section>
                  )
                )}

                {selectedRun.resultRefs.proposalIds.length > 0 && (
                  <section className="grid gap-2">
                    <h4 className="text-xs font-semibold">
                      {t("agent.proposals")}
                    </h4>
                    <div className="grid gap-3">
                      {selectedRun.resultRefs.proposalIds.map((proposalId) => (
                        <ProposalReview
                          key={proposalId}
                          proposalId={proposalId}
                          snapshot={snapshot}
                        />
                      ))}
                    </div>
                  </section>
                )}

                <section className="grid gap-1.5">
                  <h4 className="text-xs font-semibold">
                    {t("agent.invocations")}
                  </h4>
                  {invocations.length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      {t("agent.invocations.empty")}
                    </p>
                  ) : (
                    <ul className="grid gap-1.5">
                      {invocations.map((invocation) => (
                        <li
                          key={invocation.id}
                          className="grid gap-1 border-t border-[color:var(--panel-border)]/60 pt-2 text-xs"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <span className="flex min-w-0 items-center gap-1.5 font-medium">
                              {invocation.status === "executing" ? (
                                <LoaderCircle className="size-3.5 shrink-0 animate-spin text-primary" />
                              ) : invocation.status === "succeeded" ? (
                                <CheckCircle2 className="size-3.5 shrink-0 text-emerald-600" />
                              ) : invocation.status === "outcome_unknown" ? (
                                <AlertTriangle className="size-3.5 shrink-0 text-amber-600" />
                              ) : invocation.status === "cancelled" ? (
                                <Ban className="size-3.5 shrink-0 text-muted-foreground" />
                              ) : (
                                <XCircle className="size-3.5 shrink-0 text-destructive" />
                              )}
                              <code className="truncate">
                                {invocation.toolId}
                              </code>
                            </span>
                            <span className="flex shrink-0 items-center gap-1">
                              <Badge variant="outline" className="text-[0.6rem]">
                                {t(sideEffectKey(invocation.sideEffect))}
                              </Badge>
                              <Badge
                                variant={
                                  invocation.status === "succeeded"
                                    ? "secondary"
                                    : invocation.status === "failed" ||
                                        invocation.status === "denied"
                                      ? "destructive"
                                      : "outline"
                                }
                                className="text-[0.6rem]"
                              >
                                {t(toolStatusKey(invocation.status))}
                              </Badge>
                            </span>
                          </div>
                          {invocation.intent && (
                            <p className="break-all text-[0.62rem] text-muted-foreground">
                              {t("agent.invocation.intent")}:{" "}
                              {invocation.intent.toolPolicyVersion}
                              {invocation.intent.idempotencyKey
                                ? ` · ${invocation.intent.idempotencyKey}`
                                : ""}
                              {invocation.intent.target
                                ? ` · ${invocation.intent.target}`
                                : ""}
                            </p>
                          )}
                          {invocation.reconciliation && (
                            <p className="break-words text-[0.62rem] text-muted-foreground">
                              {t("agent.reconcile.resolved", {
                                outcome: t(
                                  reconcileOutcomeKey(
                                    invocation.reconciliation.outcome,
                                  ),
                                ),
                              })}
                              {invocation.reconciliation.note
                                ? ` · ${invocation.reconciliation.note}`
                                : ""}
                              {invocation.reconciliation.externalRef
                                ? ` · ${invocation.reconciliation.externalRef}`
                                : ""}
                            </p>
                          )}
                          {invocation.errorMessage && (
                            <p
                              className={cn(
                                "break-words text-[0.68rem]",
                                invocation.status === "cancelled"
                                  ? "text-muted-foreground"
                                  : "text-destructive",
                              )}
                            >
                              {invocation.errorCode
                                ? `${invocation.errorCode}: `
                                : ""}
                              {invocation.errorMessage}
                            </p>
                          )}
                          {invocation.resultSummary &&
                            invocation.resultSummary.sourceRefs.length > 0 && (
                              <div className="grid gap-0.5">
                                {invocation.resultSummary.sourceRefs
                                  .slice(0, 3)
                                  .map((sourceRef) => (
                                    <code
                                      key={sourceRef}
                                      className="break-all rounded bg-muted px-1.5 py-0.5 text-[0.62rem]"
                                    >
                                      {sourceRef}
                                    </code>
                                  ))}
                                {invocation.resultSummary.sourceRefs.length >
                                  3 && (
                                  <span className="text-[0.62rem] text-muted-foreground">
                                    {t("agent.moreSources", {
                                      count:
                                        invocation.resultSummary.sourceRefs
                                          .length - 3,
                                    })}
                                  </span>
                                )}
                              </div>
                            )}
                          {selectedRun.status ===
                            "waiting_for_reconciliation" &&
                            invocation.status === "outcome_unknown" && (
                              <div className="grid gap-1.5 border-t border-border/60 pt-1.5">
                                <p className="text-[0.62rem] leading-relaxed text-muted-foreground">
                                  {t("agent.reconcile.hint")}
                                </p>
                                <Input
                                  value={reconcileNotes[invocation.id] ?? ""}
                                  onChange={(event) =>
                                    setReconcileNotes((previous) => ({
                                      ...previous,
                                      [invocation.id]: event.target.value,
                                    }))
                                  }
                                  placeholder={t(
                                    "agent.reconcile.notePlaceholder",
                                  )}
                                  className="h-7 text-[0.68rem]"
                                />
                                <div className="flex flex-wrap gap-1">
                                  {(
                                    [
                                      "succeeded",
                                      "failed",
                                      "not_executed",
                                    ] as const
                                  ).map((outcome) => (
                                    <Button
                                      key={outcome}
                                      type="button"
                                      size="xs"
                                      variant="outline"
                                      disabled={
                                        reconcilingInvocationId !== null
                                      }
                                      onClick={() =>
                                        void reconcileInvocation(
                                          invocation,
                                          outcome,
                                        )
                                      }
                                    >
                                      {t(reconcileActionKey(outcome))}
                                    </Button>
                                  ))}
                                </div>
                              </div>
                            )}
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </section>
            ) : (
              <div className="mt-4 border-t border-[color:var(--panel-border)]/70 py-8 text-center text-xs text-muted-foreground">
                {loadingRuns ? (
                  <LoaderCircle className="mx-auto mb-2 size-4 animate-spin" />
                ) : null}
                {t("agent.noRun")}
              </div>
            )}

            {runs.length > 0 && (
              <section className="mt-4 grid gap-2 border-t border-[color:var(--panel-border)]/70 pt-4">
                <h4 className="text-[10.5px] font-semibold tracking-[0.07em] text-muted-foreground uppercase">
                  {t("agent.recent")}
                </h4>
                <ul className="grid gap-0">
                  {runs.slice(0, 10).map((run) => (
                    <li key={run.id}>
                      <button
                        type="button"
                        className={cn(
                          "w-full border-t border-[color:var(--panel-border)]/65 px-1 py-2.5 text-left text-xs transition-colors hover:bg-muted/35",
                          run.id === selectedRunId && "bg-muted/25",
                        )}
                        onClick={() => selectRun(run)}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="flex min-w-0 items-center gap-1.5">
                            <RunStatusIcon status={run.status} />
                            <span className="truncate font-medium">
                              {run.taskManifest.taskGoal}
                            </span>
                          </span>
                          <span className="shrink-0 text-[10px] text-muted-foreground">
                            {t(runStatusKey(run.status))}
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10.5px] text-muted-foreground">
                          <span>{formatter.format(new Date(run.createdAt))}</span>
                          <span aria-hidden>·</span>
                          <span>{run.id.slice(0, 8)}</span>
                          {run.resultRefs.proposalIds.length > 0 && (
                            <>
                              <span aria-hidden>·</span>
                              <span>
                                {t("agent.proposalCount", {
                                  count: run.resultRefs.proposalIds.length,
                                })}
                              </span>
                            </>
                          )}
                        </div>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {!selectedRun && runs.length === 0 && loadingRuns && (
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <LoaderCircle className="size-3.5 animate-spin" />
                {t("agent.loadingRuns")}
              </div>
            )}
          </div>
      </ScrollArea>
    </div>
  );
}
