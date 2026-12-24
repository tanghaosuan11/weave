import { z } from "zod";
import {
  AIProposalDraftSchema,
  promotionSourceSchema,
} from "./proposal.js";
import { answerAuditSchema } from "./answer-audit.js";
import { discussionSummaryInputSchema, discussionSummarySchema } from "./discussion-summary.js";
import {
  discussionOutcomeKindSchema,
  outcomeCapturedFromSchema,
  summaryClaimCapturedFromSchema,
} from "./discussion-outcome.js";
import { decisionFrameInputSchema, optionCompositionSchema } from "./decision.js";
import {
  decisionAnalysisInputSnapshotSchema,
  decisionAnalysisSchema,
} from "./decision-analysis.js";
import {
  actorSchema,
  annotationContextSchema,
  bodyTextSchema,
  detailsSchema,
  idSchema,
  knowledgeSourceSchema,
  knowledgeTypeSchema,
  pointSchema,
  cardHeightModeSchema,
  cardRectSchema,
  rectSchema,
  relationTypeSchema,
  revisitConditionSchema,
  revisitReviewOutcomeSchema,
  reviewStatusSchema,
  revisionSchema,
  sizeSchema,
  tagSchema,
  timestampSchema,
  titleSchema,
} from "./common.js";

const createObjectInputSchema = z
  .strictObject({
    type: knowledgeTypeSchema,
    title: titleSchema,
    body: bodyTextSchema.optional(),
    tags: z.array(tagSchema).max(20).optional(),
    details: detailsSchema.optional(),
    sources: z.array(knowledgeSourceSchema).max(8).optional(),
  })
  .superRefine((value, ctx) => {
    if (!value.details) return;
    const expected =
      value.type === "evidence"
        ? "evidence"
        : value.type === "question"
          ? "question"
          : value.type === "hypothesis"
            ? "hypothesis"
            : value.type === "conclusion"
              ? "conclusion"
              : value.type === "counterargument"
                ? "counterargument"
                : "none";
    if (value.details.kind !== expected) {
      ctx.addIssue({
        code: "custom",
        message: `${value.type} object requires details.kind=${expected}`,
      });
    }
  });

const discussionScopeSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("inquiry"),
    rootObjectIds: z.array(idSchema).min(1).max(3),
  }),
  z.strictObject({
    kind: z.literal("selection"),
    objectIds: z.array(idSchema).min(1).max(30),
  }),
  z.strictObject({ kind: z.literal("open") }),
]);

const outcomeContextSnapshotSchema = z.strictObject({
  outcomeId: idSchema,
  revision: revisionSchema,
  kind: discussionOutcomeKindSchema,
  text: z.string().max(4000),
  origin: actorSchema,
  keptBy: actorSchema,
  keptAt: timestampSchema,
  sourceMessageIds: z.array(idSchema).max(4),
  capturedFrom: outcomeCapturedFromSchema,
  truncated: z.boolean().optional(),
});

const contextSnapshotSchema = z.strictObject({
  boardId: idSchema,
  selectedObjectIds: z.array(idSchema).max(50),
  scope: discussionScopeSchema.optional(),
  pinnedObjectIds: z.array(idSchema).max(30).optional(),
  turnReferenceIds: z.array(idSchema).max(30).optional(),
  decisionId: idSchema.optional(),
  decisionFrameRevision: revisionSchema.optional(),
  decisionComposition: optionCompositionSchema.optional(),
  decisionCompositionNotes: z.string().max(500).optional(),
  includedObjects: z
    .array(
      z.strictObject({
        objectId: idSchema,
        revision: revisionSchema,
        includedAs: z.enum([
          "root",
          "pinned",
          "turn_reference",
          "related",
          "search_result",
        ]),
      }),
    )
    .max(80)
    .optional(),
  objects: z
    .array(
      z.strictObject({
        objectId: idSchema,
        revision: revisionSchema,
        type: knowledgeTypeSchema,
        title: z.string().max(160),
        tags: z.array(z.string().trim().min(1).max(64)).max(20).optional(),
        decisionRole: z
          .enum(["question", "option", "criterion", "scenario", "evidence"])
          .optional(),
        excerpt: z.string().max(200_000),
        origin: actorSchema,
        details: detailsSchema.optional(),
        annotations: z.array(annotationContextSchema).max(10).optional(),
      }),
    )
    .max(50),
  omissions: z
    .array(
      z.strictObject({
        objectId: idSchema,
        revision: revisionSchema,
        role: z.enum([
          "root",
          "pinned",
          "turn_reference",
          "related",
          "search_result",
        ]),
        originalChars: z.number().int().nonnegative(),
        includedChars: z.number().int().nonnegative(),
        omittedRanges: z
          .array(
            z.strictObject({
              start: z.number().int().nonnegative(),
              end: z.number().int().nonnegative(),
            }),
          )
          .max(20),
        reason: z.enum(["role_limit", "context_budget"]),
      }),
    )
    .max(100)
    .optional(),
  relations: z
    .array(
      z.strictObject({
        relationId: idSchema,
        revision: revisionSchema,
        sourceObjectId: idSchema,
        targetObjectId: idSchema,
        type: relationTypeSchema,
        statement: z.string().max(1000).optional(),
        reviewStatus: reviewStatusSchema,
        origin: actorSchema,
      }),
    )
    .max(100),
  recentMessages: z
    .array(
      z.strictObject({
        messageId: idSchema,
        role: z.enum(["user", "assistant"]),
        content: z.string().max(8000),
      }),
    )
    .max(20),
  outcomes: z.array(outcomeContextSnapshotSchema).max(12).optional(),
  budget: z
    .strictObject({
      maxObjects: z.number().int().nonnegative(),
      maxMessages: z.number().int().nonnegative(),
      contextCharLimit: z.number().int().nonnegative(),
      truncatedObjectIds: z.array(idSchema).max(100),
      truncatedMessageIds: z.array(idSchema).max(100),
      maxFocusObjects: z.number().int().nonnegative().optional(),
      maxRelatedObjects: z.number().int().nonnegative().optional(),
      maxBodyChars: z.number().int().nonnegative().optional(),
      maxRelatedBodyChars: z.number().int().nonnegative().optional(),
      maxAnnotationChars: z.number().int().nonnegative().optional(),
      maxMessageChars: z.number().int().nonnegative().optional(),
      maxOutcomes: z.number().int().nonnegative().optional(),
      maxOutcomeChars: z.number().int().nonnegative().optional(),
      maxOutcomeBudget: z.number().int().nonnegative().optional(),
      usedBodyChars: z.number().int().nonnegative().optional(),
      usedAnnotationChars: z.number().int().nonnegative().optional(),
      usedMessageChars: z.number().int().nonnegative().optional(),
      usedOutcomeChars: z.number().int().nonnegative().optional(),
      truncatedOutcomeIds: z.array(idSchema).max(100).optional(),
      truncatedFields: z
        .array(
          z.strictObject({
            objectId: idSchema,
            field: z.enum(["body", "annotation"]),
          }),
        )
        .max(100)
        .optional(),
      omittedEvidenceObjectIds: z.array(idSchema).max(100).optional(),
    })
    .optional(),
  summary: discussionSummarySchema.optional(),
  boardRevision: z.number().int(),
  boardRevisionId: revisionSchema.optional(),
  boardUpdatedAt: z.number().int().nonnegative().optional(),
  contextBuilderVersion: z.string().max(40).optional(),
  contextHash: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  requestHash: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  createdAt: z.number().int().nonnegative(),
});

const createBoardCommandSchema = z.strictObject({
  type: z.literal("create_board"),
  workspaceId: idSchema,
  title: titleSchema,
});

const updateBoardCommandSchema = z.strictObject({
  type: z.literal("update_board"),
  boardId: idSchema,
  expectedRevision: revisionSchema,
  patch: z
    .strictObject({
      title: titleSchema.optional(),
      description: z.string().max(2000).optional(),
    })
    .refine((p) => Object.keys(p).length > 0, "patch cannot be empty"),
});

const createObjectCommandSchema = z.strictObject({
  type: z.literal("create_object"),
  workspaceId: idSchema,
  input: createObjectInputSchema,
});

const createObjectAndPlaceCommandSchema = z.strictObject({
  type: z.literal("create_object_and_place"),
  workspaceId: idSchema,
  boardId: idSchema,
  input: createObjectInputSchema,
  rect: rectSchema,
  sectionId: idSchema.nullable().optional(),
});

const updateObjectCommandSchema = z.strictObject({
  type: z.literal("update_object"),
  objectId: idSchema,
  expectedRevision: revisionSchema,
  patch: z
    .strictObject({
      title: titleSchema.optional(),
      body: z
        .strictObject({
          format: z.literal("markdown"),
          text: bodyTextSchema,
        })
        .optional(),
      tags: z.array(tagSchema).max(20).optional(),
      details: detailsSchema.optional(),
      revisit: revisitConditionSchema.nullable().optional(),
    })
    .refine((p) => Object.keys(p).length > 0, "patch cannot be empty"),
});

const recordRevisitReviewCommandSchema = z.strictObject({
  type: z.literal("record_revisit_review"),
  boardId: idSchema,
  objectId: idSchema,
  objectRevision: revisionSchema,
  candidateKey: z.string().min(1).max(2000),
  outcome: revisitReviewOutcomeSchema,
  note: z.string().trim().max(1000).optional(),
  nextReviewAt: z.number().int().nonnegative().optional(),
});

const updateObjectAnnotationCommandSchema = z.strictObject({
  type: z.literal("update_object_annotation"),
  objectId: idSchema,
  annotationId: idSchema,
  expectedRevision: revisionSchema,
  text: z.string().trim().min(1).max(4000),
});

const removeObjectAnnotationCommandSchema = z.strictObject({
  type: z.literal("remove_object_annotation"),
  objectId: idSchema,
  annotationId: idSchema,
  expectedRevision: revisionSchema,
});

const reclassifyObjectCommandSchema = z.strictObject({
  type: z.literal("reclassify_object"),
  objectId: idSchema,
  expectedRevision: revisionSchema,
  targetType: knowledgeTypeSchema,
});

const deleteObjectCommandSchema = z.strictObject({
  type: z.literal("delete_object"),
  objectId: idSchema,
  expectedRevision: revisionSchema,
  confirmed: z.literal(true),
});

const createRelationCommandSchema = z.strictObject({
  type: z.literal("create_relation"),
  workspaceId: idSchema,
  sourceObjectId: idSchema,
  targetObjectId: idSchema,
  relationType: relationTypeSchema,
  statement: z.string().max(1000).optional(),
  reviewStatus: reviewStatusSchema.optional(),
});

const updateRelationCommandSchema = z.strictObject({
  type: z.literal("update_relation"),
  relationId: idSchema,
  expectedRevision: revisionSchema,
  patch: z
    .strictObject({
      type: relationTypeSchema.optional(),
      statement: z.string().max(1000).nullable().optional(),
      reviewStatus: reviewStatusSchema.optional(),
    })
    .refine((p) => Object.keys(p).length > 0, "patch cannot be empty"),
});

const deleteRelationCommandSchema = z.strictObject({
  type: z.literal("delete_relation"),
  relationId: idSchema,
  expectedRevision: revisionSchema,
});

const placeObjectCommandSchema = z.strictObject({
  type: z.literal("place_object"),
  boardId: idSchema,
  objectId: idSchema,
  rect: rectSchema,
  sectionId: idSchema.nullable().optional(),
});

const movePlacementCommandSchema = z.strictObject({
  type: z.literal("move_placement"),
  placementId: idSchema,
  expectedRevision: revisionSchema,
  position: pointSchema,
});

const movePlacementsCommandSchema = z.strictObject({
  type: z.literal("move_placements"),
  moves: z
    .array(
      z.strictObject({
        placementId: idSchema,
        expectedRevision: revisionSchema,
        position: pointSchema,
      }),
    )
    .min(1)
    .max(200),
});

const resizePlacementCommandSchema = z.strictObject({
  type: z.literal("resize_placement"),
  placementId: idSchema,
  expectedRevision: revisionSchema,
  rect: cardRectSchema,
  heightMode: cardHeightModeSchema,
});

const assignPlacementToSectionCommandSchema = z.strictObject({
  type: z.literal("assign_placement_to_section"),
  placementId: idSchema,
  expectedRevision: revisionSchema,
  sectionId: idSchema.nullable(),
});

const removePlacementCommandSchema = z.strictObject({
  type: z.literal("remove_placement"),
  placementId: idSchema,
  expectedRevision: revisionSchema,
});

const createSectionCommandSchema = z.strictObject({
  type: z.literal("create_section"),
  boardId: idSchema,
  title: titleSchema,
  rect: rectSchema,
  color: z.string().max(32).nullable().optional(),
});

const updateSectionCommandSchema = z.strictObject({
  type: z.literal("update_section"),
  sectionId: idSchema,
  expectedRevision: revisionSchema,
  patch: z
    .strictObject({
      title: titleSchema.optional(),
      color: z.string().max(32).nullable().optional(),
      collapsed: z.boolean().optional(),
      width: z.number().finite().min(120).max(4000).optional(),
      height: z.number().finite().min(80).max(4000).optional(),
    })
    .refine((p) => Object.keys(p).length > 0, "patch cannot be empty"),
});

const moveSectionCommandSchema = z.strictObject({
  type: z.literal("move_section"),
  sectionId: idSchema,
  expectedRevision: revisionSchema,
  position: pointSchema,
});

const deleteSectionCommandSchema = z.strictObject({
  type: z.literal("delete_section"),
  sectionId: idSchema,
  expectedRevision: revisionSchema,
});

const createDiscussionCommandSchema = z.strictObject({
  type: z.literal("create_discussion"),
  boardId: idSchema,
  title: titleSchema,
  scope: discussionScopeSchema.optional(),
  pinnedObjectIds: z.array(idSchema).max(30).optional(),
  anchorObjectId: idSchema.optional(),
  parentDiscussionId: idSchema.optional(),
});

const discussionBranchStatusSchema = z.enum([
  "active",
  "backtracked",
  "concluded",
]);

const updateDiscussionBranchCommandSchema = z
  .strictObject({
    type: z.literal("update_discussion_branch"),
    discussionId: idSchema,
    expectedRevision: revisionSchema,
    patch: z.strictObject({
      status: discussionBranchStatusSchema,
      backtrackReason: z.string().trim().max(2000).optional(),
      conclusionSummary: z.string().trim().max(2000).nullable().optional(),
      conclusionSourceMessageIds: z
        .array(idSchema)
        .max(20)
        .nullable()
        .optional(),
      conclusionSourceObjectIds: z
        .array(idSchema)
        .max(20)
        .nullable()
        .optional(),
    }),
  })
  .refine(
    (command) =>
      command.patch.status !== "backtracked" ||
      Boolean(command.patch.backtrackReason?.trim()),
    "backtrackReason is required when marking a branch backtracked",
  );

const updateDiscussionCommandSchema = z.strictObject({
  type: z.literal("update_discussion"),
  discussionId: idSchema,
  expectedRevision: revisionSchema,
  patch: z
    .strictObject({
      title: titleSchema.optional(),
      titleSource: z.enum(["auto", "user"]).optional(),
      scope: discussionScopeSchema.optional(),
      pinnedObjectIds: z.array(idSchema).max(30).optional(),
    })
    .refine(
      (patch) =>
        patch.title !== undefined ||
        patch.titleSource !== undefined ||
        patch.scope !== undefined ||
        patch.pinnedObjectIds !== undefined,
      "patch cannot be empty",
    ),
});

const updateDiscussionSummaryCommandSchema = z.strictObject({
  type: z.literal("update_discussion_summary"),
  discussionId: idSchema,
  expectedRevision: revisionSchema,
  summary: discussionSummaryInputSchema.nullable(),
});

const appendUserMessageCommandSchema = z.strictObject({
  type: z.literal("append_user_message"),
  discussionId: idSchema,
  content: z.string().trim().min(1).max(8000),
  contextSnapshot: contextSnapshotSchema,
});

const startAssistantTurnCommandSchema = z.strictObject({
  type: z.literal("start_assistant_turn"),
  discussionId: idSchema,
  requestId: z.string().min(1).max(128),
});

const proposalInputDependencySchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("object_revision"),
    ref: z.string().trim().min(1).max(400),
    objectId: idSchema,
    revision: revisionSchema,
  }),
  z.strictObject({
    kind: z.literal("relation_revision"),
    ref: z.string().trim().min(1).max(400),
    relationId: idSchema,
    revision: revisionSchema,
  }),
  z.strictObject({
    kind: z.literal("decision_revision"),
    ref: z.string().trim().min(1).max(400),
    decisionId: idSchema,
    frameRevision: revisionSchema,
  }),
  z.strictObject({
    kind: z.literal("evidence"),
    ref: z.string().trim().min(1).max(400),
    sourceType: z
      .enum(["weave", "external", "environment", "model"])
      .optional(),
    revision: revisionSchema.optional(),
    observedAt: timestampSchema.optional(),
    excerpt: z.string().trim().min(1).max(1000).optional(),
    excerptTruncated: z.boolean().optional(),
    sourceRunId: idSchema.optional(),
    sourceFindingId: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .regex(
        /^[A-Za-z0-9][A-Za-z0-9_-]*$/,
        "finding id must be a run-local identifier",
      )
      .optional(),
  }),
]);

const proposalPayloadSchema = z.strictObject({
  draft: AIProposalDraftSchema,
  operationSources: z
    .record(z.string(), z.array(knowledgeSourceSchema).max(8))
    .optional(),
  /** Board metadata revision observed at draft time; provenance only. */
  observedBoardRevision: revisionSchema,
  baseObjectRevisions: z
    .array(
      z.strictObject({
        objectId: idSchema,
        revision: revisionSchema,
      }),
    )
    .max(50),
  baseRelationRevisions: z
    .array(
      z.strictObject({
        relationId: idSchema,
        revision: revisionSchema,
      }),
    )
    .max(100)
    .optional(),
  inputDependencies: z.array(proposalInputDependencySchema).max(50).optional(),
});

const completeAssistantTurnCommandSchema = z.strictObject({
  type: z.literal("complete_assistant_turn"),
  messageId: idSchema,
  content: z.string().max(200_000),
  provider: z.string().max(100).optional(),
  model: z.string().max(100).optional(),
  proposal: proposalPayloadSchema
    .extend({ boardId: idSchema })
    .optional(),
});

const appendAssistantAnswerCommandSchema = z.strictObject({
  type: z.literal("append_assistant_answer"),
  discussionId: idSchema,
  requestId: z.string().min(1).max(128),
  content: z.string().trim().min(1).max(200_000),
  provider: z.string().max(100).optional(),
  model: z.string().max(100).optional(),
  proposalId: idSchema.optional(),
});

const createDiscussionProposalCommandSchema = z.strictObject({
  type: z.literal("create_discussion_proposal"),
  proposalId: idSchema.optional(),
  discussionId: idSchema,
  ...proposalPayloadSchema.shape,
  promotionSource: promotionSourceSchema.optional(),
});

const keepDiscussionOutcomeCommandSchema = z.strictObject({
  type: z.literal("keep_discussion_outcome"),
  discussionId: idSchema,
  kind: discussionOutcomeKindSchema.optional(),
  text: z.string().trim().min(1).max(4000),
  sourceMessageIds: z.array(idSchema).min(1).max(4),
  capturedFrom: summaryClaimCapturedFromSchema,
});

const updateDiscussionOutcomeCommandSchema = z.strictObject({
  type: z.literal("update_discussion_outcome"),
  outcomeId: idSchema,
  expectedRevision: revisionSchema,
  patch: z
    .strictObject({
      text: z.string().trim().min(1).max(4000).optional(),
      kind: discussionOutcomeKindSchema.optional(),
    })
    .refine((patch) => Object.keys(patch).length > 0, "patch cannot be empty"),
});

const dismissDiscussionOutcomeCommandSchema = z.strictObject({
  type: z.literal("dismiss_discussion_outcome"),
  outcomeId: idSchema,
  expectedRevision: revisionSchema,
});

const restoreDiscussionOutcomeCommandSchema = z.strictObject({
  type: z.literal("restore_discussion_outcome"),
  outcomeId: idSchema,
  expectedRevision: revisionSchema,
});

const createDecisionCommandSchema = z.strictObject({
  type: z.literal("create_decision"),
  boardId: idSchema,
  primaryDiscussionId: idSchema,
  title: titleSchema.optional(),
  frame: decisionFrameInputSchema,
});

const updateDecisionFrameCommandSchema = z.strictObject({
  type: z.literal("update_decision_frame"),
  decisionId: idSchema,
  expectedRevision: revisionSchema,
  title: titleSchema.optional(),
  frame: decisionFrameInputSchema,
});

const archiveDecisionCommandSchema = z.strictObject({
  type: z.literal("archive_decision"),
  decisionId: idSchema,
  expectedRevision: revisionSchema,
});

const saveDecisionAnalysisRunCommandSchema = z.strictObject({
  type: z.literal("save_decision_analysis_run"),
  decisionId: idSchema,
  expectedRevision: revisionSchema,
  expectedFrameRevision: revisionSchema,
  inputHash: z.string().min(1).max(128),
  inputSnapshot: decisionAnalysisInputSnapshotSchema,
  generatedAnalysis: decisionAnalysisSchema,
  acceptedAnalysis: decisionAnalysisSchema,
  model: z
    .strictObject({
      providerId: z.string().min(1).max(100),
      modelId: z.string().min(1).max(100),
    })
    .optional(),
});

const commitDecisionCommandSchema = z.strictObject({
  type: z.literal("commit_decision"),
  decisionId: idSchema,
  expectedRevision: revisionSchema,
  analysisRunId: idSchema,
  ruleId: z.string().min(1).max(32).optional(),
  text: z.string().trim().min(1).max(4000),
});

const failAssistantTurnCommandSchema = z.strictObject({
  type: z.literal("fail_assistant_turn"),
  messageId: idSchema,
  status: z.enum(["incomplete", "error", "cancelled"]),
  errorCode: z.string().max(100).optional(),
  finalContent: z.string().max(200_000).optional(),
});

const recordAnswerAuditCommandSchema = z.strictObject({
  type: z.literal("record_answer_audit"),
  messageId: idSchema,
  expectedRevision: revisionSchema,
  audit: answerAuditSchema,
});

const answerClaimProvenanceInputSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("board"),
    objectIds: z.array(idSchema).min(1).max(3),
  }),
  z.strictObject({
    kind: z.literal("inference"),
    basedOnObjectIds: z.array(idSchema).max(3),
  }),
  z.strictObject({ kind: z.literal("external") }),
  z.strictObject({ kind: z.literal("unverified") }),
]);

const correctAnswerClaimCommandSchema = z.strictObject({
  type: z.literal("correct_answer_claim"),
  messageId: idSchema,
  expectedRevision: revisionSchema,
  claimIndex: z.number().int().min(0).max(19),
  provenance: answerClaimProvenanceInputSchema,
});

const restoreAnswerClaimCommandSchema = z.strictObject({
  type: z.literal("restore_answer_claim"),
  messageId: idSchema,
  expectedRevision: revisionSchema,
  claimIndex: z.number().int().min(0).max(19),
});

const rejectProposalOperationsCommandSchema = z.strictObject({
  type: z.literal("reject_proposal_operations"),
  proposalId: idSchema,
  operationIds: z.array(z.string().min(1).max(64)).min(1).max(30),
  reason: z.string().max(1000).optional(),
});

const applyProposalCommandSchema = z.strictObject({
  type: z.literal("apply_proposal"),
  proposalId: idSchema,
  operationIds: z.array(z.string().min(1).max(64)).min(1).max(30),
});

export const AppCommandSchema = z.discriminatedUnion("type", [
  createBoardCommandSchema,
  updateBoardCommandSchema,
  createObjectCommandSchema,
  createObjectAndPlaceCommandSchema,
  updateObjectCommandSchema,
  updateObjectAnnotationCommandSchema,
  removeObjectAnnotationCommandSchema,
  reclassifyObjectCommandSchema,
  deleteObjectCommandSchema,
  createRelationCommandSchema,
  updateRelationCommandSchema,
  deleteRelationCommandSchema,
  placeObjectCommandSchema,
  movePlacementCommandSchema,
  movePlacementsCommandSchema,
  resizePlacementCommandSchema,
  assignPlacementToSectionCommandSchema,
  removePlacementCommandSchema,
  createSectionCommandSchema,
  updateSectionCommandSchema,
  moveSectionCommandSchema,
  deleteSectionCommandSchema,
  recordRevisitReviewCommandSchema,
  createDiscussionCommandSchema,
  updateDiscussionCommandSchema,
  updateDiscussionBranchCommandSchema,
  updateDiscussionSummaryCommandSchema,
  appendUserMessageCommandSchema,
  startAssistantTurnCommandSchema,
  completeAssistantTurnCommandSchema,
  appendAssistantAnswerCommandSchema,
  createDiscussionProposalCommandSchema,
  keepDiscussionOutcomeCommandSchema,
  updateDiscussionOutcomeCommandSchema,
  dismissDiscussionOutcomeCommandSchema,
  restoreDiscussionOutcomeCommandSchema,
  createDecisionCommandSchema,
  updateDecisionFrameCommandSchema,
  archiveDecisionCommandSchema,
  saveDecisionAnalysisRunCommandSchema,
  commitDecisionCommandSchema,
  failAssistantTurnCommandSchema,
  recordAnswerAuditCommandSchema,
  correctAnswerClaimCommandSchema,
  restoreAnswerClaimCommandSchema,
  rejectProposalOperationsCommandSchema,
  applyProposalCommandSchema,
]);

export type AppCommandParsed = z.infer<typeof AppCommandSchema>;

export const CommandRequestSchema = z.strictObject({
  command: AppCommandSchema,
  actor: z
    .strictObject({
      type: z.literal("user"),
    })
    .optional(),
  correlationId: z.string().max(128).optional(),
  historyGroupId: z.string().max(128).optional(),
});
