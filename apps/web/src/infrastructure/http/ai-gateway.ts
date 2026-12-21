import type {
  AIGateway,
  AIGatewayEvent,
  GenerateTurnRequest,
  PreparedDiscussionContext,
} from "@thinking/core";
import { AIProposalDraftSchema } from "@thinking/core";

export async function prepareDiscussionContext(input: {
  boardId: string;
  discussionId: string;
  prompt: string;
  mode?: "answer" | "propose";
  turnReferenceIds?: string[];
}): Promise<PreparedDiscussionContext> {
  const response = await fetch("/api/v1/ai/context/prepare", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(input),
  });
  const data = (await response.json()) as
    | PreparedDiscussionContext
    | { code?: string; message?: string };
  if (!response.ok) {
    const error = data as { code?: string; message?: string };
    throw Object.assign(
      new Error(error.message ?? "Failed to prepare context"),
      { code: error.code ?? "CONTEXT_PREPARE_FAILED" },
    );
  }
  return data as PreparedDiscussionContext;
}

async function* parseSse(
  response: Response,
): AsyncGenerator<AIGatewayEvent> {
  if (!response.body) {
    yield { type: "error", code: "NO_BODY", message: "Empty response body" };
    return;
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const chunks = buffer.split("\n\n");
      buffer = chunks.pop() ?? "";
      for (const chunk of chunks) {
        const lines = chunk.split("\n");
        let event = "message";
        const dataLines: string[] = [];
        for (const line of lines) {
          if (line.startsWith("event:")) event = line.slice(6).trim();
          if (line.startsWith("data:")) dataLines.push(line.slice(5).trim());
        }
        if (dataLines.length === 0) continue;
        const raw = dataLines.join("\n");
        let data: unknown = {};
        try {
          data = JSON.parse(raw);
        } catch {
          data = { text: raw };
        }
        if (event === "reasoning_delta") {
          const text =
            typeof data === "object" &&
            data &&
            "text" in data &&
            typeof (data as { text: unknown }).text === "string"
              ? (data as { text: string }).text
              : "";
          yield { type: "reasoning_delta", text };
        } else if (event === "delta") {
          const text =
            typeof data === "object" &&
            data &&
            "text" in data &&
            typeof (data as { text: unknown }).text === "string"
              ? (data as { text: string }).text
              : "";
          yield { type: "delta", text };
        } else if (event === "proposal_draft") {
          const draftValue =
            typeof data === "object" && data && "draft" in data
              ? (data as { draft: unknown }).draft
              : data;
          const parsed = AIProposalDraftSchema.safeParse(draftValue);
          if (!parsed.success) {
            yield {
              type: "error",
              code: "INVALID_MODEL_OUTPUT",
              message: "Proposal draft failed validation",
            };
          } else {
            yield { type: "proposal_draft", draft: parsed.data };
          }
        } else if (event === "usage") {
          yield {
            type: "usage",
            ...((data as object) ?? {}),
          };
        } else if (event === "done") {
          yield { type: "done" };
        } else if (event === "error") {
          const code =
            typeof data === "object" &&
            data &&
            "code" in data &&
            typeof (data as { code: unknown }).code === "string"
              ? (data as { code: string }).code
              : "PROVIDER_ERROR";
          const message =
            typeof data === "object" &&
            data &&
            "message" in data &&
            typeof (data as { message: unknown }).message === "string"
              ? (data as { message: string }).message
              : "AI request failed";
          yield { type: "error", code, message };
        }
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}

export async function continueAssistantTurn(
  messageId: string,
): Promise<{ messageId: string }> {
  const response = await fetch(
    `/api/v1/ai/assistant-turns/${encodeURIComponent(messageId)}/continue`,
    {
      method: "POST",
      headers: { Accept: "application/json" },
    },
  );
  const data = (await response.json().catch(() => null)) as
    | { messageId?: string; message?: string; code?: string }
    | null;
  if (!response.ok || !data?.messageId) {
    throw new Error(data?.message ?? `Continue failed (${response.status})`);
  }
  return { messageId: data.messageId };
}

export async function cancelAssistantTurn(
  messageId: string,
): Promise<void> {
  await fetch(
    `/api/v1/ai/assistant-turns/${encodeURIComponent(messageId)}/cancel`,
    { method: "POST" },
  ).catch(() => undefined);
}

export const httpAIGateway: AIGateway = {
  async *streamTurn(request: GenerateTurnRequest, signal?: AbortSignal) {
    let response: Response;
    try {
      response = await fetch("/api/v1/ai/turn", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "text/event-stream",
        },
        body: JSON.stringify({
          requestId: request.requestId,
          mode: request.mode,
          prompt: request.prompt,
          boardId: request.boardId,
          discussionId: request.discussionId,
          assistantMessageId: request.assistantMessageId,
          contextHash: request.contextHash,
          requestHash: request.requestHash,
        }),
        signal,
      });
    } catch (error) {
      yield {
        type: "error",
        code: "NETWORK_ERROR",
        message:
          error instanceof Error ? error.message : "Failed to reach AI server",
      };
      return;
    }

    if (!response.ok) {
      const text = await response.text();
      yield {
        type: "error",
        code: "HTTP_ERROR",
        message: text || `HTTP ${response.status}`,
      };
      return;
    }

    yield* parseSse(response);
  },
};
