import type { Edge } from "@xyflow/react";
import type { RelationEdgeData } from "../adapter/projector";
import type {
  RouteEngineResult,
  RouteGeometryInput,
} from "./route-engine";
import {
  applyFastRoutes,
  applyRouteResults,
  type RouteRequest,
  type RoutedRelationData,
} from "./apply-routes";
import { updateRouteMetrics } from "./route-metrics";

export interface RouteExactTask {
  /** `null` means the task was cancelled or failed; keep the fallback. */
  promise: Promise<RouteEngineResult | null>;
  cancel(): void;
}

export type RouteExactRunner = ((
  geometry: RouteGeometryInput,
) => RouteExactTask) & {
  /** Release any idle Worker kept alive for the next task. */
  dispose?: () => void;
};

export interface RouteSchedulerOptions {
  runExact: RouteExactRunner;
  onResult: (edges: Array<Edge<RoutedRelationData>>) => void;
  /** Called after the cheap fallback for an accepted request is rendered. */
  onFallback?: () => void;
  /** Give snapshot refreshes a moment to settle before starting exact work. */
  debounceMs?: number;
}

interface ActiveTask {
  id: number;
  signature: string;
  task: RouteExactTask;
}

/**
 * Coalesces settled board states into one exact route task.
 *
 * The fast fallback is emitted synchronously so edges never freeze at the
 * previous gesture's shape. Duplicate snapshot refreshes with the same
 * geometry/relation revisions are ignored; new geometry cancels the in-flight
 * task instead of merely discarding its result.
 */
export class RouteScheduler {
  private readonly runExact: RouteExactRunner;
  private readonly onResult: RouteSchedulerOptions["onResult"];
  private readonly onFallback: RouteSchedulerOptions["onFallback"];
  private readonly debounceMs: number;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private pending: RouteRequest | null = null;
  private active: ActiveTask | null = null;
  private currentSignature: string | null = null;
  private settledSignature: string | null = null;
  private nextId = 1;
  private disposed = false;

  constructor(options: RouteSchedulerOptions) {
    this.runExact = options.runExact;
    this.onResult = options.onResult;
    this.onFallback = options.onFallback;
    this.debounceMs = options.debounceMs ?? 100;
  }

  request(request: RouteRequest): boolean {
    updateRouteMetrics((metrics) => ({
      ...metrics,
      requests: metrics.requests + 1,
    }));
    if (this.disposed) return false;
    if (request.signature === this.pending?.signature) return false;
    if (request.signature === this.active?.signature) return false;
    if (
      request.signature === this.settledSignature &&
      request.signature === this.currentSignature
    ) {
      return false;
    }

    this.pending = request;
    this.currentSignature = request.signature;
    this.clearTimer();
    this.cancelActive();
    const fallbackStarted = performance.now();
    this.onResult(applyFastRoutes(request));
    this.onFallback?.();
    const fallbackMs = performance.now() - fallbackStarted;
    updateRouteMetrics((metrics) => ({
      ...metrics,
      fallbacks: metrics.fallbacks + 1,
      lastFallbackMs: fallbackMs,
    }));
    this.timer = setTimeout(() => this.flush(), this.debounceMs);
    return true;
  }

  /** Drop pending and in-flight work, e.g. when a new drag starts. */
  cancel(): void {
    this.clearTimer();
    this.pending = null;
    this.cancelActive();
  }

  dispose(): void {
    this.disposed = true;
    this.cancel();
    this.runExact.dispose?.();
  }

  private flush(): void {
    const request = this.pending;
    this.pending = null;
    this.timer = null;
    if (!request || this.disposed) return;

    const id = this.nextId;
    this.nextId += 1;
    const started = performance.now();
    updateRouteMetrics((metrics) => ({
      ...metrics,
      exactStarted: metrics.exactStarted + 1,
    }));
    let task: RouteExactTask;
    try {
      task = this.runExact(request.geometry);
    } catch {
      // Worker unavailable / blocked: keep the fallback and let a later
      // settled state retry from scratch.
      updateRouteMetrics((metrics) => ({
        ...metrics,
        exactFailed: metrics.exactFailed + 1,
      }));
      return;
    }
    this.active = { id, signature: request.signature, task };

    void task.promise
      .then((result) => {
        if (this.disposed || this.active?.id !== id) return;
        if (!result) {
          // Cancelled or failed: release the slot so a later duplicate can
          // retry instead of being mistaken for an active task forever.
          this.active = null;
          updateRouteMetrics((metrics) => ({
            ...metrics,
            exactFailed: metrics.exactFailed + 1,
          }));
          return;
        }
        this.active = null;
        this.settledSignature = request.signature;
        this.currentSignature = request.signature;
        this.onResult(applyRouteResults(request.edges, result.results));
        updateRouteMetrics((metrics) => ({
          ...metrics,
          exactCompleted: metrics.exactCompleted + 1,
          lastExactMs: performance.now() - started,
          lastStats: result.stats,
        }));
      })
      .catch(() => {
        if (this.active?.id === id) this.active = null;
        updateRouteMetrics((metrics) => ({
          ...metrics,
          exactFailed: metrics.exactFailed + 1,
        }));
      });
  }

  private clearTimer(): void {
    if (this.timer === null) return;
    clearTimeout(this.timer);
    this.timer = null;
  }

  private cancelActive(): void {
    if (!this.active) return;
    this.active.task.cancel();
    this.active = null;
    updateRouteMetrics((metrics) => ({
      ...metrics,
      exactCancelled: metrics.exactCancelled + 1,
    }));
  }
}
