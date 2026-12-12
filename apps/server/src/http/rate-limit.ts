import type { MiddlewareHandler } from "hono";

export interface RateLimitOptions {
  /** Sliding window length in milliseconds. */
  windowMs: number;
  /** Max requests per client key inside the window. */
  max: number;
  /** Optional key override; defaults to client IP. */
  key?: (c: { req: { header: (name: string) => string | undefined } }) => string;
}

interface Bucket {
  count: number;
  resetAt: number;
}

/**
 * In-process fixed-window rate limiter.
 * Good enough for single-node local / LAN V1 — not a distributed limiter.
 */
export function createRateLimiter(options: RateLimitOptions): MiddlewareHandler {
  const buckets = new Map<string, Bucket>();

  return async (c, next) => {
    const now = Date.now();
    const key =
      options.key?.(c) ??
      c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ??
      c.req.header("x-real-ip") ??
      "local";

    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + options.windowMs };
      buckets.set(key, bucket);
    }
    bucket.count += 1;

    c.header("X-RateLimit-Limit", String(options.max));
    c.header(
      "X-RateLimit-Remaining",
      String(Math.max(0, options.max - bucket.count)),
    );
    c.header("X-RateLimit-Reset", String(Math.ceil(bucket.resetAt / 1000)));

    if (bucket.count > options.max) {
      return c.json(
        {
          code: "PERMISSION_DENIED",
          message: "Rate limit exceeded — retry shortly.",
        },
        429,
      );
    }

    await next();
  };
}
