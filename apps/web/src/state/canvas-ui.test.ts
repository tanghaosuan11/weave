import { beforeEach, describe, expect, it } from "vitest";
import { RELATION_TYPES } from "@thinking/core";
import { EMPTY_GESTURE_NODE_IDS, useCanvasUI } from "./canvas-ui";

beforeEach(() => {
  useCanvasUI.setState({
    selectedPlacementIds: [],
    selectedSectionIds: [],
    discussionOpen: false,
    discussionWidth: 420,
    activeAuxPanel: null,
    cardNavigatorOpen: false,
    activeTool: "select",
    agentOpen: false,
    agentLaunchSeed: null,
    editingObjectId: null,
    editingPlacementId: null,
    quickCaptureOpen: false,
    quickCaptureSeed: null,
    revisitOpen: false,
    pendingDiscussionFocus: null,
    discussionDraftSeed: null,
    relationViewMode: "overview",
    relationFocusPlacementId: null,
    relationFocusDepth: 1,
    enabledRelationTypes: [...RELATION_TYPES],
    branchLayoutPreview: null,
    appliedBranchLayout: null,
    collapsedBranchCategories: [],
    focusedSectionId: null,
    branchPathFilterObjectIds: null,
    branchSubtreeFilterObjectIds: null,
    evidenceLayerVisible: false,
    hasSelectedEdge: false,
    activeGestureNodeIds: EMPTY_GESTURE_NODE_IDS,
    minimapVisible: true,
  });
});

describe("canvas UI panel coexistence", () => {
  it("opens one auxiliary panel at a time when the inspector opens", () => {
    useCanvasUI.getState().setDiscussionOpen(true);
    expect(useCanvasUI.getState().activeAuxPanel).toBe("discussion");
    useCanvasUI.getState().setEditingObject("object-1");

    expect(useCanvasUI.getState().activeAuxPanel).toBe("inspector");
    expect(useCanvasUI.getState().discussionOpen).toBe(false);
    expect(useCanvasUI.getState().editingObjectId).toBe("object-1");
  });

  it("toggles the floating Card Navigator independently of auxiliary panels", () => {
    useCanvasUI.getState().openCardNavigator();
    expect(useCanvasUI.getState()).toMatchObject({
      activeAuxPanel: null,
      cardNavigatorOpen: true,
    });

    useCanvasUI.getState().setDiscussionOpen(true);
    expect(useCanvasUI.getState()).toMatchObject({
      activeAuxPanel: "discussion",
      cardNavigatorOpen: true,
    });

    useCanvasUI.getState().toggleCardNavigator();
    expect(useCanvasUI.getState()).toMatchObject({
      activeAuxPanel: "discussion",
      cardNavigatorOpen: false,
    });

    useCanvasUI.getState().openCardNavigator();
    useCanvasUI.getState().closeAuxPanel();
    expect(useCanvasUI.getState()).toMatchObject({
      activeAuxPanel: null,
      cardNavigatorOpen: true,
    });
  });

  it("does not close the discussion for quick capture or revisit", () => {
    useCanvasUI.getState().setDiscussionOpen(true);
    useCanvasUI.getState().setQuickCaptureOpen(true);
    expect(useCanvasUI.getState().discussionOpen).toBe(true);

    useCanvasUI.getState().setRevisitOpen(true);
    expect(useCanvasUI.getState().discussionOpen).toBe(true);
  });

  it("clamps the auxiliary panel width", () => {
    useCanvasUI.getState().setDiscussionWidth(100);
    expect(useCanvasUI.getState().discussionWidth).toBe(340);

    useCanvasUI.getState().setDiscussionWidth(900);
    expect(useCanvasUI.getState().discussionWidth).toBe(520);
  });

  it("switches auxiliary panels exclusively through openAuxPanel", () => {
    const store = useCanvasUI.getState();
    store.openAuxPanel("discussion");
    expect(useCanvasUI.getState()).toMatchObject({
      activeAuxPanel: "discussion",
      discussionOpen: true,
      agentOpen: false,
    });

    store.openAuxPanel("agent");
    expect(useCanvasUI.getState()).toMatchObject({
      activeAuxPanel: "agent",
      discussionOpen: false,
      agentOpen: true,
    });

    store.openAuxPanel("inspector");
    expect(useCanvasUI.getState()).toMatchObject({
      activeAuxPanel: "inspector",
      discussionOpen: false,
      agentOpen: false,
      cardNavigatorOpen: false,
    });

    store.closeAuxPanel();
    expect(useCanvasUI.getState().activeAuxPanel).toBeNull();
  });

  it("clears transient panel and navigator state when switching boards", () => {
    const store = useCanvasUI.getState();
    store.openAuxPanel("discussion");
    store.openCardNavigator();
    store.setActiveTool("connect");
    store.setSelection(["placement-1"]);
    store.setActiveBoard("board-2");

    expect(useCanvasUI.getState()).toMatchObject({
      activeBoardId: "board-2",
      activeAuxPanel: null,
      discussionOpen: false,
      cardNavigatorOpen: false,
      activeTool: "select",
      selectedPlacementIds: [],
    });
  });

  it("tracks edge selection and active gesture nodes, and resets on board change", () => {
    const store = useCanvasUI.getState();
    store.setHasSelectedEdge(true);
    store.setActiveGestureNodeIds(new Set(["placement-1"]));

    expect(useCanvasUI.getState().hasSelectedEdge).toBe(true);
    expect([...useCanvasUI.getState().activeGestureNodeIds]).toEqual([
      "placement-1",
    ]);

    store.setActiveBoard("board-2");
    expect(useCanvasUI.getState()).toMatchObject({
      hasSelectedEdge: false,
      activeGestureNodeIds: EMPTY_GESTURE_NODE_IDS,
    });
  });

  it("lets the minimap collapse and expand without changing boards", () => {
    const store = useCanvasUI.getState();
    expect(store.minimapVisible).toBe(true);
    store.setMinimapVisible(false);
    expect(useCanvasUI.getState().minimapVisible).toBe(false);
    store.setActiveBoard("board-2");
    expect(useCanvasUI.getState().minimapVisible).toBe(false);
    useCanvasUI.getState().setMinimapVisible(true);
    expect(useCanvasUI.getState().minimapVisible).toBe(true);
  });

  it("can open a shared agent answer in its discussion from run audit", () => {
    const store = useCanvasUI.getState();
    store.setAgentOpen(true);
    store.setDiscussionOpen(true);
    store.requestDiscussionFocus("discussion-1", "message-1");
    store.setAgentOpen(false);
    expect(useCanvasUI.getState()).toMatchObject({
      agentOpen: false,
      discussionOpen: true,
      pendingDiscussionFocus: {
        discussionId: "discussion-1",
        messageId: "message-1",
      },
    });
  });
});


  it("opens a discussion with a one-shot Finding review draft", () => {
    useCanvasUI.getState().openDiscussionWithDraft({
      discussionId: "discussion-1",
      text: "Review of Run 11111111 · Finding f1 (accepted)",
      focusMessageId: "message-1",
    });
    expect(useCanvasUI.getState()).toMatchObject({
      discussionOpen: true,
      activeDiscussionId: "discussion-1",
      discussionDraftSeed: {
        discussionId: "discussion-1",
        text: "Review of Run 11111111 · Finding f1 (accepted)",
        focusMessageId: "message-1",
      },
      pendingDiscussionFocus: {
        discussionId: "discussion-1",
        messageId: "message-1",
      },
      agentOpen: false,
    });
    useCanvasUI.getState().clearDiscussionDraftSeed();
    expect(useCanvasUI.getState().discussionDraftSeed).toBeNull();

    useCanvasUI.getState().openDiscussionWithDraft({
      discussionId: "discussion-2",
      text: "Draft",
    });
    useCanvasUI.getState().setActiveBoard("board-2");
    expect(useCanvasUI.getState()).toMatchObject({
      activeBoardId: "board-2",
      discussionDraftSeed: null,
    });
  });

  it("hands selected discussion context into one-shot Agent launch state", () => {
    const store = useCanvasUI.getState();
    store.openAgentWithContext({
      boardId: "board-1",
      discussionId: "discussion-1",
      objectIds: ["object-1", "object-2"],
      goal: "Research the selection",
      priorRunId: "11111111-1111-4111-8111-111111111111",
    });
    expect(useCanvasUI.getState()).toMatchObject({
      agentOpen: true,
      agentLaunchSeed: {
        boardId: "board-1",
        discussionId: "discussion-1",
        objectIds: ["object-1", "object-2"],
        goal: "Research the selection",
        priorRunId: "11111111-1111-4111-8111-111111111111",
      },
      quickCaptureOpen: false,
      revisitOpen: false,
      historyOpen: false,
      editingObjectId: null,
    });
    useCanvasUI.getState().clearAgentLaunchSeed();
    expect(useCanvasUI.getState().agentLaunchSeed).toBeNull();

    useCanvasUI.getState().openAgentWithContext({
      boardId: "board-1",
      discussionId: "discussion-1",
      objectIds: ["object-1"],
    });
    useCanvasUI.getState().setActiveBoard("board-2");
    expect(useCanvasUI.getState()).toMatchObject({
      agentOpen: false,
      agentLaunchSeed: null,
      activeBoardId: "board-2",
    });
  });

describe("relation presentation state", () => {
  it("enters focus when a card's relation summary is activated and toggles off", () => {
    const store = useCanvasUI.getState();
    store.focusRelationPlacement("p1");
    expect(useCanvasUI.getState().relationViewMode).toBe("focus");
    expect(useCanvasUI.getState().relationFocusPlacementId).toBe("p1");

    useCanvasUI.getState().focusRelationPlacement("p1");
    expect(useCanvasUI.getState().relationViewMode).toBe("overview");
    expect(useCanvasUI.getState().relationFocusPlacementId).toBeNull();
  });

  it("uses the first selected card as fallback focus root", () => {
    useCanvasUI.getState().setSelection(["p2", "p3"]);
    useCanvasUI.getState().setRelationViewMode("focus");
    expect(useCanvasUI.getState().relationFocusPlacementId).toBe("p2");

    useCanvasUI.getState().setRelationFocusDepth(2);
    expect(useCanvasUI.getState().relationFocusDepth).toBe(2);
    expect(useCanvasUI.getState().relationViewMode).toBe("focus");
  });

  it("toggles relation types while preserving canonical order", () => {
    useCanvasUI.getState().toggleRelationType("related_to");
    expect(useCanvasUI.getState().enabledRelationTypes).not.toContain(
      "related_to",
    );
    useCanvasUI.getState().toggleRelationType("related_to");
    expect(useCanvasUI.getState().enabledRelationTypes).toEqual(
      RELATION_TYPES,
    );
  });

  it("clears a branch preview when focus context or layout inputs change", () => {
    const preview = () => ({
      boardId: "board-1",
      rootPlacementId: "p1",
      positions: {
        p1: { x: 0, y: 0 },
        p2: { x: 200, y: 0 },
      },
      branches: { p2: "support" as const },
      bounds: { x: 0, y: 0, width: 300, height: 60 },
    });
    const store = useCanvasUI.getState();
    store.focusRelationPlacement("p1");
    useCanvasUI.getState().setBranchLayoutPreview(preview());
    expect(useCanvasUI.getState().branchLayoutPreview).not.toBeNull();
    useCanvasUI.getState().setRelationFocusDepth(2);
    expect(useCanvasUI.getState().branchLayoutPreview).toBeNull();

    useCanvasUI.getState().setBranchLayoutPreview(preview());
    useCanvasUI.getState().toggleRelationType("related_to");
    expect(useCanvasUI.getState().branchLayoutPreview).toBeNull();

    useCanvasUI.getState().setBranchLayoutPreview(preview());
    useCanvasUI.getState().setRelationViewMode("network");
    expect(useCanvasUI.getState().branchLayoutPreview).toBeNull();

    useCanvasUI.getState().focusRelationPlacement("p2");
    useCanvasUI.getState().setBranchLayoutPreview(preview());
    useCanvasUI.getState().clearBranchLayoutPreview();
    expect(useCanvasUI.getState().branchLayoutPreview).toBeNull();
  });

  it("toggles applied branch bands without touching card data", () => {
    useCanvasUI.getState().focusRelationPlacement("p1");
    useCanvasUI.getState().setAppliedBranchLayout({
      boardId: "board-1",
      rootPlacementId: "p1",
      positions: {
        p1: { x: 0, y: 0 },
        p2: { x: 200, y: 0 },
      },
      branches: { p2: "support" },
      bounds: { x: 0, y: 0, width: 300, height: 60 },
    });
    expect(useCanvasUI.getState().appliedBranchLayout).not.toBeNull();
    useCanvasUI.getState().toggleBranchCollapse("support");
    expect(useCanvasUI.getState().collapsedBranchCategories).toEqual([
      "support",
    ]);
    useCanvasUI.getState().toggleBranchCollapse("support");
    expect(useCanvasUI.getState().collapsedBranchCategories).toEqual([]);
    useCanvasUI.getState().setRelationFocusDepth(2);
    expect(useCanvasUI.getState().appliedBranchLayout).toBeNull();
    expect(useCanvasUI.getState().collapsedBranchCategories).toEqual([]);
  });

  it("toggles transient section relation focus and clears it with view context", () => {
    useCanvasUI.getState().toggleFocusedSection("s1");
    expect(useCanvasUI.getState().focusedSectionId).toBe("s1");
    useCanvasUI.getState().toggleFocusedSection("s2");
    expect(useCanvasUI.getState().focusedSectionId).toBe("s2");
    useCanvasUI.getState().toggleFocusedSection("s2");
    expect(useCanvasUI.getState().focusedSectionId).toBeNull();

    useCanvasUI.getState().setFocusedSection("s1");
    useCanvasUI.getState().setRelationViewMode("network");
    expect(useCanvasUI.getState().focusedSectionId).toBeNull();

    useCanvasUI.getState().setFocusedSection("s1");
    useCanvasUI.getState().toggleRelationType("supports");
    expect(useCanvasUI.getState().focusedSectionId).toBeNull();

    useCanvasUI.getState().setFocusedSection("s1");
    useCanvasUI.getState().focusRelationPlacement("p1");
    expect(useCanvasUI.getState().focusedSectionId).toBeNull();

    useCanvasUI.getState().setFocusedSection("s1");
    useCanvasUI.getState().setActiveBoard("board-2");
    expect(useCanvasUI.getState().focusedSectionId).toBeNull();
  });

  it("restores an optional focused section with the relation view", () => {
    useCanvasUI.getState().restoreRelationView({
      mode: "network",
      focusPlacementId: null,
      focusDepth: 1,
      enabledRelationTypes: [...RELATION_TYPES],
      focusedSectionId: "sec-1",
    });
    expect(useCanvasUI.getState().focusedSectionId).toBe("sec-1");
    useCanvasUI.getState().restoreRelationView({
      mode: "network",
      focusPlacementId: null,
      focusDepth: 1,
      enabledRelationTypes: [...RELATION_TYPES],
    });
    expect(useCanvasUI.getState().focusedSectionId).toBeNull();
  });

  it("clears focus back to overview and resets transient view state on board switch", () => {
    useCanvasUI.getState().focusRelationPlacement("p1");
    useCanvasUI.getState().clearRelationFocus();
    expect(useCanvasUI.getState().relationViewMode).toBe("overview");
    expect(useCanvasUI.getState().relationFocusPlacementId).toBeNull();

    useCanvasUI.getState().focusRelationPlacement("p2");
    useCanvasUI.getState().setRelationViewMode("network");
    useCanvasUI.getState().toggleRelationType("supports");
    useCanvasUI.getState().setActiveBoard("board-2");
    expect(useCanvasUI.getState().relationViewMode).toBe("overview");
    expect(useCanvasUI.getState().relationFocusPlacementId).toBeNull();
    expect(useCanvasUI.getState().enabledRelationTypes).toEqual(
      RELATION_TYPES,
    );
  });
});

describe("branch canvas filters", () => {
  it("keeps path and subtree filters mutually exclusive and clears both", () => {
    useCanvasUI.getState().setBranchPathFilter(["a", "b"]);
    expect(useCanvasUI.getState().branchPathFilterObjectIds).toEqual(["a", "b"]);
    useCanvasUI.getState().setBranchSubtreeFilter(["b", "c"]);
    expect(useCanvasUI.getState().branchSubtreeFilterObjectIds).toEqual([
      "b",
      "c",
    ]);
    expect(useCanvasUI.getState().branchPathFilterObjectIds).toBeNull();
    useCanvasUI.getState().clearBranchCanvasFilter();
    expect(useCanvasUI.getState().branchSubtreeFilterObjectIds).toBeNull();
  });

  it("hides evidence by default and toggles the layer", () => {
    expect(useCanvasUI.getState().evidenceLayerVisible).toBe(false);
    useCanvasUI.getState().setEvidenceLayerVisible(true);
    expect(useCanvasUI.getState().evidenceLayerVisible).toBe(true);
  });
});
