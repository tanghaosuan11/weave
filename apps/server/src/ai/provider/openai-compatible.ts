import type { AITaskMode, AIContext } from "@thinking/core";

export interface ProviderRequest {
  mode: AITaskMode;
  systemPrompt: string;
  userPrompt: string;
  context: AIContext;
  structuredOutput?: { name: string; schema: unknown };
}

export type ProviderEvent =
  | { type: "text_delta"; text: string }
  | { type: "structured_output"; value: unknown }
  | { type: "usage"; inputTokens?: number; outputTokens?: number };

export interface LLMProvider {
  readonly providerId: string;
  generate(
    input: ProviderRequest,
    signal?: AbortSignal,
  ): AsyncIterable<ProviderEvent>;
}

export function createOpenAICompatibleProvider(options: {
  apiKey: string;
  baseUrl: string;
  model: string;
}): LLMProvider {
  return {
    providerId: "openai-compatible",
    async *generate(input, signal) {
      if (!options.apiKey) {
        throw new Error("OPENAI_API_KEY is not configured");
      }

      const messages = [
        { role: "system", content: input.systemPrompt },
        {
          role: "user",
          content: [
            input.userPrompt,
            "",
            "Context JSON:",
            JSON.stringify(input.context),
          ].join("\n"),
        },
      ];

      const body: Record<string, unknown> = {
        model: options.model,
        messages,
        stream: true,
        temperature: input.mode === "propose" ? 0.2 : 0.4,
      };

      if (input.mode === "propose") {
        body.response_format = { type: "json_object" };
      }

      const response = await fetch(`${options.baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${options.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
        signal,
      });

      if (!response.ok || !response.body) {
        const text = await response.text();
        throw new Error(text || `Provider HTTP ${response.status}`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let assembled = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith("data:")) continue;
          const payload = trimmed.slice(5).trim();
          if (payload === "[DONE]") continue;
          let parsed: {
            choices?: Array<{ delta?: { content?: string } }>;
            usage?: { prompt_tokens?: number; completion_tokens?: number };
          };
          try {
            parsed = JSON.parse(payload);
          } catch {
            continue;
          }
          const delta = parsed.choices?.[0]?.delta?.content ?? "";
          if (delta) {
            assembled += delta;
            if (input.mode === "answer") {
              yield { type: "text_delta", text: delta };
            }
          }
          if (parsed.usage) {
            yield {
              type: "usage",
              inputTokens: parsed.usage.prompt_tokens,
              outputTokens: parsed.usage.completion_tokens,
            };
          }
        }
      }

      if (input.mode === "propose") {
        let value: unknown;
        try {
          value = JSON.parse(assembled);
        } catch {
          throw new Error("Model did not return valid JSON for propose mode");
        }
        yield { type: "structured_output", value };
        // Also surface response text if present
        if (
          typeof value === "object" &&
          value &&
          "response" in value &&
          typeof (value as { response: unknown }).response === "string"
        ) {
          yield {
            type: "text_delta",
            text: (value as { response: string }).response,
          };
        }
      }
    },
  };
}
