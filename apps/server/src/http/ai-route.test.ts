import { describe, expect, it } from "vitest";
import { ProviderTimeoutError } from "../ai/provider/openai-compatible.js";
import { createAiRoutes } from "./ai-route.js";

const request = {
  requestId: "request-1",
  decisionId: "11111111-1111-4111-8111-111111111111",
  expectedFrameRevision: "frame-1",
};

describe("createAiRoutes", () => {
  it("returns 504 TIMEOUT when the provider times out", async () => {
    const app = createAiRoutes(
      {} as Parameters<typeof createAiRoutes>[0],
      {
        analyzeDecision: async () => {
          throw new ProviderTimeoutError(180_000);
        },
      },
    );

    const response = await app.request("/decision-analysis", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(request),
    });

    expect(response.status).toBe(504);
    await expect(response.json()).resolves.toMatchObject({
      code: "TIMEOUT",
    });
  });
});
