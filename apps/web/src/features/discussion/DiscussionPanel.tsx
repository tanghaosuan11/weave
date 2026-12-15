import {
  Fragment,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import {
  DEFAULT_CARD_HEIGHT,
  DEFAULT_CARD_WIDTH,
  activeObjectAnnotations,
  buildProposalFromDiscussionSynthesis,
  findPlacementPosition,
  type AIProposalDraft,
  type Decision,
  type Discussion,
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
  Bot,
  BookOpen,
  Check,
  ChevronDown,
  FilePlus2,
  Layers,
  LoaderCircle,
  MessageSquare,
  PanelRightClose,
  Pencil,
  Plus,
  Scale,
  ScanSearch,
  SendHorizontal,
  ShieldCheck,
  Sparkles,
  User,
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
import { contextBuilder, buildContextManifest } from "./context-builder";
import { requestDiscussionSummary } from "./summary-gateway";
import { requestDiscussionSynthesis } from "./synthesis-gateway";
import { requestAnswerAudit } from "./answer-audit-gateway";
import { aiErrorKey } from "./ai-error";
import { buildCitationSegments } from "./citation-segments";
import { parseMarkdownMessage } from "./markdown-tables";
import { httpAIGateway } from "../../infrastructure/http/ai-gateway";
import { useBoardSnapshot } from "../canvas/hooks/use-board-snapshot";
import { ProposalReview } from "../proposal/ProposalReview";
import { ThinkingReviewPanel } from "../review/ThinkingReviewPanel";
import { useReviewLens } from "../review/review-lens";
import { api } from "../../infrastructure/http/api";
import { useMediaQuery } from "../../hooks/use-media-query";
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
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Sheet,
  SheetContent,
  SheetTitle,
} from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

export function DiscussionPanel() {
  const { t } = useI18n();
  const isDesktop = useMediaQuery("(min-width: 960px)");
  const open = useCanvasUI((s) => s.discussionOpen);
  const setDiscussionOpen = useCanvasUI((s) => s.setDiscussionOpen);
  const discussionWidth = useCanvasUI((s) => s.discussionWidth);
  const setDiscussionWidth = useCanvasUI((s) => s.setDiscussionWidth);
  const pendingDiscussionFocus = useCanvasUI(
    (s) => s.pendingDiscussionFocus,
  );
  const clearDiscussionFocus = useCanvasUI(
    (s) => s.clearDiscussionFocus,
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
  const clearReviewLens = useReviewLens((s) => s.clear);
  const { snapshot } = useBoardSnapshot(boardId);

  const [prompt, setPrompt] = useState("");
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
  }, [discussionId]);

  useEffect(() => {
    if (!busy) return;
    const viewport = messagesEndRef.current?.closest(
      "[data-radix-scroll-area-viewport]",
    ) as HTMLElement | null;
    if (viewport) viewport.scrollTop = viewport.scrollHeight;
  }, [busy, reasoningText, streamingText]);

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

  const contextManifest = useMemo(() => {
    if (!snapshot) return null;
    return buildContextManifest(snapshot, {
      userPrompt: prompt,
      selectedObjectIds,
      ...(activeDiscussion?.scope ? { scope: activeDiscussion.scope } : {}),
      ...(activeDiscussion?.pinnedObjectIds
        ? { pinnedObjectIds: activeDiscussion.pinnedObjectIds }
        : {}),
      ...(decisionContext ? { decision: decisionContext } : {}),
      turnReferenceIds: selectedObjectIds,
    });
  }, [
    snapshot,
    prompt,
    selectedObjectIds,
    activeDiscussion?.scope,
    activeDiscussion?.pinnedObjectIds,
    decisionContext,
  ]);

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

  async function ensureDiscussion(promptText: string): Promise<string | null> {
    if (!boardId) return null;
    if (discussionId) {
      const existing = await api
        .getDiscussion(discussionId)
        .catch(() => null);
      if (existing?.boardId === boardId) return discussionId;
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
    return id;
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
      activeScope.kind === "inquiry"
        ? activeScope.rootObjectIds
        : activeScope.kind === "selection"
          ? activeScope.objectIds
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
        baseBoardRevision: snapshot.board.revision,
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

  async function send() {
    if (!boardId || !workspaceId || !prompt.trim() || busy) return;
    // The panel can outlive a board switch by one render; never write a
    // discussion/snapshot into a board the UI is no longer showing.
    if (useCanvasUI.getState().activeBoardId !== boardId) {
      setLastError(t("discussion.boardChanged"));
      return;
    }
    const activeId = await ensureDiscussion(prompt);
    if (!activeId) return;

    const discussion = await api.getDiscussion(activeId).catch(() => null);
    if (autoTitleDiscussionId === activeId) {
      const currentMessages = await api.listMessages(activeId).catch(
        () => null,
      );
      if (
        discussion &&
        discussion.titleSource !== "user" &&
        currentMessages?.length === 0
      ) {
        const title = autoDiscussionTitle(prompt, discussion.title);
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
      const { context, snapshot: contextSnapshot } = await contextBuilder.build({
        boardId,
        discussionId: activeId,
        userPrompt: prompt,
        selectedObjectIds,
        turnReferenceIds: selectedObjectIds,
        scope: discussion?.scope ?? { kind: "open" },
        pinnedObjectIds: discussion?.pinnedObjectIds ?? [],
        summary: discussion?.summary,
        ...(decisionContext ? { decision: decisionContext } : {}),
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
      assistantMessageId = messageId;

      let reasoning = "";
      let draft: AIProposalDraft | undefined;
      let failed: { code: string; message: string } | null = null;

      for await (const event of httpAIGateway.streamTurn(
        {
          requestId,
          mode: "answer",
          prompt,
          context,
          boardId,
          discussionId: activeId,
        },
        controller.signal,
      )) {
        if (event.type === "done") break;
        if (event.type === "reasoning_delta") {
          reasoning += event.text;
          setReasoningText(reasoning.slice(-6000));
        } else if (event.type === "delta") {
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

      if (cancelRequestedRef.current) {
        await dispatch({
          type: "fail_assistant_turn",
          messageId,
          status: "cancelled",
          finalContent: full,
        });
      } else if (timedOut) {
        await dispatch({
          type: "fail_assistant_turn",
          messageId,
          status: "error",
          errorCode: "TIMEOUT",
          finalContent: full || t("discussion.timeout"),
        });
        setLastError(t("discussion.timeout"));
      } else if (failed) {
        const errorText = t(aiErrorKey(failed.code));
        await dispatch({
          type: "fail_assistant_turn",
          messageId,
          status: "error",
          errorCode: failed.code,
          finalContent: full || errorText,
        });
        setLastError(errorText);
        setPrompt("");
      } else {
        const completed = await dispatch({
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
                  baseObjectRevisions: [
                    ...new Map(
                      [
                        ...context.selectedObjects,
                        ...context.relatedObjects,
                      ].map((object) => [
                        object.id,
                        {
                          objectId: object.id,
                          revision: object.revision,
                        },
                      ]),
                    ).values(),
                  ].slice(0, 50),
                  baseRelationRevisions: context.relations.map((r) => ({
                    relationId: r.id,
                    revision: r.revision,
                  })),
                },
              }
            : {}),
        });
        if (completed.ok) {
          const messageRevision = readResultString(
            completed.value,
            "messageRevision",
          );
          const answer = full || draft?.response || "";
          const current = useCanvasUI.getState();
          if (
            messageRevision &&
            answer.trim() &&
            current.activeBoardId === boardId &&
            current.activeDiscussionId === activeId
          ) {
            void runAnswerAudit({
              messageId,
              expectedRevision: messageRevision,
              answer,
              contextSnapshot,
              silent: true,
            });
          }
        }
        setPrompt("");
      }
    } catch (error) {
      if (timedOut && assistantMessageId) {
        await dispatch({
          type: "fail_assistant_turn",
          messageId: assistantMessageId,
          status: "error",
          errorCode: "TIMEOUT",
          finalContent: full || t("discussion.timeout"),
        });
      } else if (cancelRequestedRef.current && assistantMessageId) {
        await dispatch({
          type: "fail_assistant_turn",
          messageId: assistantMessageId,
          status: "cancelled",
          finalContent: full,
        });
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
      setBusy(false);
      setReasoningText("");
      setStreamingText("");
      abortRef.current = null;
    }
  }

  async function runAnswerAudit(input: {
    messageId: string;
    expectedRevision: string;
    answer: string;
    contextSnapshot: DiscussionContextSnapshot;
    silent: boolean;
  }) {
    if (
      !boardId ||
      auditingRef.current ||
      !input.answer.trim() ||
      !input.expectedRevision
    ) {
      return;
    }
    if (input.contextSnapshot.boardId !== boardId) {
      if (!input.silent) setLastError(t("discussion.auditBoardMismatch"));
      return;
    }
    const sourceObjects = input.contextSnapshot.objects ?? [];
    if (sourceObjects.length === 0) {
      if (!input.silent) setLastError(t("discussion.auditNoContext"));
      return;
    }
    const controller = new AbortController();
    auditAbortRef.current = controller;
    auditingRef.current = input.messageId;
    setAuditingMessageId(input.messageId);
    let timedOut = false;
    const timeout = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 120_000);
    try {
      const audit = await requestAnswerAudit(
        {
          requestId: crypto.randomUUID(),
          boardId,
          answer: input.answer.slice(0, 16_000),
          objects: sourceObjects.slice(0, 30).map((object, index) => ({
            alias: `O${index + 1}`,
            objectId: object.objectId,
            revision: object.revision,
            type: object.type,
            title: object.title,
            bodyExcerpt: object.excerpt.slice(0, 2000),
            ...(object.details !== undefined
              ? { details: object.details }
              : {}),
            ...(object.annotations !== undefined
              ? { annotations: object.annotations }
              : {}),
          })),
        },
        controller.signal,
      );
      const result = await dispatch({
        type: "record_answer_audit",
        messageId: input.messageId,
        expectedRevision: input.expectedRevision,
        audit,
      });
      if (!result.ok && !input.silent) {
        setLastError(describeCommandError(result.error));
      }
    } catch (error) {
      if ((!controller.signal.aborted || timedOut) && !input.silent) {
        setLastError(t("discussion.auditFailed"));
      }
    } finally {
      window.clearTimeout(timeout);
      auditAbortRef.current = null;
      auditingRef.current = null;
      setAuditingMessageId(null);
    }
  }

  function auditMessage(
    message: Message,
    contextSnapshot: DiscussionContextSnapshot,
  ) {
    if (
      message.role !== "assistant" ||
      message.status !== "complete" ||
      !message.content.trim()
    ) {
      return;
    }
    void runAnswerAudit({
      messageId: message.id,
      expectedRevision: message.revision,
      answer: message.content,
      contextSnapshot,
      silent: false,
    });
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

  function startDiscussionResize(
    event: ReactPointerEvent<HTMLDivElement>,
  ) {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = discussionWidth;
    const onMove = (moveEvent: PointerEvent) => {
      setDiscussionWidth(startWidth + (startX - moveEvent.clientX));
    };
    const onUp = () => {
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  const discussionBody = (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-col gap-0.5 border-b border-border/80 p-4">
        <div
          className={cn(
            "flex min-w-0 items-center gap-1.5",
            !isDesktop && "pr-8",
          )}
        >
          <Sparkles className="size-4 shrink-0 text-primary" />
          {isDesktop ? (
            <h2 className="sr-only">{t("discussion.title")}</h2>
          ) : (
            <SheetTitle className="sr-only">
              {t("discussion.title")}
            </SheetTitle>
          )}
          <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 min-w-0 gap-1.5 px-1.5 text-xs font-semibold"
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
                  boardDiscussions.map((item) => (
                    <DropdownMenuItem
                      key={item.id}
                      className="gap-2"
                      onSelect={() => {
                        setActiveDiscussionId(item.id);
                        setRenameOpen(false);
                      }}
                    >
                      <MessageSquare className="size-3.5 shrink-0 opacity-60" />
                      <span className="min-w-0 flex-1 truncate">
                        {item.title}
                      </span>
                      {item.id === discussionId && (
                        <Check className="size-3.5 shrink-0 text-primary" />
                      )}
                    </DropdownMenuItem>
                  ))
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
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              className="shrink-0"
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
              className="shrink-0"
              disabled={!activeDiscussion}
              aria-label={t("discussion.rename")}
              title={t("discussion.rename")}
              onClick={openRename}
            >
              <Pencil />
            </Button>
            {isDesktop && (
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                className="ml-auto shrink-0"
                aria-label={t("discussion.close")}
                title={t("discussion.close")}
                onClick={() => setDiscussionOpen(false)}
              >
                <PanelRightClose />
              </Button>
            )}
          </div>
          <div className="mt-2 flex items-center justify-between gap-2 border-t border-border/60 pt-2">
            <div className="flex min-w-0 items-center gap-1.5 text-[0.68rem] text-muted-foreground">
              <Layers className="size-3.5 shrink-0 opacity-70" />
              <span className="truncate" title={scopeLabel(activeScope)}>
                {scopeLabel(activeScope)}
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
                  count: selectedObjectIds.length,
                })}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <Button
                type="button"
                size="xs"
                variant={activeDecision ? "secondary" : "outline"}
                className="rounded-md"
                disabled={!activeDiscussion}
                onClick={() => setDecisionOpen(true)}
              >
                <Scale data-icon="inline-start" />
                {activeDecision
                  ? activeDecision.archivedAt
                    ? t("decision.archived")
                    : t("decision.open")
                  : t("decision.create")}
              </Button>
              {activeDecision && !activeDecision.archivedAt && (
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  className="rounded-md"
                  onClick={() => setAnalysisOpen(true)}
                >
                  <Sparkles data-icon="inline-start" />
                  {t("decision.analysis.open")}
                </Button>
              )}
              <Button
                type="button"
                size="xs"
                variant="outline"
                className="rounded-md"
                onClick={() => setContextOpen(true)}
              >
                <Layers data-icon="inline-start" />
                {t("discussion.manageContext")}
              </Button>
              <Button
                type="button"
                size="xs"
                variant={reviewOpen ? "secondary" : "outline"}
                className="rounded-md"
                disabled={selectedObjectIds.length === 0}
                onClick={() => setReviewOpen((open) => !open)}
              >
                <ScanSearch data-icon="inline-start" />
                {reviewOpen ? t("review.close") : t("review.open")}
              </Button>
            </div>
          </div>
      </div>

        <ScrollArea className="min-h-0 flex-1">
          <div className="grid gap-2.5 p-4" onMouseUp={captureSelection}>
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
                      ? () => void auditMessage(message, contextSnapshot)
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
                  className="mt-2 max-h-48 overflow-y-auto whitespace-pre-wrap text-xs leading-relaxed text-muted-foreground"
                >
                  {reasoningText}
                </div>
              </details>
            )}
            {streamingText && (
              <div className="rounded-lg border border-border bg-card p-3">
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
            <div ref={messagesEndRef} />
          </div>
        </ScrollArea>

        {pendingProposals.length > 0 && (
          <div className="max-h-[45%] shrink-0 overflow-y-auto border-t border-border/80 px-4 py-3">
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

        <footer className="grid gap-2 border-t border-border/80 p-3">
          {selectedText && (
            <div className="flex items-center gap-2 rounded-lg border border-border/80 bg-muted/40 px-2 py-1.5">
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
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy || !activeDiscussion || messages.length === 0}
                onClick={() => void synthesizeDiscussion()}
                title={
                  synthesizing
                    ? t("discussion.cancelSynthesis")
                    : t("discussion.synthesisHint")
                }
              >
                {synthesizing ? (
                  <LoaderCircle
                    data-icon="inline-start"
                    className="animate-spin"
                  />
                ) : (
                  <Sparkles data-icon="inline-start" />
                )}
                {synthesizing
                  ? t("discussion.cancelSynthesis")
                  : t("discussion.synthesize")}
              </Button>
              <label
                className="flex items-center gap-1 text-[0.62rem] text-muted-foreground"
                title={t("discussion.includeOpenQuestionsHint")}
              >
                <input
                  type="checkbox"
                  checked={includeSynthesisQuestions}
                  disabled={synthesizing}
                  onChange={(event) =>
                    setIncludeSynthesisQuestions(event.target.checked)
                  }
                  className="size-3 accent-primary"
                />
                {t("discussion.includeOpenQuestions")}
              </label>
            </div>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!busy}
                onClick={() => {
                  cancelRequestedRef.current = true;
                  abortRef.current?.abort();
                }}
              >
                {t("discussion.cancel")}
              </Button>
              <Button
                type="button"
                size="sm"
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
          </div>
        </footer>
    </div>
  );

  return (
    <>
      {isDesktop ? (
        open ? (
          <aside
            className="relative flex h-full min-h-0 shrink-0 flex-col border-l border-border/80 bg-card"
            style={{ width: discussionWidth }}
          >
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label={t("discussion.resize")}
              className="absolute top-0 left-0 z-10 h-full w-1 -translate-x-1/2 cursor-col-resize bg-transparent hover:bg-primary/30"
              onPointerDown={startDiscussionResize}
            />
            {discussionBody}
          </aside>
        ) : null
      ) : (
        <Sheet open={open} onOpenChange={setDiscussionOpen}>
          <SheetContent
            side="right"
            className="flex w-full flex-col gap-0 p-0 sm:max-w-md"
            showCloseButton
          >
            {discussionBody}
          </SheetContent>
        </Sheet>
      )}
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
      <DiscussionContextDialog
        open={contextOpen}
        onOpenChange={setContextOpen}
        discussion={activeDiscussion}
        selectedObjectIds={selectedObjectIds}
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
}: {
  content: string;
  claims?: AnswerClaimAudit[];
  onLocateObjects?: (objectIds: string[]) => void;
}) {
  const blocks = useMemo(
    () => parseMarkdownMessage(content),
    [content],
  );
  if (!content) return null;
  return (
    <div className="grid gap-2 text-sm leading-relaxed">
      {blocks.map((block, index) =>
        block.type === "text" ? (
          <div
            key={`text-${index}`}
            className="whitespace-pre-wrap text-sm leading-relaxed"
          >
            {claims ? (
              <CitationText
                text={block.text}
                claims={claims}
                onLocateObjects={onLocateObjects}
              />
            ) : (
              block.text
            )}
          </div>
        ) : (
          <div
            key={`table-${index}`}
            className="overflow-x-auto rounded-lg border border-border/70"
          >
            <table className="w-full min-w-[28rem] border-collapse text-left text-xs">
              <thead>
                <tr className="bg-muted/40">
                  {block.header.map((cell, cellIndex) => (
                    <th
                      key={`h-${cellIndex}`}
                      className="border-b border-border/70 px-2 py-1.5 font-medium"
                    >
                      {renderInlineMarkdown(cell)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {block.rows.map((row, rowIndex) => (
                  <tr key={`r-${rowIndex}`} className="align-top">
                    {block.header.map((_, cellIndex) => (
                      <td
                        key={`c-${cellIndex}`}
                        className="border-b border-border/60 px-2 py-1.5 text-[0.72rem]"
                      >
                        {renderInlineMarkdown(row[cellIndex] ?? "")}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ),
      )}
    </div>
  );
}

function renderInlineMarkdown(text: string): ReactNode {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, index) => {
    if (part.startsWith("**") && part.endsWith("**")) {
      return (
        <strong key={`b-${index}`} className="font-semibold">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("`") && part.endsWith("`")) {
      return (
        <code
          key={`c-${index}`}
          className="rounded bg-muted px-1 py-0.5 text-[0.95em]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <Fragment key={`t-${index}`}>{part}</Fragment>;
  });
}

function MessageBubble({
  message,
  highlighted = false,
  contextSnapshot,
  auditing = false,
  auditDisabled = false,
  onAudit,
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
  return (
    <div
      data-message-id={message.id}
      className={cn(
        "group rounded-lg border p-3 transition-shadow",
        isUser ? "border-primary/15 bg-primary/5" : "border-border bg-card",
        highlighted && "ring-2 ring-primary/40",
      )}
    >
      <div className="mb-1.5 flex items-center gap-1.5 select-none text-[0.65rem] font-medium tracking-wide text-muted-foreground uppercase">
        {isUser ? <User className="size-3" /> : <Bot className="size-3" />}
        {isUser ? t("discussion.roleUser") : t("discussion.roleAssistant")}
        {message.content && (
          <button
            type="button"
            className="ml-auto inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[0.62rem] font-medium normal-case tracking-normal text-muted-foreground opacity-0 transition-opacity hover:bg-muted hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100"
            onClick={() => onSave(message.content, message.id)}
          >
            <FilePlus2 className="size-3" />
            {t("quickCapture.saveMessage")}
          </button>
        )}
      </div>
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
      />
      {message.role === "assistant" && message.status !== "complete" && (
        <div className="mt-1.5 text-xs text-muted-foreground">
          {t(`discussion.status.${message.status}`)}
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

function CitationText({
  text,
  claims,
  onLocateObjects,
}: {
  text: string;
  claims: AnswerClaimAudit[];
  onLocateObjects?: (objectIds: string[]) => void;
}) {
  const segments = useMemo(
    () => buildCitationSegments(text, claims),
    [text, claims],
  );
  return (
    <>
      {segments.map((segment, index) =>
        segment.claim && segment.claimIndex !== undefined ? (
          <Fragment key={`${segment.claimIndex}-${index}`}>
            <span>{segment.text}</span>
            <CitationMarker
              claim={segment.claim}
              index={segment.claimIndex}
              onLocateObjects={onLocateObjects}
            />
          </Fragment>
        ) : (
          <Fragment key={`text-${index}`}>{segment.text}</Fragment>
        ),
      )}
    </>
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

