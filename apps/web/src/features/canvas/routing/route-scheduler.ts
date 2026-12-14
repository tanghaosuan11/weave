import type { Edge } from "@xyflow/react";
import type { RelationEdgeData } from "../adapter/projector";
import {
  routeRelations,
  type RouteEdgeResult,
  type RouteGeometryInput,
} from "./route-engine";
import {
  applyFastRoutes,
  applyRouteResults,
  type RouteRequest,
  type RoutedRelationData,
} from "./apply-routes";

export interface RouteExactTask {
  /** `null` means the task was cancelled or failed; keep the fallback. */
  promise: Promise<RouteEdgeResult[] | null>;
  cancel(): void;
}

export type RouteExactRunner = (geometry: RouteGeometryInput) => RouteExactTask;

export interface RouteSchedulerOptions {
  runExact: RouteExactRunner;
  onResult: (edges: Array<Edge<RoutedRelationData>>) => void;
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
    this.debounceMs = options.debounceMs ?? 100;
  }

  request(request: RouteRequest): void {
    if (this.disposed) return;
    if (request.signature === this.pending?.signature) return;
    if (request.signature === this.active?.signature) return;
    if (
      request.signature === this.settledSignature &&
      request.signature === this.currentSignature
    ) {
      return;
    }

    this.pending = request;
    this.currentSignature = request.signature;
    this.clearTimer();
    this.cancelActive();
    this.onResult(applyFastRoutes(request));
    this.timer = setTimeout(() => this.flush(), this.debounceMs);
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
  }

  private flush(): void {
    const request = this.pending;
    this.pending = null;
    this.timer = null;
    if (!request || this.disposed) return;

    const id = this.nextId;
    this.nextId += 1;
    const task = this.runExact(request.geometry);
    this.active = { id, signature: request.signature, task };

    void task.promise
      .then((results) => {
        if (
          this.disposed ||
          !results ||
          this.active?.id !== id
        ) {
          return;
        }
        this.active = null;
        this.settledSignature = request.signature;
        this.currentSignature = request.signature;
        this.onResult(applyRouteResults(request.edges, results));
      })
      .catch(() => {
        if (this.active?.id === id) this.active = null;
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
  }
}

/** B1 runner: exact routing still runs on the main thread. */
export function createSyncRouteExactRunner(): RouteExactRunner {
  return (geometry) => {
    let cancelled = false;
    return {
      promise: Promise.resolve().then(() =>
        cancelled ? null : routeRelations(geometry, { allowOrthogonal: true }),
      ),
      cancel: () => {
        cancelled = true;
      },
    };
  };
}
