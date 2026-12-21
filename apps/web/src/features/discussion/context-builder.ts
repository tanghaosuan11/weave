import {
  resolveDiscussionContext,
  type BuildContextInput,
  type ContextBuilder,
} from "@thinking/core";
import { api } from "../../infrastructure/http/api";

export {
  allocateFocusBodyBudgets,
  buildContextManifest,
  selectRelatedIds,
  selectRelatedIdsForFocus,
  type ContextManifest,
  type ContextManifestDecision,
  type ContextManifestRoleCount,
  type IncludedAs,
} from "@thinking/core";

export const contextBuilder: ContextBuilder = {
  async build(input: BuildContextInput) {
    const [snapshot, messages, outcomes] = await Promise.all([
      api.getBoardSnapshot(input.boardId),
      api.listMessages(input.discussionId),
      api.listDiscussionOutcomes(input.discussionId),
    ]);
    return resolveDiscussionContext(input, {
      snapshot,
      messages,
      outcomes,
      loadObject: (id) => api.getObject(id).catch(() => null),
    });
  },
};
