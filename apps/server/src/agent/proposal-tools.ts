import { createHash } from "node:crypto";
import {
  AIProposalDraftSchema,
  type Actor,
  type CommandBus,
  type ProposalInputDependency,
} from "@thinking/core";
import { z } from "zod";
import { envelope } from "../app/command-bus.js";
import type { Queries } from "../infrastructure/queries.js";
import type {
  AgentRunStore,
  AgentToolContext,
  AgentToolDefinition,
  AgentToolResultSummary,
} from "./contracts.js";

export const submitCanvasProposalInputSchema = z.strictObject({
  draft: AIProposalDraftSchema,
  citedSourceRefs: z
    .array(z.string().trim().min(1).max(400))
    .max(20)
    .optional(),
});

export type SubmitCanvasProposalInput = z.infer<
  typeof submitCanvasProposalInputSchema
>;

export interface SubmitCanvasProposalData {
  proposalId: string;
  discussionId: string;
  citedSourceRefs: string[];
  status: "draft_created" | "draft_reused";
  idempotentReplay: boolean;
}

function canonicalizeJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalizeJson);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, nested]) => [key, canonicalizeJson(nested)]),
    );
  }
  return value;
}

/**
 * Deterministic Proposal id per Run + Discussion + canonical draft. Reusing the
 * same draft in one Run resolves to the same existing pending/processed
 * Proposal inside the CommandBus transaction, including after crashes.
 */
export function deriveAgentProposalId(input: {
  runId: string;
  discussionId: string;
  draft: unknown;
}): string {
  const hash = createHash("sha256")
    .update(
      JSON.stringify({
        runId: input.runId,
        discussionId: input.discussionId,
        draft: canonicalizeJson(input.draft),
      }),
    )
    .digest("hex");
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-8${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}

const OBJECT_SOURCE_REF = /^object:([^@]+)@(.+)$/;
const RELATION_SOURCE_REF = /^relation:([^@]+)@(.+)$/;
const DECISION_SOURCE_REF = /^decision:([^@]+)@(.+)$/;

function buildInputDependency(input: {
  ref: string;
  sourceType?: AgentToolResultSummary["sourceType"];
  revision?: string;
  observedAt?: number;
  excerpt?: string;
  excerptTruncated?: boolean;
}): ProposalInputDependency {
  const objectMatch = OBJECT_SOURCE_REF.exec(input.ref);
  if (objectMatch) {
    return {
      kind: "object_revision",
      ref: input.ref,
      objectId: objectMatch[1]!,
      revision: objectMatch[2]!,
    };
  }
  const relationMatch = RELATION_SOURCE_REF.exec(input.ref);
  if (relationMatch) {
    return {
      kind: "relation_revision",
      ref: input.ref,
      relationId: relationMatch[1]!,
      revision: relationMatch[2]!,
    };
  }
  const decisionMatch = DECISION_SOURCE_REF.exec(input.ref);
  if (decisionMatch) {
    return {
      kind: "decision_revision",
      ref: input.ref,
      decisionId: decisionMatch[1]!,
      frameRevision: decisionMatch[2]!,
    };
  }
  return {
    kind: "evidence",
    ref: input.ref,
    ...(input.sourceType ? { sourceType: input.sourceType } : {}),
    ...(input.revision ? { revision: input.revision } : {}),
    ...(input.observedAt !== undefined
      ? { observedAt: input.observedAt }
      : {}),
    ...(input.excerpt ? { excerpt: input.excerpt } : {}),
    ...(input.excerptTruncated !== undefined
      ? { excerptTruncated: input.excerptTruncated }
      : {}),
  };
}

export interface SubmitCanvasProposalToolDeps {
  bus: CommandBus;
  queries: Pick<Queries, "getBoardSnapshot" | "getDiscussion">;
  runStore: Pick<AgentRunStore, "listToolInvocations">;
  actor?: Actor;
}

/**
 * Creates a reviewable Weave Proposal draft through the existing CommandBus
 * application path. It never applies the proposal and derives all base
 * revisions and scope from server-side records.
 */
export function createSubmitCanvasProposalTool(
  deps: SubmitCanvasProposalToolDeps,
): AgentToolDefinition<SubmitCanvasProposalInput, SubmitCanvasProposalData> {
  return {
    id: "submit_canvas_proposal",
    version: "1",
    description:
      "Create a reviewable Weave canvas Proposal draft in the current Run's discussion. This only drafts changes for human review and never applies them.",
    sideEffect: "propose",
    inputSchema: submitCanvasProposalInputSchema,
    resourceScopeKinds: ["board"],
    describeIntent(input, context) {
      const resourceRefs = [
        `board:${context.boardId}`,
        ...(context.discussionId
          ? [`discussion:${context.discussionId}`]
          : []),
        ...new Set(input.citedSourceRefs ?? []),
      ];
      if (!context.discussionId) return { resourceRefs };
      const proposalId = deriveAgentProposalId({
        runId: context.runId,
        discussionId: context.discussionId,
        draft: input.draft,
      });
      return {
        idempotencyKey: `proposal:${proposalId}`,
        target: `proposal:${proposalId}`,
        resourceRefs,
      };
    },
    async execute(input, context: AgentToolContext) {
      if (!context.discussionId) {
        throw new Error(
          "This Run has no discussion in scope for creating a Proposal draft",
        );
      }
      const discussion = deps.queries.getDiscussion(context.discussionId);
      if (
        !discussion ||
        discussion.workspaceId !== context.workspaceId ||
        discussion.boardId !== context.boardId
      ) {
        throw new Error("Discussion is outside the current Run scope");
      }
      const snapshot = deps.queries.getBoardSnapshot(context.boardId);
      if (
        !snapshot ||
        snapshot.board.workspaceId !== context.workspaceId
      ) {
        throw new Error("Board is outside the current Run scope");
      }

      const citedSourceRefs = [
        ...new Set(input.citedSourceRefs ?? []),
      ];
      let inputDependencies: ProposalInputDependency[] = [];
      if (citedSourceRefs.length > 0) {
        const invocations = await deps.runStore.listToolInvocations(
          context.runId,
        );
        const observationsByRef = new Map<string, AgentToolResultSummary>();
        for (const invocation of invocations) {
          if (invocation.status !== "succeeded") continue;
          const summary = invocation.resultSummary;
          if (!summary || summary.discoveryOnly) continue;
          if (summary.trust.derivation !== "observation") continue;
          for (const ref of summary.sourceRefs) {
            if (!observationsByRef.has(ref)) {
              observationsByRef.set(ref, summary);
            }
          }
        }
        const unknownRefs = citedSourceRefs.filter(
          (ref) => !observationsByRef.has(ref),
        );
        if (unknownRefs.length > 0) {
          throw new Error(
            "Cited source refs must come from successful non-discovery observation tool results in this Run",
          );
        }
        inputDependencies = citedSourceRefs.map((ref) => {
          const summary = observationsByRef.get(ref)!;
          const excerpt = summary.sourceExcerpts?.[ref];
          return buildInputDependency({
            ref,
            sourceType: summary.sourceType,
            revision: summary.revision,
            observedAt: summary.observedAt,
            ...(excerpt
              ? {
                  excerpt: excerpt.text,
                  excerptTruncated: excerpt.truncated,
                }
              : {}),
          });
        });
      }

      const boardObjects = new Map(
        snapshot.placements.map((placement) => [
          placement.object.id,
          placement.object,
        ]),
      );
      const boardRelations = new Map(
        snapshot.relations.map((relation) => [relation.id, relation]),
      );
      const sectionIds = new Set(snapshot.sections.map((section) => section.id));
      const baseObjectRevisions = new Map<string, string>();
      const baseRelationRevisions = new Map<string, string>();

      const requireBoardObject = (objectId: string) => {
        const object = boardObjects.get(objectId);
        if (!object) {
          throw new Error(
            "Proposal draft references an object outside the current board",
          );
        }
        baseObjectRevisions.set(object.id, object.revision);
      };

      for (const operation of input.draft.operations) {
        if (
          operation.type === "update_object" ||
          operation.type === "append_object_annotation" ||
          operation.type === "reclassify_object"
        ) {
          requireBoardObject(operation.target.objectId);
        } else if (operation.type === "update_relation") {
          const relation = boardRelations.get(operation.target.relationId);
          if (!relation) {
            throw new Error(
              "Proposal draft references a relation outside the current board",
            );
          }
          baseRelationRevisions.set(relation.id, relation.revision);
        } else if (operation.type === "create_relation") {
          if (operation.source.kind === "existing") {
            requireBoardObject(operation.source.objectId);
          }
          if (operation.target.kind === "existing") {
            requireBoardObject(operation.target.objectId);
          }
        } else if (operation.type === "place_object") {
          if (operation.object.kind === "existing") {
            requireBoardObject(operation.object.objectId);
          }
          if (
            operation.section?.kind === "existing" &&
            !sectionIds.has(operation.section.sectionId)
          ) {
            throw new Error(
              "Proposal draft references a section outside the current board",
            );
          }
        }
      }

      const proposalId = deriveAgentProposalId({
        runId: context.runId,
        discussionId: context.discussionId,
        draft: input.draft,
      });
      const commandResult = await deps.bus.execute(
        envelope(
          {
            type: "create_discussion_proposal",
            proposalId,
            discussionId: context.discussionId,
            draft: input.draft,
            observedBoardRevision: snapshot.board.revision,
            baseObjectRevisions: [...baseObjectRevisions].map(
              ([objectId, revision]) => ({ objectId, revision }),
            ),
            ...(baseRelationRevisions.size > 0
              ? {
                  baseRelationRevisions: [...baseRelationRevisions].map(
                    ([relationId, revision]) => ({
                      relationId,
                      revision,
                    }),
                  ),
                }
              : {}),
            ...(inputDependencies.length > 0 ? { inputDependencies } : {}),
          },
          deps.actor ?? { type: "ai", provider: "weave-agent" },
        ),
      );
      if (!commandResult.ok) {
        throw new Error(
          `Proposal draft was rejected: ${commandResult.error.code}: ${commandResult.error.message}`,
        );
      }
      const payload = commandResult.value.result as
        | { proposalId?: unknown; idempotentReplay?: unknown }
        | undefined;
      if (typeof payload?.proposalId !== "string") {
        throw new Error(
          "Proposal draft command did not return a proposal id",
        );
      }
      const proposalIdResult = payload.proposalId;
      const idempotentReplay = payload.idempotentReplay === true;

      return {
        data: {
          proposalId: proposalIdResult,
          discussionId: context.discussionId,
          citedSourceRefs,
          status: idempotentReplay ? "draft_reused" : "draft_created",
          idempotentReplay,
        },
        provenance: {
          sourceType: "weave",
          sourceRefs: [`proposal:${proposalIdResult}`, ...citedSourceRefs],
          revision: snapshot.board.revision,
        },
        trust: {
          authority: "model_inference",
          verification: "unverified",
          derivation: "analysis",
        },
        truncated: false,
        ...(citedSourceRefs.length > 0
          ? {
              resultRefs: {
                evidenceRefs: citedSourceRefs,
                proposalIds: [proposalIdResult],
              },
            }
          : {
              resultRefs: {
                proposalIds: [proposalIdResult],
              },
            }),
      };
    },
  };
}
