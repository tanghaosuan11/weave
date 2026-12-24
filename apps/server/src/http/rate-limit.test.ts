import { describe, expect, it } from "vitest";
import { Hono } from "hono";
import {
  createMethodRateLimiter,
  createRateLimiter,
} from "./rate-limit.js";

describe("createRateLimiter", () => {
  it("allows traffic under the cap and blocks over it", async () => {
    const app = new Hono();
    app.use("*", createRateLimiter({ windowMs: 60_000, max: 2, key: () => "t" }));
    app.get("/", (c) => c.json({ ok: true }));

    const first = await app.request("/");
    const second = await app.request("/");
    const third = await app.request("/");

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(third.status).toBe(429);
    expect(await third.json()).toEqual({
      code: "RATE_LIMITED",
      message: "Rate limit exceeded — retry shortly.",
    });
    expect(Number(third.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(third.headers.get("x-ratelimit-remaining")).toBe("0");
  });

  it("keeps read polling quotas separate from mutating operations", async () => {
    const app = new Hono();
    app.use(
      "*",
      createMethodRateLimiter({
        read: { windowMs: 60_000, max: 2, key: () => "t" },
        write: { windowMs: 60_000, max: 1, key: () => "t" },
      }),
    );
    app.get("/runs", (c) => c.json({ ok: true }));
    app.post("/runs", (c) => c.json({ ok: true }));

    expect((await app.request("/runs")).status).toBe(200);
    expect((await app.request("/runs")).status).toBe(200);
    expect((await app.request("/runs")).status).toBe(429);
    expect((await app.request("/runs", { method: "POST" })).status).toBe(200);
    expect((await app.request("/runs", { method: "POST" })).status).toBe(429);
    // Separate windows: read polling remains independent of POST failures.
    expect((await app.request("/runs", { method: "HEAD" })).status).toBe(429);
  });

  it("supports disabling a quota with max 0", async () => {
    const app = new Hono();
    app.use("*", createRateLimiter({ windowMs: 60_000, max: 0 }));
    app.get("/", (c) => c.json({ ok: true }));
    for (let index = 0; index < 10; index += 1) {
      const response = await app.request("/");
      expect(response.status).toBe(200);
      expect(response.headers.get("x-ratelimit-limit")).toBeNull();
    }
  });
});
