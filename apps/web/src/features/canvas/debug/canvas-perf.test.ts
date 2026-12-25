import { describe, expect, it } from "vitest";
import { summarizeFrameDurations } from "./canvas-perf";

describe("summarizeFrameDurations", () => {
  it("returns empty stats without frames", () => {
    expect(summarizeFrameDurations([])).toEqual({
      frames: 0,
      fps: null,
      avgMs: null,
      p50Ms: null,
      p95Ms: null,
      p99Ms: null,
      maxMs: null,
    });
  });

  it("computes fps and frame percentiles from rAF deltas", () => {
    const stats = summarizeFrameDurations([8, 16, 16, 16, 33, 50]);
    expect(stats.frames).toBe(6);
    expect(stats.avgMs).toBeCloseTo(23.1667, 3);
    expect(stats.fps).toBeCloseTo(1000 / stats.avgMs!, 6);
    expect(stats.p50Ms).toBe(16);
    expect(stats.p95Ms).toBe(50);
    expect(stats.p99Ms).toBe(50);
    expect(stats.maxMs).toBe(50);
  });

  it("uses nearest-rank indices within bounds", () => {
    const stats = summarizeFrameDurations([1, 2, 3, 4, 100]);
    expect(stats.p50Ms).toBe(3);
    expect(stats.p95Ms).toBe(100);
    expect(stats.maxMs).toBe(100);
  });
});
