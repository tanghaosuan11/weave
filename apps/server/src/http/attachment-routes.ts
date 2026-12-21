import { Hono } from "hono";
import { z } from "zod";
import { idSchema } from "@thinking/core";
import type { AttachmentStore } from "../infrastructure/attachments.js";
import type { WriteCoordinator } from "../infrastructure/db/write-coordinator.js";

const uploadJsonSchema = z.strictObject({
  workspaceId: idSchema,
  filename: z.string().trim().min(1).max(180),
  mimeType: z.string().trim().min(1).max(120),
  /** Base64 without data-URL prefix. */
  dataBase64: z.string().min(1).max(7_000_000),
});

export function createAttachmentRoutes(
  store: AttachmentStore,
  coordinator?: WriteCoordinator,
) {
  const app = new Hono();

  app.get("/", (c) => {
    const workspaceId = c.req.query("workspaceId");
    if (!workspaceId) {
      return c.json(
        { code: "VALIDATION_FAILED", message: "workspaceId required" },
        400,
      );
    }
    return c.json(store.list(workspaceId));
  });

  app.get("/:id", (c) => {
    const meta = store.getMeta(c.req.param("id"));
    if (!meta) return c.json({ code: "NOT_FOUND" }, 404);
    return c.json(meta);
  });

  app.get("/:id/content", (c) => {
    const content = store.getContent(c.req.param("id"));
    if (!content) return c.json({ code: "NOT_FOUND" }, 404);
    return new Response(new Uint8Array(content.bytes), {
      status: 200,
      headers: {
        "Content-Type": content.meta.mimeType,
        "Content-Length": String(content.bytes.byteLength),
        "Content-Disposition": `inline; filename="${content.meta.filename}"`,
        "Cache-Control": "private, max-age=3600",
      },
    });
  });

  app.post("/", async (c) => {
    const json = await c.req.json();
    const parsed = uploadJsonSchema.safeParse(json);
    if (!parsed.success) {
      return c.json(
        {
          code: "VALIDATION_FAILED",
          message: parsed.error.message,
        },
        400,
      );
    }
    let bytes: Buffer;
    try {
      bytes = Buffer.from(parsed.data.dataBase64, "base64");
    } catch {
      return c.json(
        { code: "VALIDATION_FAILED", message: "Invalid base64 payload" },
        400,
      );
    }
    try {
      const create = () =>
        store.create({
          workspaceId: parsed.data.workspaceId,
          filename: parsed.data.filename,
          mimeType: parsed.data.mimeType,
          bytes,
        });
      const meta = coordinator
        ? await coordinator.runExclusive(create)
        : create();
      return c.json(meta, 201);
    } catch (error) {
      const code =
        error && typeof error === "object" && "code" in error
          ? String((error as { code: string }).code)
          : "INTERNAL_ERROR";
      const message = error instanceof Error ? error.message : "Upload failed";
      const status = code === "VALIDATION_FAILED" ? 400 : 500;
      return c.json({ code, message }, status);
    }
  });

  app.delete("/:id", async (c) => {
    const id = c.req.param("id");
    const remove = () => store.delete(id);
    const ok = coordinator
      ? await coordinator.runExclusive(remove)
      : remove();
    if (!ok) return c.json({ code: "NOT_FOUND" }, 404);
    return c.json({ ok: true });
  });

  return app;
}
