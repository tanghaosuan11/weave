import { describe, expect, it } from "vitest";
import { AppCommandSchema, CommandRequestSchema } from "./commands.js";

describe("AppCommandSchema", () => {
  it("accepts create_object_and_place", () => {
    const parsed = AppCommandSchema.parse({
      type: "create_object_and_place",
      workspaceId: "11111111-1111-4111-8111-111111111111",
      boardId: "22222222-2222-4222-8222-222222222222",
      input: { type: "note", title: "Hello", body: "world" },
      rect: { x: 10, y: 20, width: 260, height: 160 },
    });
    expect(parsed.type).toBe("create_object_and_place");
  });

  it("rejects unknown command type", () => {
    const result = AppCommandSchema.safeParse({
      type: "drop_database",
      workspaceId: "11111111-1111-4111-8111-111111111111",
    });
    expect(result.success).toBe(false);
  });

  it("rejects empty update patch", () => {
    const result = AppCommandSchema.safeParse({
      type: "update_object",
      objectId: "11111111-1111-4111-8111-111111111111",
      expectedRevision: "rev",
      patch: {},
    });
    expect(result.success).toBe(false);
  });

  it("accepts command request envelope", () => {
    const parsed = CommandRequestSchema.parse({
      command: {
        type: "create_board",
        workspaceId: "11111111-1111-4111-8111-111111111111",
        title: "Board",
      },
    });
    expect(parsed.command.type).toBe("create_board");
  });
});
