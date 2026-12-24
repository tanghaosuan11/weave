import { afterEach, describe, expect, it } from "vitest";
import { loadConfig } from "./config.js";

const touched = [
  "WEAVE_RATE_LIMIT_WINDOW_MS",
  "WEAVE_COMMAND_RATE_LIMIT_MAX",
  "WEAVE_AI_READ_RATE_LIMIT_MAX",
  "WEAVE_AI_WRITE_RATE_LIMIT_MAX",
  "WEAVE_AGENT_READ_RATE_LIMIT_MAX",
  "WEAVE_AGENT_WRITE_RATE_LIMIT_MAX",
  "WEAVE_ATTACHMENT_RATE_LIMIT_MAX",
  "WEAVE_TRUSTED_AGENT_COMMAND_RATE_LIMIT_MAX",
  "WEAVE_TRUSTED_AGENT_TOKEN",
  "WEAVE_TRUSTED_AGENT_PROVIDER",
  "WEAVE_TRUSTED_AGENT_MODEL",
];

const original = new Map(
  touched.map((key) => [key, process.env[key]] as const),
);

afterEach(() => {
  for (const key of touched) {
    const value = original.get(key);
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

describe("loadConfig rate limits and trusted agent", () => {
  it("loads configurable limits, allows disabling with 0, and reads trusted agent auth", () => {
    process.env.WEAVE_RATE_LIMIT_WINDOW_MS = "30000";
    process.env.WEAVE_COMMAND_RATE_LIMIT_MAX = "900";
    process.env.WEAVE_AI_READ_RATE_LIMIT_MAX = "0";
    process.env.WEAVE_AI_WRITE_RATE_LIMIT_MAX = "50";
    process.env.WEAVE_AGENT_READ_RATE_LIMIT_MAX = "400";
    process.env.WEAVE_AGENT_WRITE_RATE_LIMIT_MAX = "25";
    process.env.WEAVE_ATTACHMENT_RATE_LIMIT_MAX = "80";
    process.env.WEAVE_TRUSTED_AGENT_COMMAND_RATE_LIMIT_MAX = "1500";
    process.env.WEAVE_TRUSTED_AGENT_TOKEN = "local-secret";
    process.env.WEAVE_TRUSTED_AGENT_PROVIDER = "local-agent";
    process.env.WEAVE_TRUSTED_AGENT_MODEL = "agent-model";

    const config = loadConfig();
    expect(config.rateLimits).toEqual({
      windowMs: 30000,
      commandMax: 900,
      aiReadMax: 0,
      aiWriteMax: 50,
      agentReadMax: 400,
      agentWriteMax: 25,
      attachmentMax: 80,
      trustedAgentCommandMax: 1500,
    });
    expect(config.trustedAgentToken).toBe("local-secret");
    expect(config.trustedAgentProvider).toBe("local-agent");
    expect(config.trustedAgentModel).toBe("agent-model");
  });

  it("falls back safely for invalid limits and empty tokens", () => {
    process.env.WEAVE_RATE_LIMIT_WINDOW_MS = "10";
    process.env.WEAVE_COMMAND_RATE_LIMIT_MAX = "-5";
    process.env.WEAVE_TRUSTED_AGENT_TOKEN = "   ";
    const config = loadConfig();
    expect(config.rateLimits.windowMs).toBe(60_000);
    expect(config.rateLimits.commandMax).toBe(600);
    expect(config.trustedAgentToken).toBe("");
    expect(config.trustedAgentProvider).toBe("trusted-local-agent");
  });
});
