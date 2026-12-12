import {
  MAX_ATTACHMENT_BYTES,
  attachmentUri,
  isAllowedAttachmentMime,
  parseAttachmentUri,
  type Attachment,
} from "@thinking/core";
import { api } from "../../../infrastructure/http/api";

/**
 * Web Attachment Port — upload + resolve attachment:// URIs.
 * Keeps blob: URLs out of persisted Markdown.
 */
export interface AttachmentPort {
  upload(file: File, workspaceId: string): Promise<Attachment>;
  resolveContentUrl(uriOrId: string): string | null;
  toMarkdownRef(attachment: Attachment): string;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Failed to read file"));
    reader.onload = () => {
      const result = String(reader.result ?? "");
      const comma = result.indexOf(",");
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.readAsDataURL(file);
  });
}

export const httpAttachmentPort: AttachmentPort = {
  async upload(file, workspaceId) {
    if (!isAllowedAttachmentMime(file.type || "application/octet-stream")) {
      throw new Error(`MIME type not allowed: ${file.type || "(empty)"}`);
    }
    if (file.size > MAX_ATTACHMENT_BYTES) {
      throw new Error(`File exceeds ${MAX_ATTACHMENT_BYTES} bytes`);
    }
    const dataBase64 = await fileToBase64(file);
    return api.uploadAttachment({
      workspaceId,
      filename: file.name,
      mimeType: file.type || "application/octet-stream",
      dataBase64,
    });
  },

  resolveContentUrl(uriOrId) {
    const id = parseAttachmentUri(uriOrId) ?? (/^[0-9a-f-]{36}$/i.test(uriOrId) ? uriOrId : null);
    if (!id) return null;
    return api.attachmentContentUrl(id);
  },

  toMarkdownRef(attachment) {
    const uri = attachmentUri(attachment.id);
    if (attachment.mimeType.startsWith("image/")) {
      return `![${attachment.filename}](${uri})`;
    }
    return `[${attachment.filename}](${uri})`;
  },
};
