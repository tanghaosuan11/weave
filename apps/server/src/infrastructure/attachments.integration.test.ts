import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { MAX_ATTACHMENT_BYTES } from "@thinking/core";
import { openDatabase } from "./db/client.js";
import { createAttachmentStore } from "./attachments.js";

describe("AttachmentStore", () => {
  it("stores and retrieves bytes with metadata", () => {
    const { sqlite, db } = openDatabase(":memory:");
    const store = createAttachmentStore(db);
    const workspaceId = randomUUID();
    const bytes = Buffer.from("hello weave", "utf8");

    const meta = store.create({
      workspaceId,
      filename: "note.txt",
      mimeType: "text/plain",
      bytes,
    });

    expect(meta.size).toBe(bytes.byteLength);
    expect(meta.checksum).toMatch(/^[a-f0-9]{64}$/);

    const content = store.getContent(meta.id);
    expect(content?.bytes.equals(bytes)).toBe(true);
    expect(store.list(workspaceId)).toHaveLength(1);

    expect(store.delete(meta.id)).toBe(true);
    expect(store.getMeta(meta.id)).toBeNull();
    sqlite.close();
  });

  it("rejects oversized and disallowed mime types", () => {
    const { sqlite, db } = openDatabase(":memory:");
    const store = createAttachmentStore(db);
    const workspaceId = randomUUID();

    expect(() =>
      store.create({
        workspaceId,
        filename: "x.exe",
        mimeType: "application/x-msdownload",
        bytes: Buffer.from("x"),
      }),
    ).toThrow(/MIME/);

    expect(() =>
      store.create({
        workspaceId,
        filename: "big.bin",
        mimeType: "text/plain",
        bytes: Buffer.alloc(MAX_ATTACHMENT_BYTES + 1),
      }),
    ).toThrow(/exceeds/);

    sqlite.close();
  });
});
