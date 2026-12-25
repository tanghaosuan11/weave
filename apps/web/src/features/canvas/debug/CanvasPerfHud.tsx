import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useStoreApi } from "@xyflow/react";
import {
  getRouteMetricsSnapshot,
  recordLongTask,
  resetRouteMetrics,
  subscribeRouteMetrics,
} from "../routing/route-metrics";
import {
  getCanvasPerfSnapshot,
  recordCanvasStoreUpdate,
  resetCanvasPerfMetrics,
  summarizeFrameDurations,
  type CanvasPerfSnapshot,
  type FrameStats,
} from "./canvas-perf";

interface CanvasPerfHudProps {
  nodeCount: number;
  edgeCount: number;
}

const SAMPLE_MS = 500;
const EMPTY_FRAMES: FrameStats = {
  frames: 0,
  fps: null,
  avgMs: null,
  p50Ms: null,
  p95Ms: null,
  p99Ms: null,
  maxMs: null,
};

interface CanvasSample {
  snapshot: CanvasPerfSnapshot;
  knowledgeRate: number;
  sectionRate: number;
  edgeRate: number;
  commitRate: number;
  storeRate: number;
  changeRate: number;
}

function emptyCanvasSample(): CanvasSample {
  return {
    snapshot: getCanvasPerfSnapshot(),
    knowledgeRate: 0,
    sectionRate: 0,
    edgeRate: 0,
    commitRate: 0,
    storeRate: 0,
    changeRate: 0,
  };
}

function ms(value: number | null): string {
  return value == null ? "—" : `${value.toFixed(1)}ms`;
}

function fps(value: number | null): string {
  return value == null ? "—" : value.toFixed(1);
}

function rate(value: number): string {
  return value >= 100 ? `${Math.round(value)}` : value.toFixed(1);
}

/**
 * Development-only overlay, enabled with `?perf=1`.
 * Route/style metrics come from a tiny external store; render, commit, store
 * update and frame metrics are sampled at 2 Hz so the HUD itself adds minimal
 * overhead. Recording counters are no-ops unless `?perf=1` is present.
 */
export function CanvasPerfHud({ nodeCount, edgeCount }: CanvasPerfHudProps) {
  const routeMetrics = useSyncExternalStore(
    subscribeRouteMetrics,
    getRouteMetricsSnapshot,
    getRouteMetricsSnapshot,
  );
  const store = useStoreApi();
  const [frames, setFrames] = useState<FrameStats>(EMPTY_FRAMES);
  const [canvas, setCanvas] = useState<CanvasSample>(emptyCanvasSample);
  const durationsRef = useRef<number[]>([]);
  const previousRef = useRef<CanvasPerfSnapshot>(getCanvasPerfSnapshot());

  useEffect(() => {
    return store.subscribe(() => recordCanvasStoreUpdate());
  }, [store]);

  useEffect(() => {
    if (typeof PerformanceObserver !== "undefined") {
      let observer: PerformanceObserver | null = null;
      try {
        observer = new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            recordLongTask(entry.duration);
          }
        });
        observer.observe({ entryTypes: ["longtask"] });
      } catch {
        observer = null;
      }
      if (observer) {
        return () => observer?.disconnect();
      }
    }
  }, []);

  useEffect(() => {
    const durations = durationsRef.current;
    let frameId = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const delta = now - last;
      last = now;
      if (Number.isFinite(delta) && delta > 0 && delta < 1000) {
        durations.push(delta);
        if (durations.length > 600) {
          durations.splice(0, durations.length - 600);
        }
      }
      frameId = requestAnimationFrame(tick);
    };
    frameId = requestAnimationFrame(tick);

    const timer = window.setInterval(() => {
      setFrames(summarizeFrameDurations(durations));
      durations.length = 0;
      const previous = previousRef.current;
      const next = getCanvasPerfSnapshot();
      const seconds = SAMPLE_MS / 1000;
      setCanvas({
        snapshot: next,
        knowledgeRate: (next.knowledgeRenders - previous.knowledgeRenders) / seconds,
        sectionRate: (next.sectionRenders - previous.sectionRenders) / seconds,
        edgeRate: (next.edgeRenders - previous.edgeRenders) / seconds,
        commitRate: (next.reactCommits - previous.reactCommits) / seconds,
        storeRate: (next.storeUpdates - previous.storeUpdates) / seconds,
        changeRate: (next.nodeChanges - previous.nodeChanges) / seconds,
      });
      previousRef.current = next;
    }, SAMPLE_MS);

    return () => {
      cancelAnimationFrame(frameId);
      window.clearInterval(timer);
    };
  }, []);

  function reset() {
    resetRouteMetrics();
    resetCanvasPerfMetrics();
    durationsRef.current.length = 0;
    setFrames(EMPTY_FRAMES);
    const empty = getCanvasPerfSnapshot();
    previousRef.current = empty;
    setCanvas(emptyCanvasSample());
  }

  const stats = routeMetrics.lastStats;
  const counters = canvas.snapshot;

  return (
    <div className="pointer-events-auto fixed right-3 bottom-3 z-50 max-h-[85vh] w-72 overflow-y-auto rounded-lg border border-border/80 bg-card/95 p-2.5 font-mono text-[10px] leading-relaxed text-muted-foreground shadow-lg backdrop-blur-md">
      <div className="mb-1.5 flex items-center justify-between">
        <span className="font-sans text-[11px] font-semibold text-foreground">
          Canvas perf
        </span>
        <button
          type="button"
          className="rounded border border-border/70 px-1.5 py-0.5 font-sans text-[10px] hover:bg-muted"
          onClick={reset}
        >
          reset
        </button>
      </div>
      <div className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
        <span>nodes / edges</span>
        <span className="text-right text-foreground">
          {nodeCount} / {edgeCount}
        </span>
        <span>fps</span>
        <span className="text-right text-foreground">
          {fps(frames.fps)} · {frames.frames}f
        </span>
        <span>frame p50 / p95 / p99</span>
        <span className="text-right text-foreground">
          {ms(frames.p50Ms)} / {ms(frames.p95Ms)} / {ms(frames.p99Ms)}
        </span>
        <span>frame max</span>
        <span className="text-right text-foreground">
          {ms(frames.maxMs)}
        </span>
        <span>node renders</span>
        <span className="text-right text-foreground">
          {counters.knowledgeRenders + counters.sectionRenders} ·{" "}
          {rate(canvas.knowledgeRate + canvas.sectionRate)}/s
        </span>
        <span>edge renders</span>
        <span className="text-right text-foreground">
          {counters.edgeRenders} · {rate(canvas.edgeRate)}/s
        </span>
        <span>react commits</span>
        <span className="text-right text-foreground">
          {counters.reactCommits} · {rate(canvas.commitRate)}/s · last{" "}
          {ms(counters.lastCommitMs)}
        </span>
        <span>store updates</span>
        <span className="text-right text-foreground">
          {counters.storeUpdates} · {rate(canvas.storeRate)}/s
        </span>
        <span>node changes</span>
        <span className="text-right text-foreground">
          {counters.nodeChanges} · {rate(canvas.changeRate)}/s
        </span>
        <span className="col-span-2 mt-1 border-t border-border/60 pt-1 font-sans text-[10px] font-medium text-foreground">
          Routing
        </span>
        <span>requests</span>
        <span className="text-right text-foreground">
          {routeMetrics.requests}
        </span>
        <span>fallbacks</span>
        <span className="text-right text-foreground">
          {routeMetrics.fallbacks} · {ms(routeMetrics.lastFallbackMs)}
        </span>
        <span>exact</span>
        <span className="text-right text-foreground">
          {routeMetrics.exactCompleted}/{routeMetrics.exactStarted} ·{" "}
          {ms(routeMetrics.lastExactMs)}
        </span>
        <span>cancelled / failed</span>
        <span className="text-right text-foreground">
          {routeMetrics.exactCancelled} / {routeMetrics.exactFailed}
        </span>
        <span>A* calls</span>
        <span className="text-right text-foreground">
          {stats?.astarCalls ?? "—"}
        </span>
        <span>expansions</span>
        <span className="text-right text-foreground">
          {stats?.astarExpansions ?? "—"}
        </span>
        <span>grid cells</span>
        <span className="text-right text-foreground">
          {stats ? `${stats.gridCells} (max ${stats.maxGridCells})` : "—"}
        </span>
        <span>smooth / fallback</span>
        <span className="text-right text-foreground">
          {stats ? `${stats.smoothEdges} / ${stats.smoothFallbackEdges}` : "—"}
        </span>
        <span>degraded edges</span>
        <span className="text-right text-foreground">
          {stats?.degradedEdges ?? "—"}
        </span>
        <span>crossings / bounds</span>
        <span className="text-right text-foreground">
          {stats ? `${stats.crossings} / ${stats.outOfBoundsEdges}` : "—"}
        </span>
        <span>long tasks</span>
        <span className="text-right text-foreground">
          {routeMetrics.longTasks} · max {ms(routeMetrics.maxLongTaskMs)}
        </span>
      </div>
    </div>
  );
}
