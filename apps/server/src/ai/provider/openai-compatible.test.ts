import { afterEach, describe, expect, it, vi } from "vitest";
import { createOpenAICompatibleProvider } from "./openai-compatible.js";

function streamingResponse(chunks: string[]): Response {
  const encoder = new TextEncoder();
  return new Response(
    new ReadableStream({
      start(controller) {
        for (const chunk of chunks) {
          controller.enqueue(encoder.encode(chunk));
        }
        // Deliberately keep the connection open, like some gateways do.
      },
    }),
    { status: 200 },
  );
}

function closedStreamingResponse(chunks: string[]): Response {
  const encoder = new TextEncoder();
  return new Response(
    new ReadableStream({
      start(controller) {
        for (const chunk of chunks) {
          controller.enqueue(encoder.encode(chunk));
        }
        controller.close();
      },
    }),
    { status: 200 },
  );
}

function hangingResponse(): Response {
  return new Response(
    new ReadableStream({
      start() {
        // Never enqueue or close, like a stalled provider stream.
      },
    }),
    { status: 200 },
  );
}

function createProvider(options?: { timeoutMs?: number }) {
  return createOpenAICompatibleProvider({
    apiKey: "test-key",
    baseUrl: "https://example.test/v1",
    model: "test-model",
    ...(options?.timeoutMs ? { timeoutMs: options.timeoutMs } : {}),
  });
}

async function collect(
  provider: ReturnType<typeof createProvider>,
  signal?: AbortSignal,
): Promise<unknown[]> {
  const events: unknown[] = [];
  for await (const event of provider.generate(
    {
      mode: "answer",
      systemPrompt: "system",
      userPrompt: "user",
      context: {},
    },
    signal,
  )) {
    events.push(event);
  }
  return events;
}

describe("createOpenAICompatibleProvider", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("ends on finish_reason even when the gateway keeps the connection open", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        streamingResponse([
          'data: {"choices":[{"delta":{"content":"好"},"finish_reason":"stop"}]}\n\n',
        ]),
      ),
    );

    const events = await collect(createProvider());
    expect(events).toEqual([
      { type: "text_delta", text: "好" },
      { type: "finish", reason: "stop" },
    ]);
  });

  it("streams reasoning tokens separately from the answer", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        streamingResponse([
          'data: {"choices":[{"delta":{"reasoning_content":"先想"}}]}\n\n',
          'data: {"choices":[{"delta":{"reasoning_content":"一下"}}]}\n\n',
          'data: {"choices":[{"delta":{"content":"好"},"finish_reason":"stop"}]}\n\n',
        ]),
      ),
    );

    const events = await collect(createProvider());
    expect(events).toEqual([
      { type: "reasoning_delta", text: "先想" },
      { type: "reasoning_delta", text: "一下" },
      { type: "text_delta", text: "好" },
      { type: "finish", reason: "stop" },
    ]);
  });

  it("ends on [DONE] even when the gateway keeps the connection open", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        streamingResponse([
          'data: {"choices":[{"delta":{"content":"好"}}]}\n\n',
          "data: [DONE]\n\n",
        ]),
      ),
    );

    const events = await collect(createProvider());
    expect(events).toEqual([
      { type: "text_delta", text: "好" },
      { type: "finish", reason: "stop" },
    ]);
  });

  it("reports finish_reason=length as an incomplete finish", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        streamingResponse([
          'data: {"choices":[{"delta":{"content":"写到一半"},"finish_reason":"length"}]}\n\n',
        ]),
      ),
    );

    const events = await collect(createProvider());
    expect(events).toEqual([
      { type: "text_delta", text: "写到一半" },
      { type: "finish", reason: "length" },
    ]);
  });

  it("reports a stream that ends without finish_reason or [DONE] as unexpected_eof", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        closedStreamingResponse([
          'data: {"choices":[{"delta":{"content":"未完成"}}]}\n\n',
        ]),
      ),
    );

    const events = await collect(createProvider());
    expect(events).toEqual([
      { type: "text_delta", text: "未完成" },
      { type: "finish", reason: "unexpected_eof" },
    ]);
  });

  it("uses the mode-specific timeout for the active request mode", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => hangingResponse()),
    );
    const provider = createOpenAICompatibleProvider({
      apiKey: "test-key",
      baseUrl: "https://example.test/v1",
      model: "test-model",
      timeoutMs: 5_000,
      timeoutByMode: { extract: 20 },
    });
    await expect(
      (async () => {
        for await (const _event of provider.generate({
          mode: "extract",
          systemPrompt: "system",
          userPrompt: "user",
          context: {},
        })) {
          // consume
        }
      })(),
    ).rejects.toMatchObject({ code: "TIMEOUT" });
  });

  it("aborts a stalled stream with a timeout error", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => hangingResponse()),
    );

    await expect(
      collect(createProvider({ timeoutMs: 20 })),
    ).rejects.toMatchObject({
      code: "TIMEOUT",
      name: "ProviderTimeoutError",
    });
  });
});
