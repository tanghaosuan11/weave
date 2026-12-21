import {
  AIProposalDraftSchema,
  answerAuditDraftSchema,
  comparisonDraftSchema,
  decisionAnalysisExtractionSchema,
  discussionCrystallizationExtractionSchema,
  discussionSummaryExtractionSchema,
  discussionSynthesisExtractionSchema,
  mapAnswerAuditDraft,
  mapComparisonDraft,
  normalizeAnswerAuditDraftInput,
  mapReviewDraftToThinkingReview,
  objectExtractionSchema,
  objectUpdateExtractionSchema,
  relationExtractionSchema,
  thinkingReviewDraftSchema,
  turnStatusForFinishReason,
  type ProviderFinishReason,
  type AIReviewHttpRequest,
  type AIGatewayEvent,
  type AITurnHttpRequest,
  type AnswerAuditHttpRequest,
  type ComparisonHttpRequest,
  type ComparisonResult,
  type DecisionAnalysisExtraction,
  type DecisionAnalysisHttpRequest,
  type DiscussionCrystallizationExtraction,
  type DiscussionCrystallizationHttpRequest,
  type DiscussionSummaryClaimDraft,
  type DiscussionSummaryDraft,
  type DiscussionSummaryHttpRequest,
  type DiscussionSynthesisExtraction,
  type DiscussionSynthesisHttpRequest,
  type ObjectExtraction,
  type ObjectExtractionHttpRequest,
  type ObjectUpdateExtraction,
  type ObjectUpdateExtractionHttpRequest,
  type RelationExtraction,
  type RelationExtractionHttpRequest,
  type ThinkingReview,
  type ThinkingReviewDraft,
} from "@thinking/core";
import {
  ProviderTimeoutError,
  type LLMProvider,
} from "./provider/openai-compatible.js";
import {
  buildComparisonSystemPrompt,
  buildDecisionAnalysisSystemPrompt,
  buildDiscussionCrystallizationSystemPrompt,
  buildDiscussionSummarySystemPrompt,
  buildDiscussionSynthesisSystemPrompt,
  buildAnswerAuditSystemPrompt,
  buildExtractionSystemPrompt,
  buildObjectUpdateExtractionSystemPrompt,
  buildRelationExtractionSystemPrompt,
  buildReviewSystemPrompt,
  buildSystemPrompt,
} from "./prompts.js";

class ExtractionValidationError extends Error {}

function mapSummaryClaims(
  claims: DiscussionSummaryClaimDraft[],
  messages: DiscussionSummaryHttpRequest["messages"],
): DiscussionSummaryDraft["userAsserted"] {
  return claims.map((claim) => {
    const ids = claim.sourceMessageIndexes.map(
      (index) => messages[index]?.messageId,
    );
    if (ids.some((id) => !id)) {
      throw new ExtractionValidationError(
        "Summary cited an unknown message index",
      );
    }
    return {
      text: claim.text,
      sourceMessageIds: [...new Set(ids as string[])],
    };
  });
}

export function createAIOrchestrator(provider: LLMProvider) {
  return {
    async extractObjects(
      request: ObjectExtractionHttpRequest,
      signal?: AbortSignal,
    ): Promise<ObjectExtraction> {
      const modelContext = {
        sourceText: request.sourceText,
        existingObjects: (request.existingObjects ?? []).map((object) => ({
          type: object.type,
          title: object.title,
        })),
      };
      const userPrompt =
        "Extract durable knowledge objects from this raw thought. Return only the JSON object.";

      const attempt = async (prompt: string): Promise<ObjectExtraction> => {
        let value: unknown;
        for await (const event of provider.generate(
          {
            mode: "extract",
            systemPrompt: buildExtractionSystemPrompt(),
            userPrompt: prompt,
            context: modelContext,
            sessionId: request.requestId,
          },
          signal,
        )) {
          if (event.type === "structured_output") {
            value = event.value;
          }
        }
        if (value === undefined) {
          throw new ExtractionValidationError(
            "Model did not return structured extraction JSON",
          );
        }
        const parsed = objectExtractionSchema.safeParse(value);
        if (!parsed.success) {
          throw new ExtractionValidationError(parsed.error.message);
        }
        return parsed.data;
      };

      try {
        return await attempt(userPrompt);
      } catch (error) {
        if (!(error instanceof ExtractionValidationError)) throw error;
        const repairPrompt = [
          userPrompt,
          "The previous output failed validation:",
          error.message.slice(0, 1200),
          "Return ONLY a valid JSON object with an items array. No prose, no markdown fences.",
        ].join("\n");
        return attempt(repairPrompt);
      }
    },

    async extractRelations(
      request: RelationExtractionHttpRequest,
      signal?: AbortSignal,
    ): Promise<RelationExtraction> {
      const modelContext = {
        sourceText: request.sourceText ?? "",
        extractedItems: request.items.map((item, index) => ({
          index,
          type: item.type,
          title: item.title,
          bodyExcerpt: item.body.slice(0, 800),
        })),
        existingObjects: (request.existingObjects ?? []).map(
          (object, index) => ({
            index,
            type: object.type,
            title: object.title,
            bodyExcerpt: object.bodyExcerpt?.slice(0, 800) ?? "",
          }),
        ),
      };
      const userPrompt =
        "Suggest clear relations between these extracted items and existing board objects. Return only the JSON object.";

      const attempt = async (prompt: string): Promise<RelationExtraction> => {
        let value: unknown;
        for await (const event of provider.generate(
          {
            mode: "extract",
            systemPrompt: buildRelationExtractionSystemPrompt(),
            userPrompt: prompt,
            context: modelContext,
            sessionId: request.requestId,
          },
          signal,
        )) {
          if (event.type === "structured_output") {
            value = event.value;
          }
        }
        if (value === undefined) {
          throw new ExtractionValidationError(
            "Model did not return structured relation JSON",
          );
        }
        const parsed = relationExtractionSchema.safeParse(value);
        if (!parsed.success) {
          throw new ExtractionValidationError(parsed.error.message);
        }
        return parsed.data;
      };

      try {
        return await attempt(userPrompt);
      } catch (error) {
        if (!(error instanceof ExtractionValidationError)) throw error;
        const repairPrompt = [
          userPrompt,
          "The previous output failed validation:",
          error.message.slice(0, 1200),
          "Return ONLY a valid JSON object with a relations array. No prose, no markdown fences.",
        ].join("\n");
        return attempt(repairPrompt);
      }
    },

    async extractUpdates(
      request: ObjectUpdateExtractionHttpRequest,
      signal?: AbortSignal,
    ): Promise<ObjectUpdateExtraction> {
      const modelContext = {
        sourceText: request.sourceText,
        objects: request.objects.map((object, index) => ({
          index,
          type: object.type,
          title: object.title,
          bodyExcerpt: object.bodyExcerpt.slice(0, 1200),
          existingAnnotations: (object.annotations ?? []).map((text) =>
            text.slice(0, 600),
          ),
        })),
      };
      const userPrompt =
        "Suggest additive annotations for existing cards where the raw thought adds durable detail. Return only the JSON object.";

      const attempt = async (prompt: string): Promise<ObjectUpdateExtraction> => {
        let value: unknown;
        for await (const event of provider.generate(
          {
            mode: "extract",
            systemPrompt: buildObjectUpdateExtractionSystemPrompt(),
            userPrompt: prompt,
            context: modelContext,
            sessionId: request.requestId,
          },
          signal,
        )) {
          if (event.type === "structured_output") {
            value = event.value;
          }
        }
        if (value === undefined) {
          throw new ExtractionValidationError(
            "Model did not return structured update JSON",
          );
        }
        const parsed = objectUpdateExtractionSchema.safeParse(value);
        if (!parsed.success) {
          throw new ExtractionValidationError(parsed.error.message);
        }
        return parsed.data;
      };

      try {
        return await attempt(userPrompt);
      } catch (error) {
        if (!(error instanceof ExtractionValidationError)) throw error;
        const repairPrompt = [
          userPrompt,
          "The previous output failed validation:",
          error.message.slice(0, 1200),
          "Return ONLY a valid JSON object with an updates array. No prose, no markdown fences.",
        ].join("\n");
        return attempt(repairPrompt);
      }
    },

    async summarizeDiscussion(
      request: DiscussionSummaryHttpRequest,
      signal?: AbortSignal,
    ): Promise<DiscussionSummaryDraft> {
      const modelContext = {
        previousSummary: request.previousSummary ?? null,
        messages: request.messages.map((message, index) => ({
          index,
          role: message.role,
          content: message.content,
        })),
      };
      const userPrompt =
        "Update the discussion memory from these messages. Return only the JSON object.";

      const attempt = async (prompt: string): Promise<DiscussionSummaryDraft> => {
        let value: unknown;
        for await (const event of provider.generate(
          {
            mode: "extract",
            systemPrompt: buildDiscussionSummarySystemPrompt(),
            userPrompt: prompt,
            context: modelContext,
            sessionId: request.requestId,
          },
          signal,
        )) {
          if (event.type === "structured_output") {
            value = event.value;
          }
        }
        if (value === undefined) {
          throw new ExtractionValidationError(
            "Model did not return structured discussion summary JSON",
          );
        }
        const parsed = discussionSummaryExtractionSchema.safeParse(value);
        if (!parsed.success) {
          throw new ExtractionValidationError(parsed.error.message);
        }
        return {
          overview: parsed.data.overview,
          userAsserted: mapSummaryClaims(
            parsed.data.userAsserted,
            request.messages,
          ),
          aiSuggested: mapSummaryClaims(
            parsed.data.aiSuggested,
            request.messages,
          ),
          unresolved: mapSummaryClaims(
            parsed.data.unresolved,
            request.messages,
          ),
        };
      };

      try {
        return await attempt(userPrompt);
      } catch (error) {
        if (!(error instanceof ExtractionValidationError)) throw error;
        const repairPrompt = [
          userPrompt,
          "The previous output failed validation:",
          error.message.slice(0, 1200),
          "Return ONLY a valid JSON object with overview, userAsserted, aiSuggested, and unresolved fields. No prose, no markdown fences.",
        ].join("\n");
        return attempt(repairPrompt);
      }
    },

    async analyzeDecision(
      request: DecisionAnalysisHttpRequest,
      signal?: AbortSignal,
    ): Promise<DecisionAnalysisExtraction> {
      const modelContext = {
        title: request.title,
        question: request.question,
        options: request.options,
        criteria: request.criteria,
        scenarios: request.scenarios,
        evidence: request.evidence,
        composition: request.composition,
        ...(request.compositionNotes
          ? { compositionNotes: request.compositionNotes }
          : {}),
      };
      const userPrompt =
        "Analyze this user-confirmed decision frame. Return only the JSON object.";

      const attempt = async (
        prompt: string,
      ): Promise<DecisionAnalysisExtraction> => {
        let value: unknown;
        for await (const event of provider.generate(
          {
            mode: "extract",
            systemPrompt: buildDecisionAnalysisSystemPrompt(),
            userPrompt: prompt,
            context: modelContext,
            sessionId: request.requestId,
          },
          signal,
        )) {
          if (event.type === "structured_output") {
            value = event.value;
          }
        }
        if (value === undefined) {
          throw new ExtractionValidationError(
            "Model did not return structured decision analysis JSON",
          );
        }
        const parsed = decisionAnalysisExtractionSchema.safeParse(value);
        if (!parsed.success) {
          throw new ExtractionValidationError(parsed.error.message);
        }
        return parsed.data;
      };

      try {
        return await attempt(userPrompt);
      } catch (error) {
        if (!(error instanceof ExtractionValidationError)) throw error;
        const repairPrompt = [
          userPrompt,
          "The previous output failed validation:",
          error.message.slice(0, 1200),
          "Return ONLY a valid JSON object with summary, evaluations, scenarioRankings, rules, missingEvidence, and assumptions fields. Use only the provided aliases. No prose, no markdown fences.",
        ].join("\n");
        return attempt(repairPrompt);
      }
    },

    async crystallizeDiscussion(
      request: DiscussionCrystallizationHttpRequest,
      signal?: AbortSignal,
    ): Promise<DiscussionCrystallizationExtraction> {
      const modelContext = {
        selectedText: request.selectedText,
        messages: request.messages.map((message, index) => ({
          index,
          role: message.role,
          content: message.content,
        })),
        existingObjects: (request.existingObjects ?? []).map(
          (object, index) => ({
            index,
            type: object.type,
            title: object.title,
          }),
        ),
      };
      const userPrompt =
        "Crystallize the selected passage into 1-3 source-grounded cards. Return only the JSON object.";

      const attempt = async (
        prompt: string,
      ): Promise<DiscussionCrystallizationExtraction> => {
        let value: unknown;
        for await (const event of provider.generate(
          {
            mode: "extract",
            systemPrompt: buildDiscussionCrystallizationSystemPrompt(),
            userPrompt: prompt,
            context: modelContext,
            sessionId: request.requestId,
          },
          signal,
        )) {
          if (event.type === "structured_output") {
            value = event.value;
          }
        }
        if (value === undefined) {
          throw new ExtractionValidationError(
            "Model did not return structured crystallization JSON",
          );
        }
        const parsed =
          discussionCrystallizationExtractionSchema.safeParse(value);
        if (!parsed.success) {
          throw new ExtractionValidationError(parsed.error.message);
        }
        return parsed.data;
      };

      try {
        return await attempt(userPrompt);
      } catch (error) {
        if (!(error instanceof ExtractionValidationError)) throw error;
        const repairPrompt = [
          userPrompt,
          "The previous output failed validation:",
          error.message.slice(0, 1200),
          "Return ONLY a valid JSON object with an items array. No prose, no markdown fences.",
        ].join("\n");
        return attempt(repairPrompt);
      }
    },

    async synthesizeDiscussion(
      request: DiscussionSynthesisHttpRequest,
      signal?: AbortSignal,
    ): Promise<DiscussionSynthesisExtraction> {
      const modelContext = {
        summary: request.summary ?? null,
        messages: request.messages.map((message, index) => ({
          index,
          role: message.role,
          content: message.content,
        })),
        existingObjects: (request.existingObjects ?? []).map(
          (object, index) => ({
            index,
            type: object.type,
            title: object.title,
            bodyExcerpt: object.bodyExcerpt?.slice(0, 800) ?? "",
          }),
        ),
      };
      const userPrompt =
        "Extract source-grounded knowledge from this discussion. Return only the JSON object.";

      const attempt = async (
        prompt: string,
      ): Promise<DiscussionSynthesisExtraction> => {
        let value: unknown;
        for await (const event of provider.generate(
          {
            mode: "extract",
            systemPrompt: buildDiscussionSynthesisSystemPrompt(),
            userPrompt: prompt,
            context: modelContext,
            sessionId: request.requestId,
          },
          signal,
        )) {
          if (event.type === "structured_output") {
            value = event.value;
          }
        }
        if (value === undefined) {
          throw new ExtractionValidationError(
            "Model did not return structured discussion synthesis JSON",
          );
        }
        const parsed = discussionSynthesisExtractionSchema.safeParse(value);
        if (!parsed.success) {
          throw new ExtractionValidationError(parsed.error.message);
        }
        return parsed.data;
      };

      try {
        return await attempt(userPrompt);
      } catch (error) {
        if (!(error instanceof ExtractionValidationError)) throw error;
        const repairPrompt = [
          userPrompt,
          "The previous output failed validation:",
          error.message.slice(0, 1200),
          "Return ONLY a valid JSON object with items, relations, and openQuestions arrays. No prose, no markdown fences.",
        ].join("\n");
        return attempt(repairPrompt);
      }
    },

    async compare(
      request: ComparisonHttpRequest,
      signal?: AbortSignal,
    ): Promise<ComparisonResult> {
      const modelContext = {
        question: request.question ?? null,
        objects: request.objects.map((object) => ({
          alias: object.alias,
          type: object.type,
          title: object.title,
          bodyExcerpt: object.bodyExcerpt,
        })),
      };
      const userPrompt =
        "Compare these knowledge cards. Return only the JSON comparison object.";

      const attempt = async (prompt: string): Promise<ComparisonResult> => {
        let value: unknown;
        for await (const event of provider.generate(
          {
            mode: "extract",
            systemPrompt: buildComparisonSystemPrompt(),
            userPrompt: prompt,
            context: modelContext,
            sessionId: request.requestId,
          },
          signal,
        )) {
          if (event.type === "structured_output") {
            value = event.value;
          }
        }
        if (value === undefined) {
          throw new ExtractionValidationError(
            "Model did not return structured comparison JSON",
          );
        }
        const parsed = comparisonDraftSchema.safeParse(value);
        if (!parsed.success) {
          throw new ExtractionValidationError(parsed.error.message);
        }
        return mapComparisonDraft(parsed.data, request);
      };

      try {
        return await attempt(userPrompt);
      } catch (error) {
        if (!(error instanceof ExtractionValidationError)) throw error;
        const repairPrompt = [
          userPrompt,
          "The previous output failed validation:",
          error.message.slice(0, 1200),
          "Return ONLY a valid JSON object with summary, dimensions, and rows. No prose, no markdown fences.",
        ].join("\n");
        return attempt(repairPrompt);
      }
    },

    async review(
      request: AIReviewHttpRequest,
      signal?: AbortSignal,
    ): Promise<ThinkingReview> {
      if (request.boardId !== request.context.board.id) {
        throw new Error("Review board does not match context board");
      }
      const aliasByObjectId = new Map(
        request.context.objects.map((object) => [
          object.objectId,
          object.alias,
        ]),
      );
      const modelContext = {
        board: { title: request.context.board.title },
        scope: {
          kind: request.context.scope.kind,
          rootAliases:
            request.context.scope.kind === "inquiry"
              ? request.context.scope.rootObjectIds
                  .map((id) => aliasByObjectId.get(id))
                  .filter((alias): alias is string => Boolean(alias))
              : request.context.scope.objectIds
                  .map((id) => aliasByObjectId.get(id))
                  .filter((alias): alias is string => Boolean(alias)),
        },
        objects: request.context.objects.map((object) => ({
          alias: object.alias,
          type: object.type,
          title: object.title,
          bodyExcerpt: object.bodyExcerpt,
          details: object.details,
          origin: object.origin,
          ...(object.annotations !== undefined
            ? { annotations: object.annotations }
            : {}),
        })),
        relations: request.context.relations.map((relation) => ({
          alias: relation.alias,
          sourceAlias: relation.sourceAlias,
          targetAlias: relation.targetAlias,
          type: relation.type,
          ...(relation.statement !== undefined
            ? { statement: relation.statement }
            : {}),
          reviewStatus: relation.reviewStatus,
          origin: relation.origin,
        })),
      };
      let draft: ThinkingReviewDraft | null = null;
      for await (const event of provider.generate(
        {
          mode: "review",
          systemPrompt: buildReviewSystemPrompt(),
          userPrompt:
            "Review this thinking context. Return only the JSON review object.",
          context: modelContext,
          sessionId: request.requestId,
        },
        signal,
      )) {
        if (event.type === "structured_output") {
          const parsed = thinkingReviewDraftSchema.safeParse(event.value);
          if (!parsed.success) {
            throw new Error(
              `INVALID_MODEL_OUTPUT: ${parsed.error.message}`,
            );
          }
          draft = parsed.data;
        }
      }
      if (!draft) {
        throw new Error("Model did not return a thinking review");
      }
      return mapReviewDraftToThinkingReview(draft, request.context);
    },

    async auditAnswer(
      request: AnswerAuditHttpRequest,
      signal?: AbortSignal,
    ) {
      const modelContext = {
        answer: request.answer,
        objects: request.objects.map(
          ({ alias, type, title, bodyExcerpt, details, annotations }) => ({
            alias,
            type,
            title,
            bodyExcerpt,
            ...(details !== undefined ? { details } : {}),
            ...(annotations !== undefined ? { annotations } : {}),
          }),
        ),
      };
      let draft = null;
      for await (const event of provider.generate(
        {
          mode: "review",
          systemPrompt: buildAnswerAuditSystemPrompt(),
          userPrompt:
            "Audit the answer against these objects. Return only the JSON audit object.",
          context: modelContext,
          sessionId: request.requestId,
        },
        signal,
      )) {
        if (event.type === "structured_output") {
          const parsed = answerAuditDraftSchema.safeParse(
            normalizeAnswerAuditDraftInput(event.value),
          );
          if (!parsed.success) {
            throw new Error(
              `INVALID_MODEL_OUTPUT: ${parsed.error.message}`,
            );
          }
          draft = parsed.data;
        }
      }
      if (!draft) {
        throw new Error("Model did not return an answer audit");
      }
      return mapAnswerAuditDraft(draft, request, Date.now());
    },

    async *runTurn(
      request: AITurnHttpRequest,
      signal?: AbortSignal,
    ): AsyncIterable<AIGatewayEvent> {
      try {
        let finishReason: ProviderFinishReason | null = null;
        for await (const event of provider.generate(
          {
            mode: request.mode,
            systemPrompt: buildSystemPrompt(request.mode),
            userPrompt: request.prompt,
            context: request.context,
            sessionId: request.discussionId,
          },
          signal,
        )) {
          if (event.type === "reasoning_delta") {
            yield { type: "reasoning_delta", text: event.text };
          } else if (event.type === "text_delta") {
            yield { type: "delta", text: event.text };
          } else if (event.type === "usage") {
            yield {
              type: "usage",
              ...(event.inputTokens !== undefined
                ? { inputTokens: event.inputTokens }
                : {}),
              ...(event.outputTokens !== undefined
                ? { outputTokens: event.outputTokens }
                : {}),
            };
          } else if (event.type === "structured_output") {
            const parsed = AIProposalDraftSchema.safeParse(event.value);
            if (!parsed.success) {
              yield {
                type: "error",
                code: "INVALID_MODEL_OUTPUT",
                message: parsed.error.message,
              };
              return;
            }
            yield { type: "proposal_draft", draft: parsed.data };
          } else if (event.type === "finish") {
            finishReason = event.reason;
          }
        }

        const resolvedReason = finishReason ?? "unexpected_eof";
        const turnStatus = turnStatusForFinishReason(resolvedReason);
        if (turnStatus === "complete") {
          yield { type: "done" };
          return;
        }
        if (turnStatus === "cancelled") {
          yield {
            type: "error",
            code: "CANCELLED",
            message: "Generation cancelled",
          };
          return;
        }
        if (turnStatus === "incomplete") {
          yield {
            type: "error",
            code: "INCOMPLETE",
            message: `Generation ended without a complete answer (${resolvedReason})`,
          };
          return;
        }
        yield {
          type: "error",
          code:
            resolvedReason === "content_filter"
              ? "CONTENT_FILTERED"
              : "PROVIDER_ERROR",
          message:
            resolvedReason === "content_filter"
              ? "Provider stopped generation due to content filtering"
              : "Provider failed to complete generation",
        };
      } catch (error) {
        if (signal?.aborted) {
          yield {
            type: "error",
            code: "CANCELLED",
            message: "Request cancelled",
          };
          return;
        }
        yield {
          type: "error",
          code:
            error instanceof ProviderTimeoutError
              ? "TIMEOUT"
              : "PROVIDER_ERROR",
          message: error instanceof Error ? error.message : "Provider failed",
        };
      }
    },
  };
}
