import { createHash, randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import {
  MAX_ATTACHMENT_BYTES,
  isAllowedAttachmentMime,
  type Attachment,
} from "@thinking/core";
import type { AppDb } from "./db/client.js";
import * as tables from "./db/schema.js";

export interface CreateAttachmentInput {
  workspaceId: string;
  filename: string;
  mimeType: string;
  bytes: Buffer;
}

export function createAttachmentStore(db: AppDb, readDb: AppDb = db) {
  return {
    create(input: CreateAttachmentInput): Attachment {
      if (!isAllowedAttachmentMime(input.mimeType)) {
        throw Object.assign(new Error("MIME type not allowed"), {
          code: "VALIDATION_FAILED",
        });
      }
      if (input.bytes.byteLength === 0) {
        throw Object.assign(new Error("Empty attachment"), {
          code: "VALIDATION_FAILED",
        });
      }
      if (input.bytes.byteLength > MAX_ATTACHMENT_BYTES) {
        throw Object.assign(
          new Error(`Attachment exceeds ${MAX_ATTACHMENT_BYTES} bytes`),
          { code: "VALIDATION_FAILED" },
        );
      }

      const now = Date.now();
      const id = randomUUID();
      const checksum = createHash("sha256").update(input.bytes).digest("hex");
      const attachment: Attachment = {
        id,
        workspaceId: input.workspaceId,
        filename: sanitizeFilename(input.filename),
        mimeType: input.mimeType,
        size: input.bytes.byteLength,
        checksum,
        createdAt: now,
        updatedAt: now,
        revision: randomUUID(),
      };

      db.insert(tables.attachments)
        .values({
          id: attachment.id,
          workspaceId: attachment.workspaceId,
          mimeType: attachment.mimeType,
          createdAt: attachment.createdAt,
          payload: JSON.stringify(attachment),
          bytes: input.bytes,
        })
        .run();

      return attachment;
    },

    getMeta(id: string): Attachment | null {
      const row = db
        .select()
        .from(tables.attachments)
        .where(eq(tables.attachments.id, id))
        .get();
      return row ? (JSON.parse(row.payload) as Attachment) : null;
    },

    getContent(id: string): { meta: Attachment; bytes: Buffer } | null {
      const row = db
        .select()
        .from(tables.attachments)
        .where(eq(tables.attachments.id, id))
        .get();
      if (!row || !row.bytes) return null;
      return {
        meta: JSON.parse(row.payload) as Attachment,
        bytes: Buffer.from(row.bytes),
      };
    },

    list(workspaceId: string): Attachment[] {
      return db
        .select()
        .from(tables.attachments)
        .where(eq(tables.attachments.workspaceId, workspaceId))
        .all()
        .map((row) => JSON.parse(row.payload) as Attachment);
    },

    delete(id: string): boolean {
      const result = db
        .delete(tables.attachments)
        .where(eq(tables.attachments.id, id))
        .run();
      return result.changes > 0;
    },
  };
}

export type AttachmentStore = ReturnType<typeof createAttachmentStore>;

function sanitizeFilename(name: string): string {
  const trimmed = name.trim().replace(/[/\\]/g, "_").slice(0, 180);
  return trimmed.length > 0 ? trimmed : "file";
}
