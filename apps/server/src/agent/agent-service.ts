import { randomUUID } from "node:crypto";
import type {
  AgentRunRecord,
  AgentRunStatus,
  AgentRunStore,
  AgentRuntimePort,
  AgentTaskManifest,
} from "./contracts.js";

export interface AgentServiceOptions {
  runtime: AgentRuntimePort;
  runStore: AgentRunStore;
  now?: () => number;
  newId?: () => string;
}

export interface AgentRunOptions {
  signal?: AbortSignal;
}

export function createAgentService(options: AgentServiceOptions) {
  const now = options.now ?? Date.now;
  const newId = options.newId ?? randomUUID;

  async function run(
    manifest: AgentTaskManifest,
    runOptions: AgentRunOptions = {},
  ): Promise<AgentRunRecord> {
    const runId = newId();
    const attemptId = newId();
    const startedAt = now();
    const runtimeName = manifest.runtimeRequirements?.runtime ?? "fake";
    const record: AgentRunRecord = {
      id: runId,
      taskManifest: structuredClone(manifest),
      status: "running",
      currentAttempt: {
        attemptId,
        runtime: runtimeName,
        status: "running",
        startedAt,
      },
      runtimeSessionRefs: [],
      resultRefs: {
        evidenceRefs: [],
        proposalIds: [],
      },
      createdAt: startedAt,
      updatedAt: startedAt,
    };
    await options.runStore.saveRun(record);

    let status: AgentRunStatus = "failed";
    let failureSummary: string | undefined;
    let answerText = "";
    let session: Awaited<ReturnType<AgentRuntimePort["start"]>> | null = null;

    try {
      if (runOptions.signal?.aborted) {
        status = "cancelled";
      } else {
        session = await options.runtime.start(
          { runId, attemptId, manifest },
          { signal: runOptions.signal },
        );
        record.runtimeSessionRefs.push(session.runtimeSessionRef);
        record.currentAttempt.runtimeSessionRef =
          session.runtimeSessionRef;
        record.updatedAt = now();
        await options.runStore.saveRun(record);

        let terminal = false;
        for await (const event of session.events) {
          if (runOptions.signal?.aborted) {
            await session.cancel();
            status = "cancelled";
            terminal = true;
            break;
          }
          if (event.type === "text_delta") {
            answerText += event.text;
            continue;
          }
          if (event.type === "completed") {
            status = "completed";
            if (event.answer !== undefined) answerText = event.answer;
            terminal = true;
            break;
          }
          if (event.type === "failed") {
            status = "failed";
            failureSummary = event.message;
            terminal = true;
            break;
          }
          if (event.type === "cancelled") {
            status = "cancelled";
            terminal = true;
            break;
          }
        }
        if (!terminal) {
          status = "failed";
          failureSummary = "Runtime ended without a terminal event";
        }
      }
    } catch (error) {
      status = "failed";
      failureSummary =
        error instanceof Error ? error.message : "Agent runtime failed";
    } finally {
      if (session) {
        try {
          await session.dispose();
        } catch {
          // Disposal failure must not overwrite the terminal run outcome.
        }
      }
    }

    const finishedAt = now();
    record.status = status;
    record.currentAttempt.status = status;
    record.currentAttempt.finishedAt = finishedAt;
    if (failureSummary) {
      record.failureSummary = failureSummary;
      record.currentAttempt.failureSummary = failureSummary;
    }
    if (status === "completed") {
      record.resultRefs.answerText = answerText;
    }
    // Successful tool invocations that explicitly reference result artifacts
    // (for example a drafted Proposal and its cited evidence) remain attached
    // even when a later cancellation or failure occurs.
    const invocations = await options.runStore.listToolInvocations(runId);
    const evidenceRefs = new Set(record.resultRefs.evidenceRefs);
    const proposalIds = new Set(record.resultRefs.proposalIds);
    for (const invocation of invocations) {
      if (invocation.status !== "succeeded") continue;
      for (const ref of invocation.resultSummary?.evidenceRefs ?? []) {
        evidenceRefs.add(ref);
      }
      for (const proposalId of invocation.resultSummary?.proposalIds ?? []) {
        proposalIds.add(proposalId);
      }
    }
    record.resultRefs.evidenceRefs = [...evidenceRefs];
    record.resultRefs.proposalIds = [...proposalIds];
    record.updatedAt = finishedAt;
    await options.runStore.saveRun(record);
    return structuredClone(record);
  }

  return { run };
}
