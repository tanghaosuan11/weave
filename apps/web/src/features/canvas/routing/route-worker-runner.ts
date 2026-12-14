import type {
  RouteEdgeResult,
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
 * One Worker per exact task. Superseded gestures terminate the Worker so an
 * in-flight A* search stops consuming CPU instead of merely having its result
 * discarded. Worker startup is negligible next to the search it replaces.
 */
export function createWorkerRouteExactRunner(
  createWorker: RouteWorkerFactory = createDefaultWorker,
): RouteExactRunner {
  let nextRequestId = 1;

  return (geometry) => {
    if (typeof Worker === "undefined" && createWorker === createDefaultWorker) {
      return {
        promise: Promise.resolve(null),
        cancel: () => undefined,
      };
    }

    const requestId = nextRequestId;
    nextRequestId += 1;
    const worker = createWorker();

    let settled = false;
    let resolvePromise!: (results: RouteEdgeResult[] | null) => void;
    const promise = new Promise<RouteEdgeResult[] | null>((resolve) => {
      resolvePromise = resolve;
    });

    const finish = (results: RouteEdgeResult[] | null) => {
      if (settled) return;
      settled = true;
      worker.terminate();
      resolvePromise(results);
    };

    worker.onmessage = (event: MessageEvent<RouteWorkerResponse>) => {
      const data = event.data;
      if (!data || data.requestId !== requestId) {
        finish(null);
        return;
      }
      finish(data.results);
    };
    worker.onerror = () => finish(null);
    worker.onmessageerror = () => finish(null);

    const request: RouteWorkerRequest = { requestId, geometry };
    try {
      worker.postMessage(request);
    } catch {
      finish(null);
    }

    return {
      promise,
      cancel: () => finish(null),
    };
  };
}
