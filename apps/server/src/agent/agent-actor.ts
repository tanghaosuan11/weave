import type { Actor } from "@thinking/core";
import type { AgentRunRecord } from "./contracts.js";

/**
 * Server-derived actor for durable writes made on behalf of an Agent Run.
 * Public HTTP clients cannot claim this identity; trusted server entries call
 * CommandBus with this actor so audit and provenance reflect the actual origin.
 */
export function actorForAgentRun(run: AgentRunRecord): Actor {
  const provider =
    run.currentAttempt.provider ??
    run.taskManifest.runtimeRequirements?.provider ??
    run.currentAttempt.runtime;
  const model =
    run.currentAttempt.model ?? run.taskManifest.runtimeRequirements?.model;
  return {
    type: "ai",
    ...(provider ? { provider } : {}),
    ...(model ? { model } : {}),
  };
}
