import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import {
  aiReviewHttpRequestSchema,
  answerAuditHttpRequestSchema,
  answerAuditJobRequestSchema,
  comparisonHttpRequestSchema,
  contextPrepareHttpRequestSchema,
  resolvedAiTurnHttpRequestSchema,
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
  AIGatewayEvent,
  AITurnHttpRequest,
  DecisionAnalysisDraft,
  DecisionAnalysisRequest,
} from "@thinking/core";
import type { createAIOrchestrator } from "../ai/orchestration.js";
import {
  ContextServiceError,
  type ContextService,
} from "../ai/context-service.js";
import {
  AnswerAuditServiceError,
  type AnswerAuditService,
} from "../ai/answer-audit-service.js";
import {
  AssistantContinuationServiceError,
  AssistantTurnServiceError,
  type AssistantContinuationService,
  type AssistantTurnService,
} from "../ai/assistant-turn-service.js";
import { DecisionAnalysisError } from "../ai/decision-analysis.js";
import { ProviderTimeoutError } from "../ai/provider/openai-compatible.js";

type Orchestrator = ReturnType<typeof createAIOrchestrator>;

export interface AiRouteOptions {
  analyzeDecision?: (
    request: DecisionAnalysisRequest,
    signal?: AbortSignal,
  ) => Promise<DecisionAnalysisDraft>;
  contextService?: ContextService;
  answerAuditService?: AnswerAuditService;
  assistantTurnService?: AssistantTurnService;
  assistantContinuationService?: AssistantContinuationService;
}

async function writeTurnEvent(
  stream: {
    writeSSE(input: { event: string; data: string }): Promise<void>;
  },
  event: AIGatewayEvent,
) {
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
      data: JSON.stringify({ code: event.code, message: event.message }),
    });
  } else if (event.type === "done") {
    await stream.writeSSE({ event: "done", data: "{}" });
  }
}

export function createAiRoutes(
  orchestrator: Orchestrator,
  options: AiRouteOptions = {},
) {
  const app = new Hono();
  const contextService = options.contextService;
  const answerAuditService = options.answerAuditService;
  const assistantTurnService = options.assistantTurnService;
  const assistantContinuationService =
    options.assistantContinuationService;

  app.post("/assistant-turns/:messageId/continue", async (c) => {
    if (!assistantContinuationService) {
      return c.json(
        {
          code: "NOT_CONFIGURED",
          message: "Assistant continuation service is not configured",
        },
        503,
      );
    }
    try {
      const result = await assistantContinuationService.start(
        c.req.param("messageId"),
      );
      return c.json(result, 202);
    } catch (error) {
      if (error instanceof AssistantContinuationServiceError) {
        const status =
          error.code === "NOT_FOUND"
            ? 404
            : error.code === "NOT_INCOMPLETE" ||
                error.code === "NO_PARTIAL_CONTENT" ||
                error.code === "NO_PRECEDING_USER_MESSAGE" ||
                error.code === "CONTEXT_MISMATCH"
              ? 409
              : error.code === "CONTEXT_NOT_FOUND"
                ? 409
                : 400;
        return c.json({ code: error.code, message: error.message }, status);
      }
      return c.json(
        {
          code: "CONTINUATION_FAILED",
          message:
            error instanceof Error ? error.message : "Continuation failed",
        },
        500,
      );
    }
  });

  app.post("/assistant-turns/:messageId/cancel", (c) => {
    if (!assistantTurnService) {
      return c.json(
        {
          code: "NOT_CONFIGURED",
          message: "Assistant turn service is not configured",
        },
        503,
      );
    }
    const messageId = c.req.param("messageId");
    return c.json({ cancelled: assistantTurnService.cancel(messageId) });
  });

  app.post("/answer-audit/jobs", async (c) => {
    if (!answerAuditService) {
      return c.json(
        {
          code: "NOT_CONFIGURED",
          message: "Answer audit service is not configured",
        },
        503,
      );
    }
    const parsed = answerAuditJobRequestSchema.safeParse(await c.req.json());
    if (!parsed.success) {
      return c.json(
        { code: "VALIDATION_FAILED", message: parsed.error.message },
        400,
      );
    }
    try {
      const job = await answerAuditService.start(parsed.data);
      return c.json(job, 202);
    } catch (error) {
      if (error instanceof AnswerAuditServiceError) {
        const status =
          error.code === "NOT_FOUND"
            ? 404
            : error.code === "NOT_ASSISTANT" ||
                error.code === "NOT_COMPLETED" ||
                error.code === "NO_PRECEDING_USER_MESSAGE" ||
                error.code === "NO_CONTEXT_OBJECTS" ||
                error.code === "ANSWER_TOO_LONG"
              ? 400
              : 409;
        return c.json({ code: error.code, message: error.message }, status);
      }
      return c.json(
        {
          code: "ANSWER_AUDIT_START_FAILED",
          message:
            error instanceof Error ? error.message : "Audit start failed",
        },
        500,
      );
    }
  });

  app.get("/answer-audit/jobs/:messageId", (c) => {
    if (!answerAuditService) {
      return c.json(
        {
          code: "NOT_CONFIGURED",
          message: "Answer audit service is not configured",
        },
        503,
      );
    }
    const job = answerAuditService.get(c.req.param("messageId"));
    if (!job) {
      return c.json({ code: "NOT_FOUND", message: "Audit job not found" }, 404);
    }
    return c.json(job);
  });

  app.post("/context/prepare", async (c) => {
    if (!contextService) {
      return c.json(
        {
          code: "NOT_CONFIGURED",
          message: "Context service is not configured",
        },
        503,
      );
    }
    const parsed = contextPrepareHttpRequestSchema.safeParse(
      await c.req.json(),
    );
    if (!parsed.success) {
      return c.json(
        { code: "VALIDATION_FAILED", message: parsed.error.message },
        400,
      );
    }
    try {
      const prepared = await contextService.prepare(parsed.data);
      return c.json(prepared);
    } catch (error) {
      if (error instanceof ContextServiceError) {
        const status =
          error.code === "NOT_FOUND"
            ? 404
            : error.code === "CONTEXT_BUDGET_EXCEEDED"
              ? 413
              : 409;
        return c.json({ code: error.code, message: error.message }, status);
      }
      return c.json(
        {
          code: "CONTEXT_PREPARE_FAILED",
          message:
            error instanceof Error ? error.message : "Context prepare failed",
        },
        500,
      );
    }
  });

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
    if (
      json &&
      typeof json === "object" &&
      "context" in json
    ) {
      return c.json(
        {
          code: "UNRESOLVED_CONTEXT",
          message:
            "Direct context is not accepted. Call /api/v1/ai/context/prepare and send contextHash/requestHash.",
        },
        400,
      );
    }
    const parsed = resolvedAiTurnHttpRequestSchema.safeParse(json);
    if (!parsed.success) {
      return c.json(
        { code: "VALIDATION_FAILED", message: parsed.error.message },
        400,
      );
    }
    if (!contextService) {
      return c.json(
        {
          code: "NOT_CONFIGURED",
          message: "Context service is not configured",
        },
        503,
      );
    }
    if (!assistantTurnService) {
      return c.json(
        {
          code: "NOT_CONFIGURED",
          message: "Assistant turn service is not configured",
        },
        503,
      );
    }
    let turnRequest: AITurnHttpRequest;
    try {
      const stored = contextService.loadForTurn(parsed.data);
      turnRequest = {
        requestId: parsed.data.requestId,
        mode: parsed.data.mode,
        prompt: parsed.data.prompt,
        boardId: parsed.data.boardId,
        discussionId: parsed.data.discussionId,
        context: stored.context,
      };
    } catch (error) {
      if (error instanceof ContextServiceError) {
        const status = error.code === "CONTEXT_NOT_FOUND" ? 404 : 409;
        return c.json({ code: error.code, message: error.message }, status);
      }
      throw error;
    }

    let session: ReturnType<AssistantTurnService["start"]>;
    try {
      session = assistantTurnService.start({
        messageId: parsed.data.assistantMessageId,
        request: turnRequest,
      });
    } catch (error) {
      if (error instanceof AssistantTurnServiceError) {
        const status =
          error.code === "NOT_FOUND"
            ? 404
            : error.code === "NOT_STREAMING" ||
                error.code === "NOT_ASSISTANT" ||
                error.code === "DISCUSSION_MISMATCH"
              ? 409
              : 400;
        return c.json({ code: error.code, message: error.message }, status);
      }
      throw error;
    }
    return streamSSE(c, async (stream) => {
      try {
        for await (const event of session.events()) {
          await writeTurnEvent(stream, event);
        }
      } catch {
        // Client disconnected. The detached server turn continues and
        // persists its partial/final state.
      }
    });
  });

  return app;
}
