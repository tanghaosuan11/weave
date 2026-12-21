import { afterEach, describe, expect, it, vi } from "vitest";
import { AgentApiError, agentApi } from "./agent-gateway";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("agent gateway", () => {
  it("surfaces rate-limit code and Retry-After for polling backoff", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            code: "RATE_LIMITED",
            message: "Rate limit exceeded — retry shortly.",
          }),
          {
            status: 429,
            headers: {
              "content-type": "application/json",
              "retry-after": "7",
            },
          },
        ),
      ),
    );

    const error = await agentApi
      .getRun("run-1")
      .then(() => null)
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(AgentApiError);
    expect(error).toMatchObject({
      code: "RATE_LIMITED",
      status: 429,
      retryAfterMs: 7_000,
    });
  });
});
