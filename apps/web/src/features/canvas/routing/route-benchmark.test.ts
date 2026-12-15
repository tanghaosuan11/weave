import { describe, expect, it } from "vitest";
import {
  routeRelationsDetailed,
  type RouteGeometryInput,
} from "./route-engine";

/**
 * Fixed 60-card / 100-edge workload. Kept deterministic so router changes can
 * be compared by elapsed time, A* calls, grid cells and degraded edges.
 */
function buildWorkload(): RouteGeometryInput {
  const cards = [];
  const cols = 10;
  for (let index = 0; index < 60; index += 1) {
    const col = index % cols;
    const row = Math.floor(index / cols);
    cards.push({
      id: `c${index}`,
      rect: {
        x: col * 360 + (row % 2) * 40,
        y: row * 300,
        width: 280,
        height: 180,
      },
    });
  }

  const edges = [];
  for (let index = 0; index < 60; index += 1) {
    edges.push({
      id: `e7-${index}`,
      source: `c${index}`,
      target: `c${(index + 7) % 60}`,
    });
  }
  for (let index = 0; index < 40; index += 1) {
    edges.push({
      id: `e17-${index}`,
      source: `c${index}`,
      target: `c${(index + 17) % 60}`,
    });
  }

  return { cards, sections: [], edges };
}

describe("60-card / 100-edge routing benchmark", () => {
  it("reports structural metrics for 8 and 4 anchor candidates", () => {
    const workload = buildWorkload();

    for (const maxCandidates of [8, 4]) {
      const started = performance.now();
      const { results, stats } = routeRelationsDetailed(workload, {
        maxCandidates,
      });
      const elapsed = performance.now() - started;

      console.info(
        "[route-bench]",
        JSON.stringify({ maxCandidates, elapsed, ...stats }),
      );

      expect(results).toHaveLength(100);
      expect(stats.edges).toBe(100);
      expect(stats.curveEdges + stats.orthoEdges).toBe(100);
      expect(stats.curveEdges).toBe(100);
      expect(stats.smoothEdges).toBe(100);
      expect(stats.orthoEdges).toBe(0);
      expect(stats.degradedEdges).toBe(0);
      expect(stats.smoothFallbackEdges).toBe(0);
      expect(stats.outOfBoundsEdges).toBe(0);
      expect(Number.isInteger(stats.crossings)).toBe(true);
      expect(stats.crossings).toBeGreaterThanOrEqual(0);
      expect(stats.astarCalls).toBeGreaterThan(0);
      expect(stats.maxGridCells).toBeLessThan(20_000);
      expect(elapsed).toBeLessThan(10_000);
    }
  });
});
