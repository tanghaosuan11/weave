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

export interface StartedAgentRun {
  run: AgentRunRecord;
  completion: Promise<AgentRunRecord>;
}

export function createAgentService(options: AgentServiceOptions) {
  const now = options.now ?? Date.now;
  const newId = options.newId ?? randomUUID;
  const active = new Map<
    string,
    { controller: AbortController; completion: Promise<AgentRunRecord> }
  >();

  function createRecord(manifest: AgentTaskManifest): AgentRunRecord {
    const runId = newId();
    const attemptId = newId();
    const startedAt = now();
    return {
      id: runId,
      taskManifest: structuredClone(manifest),
      status: "running",
      currentAttempt: {
        attemptId,
        runtime: manifest.runtimeRequirements?.runtime ?? "fake",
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
  }

  async function executeRun(
    record: AgentRunRecord,
    manifest: AgentTaskManifest,
    signal: AbortSignal,
    budgetState: { durationExceeded: boolean },
  ): Promise<AgentRunRecord> {
    let status: AgentRunStatus = "failed";
    let failureSummary: string | undefined;
    let answerText = "";
    let session: Awaited<ReturnType<AgentRuntimePort["start"]>> | null = null;
    const timeoutSummary = `Agent run exceeded time budget (${manifest.budget?.maxDurationMs ?? 0}ms)`;
    const abortedStatus = (): AgentRunStatus =>
      budgetState.durationExceeded ? "failed" : "cancelled";

    try {
      if (signal.aborted) {
        status = abortedStatus();
        if (budgetState.durationExceeded) failureSummary = timeoutSummary;
      } else {
        session = await options.runtime.start(
          { runId: record.id, attemptId: record.currentAttempt.attemptId, manifest },
          { signal },
        );
        record.runtimeSessionRefs.push(session.runtimeSessionRef);
        record.currentAttempt.runtimeSessionRef =
          session.runtimeSessionRef;
        record.updatedAt = now();
        await options.runStore.saveRun(record);

        let terminal = false;
        for await (const event of session.events) {
          if (signal.aborted) {
            await session.cancel();
            status = abortedStatus();
            if (budgetState.durationExceeded) failureSummary = timeoutSummary;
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
    const invocations = await options.runStore.listToolInvocations(record.id);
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

  async function start(
    manifest: AgentTaskManifest,
    runOptions: AgentRunOptions = {},
  ): Promise<StartedAgentRun> {
    const record = createRecord(manifest);
    await options.runStore.saveRun(record);
    const initial = structuredClone(record);
    const controller = new AbortController();
    const externalSignal = runOptions.signal;
    const onExternalAbort = () => controller.abort();
    if (externalSignal) {
      if (externalSignal.aborted) controller.abort();
      else {
        externalSignal.addEventListener("abort", onExternalAbort, {
          once: true,
        });
      }
    }
    let completion!: Promise<AgentRunRecord>;
    const budgetState = { durationExceeded: false };
    const maxDurationMs = manifest.budget?.maxDurationMs;
    const timer =
      typeof maxDurationMs === "number" && maxDurationMs > 0
        ? setTimeout(() => {
            budgetState.durationExceeded = true;
            controller.abort();
          }, maxDurationMs)
        : undefined;
    timer?.unref?.();
    completion = executeRun(
      record,
      manifest,
      controller.signal,
      budgetState,
    ).finally(() => {
      if (timer) clearTimeout(timer);
      if (externalSignal) {
        externalSignal.removeEventListener("abort", onExternalAbort);
      }
      if (active.get(record.id)?.completion === completion) {
        active.delete(record.id);
      }
    });
    active.set(record.id, { controller, completion });
    // Background runs must not become unhandled rejections when an HTTP caller
    // polls the persisted record instead of awaiting completion.
    void completion.catch(() => {});
    return { run: initial, completion };
  }

  async function run(
    manifest: AgentTaskManifest,
    runOptions: AgentRunOptions = {},
  ): Promise<AgentRunRecord> {
    const started = await start(manifest, runOptions);
    return started.completion;
  }

  async function cancel(runId: string): Promise<boolean> {
    const entry = active.get(runId);
    if (!entry) return false;
    entry.controller.abort();
    return true;
  }

  return { run, start, cancel };
}
