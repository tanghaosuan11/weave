import type {
  RouteEngineResult,
  RouteWorkerRequest,
  RouteWorkerResponse,
} from "./route-engine";
import type { RouteExactRunner } from "./route-scheduler";

export interface RouteWorkerLike {
  onmessage: ((event: MessageEvent<RouteWorkerResponse>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  onmessageerror: ((event: MessageEvent) => void) | null;
  postMessage(message: RouteWorkerRequest): void;
  terminate(): void;
}

export type RouteWorkerFactory = () => RouteWorkerLike;

function createDefaultWorker(): RouteWorkerLike {
  return new Worker(new URL("./route.worker.ts", import.meta.url), {
    type: "module",
  });
}

/**
 * Exact routing keeps one idle Worker alive for the next settled geometry so
 * routine edits do not pay Worker startup each time. Cancellation still
 * terminates an in-flight Worker (an A* search cannot be interrupted from
 * outside); the next task then creates a fresh one.
 */
export function createWorkerRouteExactRunner(
  createWorker: RouteWorkerFactory = createDefaultWorker,
): RouteExactRunner {
  let nextRequestId = 1;
  let idleWorker: RouteWorkerLike | null = null;

  const runner = ((geometry) => {
    if (typeof Worker === "undefined" && createWorker === createDefaultWorker) {
      return {
        promise: Promise.resolve(null),
        cancel: () => undefined,
      };
    }

    const requestId = nextRequestId;
    nextRequestId += 1;
    const worker = idleWorker ?? createWorker();
    idleWorker = null;

    let settled = false;
    let resolvePromise!: (result: RouteEngineResult | null) => void;
    const promise = new Promise<RouteEngineResult | null>((resolve) => {
      resolvePromise = resolve;
    });

    const finish = (result: RouteEngineResult | null, keepAlive: boolean) => {
      if (settled) return;
      settled = true;
      worker.onmessage = null;
      worker.onerror = null;
      worker.onmessageerror = null;
      if (keepAlive) {
        idleWorker = worker;
      } else {
        worker.terminate();
      }
      resolvePromise(result);
    };

    worker.onmessage = (event: MessageEvent<RouteWorkerResponse>) => {
      const data = event.data;
      if (!data || data.requestId !== requestId) {
        finish(null, false);
        return;
      }
      finish(data.result, true);
    };
    worker.onerror = () => finish(null, false);
    worker.onmessageerror = () => finish(null, false);

    const request: RouteWorkerRequest = { requestId, geometry };
    try {
      worker.postMessage(request);
    } catch {
      finish(null, false);
    }

    return {
      promise,
      cancel: () => finish(null, false),
    };
  }) as RouteExactRunner & { dispose: () => void };

  runner.dispose = () => {
    idleWorker?.terminate();
    idleWorker = null;
  };

  return runner;
}
