import type { EntityBase } from "../common/types.js";

export interface Attachment extends EntityBase {
  filename: string;
  mimeType: string;
  size: number;
  /** Binary payload stored by infrastructure (SQLite BLOB / file). */
  data?: Uint8Array;
  checksum?: string;
}
