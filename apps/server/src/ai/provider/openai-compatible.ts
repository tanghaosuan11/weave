import { randomUUID } from "node:crypto";
import type { AITaskMode, ProviderFinishReason } from "@thinking/core";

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
  | { type: "usage"; inputTokens?: number; outputTokens?: number }
  | { type: "finish"; reason: ProviderFinishReason };

export interface LLMProvider {
  readonly providerId: string;
  generate(
    input: ProviderRequest,
    signal?: AbortSignal,
  ): AsyncIterable<ProviderEvent>;
}

export const DEFAULT_AI_TIMEOUT_MS = 180_000;

export class ProviderTimeoutError extends Error {
  readonly code = "TIMEOUT";

  constructor(readonly timeoutMs: number) {
    super(
      `AI request timed out after ${Math.round(timeoutMs / 1000)}s`,
    );
    this.name = "ProviderTimeoutError";
  }
}

export function createOpenAICompatibleProvider(options: {
  apiKey: string;
  baseUrl: string;
  model: string;
  timeoutMs?: number;
  timeoutByMode?: Partial<Record<AITaskMode, number>>;
}): LLMProvider {
  const fallbackSessionId = randomUUID();
  const fallbackTimeoutMs =
    options.timeoutMs && options.timeoutMs > 0
      ? options.timeoutMs
      : DEFAULT_AI_TIMEOUT_MS;
  return {
    providerId: "openai-compatible",
    async *generate(input, signal) {
      if (!options.apiKey) {
        throw new Error(
          "No LLM API key configured (set OPENAI_API_KEY or OPENCODE_API_KEY)",
        );
      }
      const configuredModeTimeout = options.timeoutByMode?.[input.mode];
      const timeoutMs =
        configuredModeTimeout && configuredModeTimeout > 0
          ? configuredModeTimeout
          : fallbackTimeoutMs;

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

      const controller = new AbortController();
      let timedOut = false;
      let rejectAbort: ((reason?: unknown) => void) | undefined;
      const aborted = new Promise<never>((_, reject) => {
        rejectAbort = reject;
      });
      const abort = () => {
        controller.abort();
        rejectAbort?.(
          new DOMException("AI request aborted", "AbortError"),
        );
      };
      const onExternalAbort = () => abort();
      if (signal) {
        if (signal.aborted) {
          abort();
        } else {
          signal.addEventListener("abort", onExternalAbort, { once: true });
        }
      }
      const timer = setTimeout(() => {
        timedOut = true;
        abort();
      }, timeoutMs);
      timer.unref?.();

      let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
      try {
        const response = await Promise.race([
          fetch(`${options.baseUrl}/chat/completions`, {
            method: "POST",
            headers,
            body: JSON.stringify(body),
            signal: controller.signal,
          }),
          aborted,
        ]);

        if (!response.ok || !response.body) {
          const text = await response.text();
          throw new Error(text || `Provider HTTP ${response.status}`);
        }

        reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let assembled = "";
        let finishReason: ProviderFinishReason | null = null;
        let sawDone = false;

        let finished = false;
        while (!finished) {
          const { done, value } = await Promise.race([
            reader.read(),
            aborted,
          ]);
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
              sawDone = true;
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
            const rawFinishReason = parsed.choices?.[0]?.finish_reason;
            if (rawFinishReason) {
              // The gateway may keep the HTTP connection open after the model
              // reports completion. Treat finish_reason as the end of stream.
              finishReason =
                rawFinishReason === "stop"
                  ? "stop"
                  : rawFinishReason === "length"
                    ? "length"
                    : rawFinishReason === "content_filter"
                      ? "content_filter"
                      : "provider_error";
              finished = true;
              break;
            }
          }
        }

        if (finishReason === null) {
          finishReason = sawDone ? "stop" : "unexpected_eof";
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
        yield { type: "finish", reason: finishReason };
      } catch (error) {
        if (timedOut) {
          console.warn(
            `[ai] ${input.mode} timed out after ${timeoutMs}ms`,
          );
          throw new ProviderTimeoutError(timeoutMs);
        }
        throw error;
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener("abort", onExternalAbort);
        await reader?.cancel().catch(() => {});
      }
    },
  };
}
