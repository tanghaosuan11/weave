import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Edge } from "@xyflow/react";
import type { RelationEdgeData } from "../adapter/projector";
import type { RouteRequest } from "./apply-routes";
import type { RouteEdgeResult } from "./route-engine";
import {
  RouteScheduler,
  type RouteExactRunner,
  type RouteExactTask,
} from "./route-scheduler";

function relationEdge(): Edge<RelationEdgeData> {
  return {
    id: "e1",
    source: "a",
    target: "b",
    type: "relation",
    data: {
      relationId: "r1",
      relationRevision: "r1-rev",
      relationType: "related_to",
      reviewStatus: "unreviewed",
    },
  };
}

function request(signature: string, offset = 0): RouteRequest {
  return {
    signature,
    edges: [relationEdge()],
    geometry: {
      cards: [
        { id: "a", rect: { x: 0, y: 0, width: 100, height: 80 } },
        { id: "b", rect: { x: 400 + offset, y: 0, width: 100, height: 80 } },
      ],
      sections: [],
      edges: [{ id: "e1", source: "a", target: "b" }],
    },
  };
}

function deferredTask(): {
  task: RouteExactTask;
  resolve: (results: RouteEdgeResult[] | null) => void;
} {
  let resolve!: (results: RouteEdgeResult[] | null) => void;
  const promise = new Promise<RouteEdgeResult[] | null>((done) => {
    resolve = done;
  });
  return { task: { promise, cancel: vi.fn() }, resolve };
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

describe("RouteScheduler", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("emits a fallback immediately and runs exact routing once", async () => {
    const onResult = vi.fn();
    const pending: Array<ReturnType<typeof deferredTask>> = [];
    const runExact: RouteExactRunner = vi.fn(() => {
      const deferred = deferredTask();
      pending.push(deferred);
      return deferred.task;
    });
    const scheduler = new RouteScheduler({
      runExact,
      onResult,
      debounceMs: 100,
    });

    scheduler.request(request("s1"));
    expect(onResult).toHaveBeenCalledTimes(1);
    expect(onResult.mock.calls[0]?.[0][0].data).toMatchObject({
      routeMode: "curve",
    });
    expect(runExact).not.toHaveBeenCalled();

    vi.advanceTimersByTime(100);
    expect(runExact).toHaveBeenCalledTimes(1);

    pending[0]!.resolve([
      {
        edgeId: "e1",
        sourceSide: "right",
        targetSide: "left",
        points: [
          { x: 100, y: 40 },
          { x: 400, y: 40 },
        ],
        degraded: false,
        mode: "ortho",
      },
    ]);
    await flushMicrotasks();

    expect(onResult).toHaveBeenCalledTimes(2);
    expect(onResult.mock.calls[1]?.[0][0].data).toMatchObject({
      routeMode: "ortho",
      routePoints: [
        { x: 100, y: 40 },
        { x: 400, y: 40 },
      ],
    });

    scheduler.dispose();
  });

  it("ignores duplicate settled signatures", () => {
    const onResult = vi.fn();
    const runExact = vi.fn(() => deferredTask().task);
    const scheduler = new RouteScheduler({ runExact, onResult });

    scheduler.request(request("s1"));
    scheduler.request(request("s1"));
    vi.advanceTimersByTime(100);

    expect(onResult).toHaveBeenCalledTimes(1);
    expect(runExact).toHaveBeenCalledTimes(1);
    scheduler.dispose();
  });

  it("skips a duplicate after the exact result is applied", async () => {
    const onResult = vi.fn();
    const pending: Array<ReturnType<typeof deferredTask>> = [];
    const runExact: RouteExactRunner = vi.fn(() => {
      const deferred = deferredTask();
      pending.push(deferred);
      return deferred.task;
    });
    const scheduler = new RouteScheduler({ runExact, onResult });

    scheduler.request(request("s1"));
    vi.advanceTimersByTime(100);
    pending[0]!.resolve([]);
    await flushMicrotasks();

    scheduler.request(request("s1"));
    vi.advanceTimersByTime(100);

    expect(onResult).toHaveBeenCalledTimes(2);
    expect(runExact).toHaveBeenCalledTimes(1);
    scheduler.dispose();
  });

  it("cancels an in-flight task when geometry changes", async () => {
    const onResult = vi.fn();
    const pending: Array<ReturnType<typeof deferredTask>> = [];
    const runExact: RouteExactRunner = vi.fn(() => {
      const deferred = deferredTask();
      pending.push(deferred);
      return deferred.task;
    });
    const scheduler = new RouteScheduler({ runExact, onResult });

    scheduler.request(request("s1"));
    vi.advanceTimersByTime(100);
    scheduler.request(request("s2", 40));

    expect(pending[0]!.task.cancel).toHaveBeenCalledTimes(1);
    expect(onResult).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(100);
    expect(runExact).toHaveBeenCalledTimes(2);

    // Old result must not replace the newer fallback.
    pending[0]!.resolve([]);
    await flushMicrotasks();
    expect(onResult).toHaveBeenCalledTimes(2);

    pending[1]!.resolve([]);
    await flushMicrotasks();
    expect(onResult).toHaveBeenCalledTimes(3);
    scheduler.dispose();
  });

  it("cancel drops pending and in-flight work", async () => {
    const runExact = vi.fn();
    const onResult = vi.fn();
    const scheduler = new RouteScheduler({ runExact, onResult });

    scheduler.request(request("s1"));
    scheduler.cancel();
    vi.advanceTimersByTime(100);

    expect(runExact).not.toHaveBeenCalled();

    scheduler.request(request("s1"));
    expect(onResult).toHaveBeenCalledTimes(2);
    scheduler.dispose();
  });

  it("releases the active slot when exact work resolves null", async () => {
    const onResult = vi.fn();
    const pending: Array<ReturnType<typeof deferredTask>> = [];
    const runExact: RouteExactRunner = vi.fn(() => {
      const deferred = deferredTask();
      pending.push(deferred);
      return deferred.task;
    });
    const scheduler = new RouteScheduler({ runExact, onResult });

    scheduler.request(request("s1"));
    vi.advanceTimersByTime(100);
    pending[0]!.resolve(null);
    await flushMicrotasks();

    // A later duplicate may retry after a Worker failure.
    scheduler.request(request("s1"));
    expect(onResult).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(100);
    expect(runExact).toHaveBeenCalledTimes(2);
    scheduler.dispose();
  });

  it("keeps the fallback when starting exact work throws", () => {
    const onResult = vi.fn();
    const runExact = vi.fn(() => {
      throw new Error("worker unavailable");
    });
    const scheduler = new RouteScheduler({ runExact, onResult });

    scheduler.request(request("s1"));
    expect(() => vi.advanceTimersByTime(100)).not.toThrow();
    expect(onResult).toHaveBeenCalledTimes(1);

    // A later duplicate may retry from scratch.
    scheduler.request(request("s1"));
    vi.advanceTimersByTime(100);
    expect(onResult).toHaveBeenCalledTimes(2);
    expect(runExact).toHaveBeenCalledTimes(2);
    scheduler.dispose();
  });
});
