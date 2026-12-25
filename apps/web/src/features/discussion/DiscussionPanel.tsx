import {
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  DEFAULT_CARD_HEIGHT,
  DEFAULT_CARD_WIDTH,
  activeObjectAnnotations,
  buildProposalFromDiscussionSynthesis,
  findPlacementPosition,
  resolveBranchPath,
  type AIProposalDraft,
  type Decision,
  type Discussion,
  type DiscussionBranchStatus,
  type DiscussionContextSnapshot,
  type DiscussionOutcome,
  type DiscussionOutcomeKind,
  type DiscussionScope,
  type DiscussionSummaryClaim,
  type Message,
  type OutcomeCapturedFromCategory,
  type ThinkingReview,
  type AIProposalRecord,
  type AnswerAudit,
  type AnswerClaimAudit,
  type KnowledgeObjectType,
} from "@thinking/core";
import {
  ArrowLeft,
  Bot,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  Download,
  Eye,
  EyeOff,
  FilePlus2,
  FileText,
  GitBranch,
  Layers,
  LoaderCircle,
  MessageSquare,
  MoreHorizontal,
  PanelRightClose,
  Pencil,
  Pin,
  Plus,
  RotateCcw,
  RotateCw,
  Scale,
  ScanSearch,
  SendHorizontal,
  ShieldCheck,
  Sigma,
  Sparkles,
  Undo2,
  User,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { dispatch } from "../../app/commands";
import {
  describeCommandError,
  readResultString,
} from "../../app/command-result";
import { useCanvasUI } from "../../state/canvas-ui";
import { autoDiscussionTitle } from "./discussion-title";
import { DiscussionContextDialog } from "./DiscussionContextDialog";
import { BranchDialog } from "./BranchDialog";
import { BranchComparisonDialog } from "./BranchComparisonDialog";
import {
  buildBranchTreeMarkdown,
  buildDiscussionTreeRows,
  buildOptionCardsForParent,
  resolveBranchDiscussionNeighbors,
  resolveBranchSubtreeObjectIds,
} from "./branch-tree";
import { shortLabel } from "../knowledge/card-summary";
import { splitAssistantMessageContent } from "./message-sections";
import { ContextManifestBar } from "./ContextManifestBar";
import { DecisionFrameDialog } from "../decision/DecisionFrameDialog";
import { DecisionAnalysisDialog } from "../decision/DecisionAnalysisDialog";
import { DecisionRunsDialog } from "../decision/DecisionRunsDialog";
import { DecisionLensDialog } from "../decision/DecisionLensDialog";
import { OutcomesSection } from "./OutcomesSection";
import { PromoteOutcomeDialog } from "./PromoteOutcomeDialog";
import { ReEntryPanel } from "./ReEntryPanel";
import { buildReEntryState } from "./re-entry";
import { MessageContextTrace } from "./MessageContextTrace";
import {
  QuoteCardDialog,
  type QuoteCardDraft,
  type QuoteRelationDraft,
  type QuoteRelationTarget,
} from "./QuoteCardDialog";
import {
  findDiscussionSection,
  planQuoteCardInSection,
} from "./quote-section";
import { SummarySection } from "./SummarySection";
import { CrystallizeDialog } from "./CrystallizeDialog";
import { CorrectClaimDialog } from "./CorrectClaimDialog";
import { buildContextManifest } from "./context-builder";
import { requestDiscussionSummary } from "./summary-gateway";
import { requestDiscussionSynthesis } from "./synthesis-gateway";
import {
  AnswerAuditApiError,
  getAnswerAuditJob,
  nextAnswerAuditPollDelayMs,
  startAnswerAuditJob,
} from "./answer-audit-gateway";
import { aiErrorKey } from "./ai-error";
import { buildCitationMarkdown } from "./citation-segments";
import { RichMarkdown } from "../knowledge/RichMarkdown";
import { objectTypeLabelKey } from "../knowledge/object-type-meta";
import { AgentResearchResultMessage } from "../agent/AgentResearchResult";
import {
  agentRunIdFromRequestId,
  latestAgentResultRunId,
} from "../agent/agent-result";
import {
  copyToClipboard,
  downloadTextFile,
  extractLatexFromMarkdown,
  markdownToPlainText,
} from "../knowledge/markdown-utils";
import {
  cancelAssistantTurn,
  continueAssistantTurn,
  httpAIGateway,
  prepareDiscussionContext,
} from "../../infrastructure/http/ai-gateway";
import { useBoardSnapshot } from "../canvas/hooks/use-board-snapshot";
import { ProposalReview } from "../proposal/ProposalReview";
import { ThinkingReviewPanel } from "../review/ThinkingReviewPanel";
import { useReviewLens } from "../review/review-lens";
import { api } from "../../infrastructure/http/api";
import { useRemoteQuery } from "../../hooks/use-remote-list";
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
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

export function DiscussionPanel() {
  const { t } = useI18n();
  const activeAuxPanel = useCanvasUI((s) => s.activeAuxPanel);
  const open = activeAuxPanel === "discussion";
  const closeAuxPanel = useCanvasUI((s) => s.closeAuxPanel);
  const pendingDiscussionFocus = useCanvasUI(
    (s) => s.pendingDiscussionFocus,
  );
  const clearDiscussionFocus = useCanvasUI(
    (s) => s.clearDiscussionFocus,
  );
  const discussionDraftSeed = useCanvasUI((s) => s.discussionDraftSeed);
  const clearDiscussionDraftSeed = useCanvasUI(
    (s) => s.clearDiscussionDraftSeed,
  );
  const boardId = useCanvasUI((s) => s.activeBoardId);
  const workspaceId = useCanvasUI((s) => s.workspaceId);
  const discussionId = useCanvasUI((s) => s.activeDiscussionId);
  const setActiveDiscussionId = useCanvasUI((s) => s.setActiveDiscussionId);
  const selectedPlacementIds = useCanvasUI((s) => s.selectedPlacementIds);
  const setLastError = useCanvasUI((s) => s.setLastError);
  const setSelection = useCanvasUI((s) => s.setSelection);
  const requestFocusPlacements = useCanvasUI((s) => s.requestFocusPlacements);
  const requestFocusObjects = useCanvasUI((s) => s.requestFocusObjects);
  const branchPathFilterObjectIds = useCanvasUI(
    (s) => s.branchPathFilterObjectIds,
  );
  const branchSubtreeFilterObjectIds = useCanvasUI(
    (s) => s.branchSubtreeFilterObjectIds,
  );
  const setBranchPathFilter = useCanvasUI((s) => s.setBranchPathFilter);
  const setBranchSubtreeFilter = useCanvasUI(
    (s) => s.setBranchSubtreeFilter,
  );
  const clearBranchCanvasFilter = useCanvasUI(
    (s) => s.clearBranchCanvasFilter,
  );
  const clearReviewLens = useReviewLens((s) => s.clear);
  const { snapshot } = useBoardSnapshot(boardId);

  const [prompt, setPrompt] = useState("");
  const [turnReferencesByDiscussion, setTurnReferencesByDiscussion] =
    useState<Record<string, string[]>>({});
  const [reviewOpen, setReviewOpen] = useState(false);
  const [selectedText, setSelectedText] = useState<string | null>(null);
  const [selectedMessageIds, setSelectedMessageIds] = useState<string[]>([]);
  const [quoteDraft, setQuoteDraft] = useState<QuoteCardDraft | null>(null);
  const [highlightedMessageId, setHighlightedMessageId] = useState<
    string | null
  >(null);
  const [reasoningText, setReasoningText] = useState("");
  const [streamingText, setStreamingText] = useState("");
  const [busy, setBusy] = useState(false);
  const [recording, setRecording] = useState(false);
  const [pinning, setPinning] = useState(false);
  const [proposalHistoryOpen, setProposalHistoryOpen] = useState(false);
  const [proposalTrayOpen, setProposalTrayOpen] = useState(false);
  const [contextOpen, setContextOpen] = useState(false);
  const [decisionOpen, setDecisionOpen] = useState(false);
  const [analysisOpen, setAnalysisOpen] = useState(false);
  const [runsOpen, setRunsOpen] = useState(false);
  const [lensOpen, setLensOpen] = useState(false);
  const [crystallizeOpen, setCrystallizeOpen] = useState(false);
  const [summarizing, setSummarizing] = useState(false);
  const [synthesizing, setSynthesizing] = useState(false);
  const [includeSynthesisQuestions, setIncludeSynthesisQuestions] =
    useState(false);
  const [keepingKey, setKeepingKey] = useState<string | null>(null);
  const [outcomePendingId, setOutcomePendingId] = useState<string | null>(
    null,
  );
  const [promotingOutcome, setPromotingOutcome] =
    useState<DiscussionOutcome | null>(null);
  const [summaryExpanded, setSummaryExpanded] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameTitle, setRenameTitle] = useState("");
  const [renaming, setRenaming] = useState(false);
  const [branchDialog, setBranchDialog] = useState<{
    parentObjectId: string;
    parentDiscussionId?: string | null;
  } | null>(null);
  const [pendingBranchActivation, setPendingBranchActivation] = useState<{
    boardId: string;
    discussionId: string;
    objectId: string;
    placementId: string;
  } | null>(null);
  const [backtrackOpen, setBacktrackOpen] = useState(false);
  const [backtrackReason, setBacktrackReason] = useState("");
  const [branchPending, setBranchPending] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);
  const [concludeOpen, setConcludeOpen] = useState(false);
  const [conclusionDraft, setConclusionDraft] = useState("");
  const [conclusionSourceMessageIds, setConclusionSourceMessageIds] =
    useState<string[]>([]);
  const [conclusionSourceObjectIds, setConclusionSourceObjectIds] = useState<
    string[]
  >([]);
  const [autoTitleDiscussionId, setAutoTitleDiscussionId] = useState<
    string | null
  >(null);
  const [pendingFocusObjectIds, setPendingFocusObjectIds] = useState<
    string[] | null
  >(null);
  const [auditingMessageId, setAuditingMessageId] = useState<string | null>(
    null,
  );
  const [correcting, setCorrecting] = useState<{
    messageId: string;
    expectedRevision: string;
    claimIndex: number;
    claim: AnswerClaimAudit;
    contextObjects: DiscussionContextSnapshot["objects"];
  } | null>(null);
  const auditingRef = useRef<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const activeAssistantMessageIdRef = useRef<string | null>(null);
  const cancelRequestedRef = useRef(false);
  const auditAbortRef = useRef<AbortController | null>(null);
  const summaryAbortRef = useRef<AbortController | null>(null);
  const synthesisAbortRef = useRef<AbortController | null>(null);
  const promptRef = useRef<HTMLTextAreaElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const reasoningRef = useRef<HTMLDivElement | null>(null);

  const discussions = useRemoteQuery<Discussion[]>(
    boardId,
    () => api.listDiscussions(boardId!),
    [],
  );
  const boardDiscussions = useMemo(
    () =>
      discussions.filter((discussion) => discussion.boardId === boardId),
    [discussions, boardId],
  );
  const discussionTreeRows = useMemo(
    () => buildDiscussionTreeRows(boardDiscussions),
    [boardDiscussions],
  );
  const validDiscussionId = boardDiscussions.some(
    (discussion) => discussion.id === discussionId,
  )
    ? discussionId
    : null;
  const messages = useRemoteQuery<Message[]>(
    validDiscussionId,
    () => api.listMessages(validDiscussionId!),
    [],
  );
  useEffect(() => {
    if (!discussionDraftSeed) return;
    if (validDiscussionId !== discussionDraftSeed.discussionId) return;
    setPrompt(discussionDraftSeed.text);
    clearDiscussionDraftSeed();
    window.requestAnimationFrame(() => promptRef.current?.focus());
  }, [discussionDraftSeed, validDiscussionId, clearDiscussionDraftSeed]);
  const proposals = useRemoteQuery<AIProposalRecord[]>(
    validDiscussionId,
    () => api.listProposals(validDiscussionId!),
    [],
  );
  const outcomes = useRemoteQuery<DiscussionOutcome[]>(
    validDiscussionId,
    () => api.listDiscussionOutcomes(validDiscussionId!),
    [],
  );
  const outcomesByCaptureKey = useMemo(
    () =>
      new Map(outcomes.map((outcome) => [outcome.captureKey, outcome])),
    [outcomes],
  );
  const pendingProposals = useMemo(
    () =>
      proposals.filter(
        (proposal) =>
          proposal.status === "pending" ||
          proposal.status === "partially_applied",
      ),
    [proposals],
  );
  const resolvedProposals = useMemo(
    () =>
      proposals
        .filter(
          (proposal) =>
            proposal.status !== "pending" &&
            proposal.status !== "partially_applied",
        )
        .sort((left, right) => right.updatedAt - left.updatedAt),
    [proposals],
  );
  const lastContextSnapshot = useMemo(() => {
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      const message = messages[index]!;
      if (message.role === "user") return message.contextSnapshot;
    }
    return null;
  }, [messages]);
  const quoteRelationTargets = useMemo<QuoteRelationTarget[]>(() => {
    const seen = new Set<string>();
    const targets: QuoteRelationTarget[] = [];
    for (const object of lastContextSnapshot?.objects ?? []) {
      if (seen.has(object.objectId)) continue;
      seen.add(object.objectId);
      targets.push({
        objectId: object.objectId,
        title: object.title,
        type: object.type,
      });
    }
    return targets;
  }, [lastContextSnapshot]);
  const activeDiscussion =
    boardDiscussions.find(
      (discussion) => discussion.id === validDiscussionId,
    ) ?? null;
  const activeDecision = useRemoteQuery<Decision | null>(
    activeDiscussion?.decisionId ?? null,
    () =>
      activeDiscussion?.decisionId
        ? api.getDecision(activeDiscussion.decisionId)
        : Promise.resolve(null),
    null,
  );
  const decisionContext = useMemo(
    () =>
      activeDecision && !activeDecision.archivedAt
        ? { id: activeDecision.id, frame: activeDecision.frame }
        : undefined,
    [activeDecision],
  );
  const latestUserMessageId = useMemo(() => {
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      const message = messages[index]!;
      if (message.role === "user") return message.id;
    }
    return undefined;
  }, [messages]);
  const activeScope = activeDiscussion?.scope ?? { kind: "open" as const };
  const activePinnedIds = activeDiscussion?.pinnedObjectIds ?? [];
  const activeBranch = activeDiscussion?.branch ?? null;
  const branchPath = useMemo(() => {
    if (!snapshot || !activeBranch) return null;
    const path = resolveBranchPath({
      anchorObjectId: activeBranch.anchorObjectId,
      availableObjectIds: snapshot.placements.map((item) => item.object.id),
      relations: snapshot.relations,
    });
    return path.pathObjectIds.length > 0 ? path : null;
  }, [snapshot, activeBranch]);
  const siblingObjectIds = useMemo(() => {
    if (!snapshot || !branchPath) return [];
    const placementById = new Map(
      snapshot.placements.map((item) => [item.object.id, item]),
    );
    return [...branchPath.siblingObjectIds].sort((a, b) => {
      const pa = placementById.get(a);
      const pb = placementById.get(b);
      return (
        Number(pa?.placement.createdAt ?? 0) -
          Number(pb?.placement.createdAt ?? 0) ||
        (pa?.object.title ?? "").localeCompare(pb?.object.title ?? "")
      );
    });
  }, [snapshot, branchPath]);
  const siblingOptionCards = useMemo(
    () =>
      buildOptionCardsForParent({
        snapshot: snapshot ?? null,
        discussions: boardDiscussions,
        parentObjectId: branchPath?.parentObjectId ?? null,
      }),
    [snapshot, boardDiscussions, branchPath?.parentObjectId],
  );
  const childOptionCards = useMemo(
    () =>
      buildOptionCardsForParent({
        snapshot: snapshot ?? null,
        discussions: boardDiscussions,
        parentObjectId: activeBranch?.anchorObjectId ?? null,
      }),
    [snapshot, boardDiscussions, activeBranch],
  );
  const branchNeighbors = useMemo(
    () =>
      resolveBranchDiscussionNeighbors({
        discussions: boardDiscussions,
        activeDiscussion,
        parentObjectId: branchPath?.parentObjectId ?? null,
        childObjectIds: branchPath?.childObjectIds ?? [],
      }),
    [boardDiscussions, activeDiscussion, branchPath],
  );
  const effectiveScope = useMemo<DiscussionScope>(() => {
    if (activeBranch && branchPath && branchPath.pathObjectIds.length > 0) {
      return { kind: "selection", objectIds: branchPath.pathObjectIds };
    }
    return activeScope;
  }, [activeBranch, branchPath, activeScope]);
  const pathFilterActive = useMemo(() => {
    if (!branchPathFilterObjectIds || !branchPath) return false;
    if (
      branchPathFilterObjectIds.length !== branchPath.pathObjectIds.length
    ) {
      return false;
    }
    const selected = new Set(branchPathFilterObjectIds);
    return branchPath.pathObjectIds.every((id) => selected.has(id));
  }, [branchPathFilterObjectIds, branchPath]);
  const summaryCoveredCount = useMemo(() => {
    if (!activeDiscussion?.summary) return 0;
    const index = messages.findIndex(
      (message) =>
        message.id === activeDiscussion.summary!.coveredThroughMessageId,
    );
    return index >= 0 ? index + 1 : 0;
  }, [messages, activeDiscussion?.summary]);
  const summaryNewCount = activeDiscussion?.summary
    ? Math.max(0, messages.length - summaryCoveredCount)
    : messages.length;
  const reEntryState = useMemo(
    () =>
      buildReEntryState({
        lastSnapshot: lastContextSnapshot,
        outcomes,
        summary: activeDiscussion?.summary,
        proposals,
        board: snapshot ?? null,
        decision: activeDecision,
      }),
    [
      lastContextSnapshot,
      outcomes,
      activeDiscussion?.summary,
      proposals,
      snapshot,
      activeDecision,
    ],
  );

  useEffect(() => {
    if (!pendingBranchActivation || !snapshot || !boardId) return;
    if (pendingBranchActivation.boardId !== boardId) {
      setPendingBranchActivation(null);
      return;
    }
    if (
      !snapshot.placements.some(
        (item) => item.object.id === pendingBranchActivation.objectId,
      )
    ) {
      return;
    }
    setActiveDiscussionId(pendingBranchActivation.discussionId);
    setSelection([pendingBranchActivation.placementId]);
    requestFocusPlacements([pendingBranchActivation.placementId]);
    setPendingBranchActivation(null);
  }, [
    pendingBranchActivation,
    snapshot,
    boardId,
    setActiveDiscussionId,
    setSelection,
    requestFocusPlacements,
  ]);

  useEffect(() => {
    if (
      pendingDiscussionFocus &&
      boardDiscussions.some(
        (discussion) =>
          discussion.id === pendingDiscussionFocus.discussionId,
      )
    ) {
      if (validDiscussionId !== pendingDiscussionFocus.discussionId) {
        setActiveDiscussionId(pendingDiscussionFocus.discussionId);
      }
      return;
    }
    if (discussionId === null && boardDiscussions.length > 0) {
      setActiveDiscussionId(boardDiscussions[0]!.id);
    }
  }, [
    discussionId,
    boardDiscussions,
    pendingDiscussionFocus,
    setActiveDiscussionId,
  ]);

  useEffect(() => {
    if (!pendingDiscussionFocus || !open) return;
    if (validDiscussionId !== pendingDiscussionFocus.discussionId) return;
    let cancelled = false;
    let attempts = 0;
    let retry: number | null = null;
    const tryFocus = () => {
      if (cancelled) return;
      const target = document.querySelector(
        `[data-message-id="${pendingDiscussionFocus.messageId}"]`,
      );
      if (target instanceof HTMLElement) {
        target.scrollIntoView({ block: "start" });
        setHighlightedMessageId(pendingDiscussionFocus.messageId);
        clearDiscussionFocus();
        return;
      }
      attempts += 1;
      if (attempts < 20) {
        retry = window.setTimeout(tryFocus, 50);
      }
    };
    tryFocus();
    return () => {
      cancelled = true;
      if (retry) window.clearTimeout(retry);
    };
  }, [
    pendingDiscussionFocus,
    open,
    validDiscussionId,
    messages,
    clearDiscussionFocus,
  ]);

  useEffect(() => {
    if (!highlightedMessageId) return;
    const timer = window.setTimeout(
      () => setHighlightedMessageId(null),
      3000,
    );
    return () => window.clearTimeout(timer);
  }, [highlightedMessageId]);

  useEffect(() => {
    setReviewOpen(false);
    setRenameOpen(false);
    setContextOpen(false);
    setCrystallizeOpen(false);
    setCorrecting(null);
    setAutoTitleDiscussionId(null);
    summaryAbortRef.current?.abort();
    synthesisAbortRef.current?.abort();
    auditAbortRef.current?.abort();
    auditingRef.current = null;
    setAuditingMessageId(null);
    setSummarizing(false);
    setSynthesizing(false);
    setKeepingKey(null);
    setOutcomePendingId(null);
    setPromotingOutcome(null);
    setPendingFocusObjectIds(null);
    setTurnReferencesByDiscussion({});
    setProposalHistoryOpen(false);
    setActiveDiscussionId(null);
    clearReviewLens();
  }, [boardId, clearReviewLens, setActiveDiscussionId]);

  useEffect(() => {
    setContextOpen(false);
    setRenameOpen(false);
    setCrystallizeOpen(false);
    setCorrecting(null);
    auditAbortRef.current?.abort();
    auditingRef.current = null;
    setAuditingMessageId(null);
    setKeepingKey(null);
    setOutcomePendingId(null);
    setPromotingOutcome(null);
    setProposalHistoryOpen(false);
  }, [discussionId]);

  useEffect(() => {
    if (!busy) return;
    const viewport = messagesEndRef.current?.closest(
      "[data-radix-scroll-area-viewport]",
    ) as HTMLElement | null;
    if (viewport) viewport.scrollTop = viewport.scrollHeight;
  }, [busy, reasoningText, streamingText]);

  const hasServerStreamingMessage = useMemo(
    () =>
      messages.some(
        (message) =>
          message.role === "assistant" && message.status === "streaming",
      ),
    [messages],
  );
  useEffect(() => {
    if (!hasServerStreamingMessage || busy) return;
    const timer = window.setInterval(() => {
      useCanvasUI.getState().bumpDataVersion();
    }, 1500);
    return () => window.clearInterval(timer);
  }, [hasServerStreamingMessage, busy]);

  useEffect(() => {
    const element = reasoningRef.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [reasoningText]);

  useEffect(() => {
    if (!pendingFocusObjectIds || pendingFocusObjectIds.length === 0) return;
    if (!snapshot) return;
    const placementIds = pendingFocusObjectIds
      .map(
        (objectId) =>
          snapshot.placements.find((item) => item.object.id === objectId)
            ?.placement.id,
      )
      .filter((id): id is string => Boolean(id));
    if (placementIds.length === 0) return;
    setSelection(placementIds);
    requestFocusPlacements(placementIds);
    setPendingFocusObjectIds(null);
  }, [
    pendingFocusObjectIds,
    snapshot,
    setSelection,
    requestFocusPlacements,
  ]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      summaryAbortRef.current?.abort();
      synthesisAbortRef.current?.abort();
    };
  }, []);

  const selectedObjectIds = useMemo(() => {
    if (!snapshot) return [];
    return snapshot.placements
      .filter((p) => selectedPlacementIds.includes(p.placement.id))
      .map((p) => p.object.id);
  }, [snapshot, selectedPlacementIds]);

  const turnReferenceKey = validDiscussionId ?? "__new_discussion__";
  const turnReferenceObjectIds = useMemo(
    () => turnReferencesByDiscussion[turnReferenceKey] ?? [],
    [turnReferencesByDiscussion, turnReferenceKey],
  );
  const pendingTurnSelectionCount = useMemo(() => {
    const current = new Set(turnReferenceObjectIds);
    return selectedObjectIds.filter((id) => !current.has(id)).length;
  }, [selectedObjectIds, turnReferenceObjectIds]);
  const pendingPinSelectionCount = useMemo(() => {
    const current = new Set(activePinnedIds);
    return selectedObjectIds.filter((id) => !current.has(id)).length;
  }, [activePinnedIds, selectedObjectIds]);

  async function setPinnedObjectIds(nextIds: string[]) {
    if (!activeDiscussion || pinning) return;
    setPinning(true);
    try {
      const result = await dispatch({
        type: "update_discussion",
        discussionId: activeDiscussion.id,
        expectedRevision: activeDiscussion.revision,
        patch: {
          pinnedObjectIds: [...new Set(nextIds)].slice(0, 30),
        },
      });
      if (!result.ok) {
        setLastError(describeCommandError(result.error));
      }
    } catch (error) {
      console.error(error);
      setLastError(t("discussion.contextSaveFailed"));
    } finally {
      setPinning(false);
    }
  }

  function pinSelectedToDiscussion() {
    if (!activeDiscussion || selectedObjectIds.length === 0) return;
    void setPinnedObjectIds([...activePinnedIds, ...selectedObjectIds]);
  }

  function unpinFromDiscussion(objectId: string) {
    void setPinnedObjectIds(
      activePinnedIds.filter((id) => id !== objectId),
    );
  }

  function updateTurnReferences(
    objectIds: string[],
    key: string = turnReferenceKey,
  ) {
    const unique = [...new Set(objectIds)].slice(0, 30);
    setTurnReferencesByDiscussion((current) => {
      const next = { ...current };
      if (unique.length > 0) {
        next[key] = unique;
      } else {
        delete next[key];
      }
      return next;
    });
  }

  function addSelectedToTurnReferences() {
    updateTurnReferences([...turnReferenceObjectIds, ...selectedObjectIds]);
  }

  function removeTurnReference(objectId: string) {
    updateTurnReferences(
      turnReferenceObjectIds.filter((id) => id !== objectId),
    );
  }

  function clearTurnReferencesForSend(
    sourceKey: string,
    discussionKey: string,
  ) {
    setTurnReferencesByDiscussion((current) => {
      const next = { ...current };
      delete next[sourceKey];
      delete next[discussionKey];
      return next;
    });
  }

  function objectTitle(objectId: string): string {
    const object = snapshot?.placements.find(
      (item) => item.object.id === objectId,
    )?.object;
    return object?.title ?? `Object ${objectId.slice(0, 8)}`;
  }

  function objectShortTitle(objectId: string): string {
    return shortLabel(objectTitle(objectId), 22);
  }

  const contextManifest = useMemo(() => {
    if (!snapshot) return null;
    return buildContextManifest(snapshot, {
      userPrompt: prompt,
      selectedObjectIds,
      scope: effectiveScope,
      ...(activeDiscussion?.pinnedObjectIds
        ? { pinnedObjectIds: activeDiscussion.pinnedObjectIds }
        : {}),
      ...(decisionContext ? { decision: decisionContext } : {}),
      turnReferenceIds: turnReferenceObjectIds,
    });
  }, [
    snapshot,
    prompt,
    selectedObjectIds,
    turnReferenceObjectIds,
    effectiveScope,
    activeDiscussion?.pinnedObjectIds,
    decisionContext,
  ]);

  function branchStatusLabel(status: DiscussionBranchStatus): string {
    if (status === "backtracked") return t("branch.status.backtracked");
    if (status === "concluded") return t("branch.status.concluded");
    return t("branch.status.active");
  }

  async function createDiscussionForOption(
    parentDiscussionId: string | null,
    objectId: string,
  ): Promise<boolean> {
    if (!boardId) return false;
    const result = await dispatch({
      type: "create_discussion",
      boardId,
      title: objectTitle(objectId),
      anchorObjectId: objectId,
      ...(parentDiscussionId ? { parentDiscussionId } : {}),
    });
    if (!result.ok) {
      setLastError(describeCommandError(result.error));
      toast.error(t("branch.optionDiscussionFailed"));
      return false;
    }
    const id = readResultString(result.value, "discussionId");
    if (!id) {
      setLastError(t("branch.optionDiscussionFailed"));
      toast.error(t("branch.optionDiscussionFailed"));
      return false;
    }
    setActiveDiscussionId(id);
    toast.success(t("branch.optionDiscussionCreated"));
    return true;
  }

  async function updateBranchStatus(
    status: DiscussionBranchStatus,
    options?: {
      backtrackReason?: string;
      conclusionSummary?: string;
      conclusionSourceMessageIds?: string[];
      conclusionSourceObjectIds?: string[];
    },
  ): Promise<boolean> {
    if (!activeDiscussion?.branch) return false;
    if (status === "backtracked" && !options?.backtrackReason?.trim()) {
      setLastError(t("branch.backtrackReasonRequired"));
      return false;
    }
    if (
      status === "concluded" &&
      !options?.conclusionSummary?.trim() &&
      !activeDiscussion.branch.conclusionSummary?.trim()
    ) {
      setLastError(t("branch.conclusionRequired"));
      return false;
    }
    setBranchPending(true);
    try {
      const result = await dispatch({
        type: "update_discussion_branch",
        discussionId: activeDiscussion.id,
        expectedRevision: activeDiscussion.revision,
        patch: {
          status,
          ...(status === "backtracked"
            ? { backtrackReason: options!.backtrackReason!.trim() }
            : {}),
          ...(status === "concluded" &&
          options?.conclusionSummary !== undefined
            ? { conclusionSummary: options.conclusionSummary.trim() }
            : {}),
          ...(status === "concluded" &&
          options?.conclusionSourceMessageIds !== undefined
            ? {
                conclusionSourceMessageIds:
                  options.conclusionSourceMessageIds,
              }
            : {}),
          ...(status === "concluded" &&
          options?.conclusionSourceObjectIds !== undefined
            ? { conclusionSourceObjectIds: options.conclusionSourceObjectIds }
            : {}),
        },
      });
      if (!result.ok) {
        setLastError(describeCommandError(result.error));
        toast.error(t("branch.statusUpdateFailed"));
        return false;
      }
      if (status === "backtracked") {
        toast.success(t("branch.backtrackedToast"));
        setBacktrackOpen(false);
        setBacktrackReason("");
        if (branchPath?.parentObjectId) {
          locateObjects([branchPath.parentObjectId]);
          const parentId = activeDiscussion.branch.parentDiscussionId;
          if (
            parentId &&
            boardDiscussions.some((discussion) => discussion.id === parentId)
          ) {
            setActiveDiscussionId(parentId);
          }
        }
      } else if (status === "concluded") {
        setConcludeOpen(false);
        setConclusionDraft("");
        setConclusionSourceMessageIds([]);
        setConclusionSourceObjectIds([]);
        toast.success(t("branch.concludedToast"));
      } else {
        toast.success(t("branch.reopenedToast"));
      }
      return true;
    } finally {
      setBranchPending(false);
    }
  }

  function openConcludeDialog() {
    if (!activeDiscussion?.branch) return;
    const branch = activeDiscussion.branch;
    setConclusionDraft(
      branch.conclusionSummary ?? activeDiscussion.summary?.overview ?? "",
    );
    const completeAssistant = messages.filter(
      (message): message is Extract<Message, { role: "assistant" }> =>
        message.role === "assistant" &&
        message.status === "complete" &&
        Boolean(message.content.trim()),
    );
    const recentMessages = completeAssistant.slice(-8);
    const derivedMessageIds = recentMessages.map((message) => message.id);
    const derivedObjectIds = new Set<string>();
    for (const message of recentMessages) {
      for (const claim of message.answerAudit?.claims ?? []) {
        if (claim.provenance.kind === "board") {
          for (const source of claim.provenance.objects) {
            derivedObjectIds.add(source.objectId);
          }
        } else if (claim.provenance.kind === "inference") {
          for (const source of claim.provenance.basedOn) {
            derivedObjectIds.add(source.objectId);
          }
        }
      }
    }
    if (derivedObjectIds.size === 0) {
      for (const item of lastContextSnapshot?.includedObjects ?? []) {
        derivedObjectIds.add(item.objectId);
      }
    }
    setConclusionSourceMessageIds(
      branch.conclusionSourceMessageIds ?? derivedMessageIds,
    );
    setConclusionSourceObjectIds(
      branch.conclusionSourceObjectIds ??
        [...derivedObjectIds].slice(0, 12),
    );
    setConcludeOpen(true);
  }

  function exportBranchTree(
    mode: "brief" | "full",
    scope: "branch" | "board",
  ) {
    if (!snapshot) return;
    const scopeRootObjectId =
      scope === "branch" && activeBranch
        ? activeBranch.anchorObjectId
        : undefined;
    const markdown = buildBranchTreeMarkdown({
      snapshot,
      discussions: boardDiscussions,
      title: snapshot.board.title,
      mode,
      ...(scopeRootObjectId ? { scopeRootObjectId } : {}),
      labels: {
        heading: t("branch.exportHeading"),
        active: t("branch.status.active"),
        backtracked: t("branch.status.backtracked"),
        concluded: t("branch.status.concluded"),
        conclusion: t("branch.conclusionLabel"),
        backtrackReason: t("branch.reasonLabel"),
        summary: t("branch.summaryLabel"),
        body: t("branch.exportBodyLabel"),
        discussion: t("branch.discussionLabel"),
        discussionId: t("branch.discussionIdLabel"),
        otherDiscussions: t("branch.otherDiscussions"),
        evidenceHeading: t("branch.exportEvidenceHeading"),
        supports: t("branch.exportSupports"),
        contradicts: t("branch.exportContradicts"),
        probability: t("branch.compareProbability"),
        indicators: t("branch.compareIndicators"),
        stopLine: t("branch.compareStopLine"),
        sources: t("branch.exportSources"),
        sourceMessages: t("branch.exportSourceMessages"),
        typeLabel: (type) => t(objectTypeLabelKey(type)),
      },
    });
    const suffix = `${mode}-${scope}`;
    downloadTextFile(
      `weave-branch-tree-${(boardId ?? "board").slice(0, 8)}-${suffix}.md`,
      markdown,
    );
    toast.success(t("branch.exportTreeDone"));
  }

  function initialScope(): DiscussionScope {
    if (selectedObjectIds.length === 1) {
      const object = snapshot?.placements.find(
        (item) => item.object.id === selectedObjectIds[0],
      )?.object;
      if (object?.type === "question") {
        return { kind: "inquiry", rootObjectIds: [object.id] };
      }
    }
    if (selectedObjectIds.length > 0) {
      return { kind: "selection", objectIds: selectedObjectIds.slice(0, 30) };
    }
    return { kind: "open" };
  }

  function scopeLabel(scope: DiscussionScope): string {
    if (scope.kind === "open") return t("discussion.scope.open");
    if (scope.kind === "selection") {
      return `${t("discussion.scope.selection")} · ${scope.objectIds.length}`;
    }
    const root = snapshot?.placements.find(
      (item) => item.object.id === scope.rootObjectIds[0],
    )?.object;
    return root
      ? `${t("discussion.scope.inquiry")} · ${root.title}`
      : t("discussion.scope.inquiry");
  }

  function locateObjects(objectIds: string[]) {
    if (!snapshot) return;
    const placementIds = objectIds
      .map(
        (objectId) =>
          snapshot.placements.find((item) => item.object.id === objectId)
            ?.placement.id,
      )
      .filter((id): id is string => Boolean(id));
    if (placementIds.length === 0) return;
    setSelection(placementIds);
    requestFocusPlacements(placementIds);
  }

  function handleProposalApplied(objectIds: string[]) {
    setPendingFocusObjectIds(objectIds.length > 0 ? objectIds : null);
  }

  function captureSelection() {
    const selection = window.getSelection();
    const text = selection?.toString().trim() ?? "";
    setSelectedText(text.length > 0 ? text : null);
    if (!text || !selection || selection.rangeCount === 0) {
      setSelectedMessageIds([]);
      return;
    }
    const range = selection.getRangeAt(0);
    const ids = new Set<string>();
    for (const element of document.querySelectorAll("[data-message-id]")) {
      if (!range.intersectsNode(element)) continue;
      const id = element.getAttribute("data-message-id");
      if (id) ids.add(id);
    }
    setSelectedMessageIds([...ids]);
  }

  function discussFinding(finding: ThinkingReview["findings"][number]) {
    const objectIds = [
      ...new Set(
        finding.targets.flatMap((target) =>
          target.kind === "object"
            ? [target.objectId]
            : [target.sourceObjectId, target.targetObjectId],
        ),
      ),
    ];
    const placementIds = objectIds
      .map(
        (objectId) =>
          snapshot?.placements.find((item) => item.object.id === objectId)
            ?.placement.id,
      )
      .filter((id): id is string => Boolean(id));
    if (placementIds.length > 0) {
      setSelection(placementIds);
    }
    updateTurnReferences([...turnReferenceObjectIds, ...objectIds]);
    const targets = [
      ...new Set(
        finding.targets.map((target) =>
          target.kind === "object"
            ? target.title
            : `${target.sourceTitle} → ${target.targetTitle}`,
        ),
      ),
    ].slice(0, 4);
    const draft = t("review.discussPrompt", {
      explanation: finding.explanation,
      targets: targets.join(t("review.targetSeparator")),
    });
    const suggested = finding.suggestedAction
      ? `\n\n${t("review.discussSuggested", {
          action: finding.suggestedAction,
        })}`
      : "";
    const next = prompt.trim()
      ? `${prompt.trim()}\n\n${draft}${suggested}`
      : `${draft}${suggested}`;
    setPrompt(next);
    setReviewOpen(false);
    requestAnimationFrame(() => {
      const element = promptRef.current;
      if (!element) return;
      element.focus();
      element.setSelectionRange(next.length, next.length);
    });
  }

  async function saveTextAsCard(
    content: string,
    sourceMessageIds: string[] = [],
    titleOverride?: string,
    cardType: KnowledgeObjectType = "note",
    relation?: QuoteRelationDraft,
    groupInSection = false,
  ): Promise<boolean> {
    const body = content.trim();
    if (!body || !snapshot || !workspaceId || !boardId) return false;
    const sources = activeDiscussion
      ? [...new Set(sourceMessageIds)].slice(0, 8).map((messageId) => ({
          kind: "discussion_message" as const,
          discussionId: activeDiscussion.id,
          messageId,
        }))
      : [];
    const size = {
      width: DEFAULT_CARD_WIDTH,
      height: DEFAULT_CARD_HEIGHT,
    };
    const existingRects = [
      ...snapshot.placements.map((item) => ({
        x: item.placement.x,
        y: item.placement.y,
        width: item.placement.width,
        height: item.placement.height,
      })),
      ...snapshot.sections.map((section) => ({
        x: section.x,
        y: section.y,
        width: section.width,
        height: section.height,
      })),
    ];
    let sectionId: string | null = null;
    let position = findPlacementPosition({
      preferredPosition: { x: 120, y: 120 },
      size,
      existingRects,
    });
    if (groupInSection && activeDiscussion) {
      const sectionTitle = activeDiscussion.title.trim().slice(0, 160);
      const existingSection = findDiscussionSection(
        snapshot.sections,
        sectionTitle,
      );
      if (existingSection) {
        const plan = planQuoteCardInSection({
          section: existingSection,
          placements: snapshot.placements,
          card: size,
        });
        position = plan.position;
        sectionId = existingSection.id;
        const patch: {
          collapsed?: boolean;
          width?: number;
          height?: number;
        } = {};
        if (existingSection.collapsed) patch.collapsed = false;
        if (plan.width > existingSection.width) patch.width = plan.width;
        if (plan.height > existingSection.height) {
          patch.height = plan.height;
        }
        if (Object.keys(patch).length > 0) {
          const update = await dispatch({
            type: "update_section",
            sectionId: existingSection.id,
            expectedRevision: existingSection.revision,
            patch,
          });
          if (!update.ok) {
            setLastError(describeCommandError(update.error));
          }
        }
      } else if (sectionTitle) {
        const sectionSize = { width: 480, height: 320 };
        const sectionPosition = findPlacementPosition({
          preferredPosition: { x: 120, y: 120 },
          size: sectionSize,
          existingRects,
        });
        const sectionResult = await dispatch({
          type: "create_section",
          boardId,
          title: sectionTitle,
          rect: { ...sectionPosition, ...sectionSize },
          color: "#6b7280",
        });
        if (sectionResult.ok) {
          sectionId = readResultString(sectionResult.value, "sectionId");
          if (sectionId) {
            const plan = planQuoteCardInSection({
              section: {
                id: sectionId,
                ...sectionPosition,
                ...sectionSize,
              },
              placements: snapshot.placements,
              card: size,
            });
            position = plan.position;
          }
        } else {
          setLastError(describeCommandError(sectionResult.error));
        }
      }
    }
    const firstLine =
      body
        .split(/\r?\n/)
        .map((line) => line.replace(/^[#>*\-\s]+/, "").trim())
        .find(Boolean) ?? "";
    const title =
      titleOverride?.trim() ||
      t("quickCapture.quotePrefix", {
        text: (firstLine || t("quickCapture.savedTitle")).slice(0, 100),
      });
    const result = await dispatch({
      type: "create_object_and_place",
      workspaceId,
      boardId,
      input: {
        type: cardType,
        title,
        body,
        ...(sources.length > 0 ? { sources } : {}),
      },
      rect: { ...position, ...size },
      ...(sectionId ? { sectionId } : {}),
    });
    if (!result.ok) {
      setLastError(describeCommandError(result.error));
      return false;
    }
    const objectId = readResultString(result.value, "objectId");
    if (relation && objectId) {
      const relationResult = await dispatch({
        type: "create_relation",
        workspaceId,
        sourceObjectId: objectId,
        targetObjectId: relation.targetObjectId,
        relationType: relation.type,
      });
      if (!relationResult.ok) {
        setLastError(describeCommandError(relationResult.error));
      }
    }
    const placementId = readResultString(result.value, "placementId");
    if (placementId) {
      setSelection([placementId]);
      requestFocusPlacements([placementId]);
    }
    setSelectedText(null);
    setSelectedMessageIds([]);
    window.getSelection()?.removeAllRanges();
    toast.success(t("quickCapture.saved"));
    return true;
  }

  async function keepSummaryClaim(
    item: DiscussionSummaryClaim,
    category: OutcomeCapturedFromCategory,
    captureKey: string,
  ) {
    if (!validDiscussionId || !activeDiscussion?.summary || keepingKey) {
      return;
    }
    setKeepingKey(captureKey);
    try {
      const result = await dispatch({
        type: "keep_discussion_outcome",
        discussionId: validDiscussionId,
        kind: category === "unresolved" ? "open_question" : "finding",
        text: item.text,
        sourceMessageIds: item.sourceMessageIds,
        capturedFrom: {
          kind: "summary_claim",
          summaryUpdatedAt: activeDiscussion.summary.updatedAt,
          coveredThroughMessageId:
            activeDiscussion.summary.coveredThroughMessageId,
          category,
        },
      });
      if (!result.ok) {
        setLastError(describeCommandError(result.error));
        return;
      }
      const payload = result.value.result as
        | { restored?: boolean; reused?: boolean }
        | undefined;
      toast.success(
        payload?.restored
          ? t("discussion.outcomeRestoredToast")
          : t("discussion.outcomeKeptToast"),
      );
    } catch (error) {
      console.error(error);
      setLastError(t("discussion.outcomeSaveFailed"));
    } finally {
      setKeepingKey(null);
    }
  }

  async function updateOutcome(
    outcome: DiscussionOutcome,
    patch: { text?: string; kind?: DiscussionOutcomeKind },
  ): Promise<boolean> {
    setOutcomePendingId(outcome.id);
    try {
      const result = await dispatch({
        type: "update_discussion_outcome",
        outcomeId: outcome.id,
        expectedRevision: outcome.revision,
        patch,
      });
      if (!result.ok) {
        setLastError(describeCommandError(result.error));
        return false;
      }
      toast.success(t("discussion.outcomeUpdatedToast"));
      return true;
    } catch (error) {
      console.error(error);
      setLastError(t("discussion.outcomeSaveFailed"));
      return false;
    } finally {
      setOutcomePendingId(null);
    }
  }

  async function dismissOutcome(
    outcome: DiscussionOutcome,
  ): Promise<boolean> {
    setOutcomePendingId(outcome.id);
    try {
      const result = await dispatch({
        type: "dismiss_discussion_outcome",
        outcomeId: outcome.id,
        expectedRevision: outcome.revision,
      });
      if (!result.ok) {
        setLastError(describeCommandError(result.error));
        return false;
      }
      toast.success(t("discussion.outcomeDismissedToast"));
      return true;
    } catch (error) {
      console.error(error);
      setLastError(t("discussion.outcomeSaveFailed"));
      return false;
    } finally {
      setOutcomePendingId(null);
    }
  }

  async function restoreOutcome(
    outcome: DiscussionOutcome,
  ): Promise<boolean> {
    setOutcomePendingId(outcome.id);
    try {
      const result = await dispatch({
        type: "restore_discussion_outcome",
        outcomeId: outcome.id,
        expectedRevision: outcome.revision,
      });
      if (!result.ok) {
        setLastError(describeCommandError(result.error));
        return false;
      }
      toast.success(t("discussion.outcomeRestoredToast"));
      return true;
    } catch (error) {
      console.error(error);
      setLastError(t("discussion.outcomeSaveFailed"));
      return false;
    } finally {
      setOutcomePendingId(null);
    }
  }

  async function createDiscussion() {
    if (!boardId) return;
    const result = await dispatch({
      type: "create_discussion",
      boardId,
      title: t("discussion.newTitle"),
      scope: initialScope(),
      pinnedObjectIds: [],
    });
    if (!result.ok) {
      setLastError(describeCommandError(result.error));
      return;
    }
    const id = readResultString(result.value, "discussionId");
    if (!id) {
      setLastError(t("discussion.createFailed"));
      return;
    }
    setActiveDiscussionId(id);
    setAutoTitleDiscussionId(id);
    setRenameOpen(false);
    setReviewOpen(false);
    setPrompt("");
    setSelectedText(null);
    setSelectedMessageIds([]);
  }

  function openRename() {
    if (!activeDiscussion) return;
    setRenameTitle(activeDiscussion.title);
    setRenameOpen(true);
  }

  async function renameDiscussion() {
    if (!activeDiscussion) return;
    const title = renameTitle.trim();
    if (!title) return;
    if (title === activeDiscussion.title) {
      setRenameOpen(false);
      return;
    }
    setRenaming(true);
    const result = await dispatch({
      type: "update_discussion",
      discussionId: activeDiscussion.id,
      expectedRevision: activeDiscussion.revision,
      patch: { title },
    });
    setRenaming(false);
    if (!result.ok) {
      setLastError(describeCommandError(result.error));
      return;
    }
    setAutoTitleDiscussionId(null);
    setRenameOpen(false);
  }

  async function ensureDiscussion(
    promptText: string,
  ): Promise<{ id: string; created: boolean } | null> {
    if (!boardId) return null;
    if (discussionId) {
      const existing = await api
        .getDiscussion(discussionId)
        .catch(() => null);
      if (existing?.boardId === boardId) {
        return { id: discussionId, created: false };
      }
      setActiveDiscussionId(null);
    }
    const result = await dispatch({
      type: "create_discussion",
      boardId,
      title: autoDiscussionTitle(promptText, t("discussion.defaultTitle")),
      scope: initialScope(),
      pinnedObjectIds: [],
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
    return id ? { id, created: true } : null;
  }

  async function summarizeDiscussion() {
    if (!activeDiscussion || !boardId || summarizing) return;
    const allMessages = messages.filter(
      (message) => message.role === "user" || message.status === "complete",
    );
    let candidates = allMessages;
    if (activeDiscussion.summary) {
      const coveredIndex = allMessages.findIndex(
        (message) =>
          message.id === activeDiscussion.summary!.coveredThroughMessageId,
      );
      if (coveredIndex >= 0) {
        candidates = allMessages.slice(coveredIndex + 1);
      }
    }
    if (candidates.length === 0) {
      toast.info(t("discussion.summaryNothingNew"));
      return;
    }
    const sourceIds = new Set<string>();
    if (activeDiscussion.summary) {
      for (const claims of [
        activeDiscussion.summary.userAsserted,
        activeDiscussion.summary.aiSuggested,
        activeDiscussion.summary.unresolved,
      ]) {
        for (const claim of claims) {
          for (const id of claim.sourceMessageIds) sourceIds.add(id);
        }
      }
    }
    const candidateIds = new Set(candidates.map((message) => message.id));
    const batchIds = new Set([...sourceIds, ...candidateIds]);
    const batch = allMessages
      .filter((message) => batchIds.has(message.id))
      .slice(-100);
    const lastMessage = candidates[candidates.length - 1]!;
    const controller = new AbortController();
    summaryAbortRef.current = controller;
    setSummarizing(true);
    try {
      const draft = await requestDiscussionSummary(
        {
          requestId: crypto.randomUUID(),
          boardId,
          messages: batch.map((message) => ({
            messageId: message.id,
            role: message.role,
            content: message.content,
          })),
          ...(activeDiscussion.summary
            ? {
                previousSummary: {
                  overview: activeDiscussion.summary.overview,
                  userAsserted: activeDiscussion.summary.userAsserted,
                  aiSuggested: activeDiscussion.summary.aiSuggested,
                  unresolved: activeDiscussion.summary.unresolved,
                },
              }
            : {}),
        },
        controller.signal,
      );
      const result = await dispatch({
        type: "update_discussion_summary",
        discussionId: activeDiscussion.id,
        expectedRevision: activeDiscussion.revision,
        summary: {
          ...draft,
          coveredThroughMessageId: lastMessage.id,
        },
      });
      if (!result.ok) {
        setLastError(describeCommandError(result.error));
        return;
      }
      toast.success(t("discussion.summaryUpdated"));
      setSummaryExpanded(false);
    } catch (cause) {
      if (controller.signal.aborted) return;
      console.error(cause);
      setLastError(t("discussion.summaryFailed"));
    } finally {
      setSummarizing(false);
      summaryAbortRef.current = null;
    }
  }

  async function synthesizeDiscussion() {
    if (!activeDiscussion || !boardId || !snapshot) return;
    if (synthesizing) {
      synthesisAbortRef.current?.abort();
      return;
    }
    const allMessages = messages.filter(
      (message) => message.role === "user" || message.status === "complete",
    );
    if (allMessages.length === 0) {
      toast.info(t("discussion.synthesisNothing"));
      return;
    }
    // Keep the extraction prompt bounded, but include the source messages
    // behind any summary claim so the model can cite the original message
    // instead of attributing old memory to a recent turn.
    const summary = activeDiscussion.summary;
    const summarySourceIds = new Set<string>();
    if (summary) {
      for (const claims of [
        summary.userAsserted,
        summary.aiSuggested,
        summary.unresolved,
      ]) {
        for (const claim of claims) {
          for (const id of claim.sourceMessageIds) summarySourceIds.add(id);
        }
      }
    }
    const recent = allMessages.slice(-6);
    const batchIds = new Set([
      ...summarySourceIds,
      ...recent.map((message) => message.id),
    ]);
    const batch = allMessages
      .filter((message) => batchIds.has(message.id))
      .slice(-30);
    const sourcedSummary = summary
      ? {
          overview: summary.overview,
          userAsserted: summary.userAsserted.filter(
            (claim) => claim.sourceMessageIds.length > 0,
          ),
          aiSuggested: summary.aiSuggested.filter(
            (claim) => claim.sourceMessageIds.length > 0,
          ),
          unresolved: summary.unresolved.filter(
            (claim) => claim.sourceMessageIds.length > 0,
          ),
        }
      : null;
    const hasSourcedSummary =
      sourcedSummary !== null &&
      sourcedSummary.userAsserted.length +
        sourcedSummary.aiSuggested.length +
        sourcedSummary.unresolved.length >
        0;
    const objectById = new Map(
      snapshot.placements.map(({ object }) => [object.id, object]),
    );
    const candidateIds = new Set<string>();
    for (const item of lastContextSnapshot?.includedObjects ?? []) {
      candidateIds.add(item.objectId);
    }
    for (const id of activePinnedIds) candidateIds.add(id);
    const scopeIds =
      effectiveScope.kind === "inquiry"
        ? effectiveScope.rootObjectIds
        : effectiveScope.kind === "selection"
          ? effectiveScope.objectIds
          : [];
    for (const id of scopeIds) candidateIds.add(id);
    const existingObjects = [...candidateIds]
      .map((id) => objectById.get(id))
      .filter((object): object is NonNullable<typeof object> =>
        Boolean(object),
      )
      .slice(0, 12);

    const controller = new AbortController();
    synthesisAbortRef.current = controller;
    setSynthesizing(true);
    try {
      const extraction = await requestDiscussionSynthesis(
        {
          requestId: crypto.randomUUID(),
          boardId,
          discussionId: activeDiscussion.id,
          messages: batch.map((message) => ({
            messageId: message.id,
            role: message.role,
            content: message.content,
          })),
          existingObjects: existingObjects.map((object) => ({
            objectId: object.id,
            type: object.type,
            title: object.title,
            bodyExcerpt: object.body.text.slice(0, 1200),
          })),
          ...(hasSourcedSummary && sourcedSummary
            ? { summary: sourcedSummary }
            : {}),
        },
        controller.signal,
      );
      const { draft, operationSources } =
        buildProposalFromDiscussionSynthesis({
          extraction,
          discussionId: activeDiscussion.id,
          messages: batch.map((message) => ({ messageId: message.id })),
          existingObjects: existingObjects.map((object) => ({
            objectId: object.id,
            type: object.type,
            title: object.title,
            body: object.body.text,
            annotationTexts: activeObjectAnnotations(object).map(
              (annotation) => annotation.text,
            ),
          })),
          includeOpenQuestionCards: includeSynthesisQuestions,
          summary: t("discussion.synthesisSummary", {
            count: batch.length,
          }),
        });
      const result = await dispatch({
        type: "create_discussion_proposal",
        discussionId: activeDiscussion.id,
        draft,
        operationSources,
        observedBoardRevision: snapshot.board.revision,
        baseObjectRevisions: existingObjects.map((object) => ({
          objectId: object.id,
          revision: object.revision,
        })),
      });
      if (!result.ok) {
        setLastError(describeCommandError(result.error));
        return;
      }
      toast.success(t("discussion.synthesisReady"));
    } catch (cause) {
      if (controller.signal.aborted) return;
      console.error(cause);
      setLastError(t("discussion.synthesisFailed"));
    } finally {
      setSynthesizing(false);
      synthesisAbortRef.current = null;
    }
  }

  async function appendUserMessage(
    content: string,
  ): Promise<{
    activeId: string;
    contextHash: string;
    requestHash: string;
  } | null> {
    if (!boardId || !workspaceId) return null;
    // The panel can outlive a board switch by one render; never write a
    // discussion/snapshot into a board the UI is no longer showing.
    if (useCanvasUI.getState().activeBoardId !== boardId) {
      setLastError(t("discussion.boardChanged"));
      return null;
    }
    const turnRefsForSend = turnReferenceObjectIds;
    const sourceTurnReferenceKey = turnReferenceKey;
    const ensured = await ensureDiscussion(content);
    if (!ensured) return null;
    const { id: activeId, created: createdDiscussion } = ensured;

    const discussion = await api.getDiscussion(activeId).catch(() => null);
    if (createdDiscussion || autoTitleDiscussionId === activeId) {
      const currentMessages = await api.listMessages(activeId).catch(
        () => null,
      );
      if (
        discussion &&
        discussion.titleSource !== "user" &&
        currentMessages?.length === 0
      ) {
        const title = autoDiscussionTitle(content, discussion.title);
        if (title !== discussion.title) {
          await dispatch({
            type: "update_discussion",
            discussionId: activeId,
            expectedRevision: discussion.revision,
            patch: { title, titleSource: "auto" },
          });
        }
      }
      setAutoTitleDiscussionId(null);
    }

    const prepared = await prepareDiscussionContext({
      boardId,
      discussionId: activeId,
      prompt: content,
      mode: "answer",
      turnReferenceIds: turnRefsForSend,
    });
    const userResult = await dispatch({
      type: "append_user_message",
      discussionId: activeId,
      content,
      contextSnapshot: prepared.snapshot,
    });
    if (!userResult.ok) {
      setLastError(describeCommandError(userResult.error));
      return null;
    }
    clearTurnReferencesForSend(sourceTurnReferenceKey, activeId);
    return {
      activeId,
      contextHash: prepared.contextHash,
      requestHash: prepared.requestHash,
    };
  }

  async function recordOnly() {
    if (!boardId || !workspaceId || !prompt.trim() || busy || recording) {
      return;
    }
    const content = prompt.trim();
    setRecording(true);
    try {
      const appended = await appendUserMessage(content);
      if (!appended) return;
      setPrompt("");
      toast.success(t("discussion.recorded"));
    } catch (error) {
      console.error(error);
      setLastError(t("discussion.recordFailed"));
    } finally {
      setRecording(false);
    }
  }

  async function send() {
    if (!boardId || !workspaceId || !prompt.trim() || busy || recording) {
      return;
    }
    const content = prompt.trim();

    setBusy(true);
    setReasoningText("");
    setStreamingText("");
    cancelRequestedRef.current = false;
    const requestId = crypto.randomUUID();
    const controller = new AbortController();
    abortRef.current = controller;
    let timedOut = false;
    let assistantMessageId: string | null = null;
    let full = "";
    const turnTimeout = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 10 * 60 * 1000);

    try {
      const appended = await appendUserMessage(content);
      if (!appended) return;
      const { activeId, contextHash, requestHash } = appended;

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
      assistantMessageId = messageId;
      activeAssistantMessageIdRef.current = messageId;

      let reasoning = "";
      let failed: { code: string; message: string } | null = null;
      let sawDone = false;

      for await (const event of httpAIGateway.streamTurn(
        {
          requestId,
          mode: "answer",
          prompt: content,
          contextHash,
          requestHash,
          assistantMessageId: messageId,
          boardId,
          discussionId: activeId,
        },
        controller.signal,
      )) {
        if (event.type === "done") {
          sawDone = true;
          break;
        }
        if (event.type === "reasoning_delta") {
          reasoning += event.text;
          setReasoningText(reasoning.slice(-6000));
        } else if (event.type === "delta") {
          full += event.text;
          setStreamingText(full);
        } else if (event.type === "error") {
          failed = { code: event.code, message: event.message };
        }
      }

      if (
        !sawDone &&
        !failed &&
        !cancelRequestedRef.current &&
        !timedOut
      ) {
        failed = {
          code: "INCOMPLETE",
          message: "Generation stream ended before a completion event",
        };
      }

      const current = useCanvasUI.getState();
      const sameDiscussion =
        current.activeBoardId === boardId &&
        current.activeDiscussionId === activeId;
      if (sameDiscussion) {
        useCanvasUI.getState().bumpDataVersion();
      }

      if (cancelRequestedRef.current) {
        await cancelAssistantTurn(messageId);
      } else if (timedOut) {
        await cancelAssistantTurn(messageId);
        setLastError(t("discussion.timeout"));
      } else if (failed) {
        if (failed.code !== "CANCELLED") {
          setLastError(t(aiErrorKey(failed.code)));
          setPrompt("");
        }
      } else {
        if (sameDiscussion && full.trim()) {
          void runAnswerAudit({
            messageId,
            silent: true,
          });
        }
        setPrompt("");
      }
    } catch (error) {
      if (assistantMessageId) {
        useCanvasUI.getState().bumpDataVersion();
      }
      setLastError(
        timedOut
          ? t("discussion.timeout")
          : cancelRequestedRef.current
            ? null
            : t("discussion.sendFailed"),
      );
      if (!timedOut && !cancelRequestedRef.current) console.error(error);
    } finally {
      window.clearTimeout(turnTimeout);
      cancelRequestedRef.current = false;
      activeAssistantMessageIdRef.current = null;
      setBusy(false);
      setReasoningText("");
      setStreamingText("");
      abortRef.current = null;
    }
  }

  async function runAnswerAudit(input: {
    messageId: string;
    silent: boolean;
    force?: boolean;
  }) {
    if (!boardId || auditingRef.current) return;
    const controller = new AbortController();
    auditAbortRef.current = controller;
    auditingRef.current = input.messageId;
    setAuditingMessageId(input.messageId);
    const waitForPoll = (delayMs: number) =>
      new Promise<void>((resolve) => {
        if (controller.signal.aborted) {
          resolve();
          return;
        }
        const onAbort = () => {
          window.clearTimeout(timer);
          resolve();
        };
        const timer = window.setTimeout(() => {
          controller.signal.removeEventListener("abort", onAbort);
          resolve();
        }, delayMs);
        controller.signal.addEventListener("abort", onAbort, { once: true });
      });
    try {
      let job = await startAnswerAuditJob(
        input.messageId,
        input.force ?? false,
      );
      let attempt = 0;
      let consecutiveErrors = 0;
      let retryAfterMs: number | undefined;
      while (
        !controller.signal.aborted &&
        (job.status === "pending" || job.status === "running")
      ) {
        const hidden =
          typeof document !== "undefined" &&
          document.visibilityState === "hidden";
        await waitForPoll(
          nextAnswerAuditPollDelayMs({
            attempt,
            hidden,
            ...(retryAfterMs !== undefined ? { retryAfterMs } : {}),
          }),
        );
        retryAfterMs = undefined;
        if (controller.signal.aborted) return;
        try {
          job = await getAnswerAuditJob(
            input.messageId,
            controller.signal,
          );
          consecutiveErrors = 0;
          attempt += 1;
        } catch (error) {
          if (controller.signal.aborted) return;
          if (
            error instanceof AnswerAuditApiError &&
            (error.status === 429 || error.status >= 500) &&
            consecutiveErrors < 5
          ) {
            consecutiveErrors += 1;
            attempt = Math.min(3, attempt + 1);
            retryAfterMs = error.retryAfterMs;
            continue;
          }
          throw error;
        }
      }
      if (controller.signal.aborted) return;
      if (job.status === "completed") {
        useCanvasUI.getState().bumpDataVersion();
      } else if (!input.silent && job.status === "failed") {
        setLastError(job.errorMessage || t("discussion.auditFailed"));
      }
    } catch {
      if (!controller.signal.aborted && !input.silent) {
        setLastError(t("discussion.auditFailed"));
      }
    } finally {
      if (auditAbortRef.current === controller) {
        auditAbortRef.current = null;
        auditingRef.current = null;
        setAuditingMessageId(null);
      }
    }
  }

  function auditMessage(message: Message) {
    if (
      message.role !== "assistant" ||
      message.status !== "complete" ||
      !message.content.trim()
    ) {
      return;
    }
    void runAnswerAudit({
      messageId: message.id,
      silent: false,
      force: true,
    });
  }

  async function continueTurn(message: Message) {
    if (
      message.role !== "assistant" ||
      message.status !== "incomplete"
    ) {
      return;
    }
    try {
      await continueAssistantTurn(message.id);
      useCanvasUI.getState().bumpDataVersion();
    } catch {
      setLastError(t("discussion.continueFailed"));
    }
  }

  function locateAuditSources(objectIds: string[]) {
    const found = objectIds.some((objectId) =>
      snapshot?.placements.some((item) => item.object.id === objectId),
    );
    if (!found) {
      setLastError(t("discussion.auditSourceMissing"));
      return;
    }
    requestFocusObjects(objectIds);
  }

  function askAgentToResearch() {
    if (!boardId || !activeDiscussion) return;
    const objectIds = [
      ...new Set([...turnReferenceObjectIds, ...selectedObjectIds]),
    ].slice(0, 30);
    const goal = prompt.trim();
    const priorRunId = latestAgentResultRunId(messages);
    useCanvasUI.getState().openAgentWithContext({
      boardId,
      discussionId: activeDiscussion.id,
      objectIds,
      ...(goal ? { goal } : {}),
      ...(priorRunId ? { priorRunId } : {}),
    });
  }

  const discussionBody = (
    <div className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden">
      <div className="flex min-w-0 shrink-0 flex-col border-b border-border/70">
        <div className="flex h-14 min-w-0 shrink-0 items-center gap-2 px-4">
          <span className="grid size-6 shrink-0 place-items-center rounded-md bg-[color-mix(in_srgb,var(--primary)_10%,var(--card))] text-primary">
            <Sparkles className="size-3.5" />
          </span>
          <h2 className="sr-only">{t("discussion.title")}</h2>
          <div className="min-w-0 flex-1">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="-ml-1.5 h-6 max-w-full min-w-0 justify-start gap-1 px-1.5 text-[12.5px] font-semibold"
                >
                  <span className="truncate">
                    {activeDiscussion?.title ?? t("discussion.title")}
                  </span>
                  <ChevronDown className="size-3.5 shrink-0 opacity-60" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="min-w-56">
                <DropdownMenuLabel>{t("discussion.list")}</DropdownMenuLabel>
                {boardDiscussions.length === 0 ? (
                  <div className="px-1.5 py-1 text-xs text-muted-foreground">
                    {t("discussion.emptyList")}
                  </div>
                ) : (
                  discussionTreeRows.map((row) => {
                    const item = row.discussion;
                    return (
                      <DropdownMenuItem
                        key={item.id}
                        className="gap-2"
                        style={{ paddingLeft: `${6 + row.depth * 14}px` }}
                        onSelect={() => {
                          setActiveDiscussionId(item.id);
                          setRenameOpen(false);
                        }}
                      >
                        {item.branch ? (
                          <GitBranch className="size-3.5 shrink-0 opacity-60" />
                        ) : (
                          <MessageSquare className="size-3.5 shrink-0 opacity-60" />
                        )}
                        <span className="min-w-0 flex-1 truncate">
                          {item.title}
                        </span>
                        {row.childCount > 0 && (
                          <span
                            className="shrink-0 text-[0.55rem] tabular-nums text-muted-foreground"
                            title={t("branch.childBranches")}
                          >
                            {row.childCount}
                          </span>
                        )}
                        {item.branch && (
                          <span className="shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-[0.55rem] text-muted-foreground">
                            {branchStatusLabel(item.branch.status)}
                          </span>
                        )}
                        {item.id === discussionId && (
                          <Check className="size-3.5 shrink-0 text-primary" />
                        )}
                      </DropdownMenuItem>
                    );
                  })
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  className="gap-2"
                  onSelect={() => void createDiscussion()}
                >
                  <Plus className="size-3.5 opacity-70" />
                  {t("discussion.new")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <p className="truncate px-0.5 text-[10.5px] leading-tight text-muted-foreground">
              {t("discussion.subtitle")}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-0.5">
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              className="shrink-0 text-muted-foreground hover:text-foreground"
              disabled={!boardId}
              aria-label={t("discussion.new")}
              title={t("discussion.new")}
              onClick={() => void createDiscussion()}
            >
              <Plus />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              className="shrink-0 text-muted-foreground hover:text-foreground"
              disabled={!activeDiscussion}
              aria-label={t("discussion.rename")}
              title={t("discussion.rename")}
              onClick={openRename}
            >
              <Pencil />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              className="shrink-0 text-muted-foreground hover:text-foreground"
              aria-label={t("discussion.close")}
              title={t("discussion.close")}
              onClick={() => closeAuxPanel()}
            >
              <PanelRightClose />
            </Button>
          </div>
        </div>
        <div className="flex h-[34px] min-w-0 shrink-0 items-center gap-2 border-t border-border/50 px-4 text-[10.5px] text-muted-foreground">
          <button
            type="button"
            className="flex min-w-0 flex-1 items-center gap-1.5 text-left transition-colors hover:text-foreground"
            title={t("discussion.contextTitle")}
            onClick={() => setContextOpen(true)}
          >
            <Layers className="size-3.5 shrink-0 opacity-70" />
            <span className="truncate" title={scopeLabel(effectiveScope)}>
              {scopeLabel(effectiveScope)}
            </span>
            <span className="shrink-0 text-border">·</span>
            <span className="shrink-0">
              {t("discussion.pinnedCount", {
                count: activePinnedIds.length,
              })}
            </span>
            <span className="shrink-0 text-border">·</span>
            <span className="shrink-0">
              {t("discussion.turnCount", {
                count: turnReferenceObjectIds.length,
              })}
            </span>
            <ChevronDown className="size-3 shrink-0 opacity-55" />
          </button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                className="size-6 shrink-0 rounded-md text-muted-foreground hover:text-foreground"
                aria-label={t("toolbar.more")}
                title={t("toolbar.more")}
              >
                <MoreHorizontal className="size-3.5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-52 text-xs">
              <DropdownMenuItem
                className="gap-2"
                disabled={!activeDiscussion}
                onSelect={() => setDecisionOpen(true)}
              >
                <Scale className="size-3.5 opacity-70" />
                {activeDecision
                  ? activeDecision.archivedAt
                    ? t("decision.archived")
                    : t("decision.open")
                  : t("decision.create")}
              </DropdownMenuItem>
              {activeDecision && !activeDecision.archivedAt && (
                <DropdownMenuItem
                  className="gap-2"
                  onSelect={() => setAnalysisOpen(true)}
                >
                  <Sparkles className="size-3.5 opacity-70" />
                  {t("decision.analysis.open")}
                </DropdownMenuItem>
              )}
              <DropdownMenuItem
                className="gap-2"
                onSelect={() => setContextOpen(true)}
              >
                <Layers className="size-3.5 opacity-70" />
                {t("discussion.manageContext")}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                className="gap-2"
                disabled={selectedObjectIds.length === 0}
                onSelect={() => setReviewOpen((open) => !open)}
              >
                <ScanSearch className="size-3.5 opacity-70" />
                {reviewOpen ? t("review.close") : t("review.open")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
          {activeDiscussion?.branch && (
            <div className="mx-4 mb-3 grid min-w-0 gap-1.5 rounded-lg border border-border/60 bg-muted/25 p-2">
              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-background/80 px-1.5 py-0.5 text-[0.6rem] font-semibold text-muted-foreground">
                  <GitBranch className="size-3" />
                  {branchStatusLabel(activeDiscussion.branch.status)}
                </span>
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-0.5 text-[0.62rem]">
                  {(branchPath?.pathObjectIds ?? [
                    activeDiscussion.branch.anchorObjectId,
                  ]).map((objectId, index) => (
                    <span
                      key={objectId}
                      className="inline-flex min-w-0 items-center gap-0.5"
                    >
                      {index > 0 && (
                        <span className="text-[0.6rem] text-muted-foreground/50">
                          ›
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => locateObjects([objectId])}
                        title={objectTitle(objectId)}
                        className="max-w-[8rem] truncate rounded px-1 py-0.5 text-foreground/85 hover:bg-background/80"
                      >
                        {objectShortTitle(objectId)}
                      </button>
                    </span>
                  ))}
                </div>
              </div>
              <div className="flex min-w-0 flex-wrap items-center gap-1 text-[0.62rem] text-muted-foreground">
                {branchPath?.parentObjectId && (
                  <span className="inline-flex min-w-0 items-center gap-1">
                    <span className="shrink-0">
                      {t("branch.parentLabel")}:
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        locateObjects([branchPath.parentObjectId!])
                      }
                      title={objectTitle(branchPath.parentObjectId!)}
                      className="max-w-[7rem] truncate rounded bg-background/70 px-1 py-0.5 hover:text-foreground"
                    >
                      {objectShortTitle(branchPath.parentObjectId!)}
                    </button>
                  </span>
                )}
                {siblingObjectIds.length > 0 && (
                  <span className="inline-flex min-w-0 items-center gap-1">
                    <span className="shrink-0">
                      {t("branch.siblingsLabel")}:
                    </span>
                    {siblingObjectIds.slice(0, 3).map((id) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => locateObjects([id])}
                        title={objectTitle(id)}
                        className="max-w-[7rem] truncate rounded bg-background/70 px-1 py-0.5 hover:text-foreground"
                      >
                        {objectShortTitle(id)}
                      </button>
                    ))}
                    {siblingObjectIds.length > 3 && (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <button
                            type="button"
                            className="shrink-0 rounded bg-background/70 px-1 py-0.5 hover:text-foreground"
                          >
                            +{siblingObjectIds.length - 3}
                          </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="start" className="min-w-52">
                          {siblingObjectIds.map((id) => (
                            <DropdownMenuItem
                              key={id}
                              onSelect={() => locateObjects([id])}
                            >
                              <span className="truncate">
                                {objectShortTitle(id)}
                              </span>
                            </DropdownMenuItem>
                          ))}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  </span>
                )}
                {branchNeighbors.parentDiscussion && (
                  <button
                    type="button"
                    onClick={() =>
                      setActiveDiscussionId(
                        branchNeighbors.parentDiscussion!.id,
                      )
                    }
                    title={branchNeighbors.parentDiscussion.title}
                    className="inline-flex max-w-[10rem] items-center gap-1 rounded bg-background/70 px-1 py-0.5 hover:text-foreground"
                  >
                    <ArrowLeft className="size-3 shrink-0" />
                    <span className="truncate">
                      {shortLabel(branchNeighbors.parentDiscussion.title, 16)}
                    </span>
                  </button>
                )}
                {branchNeighbors.childDiscussions.length > 0 && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button
                        type="button"
                        className="inline-flex items-center gap-1 rounded bg-background/70 px-1 py-0.5 hover:text-foreground"
                      >
                        {t("branch.childBranches")} (
                        {branchNeighbors.childDiscussions.length})
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" className="min-w-52">
                      {branchNeighbors.childDiscussions.map((discussion) => (
                        <DropdownMenuItem
                          key={discussion.id}
                          onSelect={() =>
                            setActiveDiscussionId(discussion.id)
                          }
                        >
                          <span className="truncate">
                            {shortLabel(discussion.title, 24)}
                          </span>
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </div>
              {activeDiscussion.branch.status === "backtracked" &&
                activeDiscussion.branch.backtrackReason && (
                  <div className="line-clamp-2 rounded bg-amber-500/10 px-1.5 py-1 text-[0.64rem] text-amber-800 dark:text-amber-300">
                    <span className="font-semibold">
                      {t("branch.reasonLabel")}:{" "}
                    </span>
                    {activeDiscussion.branch.backtrackReason}
                  </div>
                )}
              {activeDiscussion.branch.status === "concluded" &&
                activeDiscussion.branch.conclusionSummary && (
                  <div className="rounded bg-emerald-500/10 px-1.5 py-1 text-[0.64rem] text-emerald-800 dark:text-emerald-300">
                    <p className="line-clamp-2">
                      <span className="font-semibold">
                        {t("branch.conclusionLabel")}:{" "}
                      </span>
                      {activeDiscussion.branch.conclusionSummary}
                    </p>
                    {(activeDiscussion.branch.conclusionSourceMessageIds
                      ?.length ?? 0) > 0 ||
                    (activeDiscussion.branch.conclusionSourceObjectIds
                      ?.length ?? 0) > 0 ? (
                      <p className="mt-0.5 text-[0.56rem] opacity-80">
                        {t("branch.conclusionSources", {
                          messages:
                            activeDiscussion.branch.conclusionSourceMessageIds
                              ?.length ?? 0,
                          objects:
                            activeDiscussion.branch.conclusionSourceObjectIds
                              ?.length ?? 0,
                        })}
                      </p>
                    ) : null}
                  </div>
                )}
              <div className="flex min-w-0 flex-wrap items-center gap-1">
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  className="rounded-md"
                  disabled={branchPending || !snapshot}
                  onClick={() =>
                    setBranchDialog({
                      parentObjectId: activeDiscussion.branch!.anchorObjectId,
                      parentDiscussionId: activeDiscussion.id,
                    })
                  }
                >
                  <GitBranch data-icon="inline-start" />
                  {t("branch.continue")}
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  className="rounded-md"
                  disabled={branchPending || !snapshot}
                  onClick={() => setCompareOpen(true)}
                >
                  <Scale data-icon="inline-start" />
                  {t("branch.compare")}
                  {siblingOptionCards.length + childOptionCards.length > 0
                    ? ` (${siblingOptionCards.length + childOptionCards.length})`
                    : ""}
                </Button>
                {activeDiscussion.branch.status === "active" ? (
                  <>
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      className="rounded-md"
                      disabled={branchPending}
                      onClick={() => {
                        setBacktrackReason("");
                        setBacktrackOpen(true);
                      }}
                    >
                      <Undo2 data-icon="inline-start" />
                      {t("branch.backtrack")}
                    </Button>
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      className="rounded-md"
                      disabled={branchPending}
                      onClick={openConcludeDialog}
                    >
                      <CheckCircle2 data-icon="inline-start" />
                      {t("branch.conclude")}
                    </Button>
                  </>
                ) : activeDiscussion.branch.status === "concluded" ? (
                  <>
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      className="rounded-md"
                      disabled={branchPending}
                      onClick={openConcludeDialog}
                    >
                      <Pencil data-icon="inline-start" />
                      {t("branch.editConclusion")}
                    </Button>
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      className="rounded-md"
                      disabled={branchPending}
                      onClick={() => void updateBranchStatus("active")}
                    >
                      <RotateCcw data-icon="inline-start" />
                      {t("branch.reopen")}
                    </Button>
                  </>
                ) : (
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    className="rounded-md"
                    disabled={branchPending}
                    onClick={() => void updateBranchStatus("active")}
                  >
                    <RotateCcw data-icon="inline-start" />
                    {t("branch.reopen")}
                  </Button>
                )}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="outline"
                      className="rounded-md"
                      aria-label={t("branch.moreActions")}
                      title={t("branch.moreActions")}
                    >
                      <MoreHorizontal />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="min-w-56">
                    <DropdownMenuItem
                      disabled={!branchPath?.parentObjectId}
                      onSelect={() => {
                        if (!branchPath?.parentObjectId) return;
                        setBranchDialog({
                          parentObjectId: branchPath.parentObjectId,
                          parentDiscussionId:
                            activeDiscussion.branch?.parentDiscussionId ??
                            null,
                        });
                      }}
                    >
                      <Plus className="size-3.5 opacity-70" />
                      {t("branch.addSibling")}
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      disabled={!snapshot}
                      onSelect={() => exportBranchTree("brief", "branch")}
                    >
                      <Download className="size-3.5 opacity-70" />
                      {t("branch.exportBriefBranch")}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      disabled={!snapshot}
                      onSelect={() => exportBranchTree("full", "branch")}
                    >
                      <Download className="size-3.5 opacity-70" />
                      {t("branch.exportFullBranch")}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      disabled={!snapshot}
                      onSelect={() => exportBranchTree("full", "board")}
                    >
                      <Download className="size-3.5 opacity-70" />
                      {t("branch.exportFullBoard")}
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      disabled={!branchPath}
                      onSelect={() => {
                        if (!branchPath) return;
                        setBranchPathFilter(
                          pathFilterActive ? null : branchPath.pathObjectIds,
                        );
                      }}
                    >
                      {pathFilterActive ? (
                        <EyeOff className="size-3.5 opacity-70" />
                      ) : (
                        <Eye className="size-3.5 opacity-70" />
                      )}
                      {pathFilterActive
                        ? t("branch.showAllCards")
                        : t("branch.filterCanvas")}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      disabled={!snapshot || !activeBranch}
                      onSelect={() => {
                        if (!snapshot || !activeBranch) return;
                        const ids = resolveBranchSubtreeObjectIds({
                          snapshot,
                          rootObjectId: activeBranch.anchorObjectId,
                        });
                        if (ids.length > 0) setBranchSubtreeFilter(ids);
                      }}
                    >
                      <GitBranch className="size-3.5 opacity-70" />
                      {t("branch.filterSubtree")}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      disabled={
                        !branchPathFilterObjectIds &&
                        !branchSubtreeFilterObjectIds
                      }
                      onSelect={() => clearBranchCanvasFilter()}
                    >
                      <EyeOff className="size-3.5 opacity-70" />
                      {t("branch.clearFilter")}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </div>
          )}
      </div>

        <ScrollArea className="min-h-0 min-w-0 flex-1">
          <div className="grid min-w-0 gap-2.5 p-4" onMouseUp={captureSelection}>
            {reviewOpen && boardId && (
              <ThinkingReviewPanel
                boardId={boardId}
                snapshot={snapshot}
                selectedObjectIds={selectedObjectIds}
                onClose={() => setReviewOpen(false)}
                onLocateObjects={locateObjects}
                onDiscussFinding={discussFinding}
              />
            )}
            <ReEntryPanel
              state={reEntryState}
              onLocateObjects={locateObjects}
              onOpenDecisionHistory={
                activeDecision ? () => setRunsOpen(true) : undefined
              }
              onOpenDecisionLens={
                activeDecision ? () => setLensOpen(true) : undefined
              }
              onReanalyzeDecision={
                activeDecision && !activeDecision.archivedAt
                  ? () => setAnalysisOpen(true)
                  : undefined
              }
            />
            {activeDiscussion?.summary ? (
              <div className="rounded-lg border border-border/70 bg-muted/25 p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <BookOpen className="size-3.5 text-primary/80" />
                  <span className="text-xs font-medium">
                    {t("discussion.summaryTitle")}
                  </span>
                  <span className="text-[0.65rem] text-muted-foreground">
                    {t("discussion.summaryCovers", {
                      count: summaryCoveredCount,
                    })}
                  </span>
                  {summaryNewCount > 0 && (
                    <span className="rounded-full bg-primary/10 px-1.5 py-0.5 text-[0.58rem] text-primary">
                      {t("discussion.summaryNew", {
                        count: summaryNewCount,
                      })}
                    </span>
                  )}
                  <div className="ml-auto flex items-center gap-1">
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      disabled={summarizing || summaryNewCount === 0}
                      onClick={() => void summarizeDiscussion()}
                    >
                      {summarizing ? (
                        <LoaderCircle
                          data-icon="inline-start"
                          className="animate-spin"
                        />
                      ) : (
                        <BookOpen data-icon="inline-start" />
                      )}
                      {t("discussion.summaryUpdate")}
                    </Button>
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      aria-label={
                        summaryExpanded
                          ? t("discussion.summaryCollapse")
                          : t("discussion.summaryExpand")
                      }
                      onClick={() => setSummaryExpanded((value) => !value)}
                    >
                      <ChevronDown
                        className={cn(
                          "size-3.5 transition-transform",
                          summaryExpanded && "rotate-180",
                        )}
                      />
                    </Button>
                  </div>
                </div>
                <p className="mt-2 text-xs leading-relaxed">
                  {activeDiscussion.summary.overview}
                </p>
                {summaryExpanded && (
                  <div className="mt-2 grid gap-2">
                    <SummarySection
                      title={t("discussion.summaryUser")}
                      items={activeDiscussion.summary.userAsserted}
                      category="userAsserted"
                      discussionId={activeDiscussion.id}
                      outcomesByCaptureKey={outcomesByCaptureKey}
                      pendingKey={keepingKey}
                      onKeep={keepSummaryClaim}
                    />
                    <SummarySection
                      title={t("discussion.summaryAi")}
                      items={activeDiscussion.summary.aiSuggested}
                      category="aiSuggested"
                      discussionId={activeDiscussion.id}
                      outcomesByCaptureKey={outcomesByCaptureKey}
                      pendingKey={keepingKey}
                      onKeep={keepSummaryClaim}
                    />
                    <SummarySection
                      title={t("discussion.summaryUnresolved")}
                      items={activeDiscussion.summary.unresolved}
                      category="unresolved"
                      discussionId={activeDiscussion.id}
                      outcomesByCaptureKey={outcomesByCaptureKey}
                      pendingKey={keepingKey}
                      onKeep={keepSummaryClaim}
                    />
                  </div>
                )}
              </div>
            ) : messages.length >= 6 ? (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-dashed border-border px-3 py-2">
                <div className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                  <BookOpen className="size-3.5 shrink-0 opacity-70" />
                  <span className="truncate">{t("discussion.summaryHint")}</span>
                </div>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  disabled={summarizing}
                  onClick={() => void summarizeDiscussion()}
                >
                  {summarizing ? (
                    <LoaderCircle
                      data-icon="inline-start"
                      className="animate-spin"
                    />
                  ) : (
                    <BookOpen data-icon="inline-start" />
                  )}
                  {t("discussion.summaryCreate")}
                </Button>
              </div>
            ) : null}
            <OutcomesSection
              outcomes={outcomes}
              pendingId={outcomePendingId}
              onUpdate={updateOutcome}
              onDismiss={dismissOutcome}
              onRestore={restoreOutcome}
              onPromote={setPromotingOutcome}
            />
            {messages.length >= 4 &&
              pendingProposals.length === 0 &&
              !busy &&
              !synthesizing && (
                <div className="rounded-lg border border-primary/20 bg-primary/[0.04] px-3 py-2">
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    {t("discussion.synthesisHint")}
                  </p>
                </div>
              )}
            {messages.length === 0 && !reasoningText && !streamingText && (
              <div className="rounded-lg border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
                {t("discussion.empty")}
              </div>
            )}
            {messages.map((message, index) => {
              const previous = index > 0 ? messages[index - 1] : undefined;
              const contextSnapshot =
                message.role === "assistant" && previous?.role === "user"
                  ? previous.contextSnapshot
                  : undefined;
              return (
                <MessageBubble
                  key={message.id}
                  message={message}
                  highlighted={message.id === highlightedMessageId}
                  contextSnapshot={contextSnapshot}
                  auditing={auditingMessageId === message.id}
                  auditDisabled={auditingMessageId !== null}
                  onAudit={
                    contextSnapshot
                      ? () => void auditMessage(message)
                      : undefined
                  }
                  onContinue={
                    message.role === "assistant" &&
                    message.status === "incomplete" &&
                    message.content.trim().length > 0
                      ? () => void continueTurn(message)
                      : undefined
                  }
                  onLocateObjects={locateAuditSources}
                  onCorrectClaim={(
                    messageId,
                    expectedRevision,
                    claim,
                    claimIndex,
                    contextSnapshot,
                  ) =>
                    setCorrecting({
                      messageId,
                      expectedRevision,
                      claimIndex,
                      claim,
                      contextObjects: contextSnapshot.objects ?? [],
                    })
                  }
                  onSave={(content, messageId) =>
                    setQuoteDraft({
                      content,
                      sourceMessageIds: [messageId],
                    })
                  }
                />
              );
            })}
            {reasoningText && (
              <details
                open={!streamingText}
                className="rounded-lg border border-dashed border-border bg-muted/20 p-3"
              >
                <summary className="flex cursor-pointer items-center gap-1.5 text-[0.65rem] font-medium tracking-wide text-muted-foreground uppercase">
                  <LoaderCircle className="size-3 animate-spin" />
                  {t("discussion.rawReasoning")}
                </summary>
                <p className="mt-1 text-[0.62rem] leading-relaxed text-muted-foreground/80">
                  {t("discussion.rawReasoningHint")}
                </p>
                <div
                  ref={reasoningRef}
                  className="mt-2 max-h-48 max-w-full overflow-y-auto break-words whitespace-pre-wrap text-xs leading-relaxed text-muted-foreground [overflow-wrap:anywhere]"
                >
                  {reasoningText}
                </div>
              </details>
            )}
            {streamingText && (
              <div className="min-w-0 max-w-full overflow-hidden rounded-lg border border-border bg-card p-3">
                <div className="mb-1.5 flex items-center gap-1.5 text-[0.65rem] font-medium tracking-wide text-muted-foreground uppercase">
                  <Bot className="size-3" />
                  {t("discussion.roleAssistant")}
                </div>
                <RichMarkdown
                  markdown={streamingText}
                  className="min-w-0 max-w-full text-[12.5px] leading-[1.68]"
                />
                <div className="mt-1.5 text-xs text-primary/80">
                  {t("discussion.streaming")}
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>
        </ScrollArea>

        {(pendingProposals.length > 0 || resolvedProposals.length > 0) && (
          <div className="shrink-0 border-t border-border/80">
            <div className="flex h-9 items-center gap-2 px-4">
              {pendingProposals.length > 0 && (
                <button
                  type="button"
                  className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left"
                  aria-expanded={proposalTrayOpen}
                  onClick={() => setProposalTrayOpen((value) => !value)}
                >
                  <span className="flex min-w-0 items-center gap-1.5 text-xs font-medium text-primary">
                    <Sparkles className="size-3.5 shrink-0" />
                    <span className="truncate">
                      {t("discussion.pendingProposals", {
                        count: pendingProposals.length,
                      })}
                    </span>
                  </span>
                  <ChevronDown
                    className={cn(
                      "size-3.5 shrink-0 text-muted-foreground transition-transform",
                      proposalTrayOpen && "rotate-180",
                    )}
                  />
                </button>
              )}
              {pendingProposals.length === 0 &&
                resolvedProposals.length > 0 && (
                  <button
                    type="button"
                    className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left"
                    aria-expanded={proposalHistoryOpen}
                    onClick={() =>
                      setProposalHistoryOpen((value) => !value)
                    }
                  >
                    <span className="flex min-w-0 items-center gap-1.5 text-xs font-medium text-muted-foreground">
                      <CheckCircle2 className="size-3.5 shrink-0" />
                      <span className="truncate">
                        {t("discussion.resolvedProposals", {
                          count: resolvedProposals.length,
                        })}
                      </span>
                    </span>
                    <ChevronDown
                      className={cn(
                        "size-3.5 shrink-0 text-muted-foreground transition-transform",
                        proposalHistoryOpen && "rotate-180",
                      )}
                    />
                  </button>
                )}
              {pendingProposals.length > 0 &&
                resolvedProposals.length > 0 && (
                  <button
                    type="button"
                    className="shrink-0 text-[0.62rem] text-muted-foreground transition-colors hover:text-foreground"
                    aria-expanded={proposalHistoryOpen}
                    onClick={() =>
                      setProposalHistoryOpen((value) => !value)
                    }
                  >
                    {t("discussion.resolvedProposals", {
                      count: resolvedProposals.length,
                    })}
                  </button>
                )}
            </div>
            {proposalTrayOpen && pendingProposals.length > 0 && (
              <div className="max-h-[35vh] overflow-y-auto border-t border-border/60 px-4 py-3">
                <p className="mb-2 text-[0.65rem] leading-relaxed text-muted-foreground">
                  {t("discussion.pendingProposalsHint")}
                </p>
                <div className="grid gap-3">
                  {pendingProposals.map((proposal) => (
                    <ProposalReview
                      key={proposal.id}
                      proposalId={proposal.id}
                      snapshot={snapshot}
                      onApplied={handleProposalApplied}
                    />
                  ))}
                </div>
              </div>
            )}
            {proposalHistoryOpen && resolvedProposals.length > 0 && (
              <div className="max-h-[35vh] overflow-y-auto border-t border-border/60 px-4 py-3">
                <p className="text-[0.65rem] leading-relaxed text-muted-foreground">
                  {t("discussion.resolvedProposalsHint")}
                </p>
                <div className="mt-2 grid gap-3">
                  {resolvedProposals.map((proposal) => (
                    <ProposalReview
                      key={proposal.id}
                      proposalId={proposal.id}
                      snapshot={snapshot}
                    />
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        <footer className="grid min-w-0 shrink-0 gap-2 border-t border-border/80 p-3">
          {selectedText && (
            <div className="flex min-w-0 flex-wrap items-center gap-2 rounded-lg border border-border/80 bg-muted/40 px-2 py-1.5">
              <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
                {selectedText.slice(0, 100)}
              </span>
              <Button
                type="button"
                size="xs"
                className="shrink-0 rounded-md"
                disabled={
                  !snapshot ||
                  !activeDiscussion ||
                  !boardId ||
                  selectedMessageIds.length === 0
                }
                title={
                  selectedMessageIds.length === 0
                    ? t("discussion.crystallizeNeedsMessage")
                    : t("crystallize.description")
                }
                onClick={() => setCrystallizeOpen(true)}
              >
                <Sparkles data-icon="inline-start" />
                {t("discussion.crystallize")}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="xs"
                className="shrink-0 rounded-md"
                disabled={!snapshot || !workspaceId || !boardId}
                onClick={() =>
                  setQuoteDraft({
                    content: selectedText,
                    sourceMessageIds: selectedMessageIds,
                  })
                }
              >
                {t("quickCapture.saveSelection")}
              </Button>
            </div>
          )}
          {(activeDiscussion ||
            turnReferenceObjectIds.length > 0 ||
            pendingTurnSelectionCount > 0) && (
            <details className="group/context rounded-lg border border-border/70 bg-muted/15 px-2 py-1.5">
              <summary className="flex cursor-pointer list-none items-center gap-1.5 text-[0.62rem] font-medium text-muted-foreground">
                <Pin className="size-3 shrink-0" />
                <span className="min-w-0 flex-1 truncate">
                  {t("discussion.contextSummary", {
                    pinned: activePinnedIds.length,
                    turns: turnReferenceObjectIds.length,
                  })}
                </span>
                <ChevronDown className="size-3 shrink-0 opacity-60 transition-transform group-open/context:rotate-180" />
              </summary>
              <div className="mt-1 grid gap-1">
              {activeDiscussion && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className="inline-flex shrink-0 items-center gap-1 text-[0.62rem] font-medium text-muted-foreground"
                    title={t("discussion.persistentContextHint")}
                  >
                    <Pin className="size-3" />
                    {t("discussion.persistentContextCount", {
                      count: activePinnedIds.length,
                    })}
                  </span>
                  {activePinnedIds.length === 0 ? (
                    <span className="text-[0.62rem] text-muted-foreground/80">
                      {t("discussion.pinnedEmpty")}
                    </span>
                  ) : (
                    activePinnedIds.map((objectId) => (
                      <span
                        key={objectId}
                        className="inline-flex max-w-full items-center gap-1 rounded-md border border-border/70 bg-background/70 px-1.5 py-0.5 text-[0.66rem] text-foreground/80"
                      >
                        <span className="max-w-36 truncate">
                          {objectTitle(objectId)}
                        </span>
                        <button
                          type="button"
                          disabled={pinning}
                          className="shrink-0 rounded-sm text-muted-foreground hover:text-foreground disabled:opacity-50"
                          aria-label={t("discussion.unpin")}
                          title={t("discussion.unpin")}
                          onClick={() => unpinFromDiscussion(objectId)}
                        >
                          <X className="size-2.5" />
                        </button>
                      </span>
                    ))
                  )}
                  {pendingPinSelectionCount > 0 && (
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      className="rounded-md"
                      disabled={pinning}
                      title={t("discussion.persistentContextHint")}
                      onClick={pinSelectedToDiscussion}
                    >
                      <Pin data-icon="inline-start" />
                      {t("discussion.pinSelectionCount", {
                        count: pendingPinSelectionCount,
                      })}
                    </Button>
                  )}
                </div>
              )}
              {(turnReferenceObjectIds.length > 0 ||
                pendingTurnSelectionCount > 0) && (
                <div className="flex flex-wrap items-center gap-1.5 border-t border-border/50 pt-1">
                  <span className="shrink-0 text-[0.62rem] font-medium text-muted-foreground">
                    {t("discussion.turnRefs")}
                  </span>
                  {turnReferenceObjectIds.map((objectId) => (
                    <span
                      key={objectId}
                      className="inline-flex max-w-full items-center gap-1 rounded-md border border-primary/20 bg-primary/5 px-1.5 py-0.5 text-[0.66rem] text-primary"
                    >
                      <span className="max-w-40 truncate">
                        {objectTitle(objectId)}
                      </span>
                      <button
                        type="button"
                        className="shrink-0 rounded-sm text-primary/70 hover:text-foreground"
                        aria-label={t("discussion.turnRefRemove")}
                        title={t("discussion.turnRefRemove")}
                        onClick={() => removeTurnReference(objectId)}
                      >
                        <X className="size-2.5" />
                      </button>
                    </span>
                  ))}
                  {pendingTurnSelectionCount > 0 && (
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      className="rounded-md"
                      onClick={addSelectedToTurnReferences}
                    >
                      <Plus data-icon="inline-start" />
                      {t("discussion.addSelectionToTurn", {
                        count: pendingTurnSelectionCount,
                      })}
                    </Button>
                  )}
                </div>
              )}
              </div>
            </details>
          )}
          {contextManifest && (
            <ContextManifestBar
              manifest={contextManifest}
              onOpen={() => setContextOpen(true)}
            />
          )}
          <Textarea
            ref={promptRef}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder={t("discussion.placeholder")}
            rows={3}
            className="min-h-20 resize-none"
          />
          <div className="flex min-w-0 items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 gap-1.5 rounded-md px-2.5 text-[11.5px]"
                disabled={!activeDiscussion || busy || recording}
                title={t("discussion.askAgentHint")}
                onClick={askAgentToResearch}
              >
                <Bot data-icon="inline-start" />
                {t("discussion.askAgent")}
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    className="size-8 rounded-md text-muted-foreground hover:text-foreground"
                    aria-label={t("toolbar.more")}
                    title={t("toolbar.more")}
                  >
                    <MoreHorizontal className="size-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="start"
                  side="top"
                  className="min-w-52 text-xs"
                >
                  <DropdownMenuItem
                    className="gap-2"
                    disabled={
                      busy || !activeDiscussion || messages.length === 0
                    }
                    onSelect={() => void synthesizeDiscussion()}
                  >
                    {synthesizing ? (
                      <LoaderCircle className="size-3.5 animate-spin opacity-70" />
                    ) : (
                      <Sparkles className="size-3.5 opacity-70" />
                    )}
                    {synthesizing
                      ? t("discussion.cancelSynthesis")
                      : t("discussion.synthesize")}
                  </DropdownMenuItem>
                  <DropdownMenuCheckboxItem
                    checked={includeSynthesisQuestions}
                    disabled={synthesizing}
                    className="gap-2"
                    onSelect={(event) => event.preventDefault()}
                    onCheckedChange={(checked) =>
                      setIncludeSynthesisQuestions(checked === true)
                    }
                  >
                    {t("discussion.includeOpenQuestions")}
                  </DropdownMenuCheckboxItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    className="gap-2"
                    disabled={!prompt.trim() || busy || recording}
                    onSelect={() => void recordOnly()}
                  >
                    {recording ? (
                      <LoaderCircle className="size-3.5 animate-spin opacity-70" />
                    ) : (
                      <FilePlus2 className="size-3.5 opacity-70" />
                    )}
                    {t("discussion.recordOnly")}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {busy && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 rounded-md px-2.5 text-[11.5px]"
                  onClick={() => {
                    cancelRequestedRef.current = true;
                    const activeMessageId =
                      activeAssistantMessageIdRef.current;
                    if (activeMessageId) {
                      void cancelAssistantTurn(activeMessageId);
                    }
                    abortRef.current?.abort();
                  }}
                >
                  {t("discussion.cancel")}
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                className="h-8 min-w-20 gap-1.5 rounded-md px-3 text-[11.5px]"
                disabled={busy || recording}
                title={t("discussion.sendHint")}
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
          </div>
        </footer>
    </div>
  );

  return (
    <>
      {discussionBody}
      <QuoteCardDialog
        open={Boolean(quoteDraft)}
        onOpenChange={(next) => {
          if (!next) setQuoteDraft(null);
        }}
        draft={quoteDraft}
        discussionTitle={activeDiscussion?.title ?? ""}
        relationTargets={quoteRelationTargets}
        onConfirm={(title, type, relation, groupInSection) =>
          quoteDraft
            ? saveTextAsCard(
                quoteDraft.content,
                quoteDraft.sourceMessageIds,
                title,
                type,
                relation,
                groupInSection,
              )
            : Promise.resolve(false)
        }
      />
      <Dialog open={renameOpen} onOpenChange={setRenameOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{t("discussion.renameTitle")}</DialogTitle>
            <DialogDescription>{t("discussion.renameHint")}</DialogDescription>
          </DialogHeader>
          <Input
            value={renameTitle}
            onChange={(event) => setRenameTitle(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                void renameDiscussion();
              }
            }}
            maxLength={160}
            autoFocus
          />
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={renaming}
              onClick={() => setRenameOpen(false)}
            >
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              disabled={renaming || !renameTitle.trim()}
              onClick={() => void renameDiscussion()}
            >
              {t("discussion.save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <BranchComparisonDialog
        open={compareOpen}
        onOpenChange={setCompareOpen}
        snapshot={snapshot ?? null}
        discussions={boardDiscussions}
        activeDiscussion={activeDiscussion}
        onOpenDiscussion={(id) => setActiveDiscussionId(id)}
        onLocateObject={(objectId) => locateObjects([objectId])}
        onCreateDiscussion={createDiscussionForOption}
      />
      <BranchDialog
        open={branchDialog !== null}
        onOpenChange={(next) => {
          if (!next) setBranchDialog(null);
        }}
        parentObjectId={branchDialog?.parentObjectId ?? null}
        parentDiscussionId={branchDialog?.parentDiscussionId ?? null}
        onCreated={({ discussionId, objectId, placementId }) => {
          if (!boardId) return;
          setPendingBranchActivation({
            boardId,
            discussionId,
            objectId,
            placementId,
          });
        }}
      />
      <Dialog open={backtrackOpen} onOpenChange={setBacktrackOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("branch.backtrackTitle")}</DialogTitle>
            <DialogDescription>{t("branch.backtrackHint")}</DialogDescription>
          </DialogHeader>
          <label className="grid gap-1 text-xs font-medium">
            {t("branch.backtrackReason")}
            <Textarea
              value={backtrackReason}
              onChange={(event) => setBacktrackReason(event.target.value)}
              placeholder={t("branch.backtrackReasonPlaceholder")}
              rows={4}
              autoFocus
            />
          </label>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={branchPending}
              onClick={() => setBacktrackOpen(false)}
            >
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              disabled={branchPending || !backtrackReason.trim()}
              onClick={() =>
                void updateBranchStatus("backtracked", {
                  backtrackReason,
                })
              }
            >
              <Undo2 data-icon="inline-start" />
              {t("branch.backtrackConfirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={concludeOpen} onOpenChange={setConcludeOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("branch.concludeTitle")}</DialogTitle>
            <DialogDescription>{t("branch.concludeHint")}</DialogDescription>
          </DialogHeader>
          <label className="grid gap-1 text-xs font-medium">
            {t("branch.conclusionLabel")}
            <Textarea
              value={conclusionDraft}
              onChange={(event) => setConclusionDraft(event.target.value)}
              placeholder={t("branch.conclusionPlaceholder")}
              rows={5}
              autoFocus
            />
          </label>
          <div className="rounded-md border border-border/60 bg-muted/25 px-2 py-1.5 text-[0.62rem] text-muted-foreground">
            <p>
              {t("branch.conclusionSources", {
                messages: conclusionSourceMessageIds.length,
                objects: conclusionSourceObjectIds.length,
              })}
            </p>
            {conclusionSourceObjectIds.length > 0 && (
              <div className="mt-1 flex flex-wrap gap-1">
                {conclusionSourceObjectIds.slice(0, 6).map((objectId) => (
                  <span
                    key={objectId}
                    className="max-w-[9rem] truncate rounded bg-background/70 px-1 py-0.5 text-[0.58rem]"
                    title={objectTitle(objectId)}
                  >
                    {objectShortTitle(objectId)}
                  </span>
                ))}
                {conclusionSourceObjectIds.length > 6 && (
                  <span className="text-[0.58rem]">
                    +{conclusionSourceObjectIds.length - 6}
                  </span>
                )}
              </div>
            )}
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={branchPending}
              onClick={() => setConcludeOpen(false)}
            >
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              disabled={branchPending || !conclusionDraft.trim()}
              onClick={() =>
                void updateBranchStatus("concluded", {
                  conclusionSummary: conclusionDraft,
                  conclusionSourceMessageIds,
                  conclusionSourceObjectIds,
                })
              }
            >
              <CheckCircle2 data-icon="inline-start" />
              {t("branch.concludeConfirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <DiscussionContextDialog
        open={contextOpen}
        onOpenChange={setContextOpen}
        discussion={activeDiscussion}
        selectedObjectIds={selectedObjectIds}
        turnReferenceObjectIds={turnReferenceObjectIds}
        onAddSelectedToTurn={addSelectedToTurnReferences}
        onRemoveTurnReference={removeTurnReference}
        snapshot={snapshot}
        lastSnapshot={lastContextSnapshot}
        manifest={contextManifest}
      />
      <DecisionFrameDialog
        open={decisionOpen}
        onOpenChange={setDecisionOpen}
        boardId={boardId}
        discussion={activeDiscussion}
        decision={activeDecision}
        snapshot={snapshot}
        selectedObjectIds={selectedObjectIds}
      />
      <DecisionAnalysisDialog
        open={analysisOpen}
        onOpenChange={setAnalysisOpen}
        decision={activeDecision}
        snapshot={snapshot}
        sourceMessageIds={
          latestUserMessageId ? [latestUserMessageId] : undefined
        }
        onLocateObjects={locateObjects}
      />
      <DecisionRunsDialog
        open={runsOpen}
        onOpenChange={setRunsOpen}
        decision={activeDecision}
        snapshot={snapshot}
        onLocateObjects={locateObjects}
        onReanalyze={() => {
          setRunsOpen(false);
          setAnalysisOpen(true);
        }}
      />
      <DecisionLensDialog
        open={lensOpen}
        onOpenChange={setLensOpen}
        decision={activeDecision}
        snapshot={snapshot}
        outcomes={outcomes}
        onEditFrame={() => {
          setLensOpen(false);
          setDecisionOpen(true);
        }}
        onAnalyze={() => {
          setLensOpen(false);
          setAnalysisOpen(true);
        }}
        onOpenRuns={() => {
          setLensOpen(false);
          setRunsOpen(true);
        }}
        onLocateObjects={(objectIds) => {
          setLensOpen(false);
          locateObjects(objectIds);
        }}
      />
      <CrystallizeDialog
        open={crystallizeOpen}
        onOpenChange={setCrystallizeOpen}
        boardId={boardId}
        discussionId={activeDiscussion?.id ?? null}
        selectedText={selectedText ?? ""}
        selectedMessageIds={selectedMessageIds}
        messages={messages}
        existingObjects={(snapshot?.placements ?? []).map(({ object }) => ({
          objectId: object.id,
          type: object.type,
          title: object.title,
          revision: object.revision,
          body: object.body.text,
          annotationTexts: activeObjectAnnotations(object).map(
            (annotation) => annotation.text,
          ),
        }))}
        boardRevision={snapshot?.board.revision ?? null}
        onCreated={(objectIds) => {
          setSelectedText(null);
    setSelectedMessageIds([]);
          handleProposalApplied(objectIds);
        }}
      />
      <PromoteOutcomeDialog
        outcome={promotingOutcome}
        boardRevision={snapshot?.board.revision ?? null}
        onOpenChange={(open) => {
          if (!open) setPromotingOutcome(null);
        }}
        onCreated={() => setPromotingOutcome(null)}
      />
      <CorrectClaimDialog
        open={Boolean(correcting)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setCorrecting(null);
        }}
        messageId={correcting?.messageId ?? ""}
        expectedRevision={correcting?.expectedRevision ?? ""}
        claimIndex={correcting?.claimIndex ?? 0}
        claim={correcting?.claim ?? null}
        contextObjects={correcting?.contextObjects ?? []}
      />
    </>
  );
}

function DiscussionMessageContent({
  content,
  claims,
  onLocateObjects,
  collapsible = false,
}: {
  content: string;
  claims?: AnswerClaimAudit[];
  onLocateObjects?: (objectIds: string[]) => void;
  collapsible?: boolean;
}) {
  const { t } = useI18n();
  const [expandedAll, setExpandedAll] = useState(false);
  const markdown = useMemo(
    () => (claims ? buildCitationMarkdown(content, claims) : content),
    [content, claims],
  );
  const parts = useMemo(
    () => (collapsible ? splitAssistantMessageContent(markdown) : null),
    [collapsible, markdown],
  );
  const renderMarkdown = (source: string, key: string) => (
    <RichMarkdown
      key={key}
      markdown={source}
      className="min-w-0 max-w-full text-sm leading-relaxed"
      citationClaims={claims}
      renderCitation={
        claims
          ? (claim, index) => (
              <CitationMarker
                claim={claim}
                index={index}
                onLocateObjects={onLocateObjects}
              />
            )
          : undefined
      }
    />
  );
  if (!content) return null;
  if (!collapsible || !parts || parts.sections.length === 0) {
    return renderMarkdown(markdown, "full");
  }
  return (
    <div className="grid min-w-0 gap-2">
      {parts.summary && (
        <div className="grid min-w-0 gap-0.5">
          <span className="text-[0.58rem] font-semibold tracking-[0.06em] text-muted-foreground/80 uppercase">
            {t("discussion.answerSummary")}
          </span>
          {renderMarkdown(parts.summary, "summary")}
        </div>
      )}
      <div className="flex items-center justify-between gap-2">
        <span className="text-[0.58rem] text-muted-foreground">
          {t("discussion.answerSections", {
            count: parts.sections.length,
          })}
        </span>
        <button
          type="button"
          className="text-[0.6rem] font-medium text-primary hover:underline"
          onClick={() => setExpandedAll((value) => !value)}
        >
          {expandedAll
            ? t("discussion.collapseAnswer")
            : t("discussion.showFullAnswer")}
        </button>
      </div>
      <div className="grid min-w-0 gap-1.5">
        {parts.sections.map((section, index) => (
          <details
            key={`${index}-${section.title}`}
            open={expandedAll || undefined}
            className="rounded-md border border-border/60 bg-background/40 px-2 py-1.5"
          >
            <summary className="cursor-pointer text-[0.68rem] font-medium text-foreground/85">
              {section.title || t("discussion.answerSectionFallback")}
            </summary>
            <div className="min-w-0 pt-1.5">
              {renderMarkdown(section.content, `section-${index}`)}
            </div>
          </details>
        ))}
      </div>
    </div>
  );
}

function MessageBubble({
  message,
  highlighted = false,
  contextSnapshot,
  auditing = false,
  auditDisabled = false,
  onAudit,
  onContinue,
  onLocateObjects,
  onCorrectClaim,
  onSave,
}: {
  message: Message;
  highlighted?: boolean;
  contextSnapshot?: DiscussionContextSnapshot;
  auditing?: boolean;
  auditDisabled?: boolean;
  onAudit?: () => void;
  onContinue?: () => void;
  onLocateObjects?: (objectIds: string[]) => void;
  onCorrectClaim?: (
    messageId: string,
    expectedRevision: string,
    claim: AnswerClaimAudit,
    claimIndex: number,
    contextSnapshot: DiscussionContextSnapshot,
  ) => void;
  onSave: (content: string, messageId: string) => void;
}) {
  const { t } = useI18n();
  const isUser = message.role === "user";
  const agentRunId =
    message.role === "assistant"
      ? agentRunIdFromRequestId(message.requestId)
      : null;
  const latexBlocks = useMemo(
    () =>
      message.role === "assistant" && message.content
        ? extractLatexFromMarkdown(message.content)
        : [],
    [message.content, message.role],
  );

  async function copyMessageText(text: string) {
    const ok = await copyToClipboard(text);
    if (ok) toast.success(t("markdown.copied"));
    else toast.error(t("markdown.copyFailed"));
  }

  return (
    <div
      data-message-id={message.id}
      className={cn(
        "group/message flex min-w-0 max-w-full items-start gap-2 py-0.5",
        isUser && "flex-row-reverse",
      )}
    >
      <div
        aria-hidden
        className={cn(
          "mt-0.5 grid size-7 shrink-0 place-items-center rounded-full border shadow-xs",
          isUser
            ? "border-primary/25 bg-primary text-primary-foreground"
            : "border-[color:var(--panel-border)] bg-card text-primary",
        )}
      >
        {isUser ? (
          <User className="size-3.5" />
        ) : (
          <Bot className="size-3.5" />
        )}
      </div>
      <div
        className={cn(
          "flex min-w-0 flex-1 flex-col",
          isUser ? "items-end pl-4" : "items-start pr-4",
        )}
      >
        <div
          className={cn(
            "mb-1 flex w-full min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 select-none",
            isUser && "flex-row-reverse",
          )}
        >
          <span className="text-[10.5px] leading-none font-medium tracking-[0.01em] text-muted-foreground">
            {isUser ? t("discussion.roleUser") : t("discussion.roleAssistant")}
          </span>
          {message.content && (
            <div className="flex min-w-0 shrink items-center gap-0.5 opacity-0 transition-opacity duration-150 group-hover/message:opacity-100 group-focus-within/message:opacity-100 max-md:opacity-60">
            <button
              type="button"
              title={t("discussion.copyMessage")}
              aria-label={t("discussion.copyMessage")}
              className="grid size-5 place-items-center rounded-md text-muted-foreground/80 transition-colors hover:bg-muted hover:text-foreground"
              onClick={() =>
                void copyMessageText(markdownToPlainText(message.content))
              }
            >
              <Copy className="size-3" />
            </button>
            <button
              type="button"
              title={t("discussion.copyMarkdown")}
              aria-label={t("discussion.copyMarkdown")}
              className="grid size-5 place-items-center rounded-md text-muted-foreground/80 transition-colors hover:bg-muted hover:text-foreground"
              onClick={() => void copyMessageText(message.content)}
            >
              <FileText className="size-3" />
            </button>
            {latexBlocks.length > 0 && (
              <button
                type="button"
                title={t("discussion.copyLatex")}
                aria-label={t("discussion.copyLatex")}
                className="grid size-5 place-items-center rounded-md text-muted-foreground/80 transition-colors hover:bg-muted hover:text-foreground"
                onClick={() =>
                  void copyMessageText(latexBlocks.join("\n\n"))
                }
              >
                <Sigma className="size-3" />
              </button>
            )}
            <button
              type="button"
              title={t("discussion.exportMarkdown")}
              aria-label={t("discussion.exportMarkdown")}
              className="grid size-5 place-items-center rounded-md text-muted-foreground/80 transition-colors hover:bg-muted hover:text-foreground"
              onClick={() =>
                downloadTextFile(
                  `weave-message-${message.id.slice(0, 8)}.md`,
                  message.content,
                )
              }
            >
              <Download className="size-3" />
            </button>
            <button
              type="button"
              className="inline-flex h-5 items-center gap-1 rounded-md border border-border/60 bg-background/60 px-1.5 text-[10px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              onClick={() => onSave(message.content, message.id)}
            >
              <FilePlus2 className="size-3" />
              {t("quickCapture.saveMessage")}
            </button>
            </div>
          )}
        </div>
        <div
          className={cn(
            "max-w-[84%] min-w-0 overflow-hidden rounded-[14px] border px-3.5 py-3 transition-shadow",
            isUser
              ? "rounded-tr-[5px] border-primary/20 bg-primary/[0.06]"
              : "rounded-tl-[5px] border-[color:var(--card-border)] bg-card shadow-[0_1px_2px_rgba(29,43,67,0.035)]",
            highlighted && "ring-2 ring-primary/40",
          )}
        >
      <DiscussionMessageContent
        content={
          message.content ||
          (message.role === "assistant" && message.status === "streaming"
            ? "…"
            : "")
        }
        claims={
          message.role === "assistant" &&
          message.status === "complete" &&
          message.answerAudit
            ? message.answerAudit.claims
            : undefined
        }
        onLocateObjects={onLocateObjects}
        collapsible={
          message.role === "assistant" &&
          message.status === "complete" &&
          message.content.length > 600
        }
      />
      {message.role === "assistant" &&
        message.status === "complete" &&
        agentRunId && (
          <AgentResearchResultMessage
            runId={agentRunId}
            messageId={message.id}
          />
        )}
      {message.role === "assistant" && message.status !== "complete" && (
        <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span>{t(`discussion.status.${message.status}`)}</span>
          {message.status === "incomplete" && onContinue && (
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={onContinue}
            >
              <RotateCw data-icon="inline-start" />
              {t("discussion.continue")}
            </Button>
          )}
        </div>
      )}
      {message.role === "assistant" &&
        message.status === "complete" &&
        onAudit &&
        (message.answerAudit ? (
          <AnswerAuditView
            audit={message.answerAudit}
            auditing={auditing}
            auditDisabled={auditDisabled}
            onRecheck={onAudit}
            onLocateObjects={onLocateObjects}
            onCorrectClaim={
              onCorrectClaim && contextSnapshot
                ? (claimIndex, claim) =>
                    onCorrectClaim(
                      message.id,
                      message.revision,
                      claim,
                      claimIndex,
                      contextSnapshot,
                    )
                : undefined
            }
          />
        ) : (
          <div className="mt-2 flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="xs"
              disabled={auditDisabled}
              onClick={onAudit}
            >
              {auditing ? (
                <LoaderCircle
                  data-icon="inline-start"
                  className="animate-spin"
                />
              ) : (
                <ShieldCheck data-icon="inline-start" />
              )}
              {auditing
                ? t("discussion.auditRunning")
                : t("discussion.auditStart")}
            </Button>
            <span className="text-[0.62rem] text-muted-foreground">
              {t("discussion.auditUnaudited")}
            </span>
          </div>
        ))}
      {message.role === "assistant" && contextSnapshot && (
        <MessageContextTrace
          snapshot={contextSnapshot}
          discussionId={message.discussionId}
          onLocateObjects={onLocateObjects}
        />
      )}
        </div>
      </div>
    </div>
  );
}
function AnswerAuditView({
  audit,
  auditing,
  auditDisabled,
  onRecheck,
  onLocateObjects,
  onCorrectClaim,
}: {
  audit: AnswerAudit;
  auditing: boolean;
  auditDisabled: boolean;
  onRecheck: () => void;
  onLocateObjects?: (objectIds: string[]) => void;
  onCorrectClaim?: (
    claimIndex: number,
    claim: AnswerClaimAudit,
  ) => void;
}) {
  const { t } = useI18n();
  const kindLabel = (kind: AnswerClaimAudit["provenance"]["kind"]) =>
    kind === "board"
      ? t("discussion.auditBoard")
      : kind === "inference"
        ? t("discussion.auditInference")
        : kind === "external"
          ? t("discussion.auditExternal")
          : t("discussion.auditUnverified");
  const unverifiedCount = audit.claims.filter(
    (claim) => claim.provenance.kind === "unverified",
  ).length;
  return (
    <details className="mt-2 rounded-md border border-border/60 bg-muted/20 px-2.5 py-2">
      <summary className="flex cursor-pointer items-center gap-1.5 text-[0.68rem] font-medium text-muted-foreground">
        <ShieldCheck className="size-3" />
        {t("discussion.auditTitle")}
        <span>
          ·{" "}
          {t("discussion.auditClaims", {
            count: audit.claims.length,
          })}
        </span>
        {unverifiedCount > 0 && (
          <span className="ml-auto text-amber-600 dark:text-amber-400">
            {t("discussion.auditUnverifiedCount", {
              count: unverifiedCount,
            })}
          </span>
        )}
      </summary>
      <div className="mt-1.5 grid gap-2 text-[0.66rem] leading-relaxed text-muted-foreground">
        <p>{t("discussion.auditHint")}</p>
        {audit.claims.length === 0 ? (
          <p>{t("discussion.auditEmpty")}</p>
        ) : (
          audit.claims.map((claim, index) => (
            <div
              key={`${claim.text.slice(0, 40)}-${index}`}
              className="grid gap-1 rounded-md bg-background/70 p-2"
            >
              <div className="flex items-start gap-1.5">
                <span className="mt-0.5 inline-flex size-4 shrink-0 items-center justify-center rounded bg-muted text-[0.58rem] font-semibold text-muted-foreground">
                  {index + 1}
                </span>
                <p className="flex-1 text-[0.7rem] leading-relaxed text-foreground">
                  “{claim.text}”
                </p>
                {onCorrectClaim && (
                  <button
                    type="button"
                    className="mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
                    title={t("discussion.correctTitle")}
                    aria-label={t("discussion.correctTitle")}
                    onClick={() => onCorrectClaim(index, claim)}
                  >
                    <Pencil className="size-3" />
                  </button>
                )}
              </div>
              {claim.review && (
                <p
                  className={
                    claim.review.restoredAt !== undefined
                      ? "text-[0.62rem] text-muted-foreground"
                      : "text-[0.62rem] text-amber-600 dark:text-amber-400"
                  }
                >
                  {claim.review.restoredAt !== undefined
                    ? `${t("discussion.restored")} · ${t("discussion.modelOriginalKind")}：${kindLabel(claim.review.originalProvenance.kind)}`
                    : `${t("discussion.corrected")} · ${t("discussion.originalKind")}：${kindLabel(claim.review.originalProvenance.kind)}`}
                </p>
              )}
              <div className="flex flex-wrap gap-1">
                {claim.provenance.kind === "board" &&
                  claim.provenance.objects.map((source) => (
                    <button
                      key={source.objectId}
                      type="button"
                      className="rounded bg-emerald-500/10 px-1.5 py-0.5 text-[0.62rem] font-medium text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-400"
                      title={t("discussion.auditLocate")}
                      onClick={() =>
                        onLocateObjects?.([source.objectId])
                      }
                    >
                      {source.title}
                    </button>
                  ))}
                {claim.provenance.kind === "external" && (
                  <span className="rounded bg-muted px-1.5 py-0.5 text-[0.62rem]">
                    {t("discussion.auditExternal")}
                  </span>
                )}
                {claim.provenance.kind === "inference" && (
                  <>
                    <span className="rounded bg-sky-500/10 px-1.5 py-0.5 text-[0.62rem] font-medium text-sky-700 dark:text-sky-400">
                      {t("discussion.auditInference")}
                    </span>
                    {claim.provenance.basedOn.map((source) => (
                      <button
                        key={source.objectId}
                        type="button"
                        className="rounded bg-sky-500/10 px-1.5 py-0.5 text-[0.62rem] text-sky-700 hover:bg-sky-500/20 dark:text-sky-400"
                        title={t("discussion.auditLocate")}
                        onClick={() =>
                          onLocateObjects?.([source.objectId])
                        }
                      >
                        {source.title}
                      </button>
                    ))}
                  </>
                )}
                {claim.provenance.kind === "unverified" && (
                  <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[0.62rem] font-medium text-amber-700 dark:text-amber-400">
                    {t("discussion.auditUnverified")}
                  </span>
                )}
              </div>
            </div>
          ))
        )}
        <div className="flex justify-end">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={auditDisabled}
            onClick={onRecheck}
          >
            {auditing ? (
              <LoaderCircle
                data-icon="inline-start"
                className="animate-spin"
              />
            ) : (
              <ShieldCheck data-icon="inline-start" />
            )}
            {auditing
              ? t("discussion.auditRunning")
              : t("discussion.auditAgain")}
          </Button>
        </div>
      </div>
    </details>
  );
}

function CitationMarker({
  claim,
  index,
  onLocateObjects,
}: {
  claim: AnswerClaimAudit;
  index: number;
  onLocateObjects?: (objectIds: string[]) => void;
}) {
  const { t } = useI18n();
  const provenance = claim.provenance;
  const sources =
    provenance.kind === "board"
      ? provenance.objects
      : provenance.kind === "inference"
        ? provenance.basedOn
        : [];
  const label =
    provenance.kind === "board"
      ? t("discussion.auditBoard")
      : provenance.kind === "inference"
        ? t("discussion.auditInference")
        : provenance.kind === "external"
          ? t("discussion.auditExternal")
          : t("discussion.auditUnverified");
  const detail =
    sources.length > 0
      ? `${label} · ${sources.map((source) => source.title).join(" · ")}${
          claim.review
            ? ` · ${claim.review.restoredAt !== undefined ? t("discussion.restored") : t("discussion.corrected")}`
            : ""
        }`
      : `${label}${
          claim.review
            ? ` · ${claim.review.restoredAt !== undefined ? t("discussion.restored") : t("discussion.corrected")}`
            : ""
        }`;
  const className = cn(
    "ml-0.5 inline-flex select-none items-center rounded px-0.5 align-super text-[0.55rem] font-semibold leading-none",
    claim.review &&
      claim.review.restoredAt === undefined &&
      "ring-1 ring-amber-400/50",
    provenance.kind === "board" &&
      "text-emerald-700 hover:bg-emerald-500/10 dark:text-emerald-400",
    provenance.kind === "inference" &&
      "text-sky-700 hover:bg-sky-500/10 dark:text-sky-400",
    provenance.kind === "external" &&
      "text-muted-foreground hover:bg-muted",
    provenance.kind === "unverified" &&
      "text-amber-700 hover:bg-amber-500/10 dark:text-amber-400",
  );
  const number = <span aria-hidden>{index + 1}</span>;

  if (sources.length === 0) {
    return (
      <span
        className={cn(className, "cursor-default")}
        aria-label={detail}
        title={detail}
        tabIndex={0}
      >
        {number}
      </span>
    );
  }

  return (
    <button
      type="button"
      className={cn(className, "cursor-pointer")}
      aria-label={detail}
      title={detail}
      onClick={(event) => {
        event.stopPropagation();
        onLocateObjects?.(sources.map((source) => source.objectId));
      }}
    >
      {number}
    </button>
  );
}

