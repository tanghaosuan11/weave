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

describe("agent gateway finding promotion", () => {
  it("posts the Finding promotion request and returns the Proposal reference", async () => {
    const fetchMock = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          proposalId: "55555555-5555-4555-8555-555555555555",
          discussionId: "66666666-6666-4666-8666-666666666666",
          runId: "run-1",
          findingId: "f1",
          idempotentReplay: false,
        }),
        {
          status: 200,
          headers: { "content-type": "application/json" },
        },
      );
    });
    vi.stubGlobal("fetch", fetchMock);
    const result = await agentApi.promoteFinding("run-1", "f1", {
      type: "claim",
      title: "Review boundaries",
      body: "Explicit review boundaries are required.",
    });
    expect(result).toMatchObject({
      proposalId: "55555555-5555-4555-8555-555555555555",
      runId: "run-1",
      findingId: "f1",
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/agent/runs/run-1/findings/f1/promote",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          type: "claim",
          title: "Review boundaries",
          body: "Explicit review boundaries are required.",
        }),
      }),
    );
  });
});
