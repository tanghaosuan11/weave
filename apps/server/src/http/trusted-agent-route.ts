import { timingSafeEqual } from "node:crypto";
import { AppCommandSchema, type Actor, type CommandBus } from "@thinking/core";
import { Hono } from "hono";
import { z } from "zod";
import { envelope } from "../app/command-bus.js";

const trustedAgentCommandRequestSchema = z.strictObject({
  command: AppCommandSchema,
  correlationId: z.string().max(128).optional(),
  historyGroupId: z.string().max(128).optional(),
});

export interface TrustedAgentCommandRoutesOptions {
  bus: CommandBus;
  token: string;
  /** Server-derived actor; clients cannot override it. */
  actor?: Actor;
}

function constantTimeTokenEquals(candidate: string, expected: string): boolean {
  const left = Buffer.from(candidate, "utf8");
  const right = Buffer.from(expected, "utf8");
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export function readTrustedAgentToken(headers: {
  authorization?: string | null;
  agentToken?: string | null;
}): string | null {
  const authorization = headers.authorization?.trim();
  if (authorization) {
    const match = /^Bearer\s+(.+)$/i.exec(authorization);
    if (match?.[1]) return match[1].trim();
  }
  const token = headers.agentToken?.trim();
  return token ? token : null;
}

/**
 * Trusted local Agent/automation entry. A configured server token authenticates
 * the caller, and the server injects a fixed AI actor so HTTP clients can never
 * forge `ai` / `import` identities through the public user command route.
 */
export function createTrustedAgentCommandRoutes(
  options: TrustedAgentCommandRoutesOptions,
): Hono {
  const app = new Hono();
  const actor: Actor = options.actor ?? {
    type: "ai",
    provider: "trusted-local-agent",
  };

  app.post("/commands", async (c) => {
    const presented = readTrustedAgentToken({
      authorization: c.req.header("authorization"),
      agentToken: c.req.header("x-weave-agent-token"),
    });
    if (
      !options.token ||
      !presented ||
      !constantTimeTokenEquals(presented, options.token)
    ) {
      return c.json(
        {
          code: "PERMISSION_DENIED",
          message: "Trusted agent token required",
        },
        401,
      );
    }

    let json: unknown;
    try {
      json = await c.req.json();
    } catch {
      return c.json(
        { code: "VALIDATION_FAILED", message: "Invalid JSON body" },
        400,
      );
    }
    const parsed = trustedAgentCommandRequestSchema.safeParse(json);
    if (!parsed.success) {
      return c.json(
        {
          code: "VALIDATION_FAILED",
          message: parsed.error.message,
          details: parsed.error.issues,
        },
        400,
      );
    }
    const body = parsed.data;
    const result = await options.bus.execute(
      envelope(body.command, actor, {
        ...(body.correlationId ? { correlationId: body.correlationId } : {}),
        ...(body.historyGroupId
          ? { historyGroupId: body.historyGroupId }
          : {}),
      }),
    );
    if (!result.ok) return c.json(result.error, 400);
    return c.json(result.value);
  });

  return app;
}
