import type { CommandHandler } from "../handler.js";
import type {
  CreateSectionCommand,
  UpdateSectionCommand,
  MoveSectionCommand,
  DeleteSectionCommand,
} from "../types.js";
import { assertRevision, fail, requireEntity } from "../errors.js";

export const createSectionHandler: CommandHandler<CreateSectionCommand> = {
  type: "create_section",
  tables: ["boards", "sections"],
  undoable: true,
  async handle(command, tx) {
    const board = requireEntity(
      await tx.get("boards", command.boardId),
      "Board not found",
    );
    const now = tx.now();
    const id = tx.newId();
    await tx.add("sections", {
      id,
      workspaceId: board.workspaceId,
      boardId: board.id,
      title: command.title.trim() || "Section",
      x: command.rect.x,
      y: command.rect.y,
      width: command.rect.width,
      height: command.rect.height,
      collapsed: false,
      color: command.color ?? null,
      createdAt: now,
      updatedAt: now,
      revision: tx.newRevision(),
    });
    return {
      boardId: board.id,
      result: { sectionId: id, workspaceId: board.workspaceId },
    };
  },
};

export const updateSectionHandler: CommandHandler<UpdateSectionCommand> = {
  type: "update_section",
  tables: ["sections"],
  undoable: true,
  async handle(command, tx) {
    const section = requireEntity(
      await tx.get("sections", command.sectionId),
      "Section not found",
    );
    assertRevision(command.expectedRevision, section.revision, "section");
    const patch = command.patch;
    if (
      patch.title === undefined &&
      patch.color === undefined &&
      patch.collapsed === undefined &&
      patch.width === undefined &&
      patch.height === undefined
    ) {
      fail("VALIDATION_FAILED", "patch cannot be empty");
    }
    await tx.put("sections", {
      ...section,
      title: patch.title?.trim() ?? section.title,
      color: patch.color === undefined ? section.color : patch.color,
      collapsed: patch.collapsed ?? section.collapsed,
      width: patch.width ?? section.width,
      height: patch.height ?? section.height,
      updatedAt: tx.now(),
      revision: tx.newRevision(),
    });
    return {
      boardId: section.boardId,
      result: { workspaceId: section.workspaceId },
    };
  },
};

export const moveSectionHandler: CommandHandler<MoveSectionCommand> = {
  type: "move_section",
  tables: ["sections", "placements"],
  undoable: true,
  async handle(command, tx) {
    const section = requireEntity(
      await tx.get("sections", command.sectionId),
      "Section not found",
    );
    assertRevision(command.expectedRevision, section.revision, "section");
    const dx = command.position.x - section.x;
    const dy = command.position.y - section.y;
    await tx.put("sections", {
      ...section,
      x: command.position.x,
      y: command.position.y,
      updatedAt: tx.now(),
      revision: tx.newRevision(),
    });
    const children = await tx.listPlacementsBySection(section.id);
    for (const placement of children) {
      await tx.put("placements", {
        ...placement,
        x: placement.x + dx,
        y: placement.y + dy,
        updatedAt: tx.now(),
        revision: tx.newRevision(),
      });
    }
    return {
      boardId: section.boardId,
      result: { workspaceId: section.workspaceId },
    };
  },
};

export const deleteSectionHandler: CommandHandler<DeleteSectionCommand> = {
  type: "delete_section",
  tables: ["sections", "placements"],
  undoable: true,
  async handle(command, tx) {
    const section = requireEntity(
      await tx.get("sections", command.sectionId),
      "Section not found",
    );
    assertRevision(command.expectedRevision, section.revision, "section");
    const children = await tx.listPlacementsBySection(section.id);
    for (const placement of children) {
      await tx.put("placements", {
        ...placement,
        sectionId: null,
        updatedAt: tx.now(),
        revision: tx.newRevision(),
      });
    }
    await tx.delete("sections", section.id);
    return {
      boardId: section.boardId,
      result: { workspaceId: section.workspaceId },
    };
  },
};
