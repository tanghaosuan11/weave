import { describe, expect, it } from "vitest";
import {
  attachmentUri,
  isAllowedAttachmentMime,
  parseAttachmentUri,
} from "./limits.js";

describe("attachment limits", () => {
  it("allowlists known mime types", () => {
    expect(isAllowedAttachmentMime("image/png")).toBe(true);
    expect(isAllowedAttachmentMime("application/x-msdownload")).toBe(false);
  });

  it("round-trips attachment URIs", () => {
    const id = "11111111-1111-4111-8111-111111111111";
    expect(parseAttachmentUri(attachmentUri(id))).toBe(id);
    expect(parseAttachmentUri("blob:http://localhost/x")).toBeNull();
  });
});
