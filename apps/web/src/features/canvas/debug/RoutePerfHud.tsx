import { useEffect, useSyncExternalStore } from "react";
import {
  getRouteMetricsSnapshot,
  recordLongTask,
  resetRouteMetrics,
  subscribeRouteMetrics,
} from "../routing/route-metrics";

interface RoutePerfHudProps {
  nodeCount: number;
  edgeCount: number;
}

function ms(value: number | null): string {
  return value == null ? "—" : `${value.toFixed(1)}ms`;
}

/**
 * Development-only overlay, enabled with `?perf=1`.
 * It intentionally reads a tiny external store so recording metrics never
 * re-renders the canvas when the HUD is closed.
 */
export function RoutePerfHud({ nodeCount, edgeCount }: RoutePerfHudProps) {
  const metrics = useSyncExternalStore(
    subscribeRouteMetrics,
    getRouteMetricsSnapshot,
    getRouteMetricsSnapshot,
  );

  useEffect(() => {
    if (typeof PerformanceObserver === "undefined") return;
    let observer: PerformanceObserver;
    try {
      observer = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          recordLongTask(entry.duration);
        }
      });
      observer.observe({ entryTypes: ["longtask"] });
    } catch {
      return;
    }
    return () => observer.disconnect();
  }, []);

  const stats = metrics.lastStats;

  return (
    <div className="pointer-events-auto fixed right-3 bottom-3 z-50 w-64 rounded-lg border border-border/80 bg-card/95 p-2.5 font-mono text-[10px] leading-relaxed text-muted-foreground shadow-lg backdrop-blur-md">
      <div className="mb-1.5 flex items-center justify-between">
        <span className="font-sans text-[11px] font-semibold text-foreground">
          Route perf
        </span>
        <button
          type="button"
          className="rounded border border-border/70 px-1.5 py-0.5 font-sans text-[10px] hover:bg-muted"
          onClick={() => resetRouteMetrics()}
        >
          reset
        </button>
      </div>
      <div className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
        <span>nodes / edges</span>
        <span className="text-right text-foreground">
          {nodeCount} / {edgeCount}
        </span>
        <span>requests</span>
        <span className="text-right text-foreground">{metrics.requests}</span>
        <span>fallbacks</span>
        <span className="text-right text-foreground">
          {metrics.fallbacks} · {ms(metrics.lastFallbackMs)}
        </span>
        <span>exact</span>
        <span className="text-right text-foreground">
          {metrics.exactCompleted}/{metrics.exactStarted} ·{" "}
          {ms(metrics.lastExactMs)}
        </span>
        <span>cancelled / failed</span>
        <span className="text-right text-foreground">
          {metrics.exactCancelled} / {metrics.exactFailed}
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
          {metrics.longTasks} · max {ms(metrics.maxLongTaskMs)}
        </span>
      </div>
    </div>
  );
}
