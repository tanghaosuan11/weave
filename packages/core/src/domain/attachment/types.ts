import type { EntityBase } from "../common/types.js";

/** Metadata persisted in payload JSON; binary lives in infrastructure BLOB column. */
export interface Attachment extends EntityBase {
  filename: string;
  mimeType: string;
  size: number;
  checksum?: string;
}

export type AttachmentMeta = Omit<Attachment, never>;
