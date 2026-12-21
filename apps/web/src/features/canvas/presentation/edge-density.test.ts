import { describe, expect, it } from "vitest";
import {
  edgeDensityForViewMode,
  edgeDensityForZoom,
  resolveEdgeDensityStyle,
} from "./edge-density";

describe("edgeDensityForZoom", () => {
  it("buckets zoom into compact, balanced and full density", () => {
    expect(edgeDensityForZoom(0.35)).toBe("compact");
    expect(edgeDensityForZoom(0.54)).toBe("compact");
    expect(edgeDensityForZoom(0.55)).toBe("balanced");
    expect(edgeDensityForZoom(0.84)).toBe("balanced");
    expect(edgeDensityForZoom(0.85)).toBe("full");
    expect(edgeDensityForZoom(1.4)).toBe("full");
    expect(edgeDensityForZoom(Number.NaN)).toBe("full");
  });
});

describe("edgeDensityForViewMode", () => {
  it("uses zoom density in network mode to avoid hairballs at low zoom", () => {
    expect(edgeDensityForViewMode("compact", "network")).toBe("compact");
    expect(edgeDensityForViewMode("balanced", "network")).toBe("balanced");
    expect(edgeDensityForViewMode("full", "network")).toBe("full");
  });

  it("keeps zoom density active in overview and focus", () => {
    expect(edgeDensityForViewMode("compact", "overview")).toBe("compact");
    expect(edgeDensityForViewMode("balanced", "focus")).toBe("balanced");
  });
});

describe("resolveEdgeDensityStyle", () => {
  it("keeps hidden edges hidden at every density", () => {
    for (const density of ["full", "balanced", "compact"] as const) {
      expect(
        resolveEdgeDensityStyle({
          density,
          state: "hidden",
          prioritized: true,
        }).hidden,
      ).toBe(true);
    }
  });

  it("softens secondary edges only at balanced zoom", () => {
    expect(
      resolveEdgeDensityStyle({
        density: "balanced",
        state: "normal",
        prioritized: false,
      }),
    ).toEqual({ hidden: false, opacityScale: 0.6, widthScale: 0.85 });
    expect(
      resolveEdgeDensityStyle({
        density: "balanced",
        state: "normal",
        prioritized: true,
      }),
    ).toEqual({ hidden: false, opacityScale: 1, widthScale: 1 });
    expect(
      resolveEdgeDensityStyle({
        density: "balanced",
        state: "focus",
        prioritized: false,
      }),
    ).toEqual({ hidden: false, opacityScale: 1, widthScale: 1 });
  });

  it("hides only unprioritized secondary edges at compact zoom", () => {
    expect(
      resolveEdgeDensityStyle({
        density: "compact",
        state: "normal",
        prioritized: false,
      }).hidden,
    ).toBe(true);
    for (const state of ["focus", "preview"] as const) {
      expect(
        resolveEdgeDensityStyle({
          density: "compact",
          state,
          prioritized: false,
        }).hidden,
      ).toBe(false);
    }
    expect(
      resolveEdgeDensityStyle({
        density: "compact",
        state: "normal",
        prioritized: true,
      }).hidden,
    ).toBe(false);
  });

  it("does not alter edges at full zoom", () => {
    expect(
      resolveEdgeDensityStyle({
        density: "full",
        state: "normal",
        prioritized: false,
      }),
    ).toEqual({ hidden: false, opacityScale: 1, widthScale: 1 });
  });
});
