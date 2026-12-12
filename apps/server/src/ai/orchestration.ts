import {
  AIProposalDraftSchema,
  type AIGatewayEvent,
  type AITurnHttpRequest,
} from "@thinking/core";
import type { LLMProvider } from "./provider/openai-compatible.js";
import { buildSystemPrompt } from "./prompts.js";

export function createAIOrchestrator(provider: LLMProvider) {
  return {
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
