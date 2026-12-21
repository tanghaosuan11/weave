import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openDatabase } from "../infrastructure/db/client.js";
import { createWriteCoordinator } from "../infrastructure/db/write-coordinator.js";
import {
  AgentSessionServiceError,
  createPiSessionService,
} from "./agent-session-service.js";
import { createSqliteAgentSessionOperationStore } from "./agent-session-operations-sqlite.js";

const tempDirs: string[] = [];
afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    rmSync(dir, { recursive: true, force: true });
  }
});

function setup() {
  const { db, sqlite, readDb } = openDatabase(":memory:");
  const coordinator = createWriteCoordinator(sqlite);
  const operations = createSqliteAgentSessionOperationStore(db, {
    readDb,
    coordinator,
  });
  const sessionDir = mkdtempSync(join(tmpdir(), "weave-session-service-"));
  tempDirs.push(sessionDir);
  mkdirSync(sessionDir, { recursive: true });
  let time = 10_000;
  let id = 0;
  const service = createPiSessionService({
    sessionDir,
    operations,
    now: () => time++,
    newId: () => `op-${++id}`,
  });
  return { db, sqlite, readDb, coordinator, operations, sessionDir, service };
}

function seedSession(sessionDir: string, sessionId: string, content: string) {
  const file = join(sessionDir, `2026-01-01T00-00-00-000Z_${sessionId}.jsonl`);
  writeFileSync(file, content);
  return file;
}

describe("Pi session export/delete/invalidate contract", () => {
  it("exports transcript content and records the success", async () => {
    const harness = setup();
    const sessionId = "11111111-1111-4111-8111-111111111111";
    const sessionRef = `pi:${sessionId}`;
    const content = '{"type":"session","id":"..."}\n{"role":"user"}\n';
    seedSession(harness.sessionDir, sessionId, content);

    const exported = await harness.service.exportSession(sessionRef);
    expect(exported).toMatchObject({
      sessionRef,
      sessionId,
      content,
      bytes: Buffer.byteLength(content, "utf8"),
      sha256: createHash("sha256").update(content).digest("hex"),
    });
    const operations = await harness.operations.listOperations(sessionRef);
    expect(operations).toHaveLength(1);
    expect(operations[0]).toMatchObject({
      sessionRef,
      operation: "export",
      status: "succeeded",
      result: {
        bytes: exported.bytes,
        sha256: exported.sha256,
      },
    });
  });

  it("records failed operations instead of reporting false success", async () => {
    const harness = setup();
    const sessionId = "22222222-2222-4222-8222-222222222222";
    const sessionRef = `pi:${sessionId}`;

    await expect(harness.service.exportSession(sessionRef)).rejects.toMatchObject({
      code: "SESSION_NOT_FOUND",
    });
    await expect(harness.service.deleteSession(sessionRef)).rejects.toMatchObject({
      code: "SESSION_NOT_FOUND",
    });
    await expect(
      harness.service.exportSession("pi:cancelled:run:attempt"),
    ).rejects.toMatchObject({ code: "INVALID_REF" });

    const operations = await harness.operations.listOperations();
    expect(operations).toHaveLength(3);
    expect(operations.every((operation) => operation.status === "failed")).toBe(
      true,
    );
    expect(operations.map((operation) => operation.errorCode)).toEqual([
      "SESSION_NOT_FOUND",
      "SESSION_NOT_FOUND",
      "INVALID_REF",
    ]);
    expect(await harness.service.isSessionUsable(sessionRef)).toBe(false);
  });

  it("invalidates a reference durably and refuses duplicate invalidation", async () => {
    const harness = setup();
    const sessionId = "33333333-3333-4333-8333-333333333333";
    const sessionRef = `pi:${sessionId}`;
    seedSession(harness.sessionDir, sessionId, '{"type":"session"}\n');

    expect(await harness.service.isSessionUsable(sessionRef)).toBe(true);
    const result = await harness.service.invalidateSession(sessionRef);
    expect(result).toEqual({ sessionRef, invalidated: true });
    expect(await harness.service.isSessionUsable(sessionRef)).toBe(false);

    await expect(
      harness.service.invalidateSession(sessionRef),
    ).rejects.toMatchObject({ code: "SESSION_ALREADY_INVALIDATED" });
    const operations = await harness.operations.listOperations(sessionRef);
    expect(operations.map((operation) => operation.status)).toEqual([
      "succeeded",
      "failed",
    ]);

    // The invalidation record survives a fresh store/service instance.
    const reloadedStore = createSqliteAgentSessionOperationStore(harness.db, {
      readDb: harness.readDb,
      coordinator: harness.coordinator,
    });
    const reloadedService = createPiSessionService({
      sessionDir: harness.sessionDir,
      operations: reloadedStore,
    });
    expect(await reloadedService.isSessionUsable(sessionRef)).toBe(false);
  });

  it("deletes transcript files and later access fails through the audit trail", async () => {
    const harness = setup();
    const sessionId = "44444444-4444-4444-8444-444444444444";
    const sessionRef = `pi:${sessionId}`;
    const file = seedSession(
      harness.sessionDir,
      sessionId,
      '{"type":"session"}\n',
    );

    const deleted = await harness.service.deleteSession(sessionRef);
    expect(deleted).toMatchObject({ sessionRef, deleted: true });
    expect(() => readFileSync(file)).toThrow();
    expect(await harness.service.isSessionUsable(sessionRef)).toBe(false);
    await expect(harness.service.exportSession(sessionRef)).rejects.toMatchObject({
      code: "SESSION_NOT_FOUND",
    });
    const operations = await harness.operations.listOperations(sessionRef);
    expect(operations.map((operation) => `${operation.operation}:${operation.status}`)).toEqual([
      "delete:succeeded",
      "export:failed",
    ]);
  });

  it("persists delete intent before unlinking and finalizes the same operation id", async () => {
    const harness = setup();
    const sessionId = "66666666-6666-4666-8666-666666666666";
    const sessionRef = `pi:${sessionId}`;
    const file = seedSession(
      harness.sessionDir,
      sessionId,
      '{"type":"session"}\n',
    );
    const events: Array<{
      id: string;
      operation: string;
      status: string;
      fileExists: boolean;
    }> = [];
    let id = 0;
    const observedOperations = {
      recordOperation(record: Parameters<typeof harness.operations.recordOperation>[0]) {
        events.push({
          id: record.id,
          operation: record.operation,
          status: record.status,
          fileExists: existsSync(file),
        });
        return harness.operations.recordOperation(record);
      },
      listOperations: (ref?: string) => harness.operations.listOperations(ref),
      isInvalidated: (ref: string) => harness.operations.isInvalidated(ref),
    };
    const service = createPiSessionService({
      sessionDir: harness.sessionDir,
      operations: observedOperations,
      now: () => 50,
      newId: () => `delete-op-${++id}`,
    });

    await expect(service.deleteSession(sessionRef)).resolves.toMatchObject({
      sessionRef,
      deleted: true,
    });
    expect(events).toEqual([
      {
        id: "delete-op-1",
        operation: "delete",
        status: "executing",
        fileExists: true,
      },
      {
        id: "delete-op-1",
        operation: "delete",
        status: "succeeded",
        fileExists: false,
      },
    ]);
    const stored = await harness.operations.listOperations(sessionRef);
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({
      id: "delete-op-1",
      status: "succeeded",
      result: { deleted: true },
    });
  });

  it("leaves delete intent executing if final audit persistence fails after unlink", async () => {
    const harness = setup();
    const sessionId = "77777777-7777-4777-8777-777777777777";
    const sessionRef = `pi:${sessionId}`;
    const file = seedSession(
      harness.sessionDir,
      sessionId,
      '{"type":"session"}\n',
    );
    const failingFinalizeStore = {
      recordOperation(record: Parameters<typeof harness.operations.recordOperation>[0]) {
        if (record.operation === "delete" && record.status === "succeeded") {
          throw new Error("audit storage unavailable");
        }
        return harness.operations.recordOperation(record);
      },
      listOperations: (ref?: string) => harness.operations.listOperations(ref),
      isInvalidated: (ref: string) => harness.operations.isInvalidated(ref),
    };
    const service = createPiSessionService({
      sessionDir: harness.sessionDir,
      operations: failingFinalizeStore,
      newId: () => "delete-crash-op",
    });

    await expect(service.deleteSession(sessionRef)).rejects.toMatchObject({
      code: "OPERATION_FAILED",
      message: expect.stringContaining("audit finalization failed"),
    });
    expect(existsSync(file)).toBe(false);
    const stored = await harness.operations.listOperations(sessionRef);
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({
      id: "delete-crash-op",
      operation: "delete",
      status: "executing",
    });
  });

  it("records failures when sessions are not persisted", async () => {
    const { db, sqlite, readDb } = openDatabase(":memory:");
    const coordinator = createWriteCoordinator(sqlite);
    const operations = createSqliteAgentSessionOperationStore(db, {
      readDb,
      coordinator,
    });
    const service = createPiSessionService({ operations });
    const sessionRef = "pi:55555555-5555-4555-8555-555555555555";
    await expect(service.exportSession(sessionRef)).rejects.toMatchObject({
      code: "SESSION_NOT_PERSISTED",
    });
    const ops = await operations.listOperations(sessionRef);
    expect(ops[0]).toMatchObject({
      status: "failed",
      errorCode: "SESSION_NOT_PERSISTED",
    });
    expect(await service.isSessionUsable(sessionRef)).toBe(false);
    expect(AgentSessionServiceError).toBeDefined();
  });
});
