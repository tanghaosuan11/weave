import { randomUUID } from "node:crypto";
import type {
  AgentEvidenceRecord,
  AgentRunRecord,
  AgentRunStatus,
  AgentRunStore,
  AgentRuntimePort,
  AgentTaskManifest,
  AgentToolInvocationRecord,
  AgentToolResultSummary,
  AgentTokenUsage,
} from "./contracts.js";
import {
  agentResearchResultSchema,
  validateResearchResultEvidenceRefs,
  type AgentResearchResultV1,
} from "./research-result.js";

interface ObservationCandidate {
  invocation: AgentToolInvocationRecord;
  summary: AgentToolResultSummary;
  order: number;
  priority: number;
}

function derivationPriority(summary: AgentToolResultSummary): number {
  if (summary.trust.derivation === "observation") return 2;
  if (summary.trust.derivation === "analysis") return 1;
  return 0;
}

/**
 * Promote only explicitly cited evidence refs into structured Run Audit
 * records. Each ref is linked back to the observation invocation that produced
 * it (rather than the proposal invocation that cited it) when available.
 */
export function buildEvidenceRecords(
  invocations: AgentToolInvocationRecord[],
  citedRefs: string[],
  existingRecords: AgentEvidenceRecord[],
): AgentEvidenceRecord[] {
  const existingByRef = new Map(
    existingRecords.map((record) => [record.ref, record]),
  );
  const observationByRef = new Map<string, ObservationCandidate>();
  const citationByRef = new Map<string, AgentToolInvocationRecord>();

  invocations.forEach((invocation, order) => {
    if (invocation.status !== "succeeded") return;
    const summary = invocation.resultSummary;
    if (!summary) return;
    const priority = derivationPriority(summary);
    for (const ref of summary.sourceRefs) {
      const current = observationByRef.get(ref);
      if (
        !current ||
        priority > current.priority ||
        (priority === current.priority && order < current.order)
      ) {
        observationByRef.set(ref, { invocation, summary, order, priority });
      }
    }
    for (const ref of summary.evidenceRefs ?? []) {
      if (!citationByRef.has(ref)) citationByRef.set(ref, invocation);
    }
  });

  const records: AgentEvidenceRecord[] = [];
  for (const ref of citedRefs) {
    const existing = existingByRef.get(ref);
    const observation = observationByRef.get(ref);
    const observationExcerpt = observation?.summary.sourceExcerpts?.[ref];
    if (existing) {
      records.push(
        existing.excerpt || !observationExcerpt
          ? existing
          : {
              ...existing,
              excerpt: observationExcerpt.text,
              excerptTruncated: observationExcerpt.truncated,
            },
      );
      continue;
    }
    const source = observation?.invocation ?? citationByRef.get(ref);
    if (!source) continue;
    const summary = observation?.summary ?? source.resultSummary;
    const excerpt =
      observationExcerpt ?? summary?.sourceExcerpts?.[ref] ?? undefined;
    records.push({
      ref,
      sourceType: summary?.sourceType ?? "weave",
      ...(summary?.revision ? { revision: summary.revision } : {}),
      observedAt:
        summary?.observedAt ?? source.finishedAt ?? source.startedAt,
      invocationId: source.id,
      toolId: source.toolId,
      attemptId: source.attemptId,
      truncated: summary?.truncated ?? false,
      trust:
        summary?.trust ?? {
          authority: "authoritative_record",
          verification: "unverified",
          derivation: "observation",
        },
      ...(excerpt
        ? {
            excerpt: excerpt.text,
            excerptTruncated: excerpt.truncated,
          }
        : {}),
    });
  }
  return records;
}

/**
 * Once Evidence Records and Proposal dependencies have captured their own
 * bounded excerpts, remove raw excerpts from Tool Result summaries so uncited
 * tool outputs do not retain local/external content in the Run Audit. The
 * structured Research Result submission is also removed from invocation
 * summaries after promotion: only a completed Run's immutable resultRefs may
 * retain the Result, and failed/cancelled Runs never keep a completed-looking
 * artifact in their audit payloads.
 */
export async function stripToolResultSourceExcerpts(
  store: Pick<AgentRunStore, "recordToolInvocation">,
  invocations: AgentToolInvocationRecord[],
): Promise<AgentToolInvocationRecord[]> {
  const cleaned: AgentToolInvocationRecord[] = [];
  for (const invocation of invocations) {
    const summary = invocation.resultSummary;
    if (!summary?.sourceExcerpts && !summary?.researchResult) {
      cleaned.push(invocation);
      continue;
    }
    const {
      sourceExcerpts: _removedExcerpts,
      researchResult: _removedResult,
      ...resultSummary
    } = summary;
    const next = { ...invocation, resultSummary };
    await store.recordToolInvocation(next);
    cleaned.push(next);
  }
  return cleaned;
}

export interface AgentServiceOptions {
  runtime: AgentRuntimePort;
  runStore: AgentRunStore;
  now?: () => number;
  newId?: () => string;
  /** Post-completion projection hook (for example publishing the result to its Discussion). */
  onRunCompleted?: (run: AgentRunRecord) => void | Promise<void>;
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
        ...(manifest.runtimeRequirements?.model
          ? { model: manifest.runtimeRequirements.model }
          : {}),
        ...(manifest.runtimeRequirements?.provider
          ? { provider: manifest.runtimeRequirements.provider }
          : {}),
        status: "running",
        startedAt,
      },
      runtimeSessionRefs: [],
      resultRefs: {
        evidenceRefs: [],
        evidenceRecords: [],
        proposalIds: [],
        discussionMessages: [],
      },
      createdAt: startedAt,
      updatedAt: startedAt,
    };
  }

  async function executeRun(
    record: AgentRunRecord,
    manifest: AgentTaskManifest,
    signal: AbortSignal,
    budgetState: { durationExceeded: boolean; tokensExceeded: boolean },
  ): Promise<AgentRunRecord> {
    let status: AgentRunStatus = "failed";
    let failureSummary: string | undefined;
    let answerText = "";
    let session: Awaited<ReturnType<AgentRuntimePort["start"]>> | null = null;
    const usage: AgentTokenUsage = {
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      totalTokens: 0,
    };
    const timeoutSummary = `Agent run exceeded time budget (${manifest.budget?.maxDurationMs ?? 0}ms)`;
    const tokenSummary = () =>
      `Agent run exceeded token budget (${usage.totalTokens}/${manifest.budget?.maxTokens ?? 0} tokens)`;
    const abortedStatus = (): AgentRunStatus =>
      budgetState.durationExceeded || budgetState.tokensExceeded
        ? "failed"
        : "cancelled";
    const abortedSummary = (): string | undefined =>
      budgetState.tokensExceeded
        ? tokenSummary()
        : budgetState.durationExceeded
          ? timeoutSummary
          : undefined;

    try {
      if (signal.aborted) {
        status = abortedStatus();
        failureSummary = abortedSummary();
      } else {
        session = await options.runtime.start(
          { runId: record.id, attemptId: record.currentAttempt.attemptId, manifest },
          { signal },
        );
        record.runtimeSessionRefs.push(session.runtimeSessionRef);
        record.currentAttempt.runtimeSessionRef =
          session.runtimeSessionRef;
        if (session.runtimeInfo?.runtimeVersion) {
          record.currentAttempt.runtimeVersion =
            session.runtimeInfo.runtimeVersion;
        }
        if (session.runtimeInfo?.model) {
          record.currentAttempt.model = session.runtimeInfo.model;
        }
        if (session.runtimeInfo?.provider) {
          record.currentAttempt.provider = session.runtimeInfo.provider;
        }
        record.updatedAt = now();
        await options.runStore.saveRun(record);

        let terminal = false;
        for await (const event of session.events) {
          if (signal.aborted) {
            await session.cancel();
            status = abortedStatus();
            failureSummary = abortedSummary();
            terminal = true;
            break;
          }
          if (event.type === "text_delta") {
            answerText += event.text;
            continue;
          }
          if (event.type === "usage") {
            usage.inputTokens += event.usage.inputTokens;
            usage.outputTokens += event.usage.outputTokens;
            usage.cacheReadTokens += event.usage.cacheReadTokens;
            usage.cacheWriteTokens += event.usage.cacheWriteTokens;
            usage.totalTokens += event.usage.totalTokens;
            record.currentAttempt.usage = { ...usage };
            record.updatedAt = now();
            await options.runStore.saveRun(record);
            const maxTokens = manifest.budget?.maxTokens;
            if (
              typeof maxTokens === "number" &&
              usage.totalTokens > maxTokens
            ) {
              budgetState.tokensExceeded = true;
              await session.cancel();
              status = "failed";
              failureSummary = tokenSummary();
              terminal = true;
              break;
            }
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
    // Successful tool invocations that explicitly reference result artifacts
    // (for example a drafted Proposal, Research Result, or cited evidence)
    // remain attached even when a later cancellation or failure occurs.
    const invocations = await options.runStore.listToolInvocations(record.id);
    const evidenceRefs = new Set(record.resultRefs.evidenceRefs);
    const proposalIds = new Set(record.resultRefs.proposalIds);
    let submittedResult: AgentResearchResultV1 | undefined;
    for (const invocation of invocations) {
      if (invocation.status !== "succeeded") continue;
      for (const ref of invocation.resultSummary?.evidenceRefs ?? []) {
        evidenceRefs.add(ref);
      }
      for (const proposalId of invocation.resultSummary?.proposalIds ?? []) {
        proposalIds.add(proposalId);
      }
      if (invocation.resultSummary?.researchResult) {
        submittedResult = invocation.resultSummary.researchResult;
      }
    }
    record.resultRefs.evidenceRefs = [...evidenceRefs];
    record.resultRefs.evidenceRecords = buildEvidenceRecords(
      invocations,
      [...evidenceRefs],
      record.resultRefs.evidenceRecords ?? [],
    );
    record.resultRefs.proposalIds = [...proposalIds];
    const evidenceRecordRefs = new Set(
      (record.resultRefs.evidenceRecords ?? []).map((entry) => entry.ref),
    );

    if (
      invocations.some(
        (invocation) =>
          invocation.status === "executing" ||
          invocation.status === "outcome_unknown",
      )
    ) {
      status = "waiting_for_reconciliation";
      failureSummary =
        "Run ended with unresolved tool invocations; reconciliation required before resume";
    }

    let researchResult: AgentResearchResultV1 | undefined;
    if (status === "completed") {
      const expectsStructuredResult =
        manifest.capabilityProfile.allowedTools.includes(
          "submit_research_result",
        );
      if (expectsStructuredResult || submittedResult !== undefined) {
        const parsedResult = submittedResult
          ? agentResearchResultSchema.safeParse(submittedResult)
          : null;
        if (!parsedResult?.success) {
          status = "failed";
          failureSummary = submittedResult
            ? "Agent submitted an invalid Research Result v1"
            : "Agent completed without submitting a required Research Result v1";
        } else {
          const unknownRefs = validateResearchResultEvidenceRefs(
            parsedResult.data,
            invocations,
          );
          const missingEvidenceRecords = [
            ...new Set(
              parsedResult.data.findings.flatMap((finding) =>
                finding.evidenceLinks.map((link) => link.ref),
              ),
            ),
          ].filter((ref) => !evidenceRecordRefs.has(ref));
          if (unknownRefs.length > 0) {
            status = "failed";
            failureSummary = `Research Result cited evidence not observed in this Run: ${unknownRefs.slice(0, 3).join(", ")}`;
          } else if (missingEvidenceRecords.length > 0) {
            status = "failed";
            failureSummary = `Research Result cited Evidence Ref without a recorded observation: ${missingEvidenceRecords.slice(0, 3).join(", ")}`;
          } else {
            researchResult = parsedResult.data;
          }
        }
      }
    }

    // Never leave a completed-looking structured Result in invocation audits:
    // only a completed Run's immutable resultRefs may retain it.
    await stripToolResultSourceExcerpts(options.runStore, invocations);

    record.status = status;
    record.currentAttempt.status = status;
    record.currentAttempt.finishedAt = finishedAt;
    if (failureSummary) {
      record.failureSummary = failureSummary;
      record.currentAttempt.failureSummary = failureSummary;
    }
    if (status === "completed") {
      record.resultRefs.answerText = answerText;
      if (researchResult) {
        record.resultRefs.researchResult = researchResult;
      } else {
        delete record.resultRefs.researchResult;
      }
    } else {
      delete record.resultRefs.researchResult;
    }
    record.updatedAt = finishedAt;
    await options.runStore.saveRun(record);
    if (status === "completed" && options.onRunCompleted) {
      try {
        await options.onRunCompleted(structuredClone(record));
      } catch {
        // Post-run projections (for example Discussion publishing) must not
        // change the persisted execution outcome.
      }
      const latest = await options.runStore.getRun(record.id);
      if (latest) return structuredClone(latest);
    }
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
    const budgetState = { durationExceeded: false, tokensExceeded: false };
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
