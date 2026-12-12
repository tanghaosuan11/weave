import type { CommandError } from "./types.js";

export class CommandFailure extends Error {
  readonly error: CommandError;

  constructor(error: CommandError) {
    super(error.message);
    this.name = "CommandFailure";
    this.error = error;
  }
}

export function fail(
  code: CommandError["code"],
  message: string,
  details?: CommandError["details"],
): never {
  const error: CommandError = { code, message };
  if (details !== undefined) {
    error.details = details;
  }
  throw new CommandFailure(error);
}

export function requireEntity<T>(
  value: T | undefined | null,
  message = "Entity not found",
): T {
  if (value == null) {
    fail("NOT_FOUND", message);
  }
  return value;
}

export function assertRevision(
  expected: string,
  actual: string,
  entity = "entity",
): void {
  if (expected !== actual) {
    fail("REVISION_CONFLICT", `Revision conflict on ${entity}`, {
      expected,
      actual,
    });
  }
}
