import { z } from "zod";
import type { ContextService } from "../ai/context-service.js";
import type {
  AgentTaskManifest,
  AgentToolDefinition,
} from "./contracts.js";

export type AgentContextPreparer = Pick<ContextService, "prepare">;
export type AgentContextReader = Pick<ContextService, "getStoredResolution">;

/**
 * Reuse the existing ContextService / resolveDiscussionContext pipeline to
 * create an Initial Context Snapshot for Runs tied to a Discussion. The
 * TaskManifest stores only the resolved context reference, not the contents.
 */
export async function attachAgentInitialContextSnapshot(
  manifest: AgentTaskManifest,
  contextService?: AgentContextPreparer,
): Promise<AgentTaskManifest> {
  const discussionId = manifest.initialScope.discussionId;
  if (!discussionId || !contextService) return manifest;
  const turnReferenceIds = manifest.initialScope.objectIds ?? [];
  const prepared = await contextService.prepare({
    boardId: manifest.initialScope.boardId,
    discussionId,
    prompt: manifest.taskGoal,
    mode: "answer",
    ...(turnReferenceIds.length > 0 ? { turnReferenceIds } : {}),
  });
  return {
    ...manifest,
    contextSnapshotRef: prepared.requestHash,
  };
}

const readResearchContextInputSchema = z
  .strictObject({
    detail: z.enum(["summary", "full"]).optional(),
  })
  .strict();

export type ReadResearchContextInput = z.infer<
  typeof readResearchContextInputSchema
>;

/**
 * Read-only access to the Run's immutable Initial Context Snapshot. Summary
 * mode returns scope, budget, object/relation references and counts; full mode
 * additionally returns the already budgeted AIContext stored by ContextService.
 */
export function createReadResearchContextTool(
  contextService: AgentContextReader,
): AgentToolDefinition<ReadResearchContextInput, Record<string, unknown>> {
  return {
    id: "read_research_context",
    version: "1",
    description:
      "Read the Run's initial Weave context snapshot created from the authorized Discussion. Use detail='summary' for object/relation references and budget metadata, or detail='full' for the already-budgeted AIContext. Read-only authoritative Weave records.",
    sideEffect: "read",
    inputSchema: readResearchContextInputSchema,
    resourceScopeKinds: ["board"],
    async execute(input, context) {
      if (!context.contextSnapshotRef) {
        throw new Error("This Run has no initial context snapshot");
      }
      if (!context.discussionId) {
        throw new Error(
          "This Run has no Discussion in scope for its context snapshot",
        );
      }
      const resolution = contextService.getStoredResolution(
        context.contextSnapshotRef,
      );
      if (!resolution) {
        throw new Error("Initial context snapshot was not found");
      }
      if (
        resolution.boardId !== context.boardId ||
        resolution.discussionId !== context.discussionId
      ) {
        throw new Error(
          "Context snapshot is outside the current Run scope",
        );
      }

      const allObjects = [
        ...resolution.context.selectedObjects,
        ...resolution.context.relatedObjects,
      ];
      const summary = {
        contextHash: resolution.contextHash,
        requestHash: resolution.requestHash,
        resolverVersion: resolution.resolverVersion,
        mode: resolution.mode,
        systemPromptVersion: resolution.systemPromptVersion,
        board: resolution.context.board,
        scopeKind: resolution.context.scopeKind ?? null,
        decision: resolution.context.decision ?? null,
        budget: resolution.budget,
        counts: {
          objects: allObjects.length,
          relations: resolution.context.relations.length,
          recentMessages: resolution.context.recentMessages.length,
          keptOutcomes: resolution.context.keptOutcomes?.length ?? 0,
        },
        objects: allObjects.map((object) => ({
          objectId: object.id,
          revision: object.revision,
          type: object.type,
          title: object.title,
          includedAs: object.includedAs,
          tags: object.tags,
        })),
        relations: resolution.context.relations.map((relation) => ({
          relationId: relation.id,
          revision: relation.revision,
          sourceObjectId: relation.sourceObjectId,
          targetObjectId: relation.targetObjectId,
          type: relation.type,
          reviewStatus: relation.reviewStatus,
        })),
        recentMessages: resolution.context.recentMessages.map((message) => ({
          role: message.role,
          content: message.content.slice(0, 500),
        })),
        keptOutcomes: resolution.context.keptOutcomes ?? [],
      };
      const data =
        input.detail === "full"
          ? {
              ...summary,
              context: resolution.context,
              snapshotBudget: resolution.snapshot.budget ?? null,
              omissions: resolution.snapshot.omissions ?? [],
            }
          : summary;
      const objectRefs = allObjects.map(
        (object) => `object:${object.id}@${object.revision}`,
      );
      const relationRefs = resolution.context.relations.map(
        (relation) => `relation:${relation.id}@${relation.revision}`,
      );
      const sourceExcerpts: Record<string, string> = {};
      for (const object of allObjects) {
        if (object.bodyExcerpt.trim().length > 0) {
          sourceExcerpts[`object:${object.id}@${object.revision}`] =
            object.bodyExcerpt;
        }
      }
      for (const relation of resolution.context.relations) {
        if (relation.statement?.trim()) {
          sourceExcerpts[`relation:${relation.id}@${relation.revision}`] =
            relation.statement;
        }
      }
      const decisionRef = resolution.context.decision
        ? `decision:${resolution.context.decision.id}@${resolution.context.decision.frameRevision}`
        : undefined;
      return {
        data,
        provenance: {
          sourceType: "weave",
          sourceRefs: [
            `context-snapshot:${resolution.requestHash}`,
            ...(decisionRef ? [decisionRef] : []),
            ...objectRefs,
            ...relationRefs,
          ],
          revision: resolution.context.board.revision,
        },
        trust: {
          authority: "authoritative_record",
          verification: "unverified",
          derivation: "observation",
        },
        truncated: false,
        ...(Object.keys(sourceExcerpts).length > 0
          ? { sourceExcerpts }
          : {}),
      };
    },
  };
}
