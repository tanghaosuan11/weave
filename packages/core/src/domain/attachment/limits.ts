/** Attachment policy shared by server validation and web UX. */

export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024; // 5 MiB

export const ATTACHMENT_MIME_ALLOWLIST = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "application/pdf",
  "text/plain",
  "text/markdown",
  "application/json",
] as const;

export type AllowedAttachmentMime = (typeof ATTACHMENT_MIME_ALLOWLIST)[number];

export function isAllowedAttachmentMime(mime: string): mime is AllowedAttachmentMime {
  return (ATTACHMENT_MIME_ALLOWLIST as readonly string[]).includes(mime);
}

/** Markdown / body reference protocol — never persist blob: URLs. */
export const ATTACHMENT_URI_PREFIX = "attachment://";

export function attachmentUri(id: string): string {
  return `${ATTACHMENT_URI_PREFIX}${id}`;
}

export function parseAttachmentUri(value: string): string | null {
  if (!value.startsWith(ATTACHMENT_URI_PREFIX)) return null;
  const id = value.slice(ATTACHMENT_URI_PREFIX.length).trim();
  return id.length > 0 ? id : null;
}
