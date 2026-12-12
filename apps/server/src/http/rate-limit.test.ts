import { describe, expect, it } from "vitest";
import { Hono } from "hono";
import { createRateLimiter } from "./rate-limit.js";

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
  });
});
