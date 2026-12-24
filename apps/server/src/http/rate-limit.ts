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
  // max <= 0 disables throttling for this group (useful for trusted local
  // automation or tests) while keeping the same middleware wiring.
  if (options.max <= 0) {
    return async (_c, next) => {
      await next();
    };
  }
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
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((bucket.resetAt - now) / 1000),
      );
      c.header("Retry-After", String(retryAfterSeconds));
      c.header(
        "X-RateLimit-Remaining",
        "0",
      );
      return c.json(
        {
          code: "RATE_LIMITED",
          message: "Rate limit exceeded — retry shortly.",
        },
        429,
      );
    }

    await next();
  };
}

/**
 * Separate quotas for read-only polling and mutating AI operations so status
 * refreshes do not consume the mutation/model-call budget.
 */
export function createMethodRateLimiter(options: {
  read: RateLimitOptions;
  write: RateLimitOptions;
}): MiddlewareHandler {
  const readLimiter = createRateLimiter(options.read);
  const writeLimiter = createRateLimiter(options.write);
  return (c, next) =>
    c.req.method === "GET" || c.req.method === "HEAD"
      ? readLimiter(c, next)
      : writeLimiter(c, next);
}
