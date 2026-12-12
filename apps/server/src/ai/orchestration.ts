import {
  AIProposalDraftSchema,
  mapReviewDraftToThinkingReview,
  thinkingReviewDraftSchema,
  type AIReviewHttpRequest,
  type AIGatewayEvent,
  type AITurnHttpRequest,
  type ThinkingReview,
  type ThinkingReviewDraft,
} from "@thinking/core";
import type { LLMProvider } from "./provider/openai-compatible.js";
import {
  buildReviewSystemPrompt,
  buildSystemPrompt,
} from "./prompts.js";

export function createAIOrchestrator(provider: LLMProvider) {
  return {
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

    async *runTurn(
      request: AITurnHttpRequest,
      signal?: AbortSignal,
    ): AsyncIterable<AIGatewayEvent> {
      try {
        for await (const event of provider.generate(
          {
            mode: request.mode,
            systemPrompt: buildSystemPrompt(request.mode),
            userPrompt: request.prompt,
            context: request.context,
          },
          signal,
        )) {
          if (event.type === "text_delta") {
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
          }
        }
        yield { type: "done" };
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
          code: "PROVIDER_ERROR",
          message: error instanceof Error ? error.message : "Provider failed",
        };
      }
    },
  };
}
