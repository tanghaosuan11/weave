import { describe, expect, it } from "vitest";
import { aiErrorKey } from "./ai-error";

describe("aiErrorKey", () => {
  it("maps known gateway codes to localized keys", () => {
    expect(aiErrorKey("NETWORK_ERROR")).toBe("aiError.network");
    expect(aiErrorKey("PROVIDER_ERROR")).toBe("aiError.provider");
    expect(aiErrorKey("INVALID_MODEL_OUTPUT")).toBe("aiError.invalidOutput");
  });

  it("falls back for unknown codes", () => {
    expect(aiErrorKey("SOMETHING_NEW")).toBe("aiError.generic");
  });
});
