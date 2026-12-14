import type { RouteEngineStats } from "./route-engine";

export interface RouteMetricsSnapshot {
  requests: number;
  fallbacks: number;
  exactStarted: number;
  exactCompleted: number;
  exactFailed: number;
  exactCancelled: number;
  lastFallbackMs: number | null;
  lastExactMs: number | null;
  lastStats: RouteEngineStats | null;
  longTasks: number;
  maxLongTaskMs: number;
}

function emptyMetrics(): RouteMetricsSnapshot {
  return {
    requests: 0,
    fallbacks: 0,
    exactStarted: 0,
    exactCompleted: 0,
    exactFailed: 0,
    exactCancelled: 0,
    lastFallbackMs: null,
    lastExactMs: null,
    lastStats: null,
    longTasks: 0,
    maxLongTaskMs: 0,
  };
}

let snapshot = emptyMetrics();
const listeners = new Set<() => void>();

export function getRouteMetricsSnapshot(): RouteMetricsSnapshot {
  return snapshot;
}

export function subscribeRouteMetrics(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function updateRouteMetrics(
  updater: (previous: RouteMetricsSnapshot) => RouteMetricsSnapshot,
): void {
  snapshot = updater(snapshot);
  for (const listener of listeners) listener();
}

export function resetRouteMetrics(): void {
  snapshot = emptyMetrics();
  for (const listener of listeners) listener();
}

export function recordLongTask(duration: number): void {
  updateRouteMetrics((previous) => ({
    ...previous,
    longTasks: previous.longTasks + 1,
    maxLongTaskMs: Math.max(previous.maxLongTaskMs, duration),
  }));
}
