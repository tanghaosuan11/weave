import { describe, expect, it } from "vitest";
import type {
  RouteEdgeResult,
  RouteEngineResult,
  RouteEngineStats,
  RouteGeometryInput,
  RouteWorkerRequest,
  RouteWorkerResponse,
} from "./route-engine";
import {
  createWorkerRouteExactRunner,
  type RouteWorkerLike,
} from "./route-worker-runner";
import { exactRouteOptions } from "./route-engine";

const geometry: RouteGeometryInput = {
  cards: [],
  sections: [],
  edges: [],
};

class FakeWorker implements RouteWorkerLike {
  onmessage: ((event: MessageEvent<RouteWorkerResponse>) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  onmessageerror: ((event: MessageEvent) => void) | null = null;
  messages: RouteWorkerRequest[] = [];
  terminated = false;

  postMessage(message: RouteWorkerRequest): void {
    this.messages.push(message);
  }

  terminate(): void {
    this.terminated = true;
  }

  respond(result: RouteEngineResult): void {
    const request = this.messages[this.messages.length - 1];
    if (!request) return;
    this.onmessage?.({
      data: { requestId: request.requestId, result },
    } as MessageEvent<RouteWorkerResponse>);
  }
}

const emptyStats: RouteEngineStats = {
  edges: 0,
  curveEdges: 0,
  smoothEdges: 0,
  orthoEdges: 0,
  degradedEdges: 0,
  smoothFallbackEdges: 0,
  crossings: 0,
  outOfBoundsEdges: 0,
  astarCalls: 0,
  astarExpansions: 0,
  candidatePaths: 0,
  gridCells: 0,
  maxGridCells: 0,
};

const result: RouteEdgeResult = {
  edgeId: "e1",
  sourceSide: "right",
  targetSide: "left",
  points: [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
  ],
  degraded: false,
  mode: "ortho",
};

describe("createWorkerRouteExactRunner", () => {
  it("resolves with the Worker result and keeps the Worker idle for reuse", async () => {
    const worker = new FakeWorker();
    const runner = createWorkerRouteExactRunner(() => worker);
    const task = runner(geometry);

    expect(worker.messages).toHaveLength(1);
    const exact = { results: [result], stats: { ...emptyStats } };
    worker.respond(exact);

    await expect(task.promise).resolves.toEqual(exact);
    expect(worker.terminated).toBe(false);
    runner.dispose?.();
    expect(worker.terminated).toBe(true);
  });

  it("reuses the idle Worker across consecutive successful tasks", async () => {
    const workers: FakeWorker[] = [];
    const runner = createWorkerRouteExactRunner(() => {
      const worker = new FakeWorker();
      workers.push(worker);
      return worker;
    });

    const first = runner(geometry);
    workers[0]!.respond({ results: [result], stats: { ...emptyStats } });
    await expect(first.promise).resolves.toMatchObject({ results: [result] });

    const second = runner(geometry);
    expect(workers).toHaveLength(1);
    expect(workers[0]!.messages).toHaveLength(2);
    expect(workers[0]!.messages[1]!.requestId).toBeGreaterThan(
      workers[0]!.messages[0]!.requestId,
    );
    workers[0]!.respond({ results: [], stats: { ...emptyStats } });
    await expect(second.promise).resolves.toMatchObject({ results: [] });
    expect(workers[0]!.terminated).toBe(false);

    runner.dispose?.();
    expect(workers[0]!.terminated).toBe(true);
  });

  it("terminates the Worker when a task is cancelled", async () => {
    const worker = new FakeWorker();
    const runner = createWorkerRouteExactRunner(() => worker);
    const task = runner(geometry);

    task.cancel();

    await expect(task.promise).resolves.toBeNull();
    expect(worker.terminated).toBe(true);
  });

  it("keeps the fallback when the Worker errors", async () => {
    const worker = new FakeWorker();
    const runner = createWorkerRouteExactRunner(() => worker);
    const task = runner(geometry);

    worker.onerror?.(new Event("error") as ErrorEvent);

    await expect(task.promise).resolves.toBeNull();
    expect(worker.terminated).toBe(true);
  });

  it("ignores a response with a stale request id", async () => {
    const worker = new FakeWorker();
    const runner = createWorkerRouteExactRunner(() => worker);
    const task = runner(geometry);

    worker.onmessage?.({
      data: {
        requestId: 999,
        result: { results: [result], stats: { ...emptyStats } },
      },
    } as MessageEvent<RouteWorkerResponse>);

    await expect(task.promise).resolves.toBeNull();
    expect(worker.terminated).toBe(true);
  });

  it("does not create a Worker when none is available", async () => {
    const original = globalThis.Worker;
    // Simulate an environment without Worker before the runner is created.
    Object.defineProperty(globalThis, "Worker", {
      value: undefined,
      configurable: true,
    });
    const runner = createWorkerRouteExactRunner();
    const task = runner(geometry);

    await expect(task.promise).resolves.toBeNull();
    task.cancel();
    Object.defineProperty(globalThis, "Worker", {
      value: original,
      configurable: true,
    });
  });

  it("reduces A* candidates for large boards only", () => {
    const geometryWithEdges = (count: number): RouteGeometryInput => ({
      cards: [],
      sections: [],
      edges: Array.from({ length: count }, (_, index) => ({
        id: `e${index}`,
        source: "a",
        target: "b",
      })),
    });
    expect(exactRouteOptions(geometryWithEdges(120))).toEqual({
      allowOrthogonal: true,
    });
    expect(exactRouteOptions(geometryWithEdges(121))).toEqual({
      allowOrthogonal: true,
      maxCandidates: 4,
    });
  });
});
