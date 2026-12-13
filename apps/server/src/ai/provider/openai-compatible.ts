import { randomUUID } from "node:crypto";
import type { AITaskMode } from "@thinking/core";

export interface ProviderRequest {
  mode: AITaskMode;
  systemPrompt: string;
  userPrompt: string;
  /** Already serialized context; review mode uses an alias-only view. */
  context: unknown;
  /** Stable per conversation/request when the provider routes by session. */
  sessionId?: string;
  structuredOutput?: { name: string; schema: unknown };
}

export type ProviderEvent =
  | { type: "reasoning_delta"; text: string }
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
  const fallbackSessionId = randomUUID();
  return {
    providerId: "openai-compatible",
    async *generate(input, signal) {
      if (!options.apiKey) {
        throw new Error(
          "No LLM API key configured (set OPENAI_API_KEY or OPENCODE_API_KEY)",
        );
      }

      const headers: Record<string, string> = {
        Authorization: `Bearer ${options.apiKey}`,
        "Content-Type": "application/json",
        "User-Agent": "weave/0.1",
      };
      if (options.baseUrl.includes("opencode.ai")) {
        headers["x-opencode-session"] = input.sessionId ?? fallbackSessionId;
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

      const wantsJson = input.mode !== "answer";
      const body: Record<string, unknown> = {
        model: options.model,
        messages,
        stream: true,
        temperature: wantsJson ? 0.2 : 0.4,
      };

      if (wantsJson) {
        body.response_format = { type: "json_object" };
      }

      const response = await fetch(`${options.baseUrl}/chat/completions`, {
        method: "POST",
        headers,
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

      let finished = false;
      while (!finished) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith("data:")) continue;
          const payload = trimmed.slice(5).trim();
          if (payload === "[DONE]") {
            // Some gateways keep the HTTP connection open after the final
            // token. Stop reading here instead of waiting for the socket.
            finished = true;
            break;
          }
          let parsed: {
            choices?: Array<{
              delta?: {
                content?: string;
                reasoning_content?: string;
                reasoning?: string;
              };
              finish_reason?: string | null;
            }>;
            usage?: { prompt_tokens?: number; completion_tokens?: number };
          };
          try {
            parsed = JSON.parse(payload);
          } catch {
            continue;
          }
          const reasoning =
            parsed.choices?.[0]?.delta?.reasoning_content ??
            parsed.choices?.[0]?.delta?.reasoning ??
            "";
          if (reasoning) {
            yield { type: "reasoning_delta", text: reasoning };
          }
          const delta = parsed.choices?.[0]?.delta?.content ?? "";
          if (delta) {
            assembled += delta;
            if (!wantsJson) {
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
          if (parsed.choices?.[0]?.finish_reason) {
            // The gateway may keep the HTTP connection open after the model
            // reports completion. Treat finish_reason as the end of stream.
            finished = true;
            break;
          }
        }
      }
      if (finished) {
        await reader.cancel().catch(() => {});
      }

      if (wantsJson) {
        let value: unknown;
        try {
          value = JSON.parse(assembled);
        } catch {
          throw new Error(
            `Model did not return valid JSON for ${input.mode} mode`,
          );
        }
        yield { type: "structured_output", value };
        // Also surface response text if present (propose mode).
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
