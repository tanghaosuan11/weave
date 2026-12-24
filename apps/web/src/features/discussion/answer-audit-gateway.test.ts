import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AnswerAuditApiError,
  getAnswerAuditJob,
  nextAnswerAuditPollDelayMs,
} from "./answer-audit-gateway";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("answer audit polling", () => {
  it("backs off and respects background tabs and Retry-After", () => {
    expect(nextAnswerAuditPollDelayMs({ attempt: 0 })).toBe(1_500);
    expect(nextAnswerAuditPollDelayMs({ attempt: 1 })).toBe(3_000);
    expect(nextAnswerAuditPollDelayMs({ attempt: 2 })).toBe(5_000);
    expect(nextAnswerAuditPollDelayMs({ attempt: 9 })).toBe(5_000);
    expect(nextAnswerAuditPollDelayMs({ attempt: 0, hidden: true })).toBe(
      10_000,
    );
    expect(
      nextAnswerAuditPollDelayMs({
        attempt: 0,
        hidden: true,
        retryAfterMs: 12_000,
      }),
    ).toBe(12_000);
    expect(
      nextAnswerAuditPollDelayMs({ attempt: 0, retryAfterMs: 7_000 }),
    ).toBe(7_000);
    expect(
      nextAnswerAuditPollDelayMs({ attempt: 0, hidden: true, retryAfterMs: 500 }),
    ).toBe(10_000);
  });

  it("surfaces rate-limit status and Retry-After from job polling", async () => {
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

    const error = await getAnswerAuditJob("message-1")
      .then(() => null)
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(AnswerAuditApiError);
    expect(error).toMatchObject({
      code: "RATE_LIMITED",
      status: 429,
      retryAfterMs: 7_000,
    });
  });
});
