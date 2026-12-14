import { beforeEach, describe, expect, it } from "vitest";
import { useCanvasUI } from "./canvas-ui";

beforeEach(() => {
  useCanvasUI.setState({
    discussionOpen: false,
    discussionWidth: 400,
    editingObjectId: null,
    editingPlacementId: null,
    quickCaptureOpen: false,
    quickCaptureSeed: null,
    revisitOpen: false,
    pendingDiscussionFocus: null,
  });
});

describe("canvas UI panel coexistence", () => {
  it("keeps the discussion open when the inspector opens", () => {
    useCanvasUI.getState().setDiscussionOpen(true);
    useCanvasUI.getState().setEditingObject("object-1");

    expect(useCanvasUI.getState().discussionOpen).toBe(true);
    expect(useCanvasUI.getState().editingObjectId).toBe("object-1");
  });

  it("does not close the discussion for quick capture or revisit", () => {
    useCanvasUI.getState().setDiscussionOpen(true);
    useCanvasUI.getState().setQuickCaptureOpen(true);
    expect(useCanvasUI.getState().discussionOpen).toBe(true);

    useCanvasUI.getState().setRevisitOpen(true);
    expect(useCanvasUI.getState().discussionOpen).toBe(true);
  });

  it("clamps the discussion width", () => {
    useCanvasUI.getState().setDiscussionWidth(100);
    expect(useCanvasUI.getState().discussionWidth).toBe(300);

    useCanvasUI.getState().setDiscussionWidth(900);
    expect(useCanvasUI.getState().discussionWidth).toBe(520);
  });
});
