import {
  allCommandHandlers,
  createCommandBus,
  type AppCommand,
  type Actor,
  type CommandBus,
  type CommandEnvelope,
} from "@thinking/core";
import { randomUUID } from "node:crypto";
import type { TransactionRunner } from "@thinking/core";

export function createServerCommandBus(runner: TransactionRunner): CommandBus {
  return createCommandBus(runner, allCommandHandlers);
}

export function envelope(
  command: AppCommand,
  actor: Actor = { type: "user" },
  extras?: Partial<CommandEnvelope["meta"]>,
): CommandEnvelope {
  return {
    meta: {
      commandId: randomUUID(),
      actor,
      issuedAt: Date.now(),
      ...extras,
    },
    command,
  };
}
