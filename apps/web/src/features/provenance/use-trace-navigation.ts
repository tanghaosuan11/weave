import { api } from "../../infrastructure/http/api";
import { useCanvasUI } from "../../state/canvas-ui";

/** Shared navigation from a trace item back to its message or object. */
export function useTraceNavigation() {
  const activeBoardId = useCanvasUI((s) => s.activeBoardId);
  const setActiveBoard = useCanvasUI((s) => s.setActiveBoard);
  const setEditingObject = useCanvasUI((s) => s.setEditingObject);
  const setActiveDiscussionId = useCanvasUI(
    (s) => s.setActiveDiscussionId,
  );
  const setDiscussionOpen = useCanvasUI((s) => s.setDiscussionOpen);
  const requestDiscussionFocus = useCanvasUI(
    (s) => s.requestDiscussionFocus,
  );
  const requestFocusObjects = useCanvasUI((s) => s.requestFocusObjects);

  async function openMessage(source: {
    discussionId?: string;
    messageId?: string;
  }) {
    if (!source.discussionId || !source.messageId) return;
    const discussion = await api
      .getDiscussion(source.discussionId)
      .catch(() => null);
    if (!discussion) return;
    setEditingObject(null);
    if (discussion.boardId !== activeBoardId) {
      setActiveBoard(discussion.boardId);
    }
    setActiveDiscussionId(discussion.id);
    setDiscussionOpen(true);
    requestDiscussionFocus(discussion.id, source.messageId);
  }

  function locateObject(objectId: string) {
    setEditingObject(null);
    requestFocusObjects([objectId]);
  }

  return { openMessage, locateObject };
}
