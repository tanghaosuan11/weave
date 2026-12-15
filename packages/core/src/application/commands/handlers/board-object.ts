import type { CommandHandler } from "../handler.js";
import type {
  CreateBoardCommand,
  UpdateBoardCommand,
  CreateObjectCommand,
  CreateObjectAndPlaceCommand,
  UpdateObjectCommand,
  ReclassifyObjectCommand,
  DeleteObjectCommand,
} from "../types.js";
import { assertRevision, fail, requireEntity } from "../errors.js";
import {
  assertObjectDetailsMatchType,
  defaultDetailsForType,
  normalizeObjectDetails,
} from "../../../domain/knowledge/types.js";
import type {
  KnowledgeObject,
  KnowledgeObjectDetails,
} from "../../../domain/knowledge/types.js";
import {
  DEFAULT_CARD_HEIGHT,
  DEFAULT_CARD_WIDTH,
} from "../../../domain/board/types.js";
import { validateKnowledgeSources } from "../../provenance/source-validation.js";

export const createBoardHandler: CommandHandler<CreateBoardCommand> = {
  type: "create_board",
  tables: ["workspaces", "boards"],
  undoable: true,
  async handle(command, tx) {
    const workspace = requireEntity(
      await tx.get("workspaces", command.workspaceId),
      "Workspace not found",
    );
    const now = tx.now();
    const id = tx.newId();
    await tx.add("boards", {
      id,
      workspaceId: workspace.id,
      title: command.title.trim() || "Untitled Board",
      createdAt: now,
      updatedAt: now,
      revision: tx.newRevision(),
    });
    return {
      boardId: id,
      result: { boardId: id, workspaceId: workspace.id },
    };
  },
};

export const updateBoardHandler: CommandHandler<UpdateBoardCommand> = {
  type: "update_board",
  tables: ["boards"],
  undoable: true,
  async handle(command, tx) {
    const board = requireEntity(
      await tx.get("boards", command.boardId),
      "Board not found",
    );
    assertRevision(command.expectedRevision, board.revision, "board");
    if (!command.patch.title && command.patch.description === undefined) {
      fail("VALIDATION_FAILED", "patch cannot be empty");
    }
    await tx.put("boards", {
      ...board,
      title: command.patch.title?.trim() ?? board.title,
      ...(command.patch.description !== undefined
        ? { description: command.patch.description }
        : {}),
      updatedAt: tx.now(),
      revision: tx.newRevision(),
    });
    return {
      boardId: board.id,
      result: { workspaceId: board.workspaceId },
    };
  },
};

function buildObject(
  tx: import("../../ports/transaction.js").TransactionContext,
  workspaceId: string,
  input: CreateObjectCommand["input"],
  origin: import("../../../domain/common/types.js").Actor,
): KnowledgeObject {
  const details = normalizeObjectDetails(input.type, input.details);
  assertObjectDetailsMatchType(input.type, details);
  const now = tx.now();
  const base = {
    id: tx.newId(),
    workspaceId,
    createdAt: now,
    updatedAt: now,
    revision: tx.newRevision(),
    title: input.title.trim(),
    body: { format: "markdown" as const, text: input.body ?? "" },
    tags: input.tags ?? [],
    origin,
    annotations: [],
    ...(input.sources && input.sources.length > 0
      ? { sources: input.sources }
      : {}),
  };
  // Keep the normalized details for every typed object. The previous
  // implementation only preserved evidence and silently dropped question /
  // hypothesis / conclusion / counterargument status on user-created cards.
  switch (input.type) {
    case "evidence":
      return {
        ...base,
        type: "evidence",
        details: details as Extract<KnowledgeObjectDetails, { kind: "evidence" }>,
      };
    case "question":
      return {
        ...base,
        type: "question",
        details: details as Extract<KnowledgeObjectDetails, { kind: "question" }>,
      };
    case "hypothesis":
      return {
        ...base,
        type: "hypothesis",
        details: details as Extract<
          KnowledgeObjectDetails,
          { kind: "hypothesis" }
        >,
      };
    case "conclusion":
      return {
        ...base,
        type: "conclusion",
        details: details as Extract<
          KnowledgeObjectDetails,
          { kind: "conclusion" }
        >,
      };
    case "counterargument":
      return {
        ...base,
        type: "counterargument",
        details: details as Extract<
          KnowledgeObjectDetails,
          { kind: "counterargument" }
        >,
      };
    case "note":
    case "claim":
    case "fact":
      return {
        ...base,
        type: input.type,
        details: { kind: "none" },
      };
  }
}

export const createObjectHandler: CommandHandler<CreateObjectCommand> = {
  type: "create_object",
  tables: ["workspaces", "discussions", "messages", "objects"],
  undoable: true,
  async handle(command, tx) {
    requireEntity(
      await tx.get("workspaces", command.workspaceId),
      "Workspace not found",
    );
    if (!command.input.title.trim()) {
      fail("VALIDATION_FAILED", "title is required");
    }
    const sources = await validateKnowledgeSources(
      tx,
      command.input.sources,
      { workspaceId: command.workspaceId },
    );
    const object = buildObject(
      tx,
      command.workspaceId,
      { ...command.input, sources },
      {
        type: "user",
      },
    );
    await tx.add("objects", object);
    return {
      boardId: null,
      result: { objectId: object.id, workspaceId: command.workspaceId },
    };
  },
};

export const createObjectAndPlaceHandler: CommandHandler<CreateObjectAndPlaceCommand> =
  {
    type: "create_object_and_place",
    tables: [
      "workspaces",
      "boards",
      "discussions",
      "messages",
      "objects",
      "placements",
      "sections",
    ],
    undoable: true,
    async handle(command, tx) {
      const board = requireEntity(
        await tx.get("boards", command.boardId),
        "Board not found",
      );
      if (board.workspaceId !== command.workspaceId) {
        fail("INVALID_REFERENCE", "Board workspace mismatch");
      }
      if (!command.input.title.trim()) {
        fail("VALIDATION_FAILED", "title is required");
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
      const sources = await validateKnowledgeSources(
        tx,
        command.input.sources,
        { workspaceId: command.workspaceId, boardId: board.id },
      );
      const object = buildObject(
        tx,
        command.workspaceId,
        { ...command.input, sources },
        {
          type: "user",
        },
      );
      await tx.add("objects", object);
      const placementId = tx.newId();
      const now = tx.now();
      await tx.add("placements", {
        id: placementId,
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
        result: {
          objectId: object.id,
          placementId,
          workspaceId: board.workspaceId,
        },
      };
    },
  };

export const updateObjectHandler: CommandHandler<UpdateObjectCommand> = {
  type: "update_object",
  tables: ["objects"],
  undoable: true,
  async handle(command, tx) {
    const object = requireEntity(
      await tx.get("objects", command.objectId),
      "Object not found",
    );
    assertRevision(command.expectedRevision, object.revision, "object");
    const patch = command.patch;
    if (
      patch.title === undefined &&
      patch.body === undefined &&
      patch.tags === undefined &&
      patch.details === undefined &&
      patch.revisit === undefined
    ) {
      fail("VALIDATION_FAILED", "patch cannot be empty");
    }
    const nextDetails = normalizeObjectDetails(
      object.type,
      patch.details ?? object.details,
    );
    assertObjectDetailsMatchType(object.type, nextDetails);
    const nextRevisit =
      patch.revisit === null
        ? undefined
        : patch.revisit ?? object.revisit;
    const { revisit: _existingRevisit, ...objectBase } = object;
    await tx.put("objects", {
      ...objectBase,
      title: patch.title?.trim() ?? object.title,
      body: patch.body ?? object.body,
      tags: patch.tags ?? object.tags,
      details: nextDetails,
      ...(nextRevisit !== undefined ? { revisit: nextRevisit } : {}),
      updatedAt: tx.now(),
      revision: tx.newRevision(),
    } as KnowledgeObject);
    return {
      boardId: null,
      result: { objectId: object.id, workspaceId: object.workspaceId },
    };
  },
};

export const reclassifyObjectHandler: CommandHandler<ReclassifyObjectCommand> =
  {
    type: "reclassify_object",
    tables: ["objects"],
    undoable: true,
    async handle(command, tx) {
      const object = requireEntity(
        await tx.get("objects", command.objectId),
        "Object not found",
      );
      assertRevision(command.expectedRevision, object.revision, "object");
      if (object.type === command.targetType) {
        fail("VALIDATION_FAILED", "Object already has the target type");
      }
      const details = defaultDetailsForType(command.targetType);
      assertObjectDetailsMatchType(command.targetType, details);
      await tx.put("objects", {
        ...object,
        type: command.targetType,
        details,
        updatedAt: tx.now(),
        revision: tx.newRevision(),
      } as KnowledgeObject);
      return {
        boardId: null,
        result: {
          workspaceId: object.workspaceId,
          objectId: object.id,
        },
      };
    },
  };

export const deleteObjectHandler: CommandHandler<DeleteObjectCommand> = {
  type: "delete_object",
  tables: ["objects", "placements", "relations"],
  undoable: true,
  async handle(command, tx) {
    if (command.confirmed !== true) {
      fail("VALIDATION_FAILED", "delete_object requires confirmed=true");
    }
    const object = requireEntity(
      await tx.get("objects", command.objectId),
      "Object not found",
    );
    assertRevision(command.expectedRevision, object.revision, "object");
    const placements = await tx.listPlacementsByObject(object.id);
    for (const placement of placements) {
      await tx.delete("placements", placement.id);
    }
    const relations = await tx.listRelationsByObject(object.id);
    for (const relation of relations) {
      await tx.delete("relations", relation.id);
    }
    await tx.delete("objects", object.id);
    return {
      boardId: placements[0]?.boardId ?? null,
      result: { workspaceId: object.workspaceId },
    };
  },
};
