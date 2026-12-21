import { describe, expect, it } from "vitest";
import { createWeavePiModelRuntime } from "./pi-model.js";

describe("Weave Pi model runtime", () => {
  it("registers only the Weave-configured provider and model", async () => {
    const providerId = "weave-test-provider";
    const created = await createWeavePiModelRuntime({
      providerId,
      apiKey: "test-api-key",
      baseUrl: "https://api.example.com/v1",
      model: "weave-test-model",
      contextWindowTokens: 64_000,
      maxOutputTokens: 2048,
    });

    expect(created.providerId).toBe(providerId);
    expect(created.model).toMatchObject({
      id: "weave-test-model",
      provider: providerId,
      api: "openai-completions",
      baseUrl: "https://api.example.com/v1",
      contextWindow: 64_000,
      maxTokens: 2048,
    });
    expect(created.modelRuntime.hasConfiguredAuth(providerId)).toBe(true);
    const auth = await created.modelRuntime.getAuth(created.model);
    expect(auth?.auth.apiKey).toBe("test-api-key");
    expect(created.modelRuntime.getModel(providerId, "other-model")).toBeUndefined();
  });
});
