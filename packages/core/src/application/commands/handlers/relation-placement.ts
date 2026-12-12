import type { CommandHandler } from "../handler.js";
import type {
  CreateRelationCommand,
  UpdateRelationCommand,
  DeleteRelationCommand,
  PlaceObjectCommand,
  MovePlacementCommand,
  MovePlacementsCommand,
  ResizePlacementCommand,
  AssignPlacementToSectionCommand,
  RemovePlacementCommand,
} from "../types.js";
import { assertRevision, fail, requireEntity } from "../errors.js";
import {
  DEFAULT_CARD_HEIGHT,
  DEFAULT_CARD_WIDTH,
  MAX_CARD_HEIGHT,
  MAX_CARD_WIDTH,
  MIN_CARD_HEIGHT,
  MIN_CARD_WIDTH,
} from "../../../domain/board/types.js";

export const createRelationHandler: CommandHandler<CreateRelationCommand> = {
  type: "create_relation",
  tables: ["objects", "relations"],
  undoable: true,
  async handle(command, tx) {
    if (command.sourceObjectId === command.targetObjectId) {
      fail("VALIDATION_FAILED", "Relation source and target cannot be the same");
    }
    const source = requireEntity(
      await tx.get("objects", command.sourceObjectId),
      "Source object not found",
    );
    const target = requireEntity(
      await tx.get("objects", command.targetObjectId),
      "Target object not found",
    );
    if (
      source.workspaceId !== command.workspaceId ||
      target.workspaceId !== command.workspaceId
    ) {
      fail("INVALID_REFERENCE", "Objects must belong to the workspace");
    }
    const existing = await tx.findRelation(
      command.workspaceId,
      command.sourceObjectId,
      command.targetObjectId,
      command.relationType,
    );
    if (existing) {
      fail("DUPLICATE_RELATION", "Relation already exists");
    }
    const now = tx.now();
    const id = tx.newId();
    await tx.add("relations", {
      id,
      workspaceId: command.workspaceId,
      sourceObjectId: command.sourceObjectId,
      targetObjectId: command.targetObjectId,
      type: command.relationType,
      ...(command.statement !== undefined ? { statement: command.statement } : {}),
      reviewStatus: command.reviewStatus ?? "unreviewed",
      origin: { type: "user" },
      createdAt: now,
      updatedAt: now,
      revision: tx.newRevision(),
    });
    return {
      boardId: null,
      result: { relationId: id, workspaceId: command.workspaceId },
    };
  },
};

export const updateRelationHandler: CommandHandler<UpdateRelationCommand> = {
  type: "update_relation",
  tables: ["relations"],
  undoable: true,
  async handle(command, tx) {
    const relation = requireEntity(
      await tx.get("relations", command.relationId),
      "Relation not found",
    );
    assertRevision(command.expectedRevision, relation.revision, "relation");
    const patch = command.patch;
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
    const next = {
      ...relation,
      type: nextType,
      reviewStatus: patch.reviewStatus ?? relation.reviewStatus,
      updatedAt: tx.now(),
      revision: tx.newRevision(),
    };
    if (patch.statement === null) {
      delete next.statement;
    } else if (patch.statement !== undefined) {
      next.statement = patch.statement;
    }
    await tx.put("relations", next);
    return {
      boardId: null,
      result: { workspaceId: relation.workspaceId },
    };
  },
};

export const deleteRelationHandler: CommandHandler<DeleteRelationCommand> = {
  type: "delete_relation",
  tables: ["relations"],
  undoable: true,
  async handle(command, tx) {
    const relation = requireEntity(
      await tx.get("relations", command.relationId),
      "Relation not found",
    );
    assertRevision(command.expectedRevision, relation.revision, "relation");
    await tx.delete("relations", relation.id);
    return {
      boardId: null,
      result: { workspaceId: relation.workspaceId },
    };
  },
};

export const placeObjectHandler: CommandHandler<PlaceObjectCommand> = {
  type: "place_object",
  tables: ["boards", "objects", "placements", "sections"],
  undoable: true,
  async handle(command, tx) {
    const board = requireEntity(
      await tx.get("boards", command.boardId),
      "Board not found",
    );
    const object = requireEntity(
      await tx.get("objects", command.objectId),
      "Object not found",
    );
    if (object.workspaceId !== board.workspaceId) {
      fail("INVALID_REFERENCE", "Object workspace mismatch");
    }
    const existing = (await tx.listPlacementsByBoard(board.id)).find(
      (p) => p.objectId === object.id,
    );
    if (existing) {
      fail("DUPLICATE_PLACEMENT", "Object already placed on this board");
    }
    const sectionId = command.sectionId ?? null;
    if (sectionId) {
      const section = requireEntity(
        await tx.get("sections", sectionId),
        "Section not found",
      );
      if (section.boardId !== board.id) {
        fail("INVALID_REFERENCE", "Section is not on this board");
      }
    }
    const now = tx.now();
    const id = tx.newId();
    await tx.add("placements", {
      id,
      workspaceId: board.workspaceId,
      boardId: board.id,
      objectId: object.id,
      x: command.rect.x,
      y: command.rect.y,
      width: command.rect.width || DEFAULT_CARD_WIDTH,
      height: command.rect.height || DEFAULT_CARD_HEIGHT,
      heightMode: "auto",
      sectionId,
      collapsed: false,
      zIndex: 1,
      createdAt: now,
      updatedAt: now,
      revision: tx.newRevision(),
    });
    return {
      boardId: board.id,
      result: { placementId: id, workspaceId: board.workspaceId },
    };
  },
};

export const movePlacementHandler: CommandHandler<MovePlacementCommand> = {
  type: "move_placement",
  tables: ["placements"],
  undoable: true,
  async handle(command, tx) {
    const placement = requireEntity(
      await tx.get("placements", command.placementId),
      "Placement not found",
    );
    assertRevision(command.expectedRevision, placement.revision, "placement");
    const revision = tx.newRevision();
    await tx.put("placements", {
      ...placement,
      x: command.position.x,
      y: command.position.y,
      updatedAt: tx.now(),
      revision,
    });
    return {
      boardId: placement.boardId,
      result: {
        workspaceId: placement.workspaceId,
        placementId: placement.id,
        revision,
      },
    };
  },
};

export const movePlacementsHandler: CommandHandler<MovePlacementsCommand> = {
  type: "move_placements",
  tables: ["placements"],
  undoable: true,
  async handle(command, tx) {
    if (command.moves.length === 0) {
      fail("VALIDATION_FAILED", "moves cannot be empty");
    }
    let boardId: string | null = null;
    let workspaceId: string | null = null;
    for (const move of command.moves) {
      const placement = requireEntity(
        await tx.get("placements", move.placementId),
        "Placement not found",
      );
      assertRevision(move.expectedRevision, placement.revision, "placement");
      boardId = placement.boardId;
      workspaceId = placement.workspaceId;
      await tx.put("placements", {
        ...placement,
        x: move.position.x,
        y: move.position.y,
        updatedAt: tx.now(),
        revision: tx.newRevision(),
      });
    }
    return {
      boardId,
      result: { workspaceId: workspaceId ?? "unknown-workspace" },
    };
  },
};

export const resizePlacementHandler: CommandHandler<ResizePlacementCommand> = {
  type: "resize_placement",
  tables: ["placements"],
  undoable: true,
  async handle(command, tx) {
    const placement = requireEntity(
      await tx.get("placements", command.placementId),
      "Placement not found",
    );
    assertRevision(command.expectedRevision, placement.revision, "placement");
    const { x, y, width, height } = command.rect;
    if (
      width < MIN_CARD_WIDTH ||
      height < MIN_CARD_HEIGHT ||
      width > MAX_CARD_WIDTH ||
      height > MAX_CARD_HEIGHT
    ) {
      fail("VALIDATION_FAILED", "Size out of allowed range");
    }
    const revision = tx.newRevision();
    await tx.put("placements", {
      ...placement,
      x,
      y,
      width,
      height,
      heightMode: command.heightMode,
      updatedAt: tx.now(),
      revision,
    });
    return {
      boardId: placement.boardId,
      result: {
        workspaceId: placement.workspaceId,
        placementId: placement.id,
        revision,
      },
    };
  },
};

export const assignPlacementToSectionHandler: CommandHandler<AssignPlacementToSectionCommand> =
  {
    type: "assign_placement_to_section",
    tables: ["placements", "sections"],
    undoable: true,
    async handle(command, tx) {
      const placement = requireEntity(
        await tx.get("placements", command.placementId),
        "Placement not found",
      );
      assertRevision(command.expectedRevision, placement.revision, "placement");
      if (command.sectionId) {
        const section = requireEntity(
          await tx.get("sections", command.sectionId),
          "Section not found",
        );
        if (section.boardId !== placement.boardId) {
          fail("INVALID_REFERENCE", "Section is not on this board");
        }
      }
      const revision = tx.newRevision();
      await tx.put("placements", {
        ...placement,
        sectionId: command.sectionId,
        updatedAt: tx.now(),
        revision,
      });
      return {
        boardId: placement.boardId,
        result: {
          workspaceId: placement.workspaceId,
          placementId: placement.id,
          revision,
          sectionId: command.sectionId,
        },
      };
    },
  };

export const removePlacementHandler: CommandHandler<RemovePlacementCommand> = {
  type: "remove_placement",
  tables: ["placements"],
  undoable: true,
  async handle(command, tx) {
    const placement = requireEntity(
      await tx.get("placements", command.placementId),
      "Placement not found",
    );
    assertRevision(command.expectedRevision, placement.revision, "placement");
    await tx.delete("placements", placement.id);
    return {
      boardId: placement.boardId,
      result: { workspaceId: placement.workspaceId },
    };
  },
};
