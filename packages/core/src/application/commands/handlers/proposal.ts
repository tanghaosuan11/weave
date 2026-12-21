import type { CommandHandler } from "../handler.js";
import type {
  ApplyProposalCommand,
  RejectProposalOperationsCommand,
} from "../types.js";
import { fail, requireEntity } from "../errors.js";
import {
  computeProposalStatus,
  type ProposalOperationState,
} from "../../../domain/proposal/types.js";
import {
  expandDependencyClosure,
  getOperation,
} from "../../proposal/dependency.js";
import { assertProposalInputDependenciesFresh } from "../../proposal/input-dependencies.js";
import {
  assertObjectDetailsMatchType,
  defaultDetailsForType,
  normalizeObjectDetails,
  resolveObjectAnnotations,
  type KnowledgeObject,
  type ObjectAnnotation,
} from "../../../domain/knowledge/types.js";
import type { DiscussionOutcome } from "../../../domain/discussion/outcome.js";
import {
  DEFAULT_CARD_HEIGHT,
  DEFAULT_CARD_WIDTH,
} from "../../../domain/board/types.js";
import { findPlacementPosition } from "../../layout/placement-planner.js";
import type { Rect, ProposalGeneration } from "../../../domain/common/types.js";

function generationFor(
  proposal: {
    id: string;
    discussionId: string;
    assistantMessageId?: string;
  },
  operationId: string,
): ProposalGeneration {
  return {
    kind: "proposal_operation",
    proposalId: proposal.id,
    operationId,
    discussionId: proposal.discussionId,
    ...(proposal.assistantMessageId
      ? { assistantMessageId: proposal.assistantMessageId }
      : {}),
  };
}

export const rejectProposalOperationsHandler: CommandHandler<RejectProposalOperationsCommand> =
  {
    type: "reject_proposal_operations",
    tables: ["proposals"],
    undoable: true,
    async handle(command, tx) {
      const proposal = requireEntity(
        await tx.get("proposals", command.proposalId),
        "Proposal not found",
      );
      if (proposal.status === "applied" || proposal.status === "rejected") {
        fail("VALIDATION_FAILED", `Proposal is already ${proposal.status}`);
      }
      const selected = new Set(command.operationIds);
      const rejectedOperationIds = proposal.operationStates
        .filter(
          (state) => selected.has(state.opId) && state.status === "pending",
        )
        .map((state) => state.opId);
      const operationStates: ProposalOperationState[] =
        proposal.operationStates.map((state) => {
          if (!selected.has(state.opId) || state.status !== "pending") {
            return state;
          }
          return {
            ...state,
            status: "rejected" as const,
            ...(command.reason !== undefined
              ? { rejectionReason: command.reason }
              : {}),
          };
        });
      const status = computeProposalStatus(operationStates);
      await tx.put("proposals", {
        ...proposal,
        operationStates,
        status,
        updatedAt: tx.now(),
        revision: tx.newRevision(),
      });
      return {
        boardId: proposal.boardId,
        result: {
          workspaceId: proposal.workspaceId,
          proposalId: proposal.id,
          rejectedOperationIds,
          proposalStatus: status,
          ...(command.reason !== undefined ? { reason: command.reason } : {}),
        },
      };
    },
  };

export const applyProposalHandler: CommandHandler<ApplyProposalCommand> = {
  type: "apply_proposal",
  tables: [
    "proposals",
    "objects",
    "relations",
    "sections",
    "placements",
    "boards",
    "discussionOutcomes",
  ],
  undoable: true,
  async handle(command, tx) {
    const proposal = requireEntity(
      await tx.get("proposals", command.proposalId),
      "Proposal not found",
    );
    if (proposal.status === "applied" || proposal.status === "rejected") {
      fail("VALIDATION_FAILED", `Proposal is already ${proposal.status}`);
    }

    const board = requireEntity(
      await tx.get("boards", proposal.boardId),
      "Board not found",
    );

    const requested = command.operationIds;
    for (const opId of requested) {
      const state = proposal.operationStates.find((s) => s.opId === opId);
      if (!state) {
        fail("VALIDATION_FAILED", `Unknown operation ${opId}`);
      }
      if (state.status === "rejected") {
        fail(
          "PROPOSAL_DEPENDENCY_MISSING",
          `Operation ${opId} was rejected`,
        );
      }
    }

    const closure = expandDependencyClosure(proposal.draft, requested);
    for (const opId of closure) {
      if (!requested.includes(opId)) {
        const state = proposal.operationStates.find((s) => s.opId === opId);
        if (!state || state.status === "pending") {
          fail(
            "PROPOSAL_DEPENDENCY_MISSING",
            `Missing dependency operation ${opId} in selection`,
          );
        }
        if (state.status === "rejected") {
          fail(
            "PROPOSAL_DEPENDENCY_MISSING",
            `Dependency ${opId} was rejected`,
          );
        }
      }
    }

    // Updates are only valid for objects the model actually saw.
    const baseObjectIds = new Set(
      proposal.baseObjectRevisions.map((item) => item.objectId),
    );
    for (const op of proposal.draft.operations) {
      if (!closure.includes(op.opId)) continue;
      if (
        (op.type === "update_object" ||
          op.type === "reclassify_object" ||
          op.type === "append_object_annotation") &&
        !baseObjectIds.has(op.target.objectId)
      ) {
        fail(
          "INVALID_REFERENCE",
          `${op.type} target is outside the proposal context`,
        );
      }
    }

    // A relation update is only valid for relations the model actually saw.
    const baseRelationIds = new Set(
      (proposal.baseRelationRevisions ?? []).map((item) => item.relationId),
    );
    for (const op of proposal.draft.operations) {
      if (
        closure.includes(op.opId) &&
        op.type === "update_relation" &&
        !baseRelationIds.has(op.target.relationId)
      ) {
        fail(
          "INVALID_REFERENCE",
          "update_relation target is outside the proposal context",
        );
      }
    }

    // Stale check for update_relation targets
    for (const base of proposal.baseRelationRevisions ?? []) {
      const opNeeds = proposal.draft.operations.some(
        (op) =>
          closure.includes(op.opId) &&
          op.type === "update_relation" &&
          op.target.relationId === base.relationId,
      );
      if (!opNeeds) continue;
      const relation = await tx.get("relations", base.relationId);
      if (!relation) {
        fail("NOT_FOUND", `Relation ${base.relationId} missing`);
      }
      if (relation.revision !== base.revision) {
        fail(
          "PROPOSAL_STALE",
          `Relation ${base.relationId} changed since proposal`,
        );
      }
    }

    // Stale check for update_object targets
    for (const base of proposal.baseObjectRevisions) {
      const opNeeds = proposal.draft.operations.some(
        (op) =>
          closure.includes(op.opId) &&
          (op.type === "update_object" ||
            op.type === "reclassify_object" ||
            op.type === "append_object_annotation") &&
          op.target.objectId === base.objectId,
      );
      if (!opNeeds) continue;
      const object = await tx.get("objects", base.objectId);
      if (!object) {
        fail("NOT_FOUND", `Object ${base.objectId} missing`);
      }
      if (object.revision !== base.revision) {
        fail("PROPOSAL_STALE", `Object ${base.objectId} changed since proposal`);
      }
    }

    await assertProposalInputDependenciesFresh(tx, proposal);

    const promotionSource = proposal.promotionSource;
    let promotionOutcome: DiscussionOutcome | undefined;
    if (promotionSource) {
      promotionOutcome = requireEntity(
        await tx.get("discussionOutcomes", promotionSource.outcomeId),
        "Promotion outcome not found",
      );
      if (promotionOutcome.discussionId !== proposal.discussionId) {
        fail(
          "INVALID_REFERENCE",
          "Promotion outcome belongs to another discussion",
        );
      }
      if (promotionOutcome.status !== "kept") {
        fail(
          "PROPOSAL_STALE",
          "Promotion outcome is no longer kept",
        );
      }
      if (promotionOutcome.revision !== promotionSource.outcomeRevision) {
        fail(
          "PROPOSAL_STALE",
          "Promotion outcome changed since the proposal",
        );
      }
      const createOp = getOperation(
        proposal.draft,
        promotionSource.createObjectOpId,
      );
      if (!createOp || createOp.type !== "create_object") {
        fail(
          "INVALID_REFERENCE",
          "Promotion create operation not found",
        );
      }
      const placeOp = getOperation(
        proposal.draft,
        promotionSource.placeObjectOpId,
      );
      if (!placeOp || placeOp.type !== "place_object") {
        fail(
          "INVALID_REFERENCE",
          "Promotion place operation not found",
        );
      }
      if (
        placeOp.object.kind !== "new" ||
        placeOp.object.ref !== createOp.ref
      ) {
        fail(
          "INVALID_REFERENCE",
          "Promotion placement does not target the created object",
        );
      }
      if (
        !closure.includes(createOp.opId) ||
        !closure.includes(placeOp.opId)
      ) {
        fail(
          "PROPOSAL_DEPENDENCY_MISSING",
          "Promotion requires create and place operations",
        );
      }
    }

    const objectRefMap = new Map<string, string>();
    const sectionRefMap = new Map<string, string>();
    // Seed from already applied ops
    for (const state of proposal.operationStates) {
      if (state.status === "applied") {
        const op = getOperation(proposal.draft, state.opId);
        const resolvedObjectId =
          state.resolvedObjectId ?? state.resolvedEntityId;
        if (op?.type === "create_object" && resolvedObjectId) {
          objectRefMap.set(op.ref, resolvedObjectId);
        }
        const resolvedSectionId =
          state.resolvedSectionId ?? state.resolvedEntityId;
        if (op?.type === "create_section" && resolvedSectionId) {
          sectionRefMap.set(op.ref, resolvedSectionId);
        }
      }
    }

    const stateById = new Map(
      proposal.operationStates.map((s) => [s.opId, { ...s }]),
    );
    const existingPlacements = await tx.listPlacementsByBoard(board.id);
    const occupied: Rect[] = existingPlacements.map((p) => ({
      x: p.x,
      y: p.y,
      width: p.width,
      height: p.height,
    }));

    let anchorX = 120;
    let anchorY = 120;
    if (existingPlacements.length > 0) {
      const last = existingPlacements[existingPlacements.length - 1]!;
      anchorX = last.x + last.width + 40;
      anchorY = last.y;
    }

    for (const opId of closure) {
      const state = stateById.get(opId)!;
      if (state.status === "applied") continue;
      const op = getOperation(proposal.draft, opId);
      if (!op) fail("VALIDATION_FAILED", `Missing op ${opId}`);

      if (op.type === "create_object") {
        const details = normalizeObjectDetails(
          op.object.type,
          op.object.details as import("../../../domain/knowledge/types.js").KnowledgeObjectDetails | undefined,
        );
        assertObjectDetailsMatchType(op.object.type, details);
        const now = tx.now();
        const id = tx.newId();
        const sources = proposal.operationSources?.[op.opId];
        const origin =
          promotionSource &&
          promotionOutcome &&
          op.opId === promotionSource.createObjectOpId
            ? promotionOutcome.origin
            : ({ type: "ai" } as const);
        const object = {
          id,
          workspaceId: board.workspaceId,
          createdAt: now,
          updatedAt: now,
          revision: tx.newRevision(),
          type: op.object.type,
          title: op.object.title,
          body: { format: "markdown" as const, text: op.object.body },
          details,
          tags: op.object.tags ?? [],
          origin,
          generatedBy: generationFor(proposal, op.opId),
          ...(sources && sources.length > 0 ? { sources } : {}),
          ...(op.object.revisit ? { revisit: op.object.revisit } : {}),
          annotations: [],
        } as KnowledgeObject;
        await tx.add("objects", object);
        objectRefMap.set(op.ref, id);
        stateById.set(opId, {
          ...state,
          status: "applied",
          resolvedEntityId: id,
          resolvedObjectId: id,
          appliedAt: now,
        });
      } else if (op.type === "update_object") {
        const object = requireEntity(
          await tx.get("objects", op.target.objectId),
          "Object not found",
        );
        const nextDetails = normalizeObjectDetails(
          object.type,
          (op.patch.details as
            | import("../../../domain/knowledge/types.js").KnowledgeObjectDetails
            | undefined) ?? object.details,
        );
        assertObjectDetailsMatchType(object.type, nextDetails);
        await tx.put("objects", {
          ...object,
          title: op.patch.title ?? object.title,
          body:
            op.patch.body !== undefined
              ? { format: "markdown", text: op.patch.body }
              : object.body,
          tags: op.patch.tags ?? object.tags,
          details: nextDetails,
          updatedAt: tx.now(),
          revision: tx.newRevision(),
        } as KnowledgeObject);
        stateById.set(opId, {
          ...state,
          status: "applied",
          resolvedObjectId: object.id,
          appliedAt: tx.now(),
        });
      } else if (op.type === "reclassify_object") {
        const object = requireEntity(
          await tx.get("objects", op.target.objectId),
          "Object not found",
        );
        if (object.type === op.targetType) {
          fail("VALIDATION_FAILED", "Object already has the target type");
        }
        const details = defaultDetailsForType(op.targetType);
        assertObjectDetailsMatchType(op.targetType, details);
        const now = tx.now();
        await tx.put("objects", {
          ...object,
          type: op.targetType,
          details,
          updatedAt: now,
          revision: tx.newRevision(),
        } as KnowledgeObject);
        stateById.set(opId, {
          ...state,
          status: "applied",
          resolvedEntityId: object.id,
          resolvedObjectId: object.id,
          appliedAt: now,
        });
      } else if (op.type === "append_object_annotation") {
        const object = requireEntity(
          await tx.get("objects", op.target.objectId),
          "Object not found",
        );
        const now = tx.now();
        const existingAnnotation = resolveObjectAnnotations(object).find(
          (annotation) =>
            annotation.removedAt === undefined &&
            normalizeAnnotationText(annotation.text) ===
              normalizeAnnotationText(op.text),
        );
        if (existingAnnotation) {
          stateById.set(opId, {
            ...state,
            status: "applied",
            resolvedEntityId: existingAnnotation.id,
            resolvedAnnotationId: existingAnnotation.id,
            appliedAt: now,
          });
          continue;
        }
        const sources = proposal.operationSources?.[op.opId];
        const annotation: ObjectAnnotation = {
          id: tx.newId(),
          text: op.text,
          origin: { type: "ai" },
          proposalId: proposal.id,
          generatedBy: generationFor(proposal, op.opId),
          ...(sources && sources.length > 0 ? { sources } : {}),
          createdAt: now,
        };
        await tx.put("objects", {
          ...object,
          annotations: [...resolveObjectAnnotations(object), annotation],
          updatedAt: now,
          revision: tx.newRevision(),
        } as KnowledgeObject);
        stateById.set(opId, {
          ...state,
          status: "applied",
          resolvedEntityId: annotation.id,
          resolvedAnnotationId: annotation.id,
          appliedAt: now,
        });
      } else if (op.type === "update_relation") {
        const relation = requireEntity(
          await tx.get("relations", op.target.relationId),
          "Relation not found",
        );
        if (relation.workspaceId !== board.workspaceId) {
          fail("INVALID_REFERENCE", "Relation workspace mismatch");
        }
        const patch = op.patch;
        if (
          patch.type === undefined &&
          patch.statement === undefined &&
          patch.reviewStatus === undefined
        ) {
          fail("VALIDATION_FAILED", "patch cannot be empty");
        }
        const nextType = patch.type ?? relation.type;
        if (nextType !== relation.type) {
          const duplicate = await tx.findRelation(
            relation.workspaceId,
            relation.sourceObjectId,
            relation.targetObjectId,
            nextType,
          );
          if (duplicate && duplicate.id !== relation.id) {
            fail(
              "DUPLICATE_RELATION",
              "Relation with the same endpoints and type already exists",
            );
          }
        }
        const now = tx.now();
        const next = {
          ...relation,
          type: nextType,
          reviewStatus: patch.reviewStatus ?? relation.reviewStatus,
          updatedAt: now,
          revision: tx.newRevision(),
        };
        if (patch.statement === null) {
          delete next.statement;
        } else if (patch.statement !== undefined) {
          next.statement = patch.statement;
        }
        await tx.put("relations", next);
        stateById.set(opId, {
          ...state,
          status: "applied",
          resolvedEntityId: relation.id,
          resolvedRelationId: relation.id,
          appliedAt: now,
        });
      } else if (op.type === "create_section") {
        const now = tx.now();
        const id = tx.newId();
        const position = findPlacementPosition({
          preferredPosition: { x: anchorX, y: anchorY + 220 },
          size: { width: 480, height: 320 },
          existingRects: occupied,
        });
        await tx.add("sections", {
          id,
          workspaceId: board.workspaceId,
          boardId: board.id,
          title: op.title,
          x: position.x,
          y: position.y,
          width: 480,
          height: 320,
          collapsed: false,
          color: op.color ?? null,
          createdAt: now,
          updatedAt: now,
          revision: tx.newRevision(),
        });
        occupied.push({
          x: position.x,
          y: position.y,
          width: 480,
          height: 320,
        });
        sectionRefMap.set(op.ref, id);
        stateById.set(opId, {
          ...state,
          status: "applied",
          resolvedEntityId: id,
          resolvedSectionId: id,
          appliedAt: now,
        });
      } else if (op.type === "create_relation") {
        const sourceId =
          op.source.kind === "existing"
            ? op.source.objectId
            : objectRefMap.get(op.source.ref);
        const targetId =
          op.target.kind === "existing"
            ? op.target.objectId
            : objectRefMap.get(op.target.ref);
        if (!sourceId || !targetId) {
          fail("INVALID_REFERENCE", "Relation endpoints unresolved");
        }
        if (sourceId === targetId) {
          fail("VALIDATION_FAILED", "Relation source and target cannot match");
        }
        const source = requireEntity(
          await tx.get("objects", sourceId),
          "Source missing",
        );
        const target = requireEntity(
          await tx.get("objects", targetId),
          "Target missing",
        );
        if (
          source.workspaceId !== board.workspaceId ||
          target.workspaceId !== board.workspaceId
        ) {
          fail("INVALID_REFERENCE", "Relation workspace mismatch");
        }
        const dup = await tx.findRelation(
          board.workspaceId,
          sourceId,
          targetId,
          op.relationType,
        );
        if (dup) {
          fail("DUPLICATE_RELATION", "Relation already exists");
        }
        const now = tx.now();
        const id = tx.newId();
        const sources = proposal.operationSources?.[op.opId];
        await tx.add("relations", {
          id,
          workspaceId: board.workspaceId,
          sourceObjectId: sourceId,
          targetObjectId: targetId,
          type: op.relationType,
          ...(op.statement !== undefined ? { statement: op.statement } : {}),
          reviewStatus: "unreviewed",
          origin: { type: "ai" },
          generatedBy: generationFor(proposal, op.opId),
          ...(sources && sources.length > 0 ? { sources } : {}),
          createdAt: now,
          updatedAt: now,
          revision: tx.newRevision(),
        });
        stateById.set(opId, {
          ...state,
          status: "applied",
          resolvedEntityId: id,
          resolvedRelationId: id,
          appliedAt: now,
        });
      } else if (op.type === "place_object") {
        const objectId =
          op.object.kind === "existing"
            ? op.object.objectId
            : objectRefMap.get(op.object.ref);
        if (!objectId) {
          fail("INVALID_REFERENCE", "Place object unresolved");
        }
        requireEntity(await tx.get("objects", objectId), "Object missing");
        const already = (await tx.listPlacementsByBoard(board.id)).find(
          (p) => p.objectId === objectId,
        );
        if (already) {
          // Skip duplicate placement rather than failing entire apply if already there from prior batch
          stateById.set(opId, {
            ...state,
            status: "applied",
            resolvedEntityId: already.id,
            resolvedPlacementId: already.id,
            appliedAt: tx.now(),
          });
          continue;
        }
        let sectionId: string | null = null;
        if (op.section) {
          sectionId =
            op.section.kind === "existing"
              ? op.section.sectionId
              : (sectionRefMap.get(op.section.ref) ?? null);
          if (!sectionId) {
            fail("INVALID_REFERENCE", "Section unresolved");
          }
          const section = requireEntity(
            await tx.get("sections", sectionId),
            "Section missing",
          );
          if (section.boardId !== board.id) {
            fail("INVALID_REFERENCE", "Section board mismatch");
          }
        }
        const size = op.size ?? {
          width: DEFAULT_CARD_WIDTH,
          height: DEFAULT_CARD_HEIGHT,
        };
        const position = findPlacementPosition({
          preferredPosition: op.position ?? { x: anchorX, y: anchorY },
          size,
          existingRects: occupied,
        });
        const now = tx.now();
        const id = tx.newId();
        await tx.add("placements", {
          id,
          workspaceId: board.workspaceId,
          boardId: board.id,
          objectId,
          x: position.x,
          y: position.y,
          width: size.width,
          height: size.height,
          heightMode: "auto",
          sectionId,
          collapsed: false,
          zIndex: 1,
          createdAt: now,
          updatedAt: now,
          revision: tx.newRevision(),
        });
        occupied.push({ ...position, ...size });
        anchorX = position.x + size.width + 40;
        anchorY = position.y;
        stateById.set(opId, {
          ...state,
          status: "applied",
          resolvedEntityId: id,
          resolvedPlacementId: id,
          appliedAt: now,
        });
      }
    }

    if (promotionSource) {
      const createState = stateById.get(promotionSource.createObjectOpId);
      const placeState = stateById.get(promotionSource.placeObjectOpId);
      if (
        createState?.status !== "applied" ||
        placeState?.status !== "applied"
      ) {
        fail(
          "PROPOSAL_DEPENDENCY_MISSING",
          "Promotion requires the create and place operations to be applied together",
        );
      }
      const objectId =
        createState.resolvedObjectId ?? createState.resolvedEntityId;
      if (!objectId) {
        fail(
          "INVALID_REFERENCE",
          "Promotion object was not resolved",
        );
      }
      const currentOutcome = requireEntity(
        await tx.get("discussionOutcomes", promotionSource.outcomeId),
        "Promotion outcome not found",
      );
      if (
        currentOutcome.status !== "kept" ||
        currentOutcome.revision !== promotionSource.outcomeRevision
      ) {
        fail(
          "PROPOSAL_STALE",
          "Promotion outcome changed before the proposal was applied",
        );
      }
      const now = tx.now();
      await tx.put("discussionOutcomes", {
        ...currentOutcome,
        status: "promoted",
        promotedObjectId: objectId,
        promotedAt: now,
        updatedAt: now,
        revision: tx.newRevision(),
      });
    }

    const operationStates = proposal.operationStates.map(
      (s) => stateById.get(s.opId) ?? s,
    );
    const status = computeProposalStatus(operationStates);
    await tx.put("proposals", {
      ...proposal,
      operationStates,
      status,
      updatedAt: tx.now(),
      revision: tx.newRevision(),
    });

    return {
      boardId: board.id,
      result: {
        workspaceId: board.workspaceId,
        proposalId: proposal.id,
        operationIds: closure,
        proposalStatus: status,
      },
    };
  },
};

function normalizeAnnotationText(text: string): string {
  return text.trim().replace(/\s+/g, " ").toLowerCase();
}
