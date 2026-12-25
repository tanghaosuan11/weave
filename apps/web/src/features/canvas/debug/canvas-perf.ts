export interface CanvasPerfSnapshot {
  knowledgeRenders: number;
  sectionRenders: number;
  edgeRenders: number;
  reactCommits: number;
  lastCommitMs: number;
  maxCommitMs: number;
  storeUpdates: number;
  nodeChanges: number;
}

export interface FrameStats {
  frames: number;
  fps: number | null;
  avgMs: number | null;
  p50Ms: number | null;
  p95Ms: number | null;
  p99Ms: number | null;
  maxMs: number | null;
}

const perfEnabled =
  typeof window !== "undefined" &&
  new URLSearchParams(window.location.search).get("perf") === "1";

export function isCanvasPerfEnabled(): boolean {
  return perfEnabled;
}

function emptySnapshot(): CanvasPerfSnapshot {
  return {
    knowledgeRenders: 0,
    sectionRenders: 0,
    edgeRenders: 0,
    reactCommits: 0,
    lastCommitMs: 0,
    maxCommitMs: 0,
    storeUpdates: 0,
    nodeChanges: 0,
  };
}

let snapshot = emptySnapshot();

export function getCanvasPerfSnapshot(): CanvasPerfSnapshot {
  return { ...snapshot };
}

export function resetCanvasPerfMetrics(): void {
  snapshot = emptySnapshot();
}

export function recordCanvasNodeRender(kind: "knowledge" | "section"): void {
  if (!perfEnabled) return;
  if (kind === "knowledge") snapshot.knowledgeRenders += 1;
  else snapshot.sectionRenders += 1;
}

export function recordCanvasEdgeRender(): void {
  if (!perfEnabled) return;
  snapshot.edgeRenders += 1;
}

export function recordReactCommit(durationMs: number): void {
  if (!perfEnabled) return;
  snapshot.reactCommits += 1;
  snapshot.lastCommitMs = durationMs;
  if (durationMs > snapshot.maxCommitMs) snapshot.maxCommitMs = durationMs;
}

export function recordCanvasStoreUpdate(): void {
  if (!perfEnabled) return;
  snapshot.storeUpdates += 1;
}

export function recordCanvasNodeChanges(count: number): void {
  if (!perfEnabled || count <= 0) return;
  snapshot.nodeChanges += count;
}

function percentile(sorted: number[], fraction: number): number {
  const index = Math.min(
    sorted.length - 1,
    Math.max(0, Math.floor(sorted.length * fraction)),
  );
  return sorted[index]!;
}

/** Summarize rAF frame deltas collected over one sampling window. */
export function summarizeFrameDurations(
  durations: readonly number[],
): FrameStats {
  if (durations.length === 0) {
    return {
      frames: 0,
      fps: null,
      avgMs: null,
      p50Ms: null,
      p95Ms: null,
      p99Ms: null,
      maxMs: null,
    };
  }
  const sorted = [...durations].sort((a, b) => a - b);
  const total = durations.reduce((sum, value) => sum + value, 0);
  const avgMs = total / durations.length;
  return {
    frames: durations.length,
    fps: total > 0 ? (durations.length * 1000) / total : null,
    avgMs,
    p50Ms: percentile(sorted, 0.5),
    p95Ms: percentile(sorted, 0.95),
    p99Ms: percentile(sorted, 0.99),
    maxMs: sorted[sorted.length - 1]!,
  };
}
