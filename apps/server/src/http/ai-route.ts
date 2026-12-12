import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { aiTurnHttpRequestSchema } from "@thinking/core";
import type { createAIOrchestrator } from "../ai/orchestration.js";

type Orchestrator = ReturnType<typeof createAIOrchestrator>;

export function createAiRoutes(orchestrator: Orchestrator) {
  const app = new Hono();

  app.post("/turn", async (c) => {
    const json = await c.req.json();
    const parsed = aiTurnHttpRequestSchema.safeParse(json);
    if (!parsed.success) {
      return c.json(
        {
          code: "VALIDATION_FAILED",
          message: parsed.error.message,
        },
        400,
      );
    }

    const abort = new AbortController();
    c.req.raw.signal.addEventListener("abort", () => abort.abort());

    return streamSSE(c, async (stream) => {
      for await (const event of orchestrator.runTurn(parsed.data, abort.signal)) {
        if (event.type === "delta") {
          await stream.writeSSE({
            event: "delta",
            data: JSON.stringify({ text: event.text }),
          });
        } else if (event.type === "proposal_draft") {
          await stream.writeSSE({
            event: "proposal_draft",
            data: JSON.stringify({ draft: event.draft }),
          });
        } else if (event.type === "usage") {
          await stream.writeSSE({
            event: "usage",
            data: JSON.stringify(event),
          });
        } else if (event.type === "error") {
          await stream.writeSSE({
            event: "error",
            data: JSON.stringify({
              code: event.code,
              message: event.message,
            }),
          });
        } else if (event.type === "done") {
          await stream.writeSSE({
            event: "done",
            data: "{}",
          });
        }
      }
    });
  });

  return app;
}
