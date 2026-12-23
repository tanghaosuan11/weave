import { describe, expect, it } from "vitest";
import {
  agentRunIdFromRequestId,
  latestAgentResultRunId,
} from "./agent-result";

describe("agent result message references", () => {
  it("extracts a Run id from the deterministic agent-run request id", () => {
    expect(
      agentRunIdFromRequestId(
        "agent-run:11111111-1111-4111-8111-111111111111",
      ),
    ).toBe("11111111-1111-4111-8111-111111111111");
    expect(agentRunIdFromRequestId("agent-run:")).toBeNull();
    expect(agentRunIdFromRequestId("agent-run:bad id")).toBeNull();
    expect(agentRunIdFromRequestId("request-1")).toBeNull();
    expect(agentRunIdFromRequestId(undefined)).toBeNull();
  });

  it("finds the latest assistant agent result reference in a discussion", () => {
    const messages = [
      { role: "user" as const },
      {
        role: "assistant" as const,
        requestId: "agent-run:run-one",
      },
      { role: "user" as const },
      {
        role: "assistant" as const,
        requestId: "normal-chat-request",
      },
      {
        role: "assistant" as const,
        requestId: "agent-run:run-two",
      },
      { role: "user" as const },
    ];
    expect(latestAgentResultRunId(messages)).toBe("run-two");
    expect(latestAgentResultRunId(messages.slice(0, 4))).toBe("run-one");
    expect(latestAgentResultRunId([])).toBeNull();
    expect(
      latestAgentResultRunId([{ role: "user", requestId: "agent-run:run" }]),
    ).toBeNull();
  });
});
