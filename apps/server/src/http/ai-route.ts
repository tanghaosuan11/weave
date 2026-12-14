import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import {
  aiReviewHttpRequestSchema,
  aiTurnHttpRequestSchema,
  answerAuditHttpRequestSchema,
  comparisonHttpRequestSchema,
  decisionAnalysisDraftSchema,
  decisionAnalysisRequestSchema,
  discussionCrystallizationHttpRequestSchema,
  discussionSummaryHttpRequestSchema,
  discussionSynthesisHttpRequestSchema,
  objectExtractionHttpRequestSchema,
  objectUpdateExtractionHttpRequestSchema,
  relationExtractionHttpRequestSchema,
} from "@thinking/core";
import type {
  DecisionAnalysisDraft,
  DecisionAnalysisRequest,
} from "@thinking/core";
import type { createAIOrchestrator } from "../ai/orchestration.js";
import { DecisionAnalysisError } from "../ai/decision-analysis.js";
import { ProviderTimeoutError } from "../ai/provider/openai-compatible.js";

type Orchestrator = ReturnType<typeof createAIOrchestrator>;

export interface AiRouteOptions {
  analyzeDecision?: (
    request: DecisionAnalysisRequest,
    signal?: AbortSignal,
  ) => Promise<DecisionAnalysisDraft>;
}

export function createAiRoutes(
  orchestrator: Orchestrator,
  options: AiRouteOptions = {},
) {
  const app = new Hono();

  app.post("/extract", async (c) => {
    const json = await c.req.json();
    const parsed = objectExtractionHttpRequestSchema.safeParse(json);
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

    try {
      const extraction = await orchestrator.extractObjects(
        parsed.data,
        abort.signal,
      );
      return c.json({ extraction });
    } catch (error) {
      if (abort.signal.aborted) {
        return c.json(
          { code: "CANCELLED", message: "Extraction cancelled" },
          500,
        );
      }
      return c.json(
        {
          code: "AI_EXTRACTION_FAILED",
          message:
            error instanceof Error ? error.message : "Extraction failed",
        },
        502,
      );
    }
  });

  app.post("/extract/relations", async (c) => {
    const json = await c.req.json();
    const parsed = relationExtractionHttpRequestSchema.safeParse(json);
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

    try {
      const extraction = await orchestrator.extractRelations(
        parsed.data,
        abort.signal,
      );
      return c.json({ extraction });
    } catch (error) {
      if (abort.signal.aborted) {
        return c.json(
          { code: "CANCELLED", message: "Relation extraction cancelled" },
          500,
        );
      }
      return c.json(
        {
          code: "AI_RELATION_EXTRACTION_FAILED",
          message:
            error instanceof Error
              ? error.message
              : "Relation extraction failed",
        },
        502,
      );
    }
  });

  app.post("/extract/updates", async (c) => {
    const json = await c.req.json();
    const parsed = objectUpdateExtractionHttpRequestSchema.safeParse(json);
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

    try {
      const extraction = await orchestrator.extractUpdates(
        parsed.data,
        abort.signal,
      );
      return c.json({ extraction });
    } catch (error) {
      if (abort.signal.aborted) {
        return c.json(
          { code: "CANCELLED", message: "Update extraction cancelled" },
          500,
        );
      }
      return c.json(
        {
          code: "AI_UPDATE_EXTRACTION_FAILED",
          message:
            error instanceof Error
              ? error.message
              : "Update extraction failed",
        },
        502,
      );
    }
  });

  app.post("/summary", async (c) => {
    const json = await c.req.json();
    const parsed = discussionSummaryHttpRequestSchema.safeParse(json);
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

    try {
      const summary = await orchestrator.summarizeDiscussion(
        parsed.data,
        abort.signal,
      );
      return c.json({ summary });
    } catch (error) {
      if (abort.signal.aborted) {
        return c.json(
          { code: "CANCELLED", message: "Summary cancelled" },
          500,
        );
      }
      return c.json(
        {
          code: "AI_SUMMARY_FAILED",
          message:
            error instanceof Error ? error.message : "Summary failed",
        },
        502,
      );
    }
  });

  app.post("/decision-analysis", async (c) => {
    const json = await c.req.json();
    const parsed = decisionAnalysisRequestSchema.safeParse(json);
    if (!parsed.success) {
      return c.json(
        {
          code: "VALIDATION_FAILED",
          message: parsed.error.message,
        },
        400,
      );
    }
    if (!options.analyzeDecision) {
      return c.json(
        {
          code: "UNAVAILABLE",
          message: "Decision analysis is not configured",
        },
        503,
      );
    }

    const abort = new AbortController();
    c.req.raw.signal.addEventListener("abort", () => abort.abort());

    try {
      const draft = await options.analyzeDecision(
        parsed.data,
        abort.signal,
      );
      const validated = decisionAnalysisDraftSchema.safeParse(draft);
      if (!validated.success) {
        return c.json(
          {
            code: "ANALYSIS_INVALID",
            message: validated.error.message,
          },
          502,
        );
      }
      return c.json({ analysis: validated.data });
    } catch (error) {
      if (abort.signal.aborted) {
        return c.json(
          { code: "CANCELLED", message: "Decision analysis cancelled" },
          500,
        );
      }
      if (error instanceof DecisionAnalysisError) {
        return c.json(
          { code: error.code, message: error.message },
          error.status as 400,
        );
      }
      if (error instanceof ProviderTimeoutError) {
        return c.json(
          { code: "TIMEOUT", message: error.message },
          504,
        );
      }
      return c.json(
        {
          code: "ANALYSIS_FAILED",
          message:
            error instanceof Error
              ? error.message
              : "Decision analysis failed",
        },
        502,
      );
    }
  });

  app.post("/crystallize", async (c) => {
    const json = await c.req.json();
    const parsed = discussionCrystallizationHttpRequestSchema.safeParse(json);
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

    try {
      const extraction = await orchestrator.crystallizeDiscussion(
        parsed.data,
        abort.signal,
      );
      return c.json({ extraction });
    } catch (error) {
      if (abort.signal.aborted) {
        return c.json(
          { code: "CANCELLED", message: "Crystallization cancelled" },
          500,
        );
      }
      return c.json(
        {
          code: "AI_CRYSTALLIZATION_FAILED",
          message:
            error instanceof Error ? error.message : "Crystallization failed",
        },
        502,
      );
    }
  });

  app.post("/synthesize", async (c) => {
    const json = await c.req.json();
    const parsed = discussionSynthesisHttpRequestSchema.safeParse(json);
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

    try {
      const extraction = await orchestrator.synthesizeDiscussion(
        parsed.data,
        abort.signal,
      );
      return c.json({ extraction });
    } catch (error) {
      if (abort.signal.aborted) {
        return c.json(
          { code: "CANCELLED", message: "Synthesis cancelled" },
          500,
        );
      }
      return c.json(
        {
          code: "AI_SYNTHESIS_FAILED",
          message:
            error instanceof Error ? error.message : "Synthesis failed",
        },
        502,
      );
    }
  });

  app.post("/audit-answer", async (c) => {
    const json = await c.req.json();
    const parsed = answerAuditHttpRequestSchema.safeParse(json);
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

    try {
      const audit = await orchestrator.auditAnswer(parsed.data, abort.signal);
      return c.json({ audit });
    } catch (error) {
      if (abort.signal.aborted) {
        return c.json(
          { code: "CANCELLED", message: "Answer audit cancelled" },
          500,
        );
      }
      return c.json(
        {
          code: "AI_ANSWER_AUDIT_FAILED",
          message:
            error instanceof Error ? error.message : "Answer audit failed",
        },
        502,
      );
    }
  });

  app.post("/compare", async (c) => {
    const json = await c.req.json();
    const parsed = comparisonHttpRequestSchema.safeParse(json);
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

    try {
      const comparison = await orchestrator.compare(
        parsed.data,
        abort.signal,
      );
      return c.json({ comparison });
    } catch (error) {
      if (abort.signal.aborted) {
        return c.json(
          { code: "CANCELLED", message: "Comparison cancelled" },
          500,
        );
      }
      return c.json(
        {
          code: "AI_COMPARISON_FAILED",
          message:
            error instanceof Error ? error.message : "Comparison failed",
        },
        502,
      );
    }
  });

  app.post("/review", async (c) => {
    const json = await c.req.json();
    const parsed = aiReviewHttpRequestSchema.safeParse(json);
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

    try {
      const review = await orchestrator.review(parsed.data, abort.signal);
      return c.json({ review });
    } catch (error) {
      if (abort.signal.aborted) {
        return c.json(
          { code: "CANCELLED", message: "Review cancelled" },
          500,
        );
      }
      return c.json(
        {
          code: "AI_REVIEW_FAILED",
          message:
            error instanceof Error ? error.message : "Review failed",
        },
        502,
      );
    }
  });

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
        if (event.type === "reasoning_delta") {
          await stream.writeSSE({
            event: "reasoning_delta",
            data: JSON.stringify({ text: event.text }),
          });
        } else if (event.type === "delta") {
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
