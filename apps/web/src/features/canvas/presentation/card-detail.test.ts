import { describe, expect, it } from "vitest";
import {
  cardZoomTierForZoom,
  resolveCardDetail,
  shouldReduceCardDetail,
} from "./card-detail";

const base = {
  density: "compact" as const,
  sectionFocusActive: true,
  focused: false,
  selected: false,
};

describe("shouldReduceCardDetail", () => {
  it("reduces cards only during compact section focus", () => {
    expect(shouldReduceCardDetail(base)).toBe(true);
    expect(
      shouldReduceCardDetail({ ...base, density: "balanced" }),
    ).toBe(false);
    expect(shouldReduceCardDetail({ ...base, density: "full" })).toBe(false);
    expect(
      shouldReduceCardDetail({ ...base, sectionFocusActive: false }),
    ).toBe(false);
  });

  it("keeps focused and selected cards fully detailed", () => {
    expect(shouldReduceCardDetail({ ...base, focused: true })).toBe(false);
    expect(shouldReduceCardDetail({ ...base, selected: true })).toBe(false);
  });
});

describe("cardZoomTierForZoom", () => {
  it("buckets viewport zoom into far, mid, normal and close tiers", () => {
    expect(cardZoomTierForZoom(0.3)).toBe("far");
    expect(cardZoomTierForZoom(0.54)).toBe("far");
    expect(cardZoomTierForZoom(0.55)).toBe("mid");
    expect(cardZoomTierForZoom(0.84)).toBe("mid");
    expect(cardZoomTierForZoom(0.85)).toBe("normal");
    expect(cardZoomTierForZoom(1.35)).toBe("normal");
    expect(cardZoomTierForZoom(1.36)).toBe("close");
    expect(cardZoomTierForZoom(2)).toBe("close");
    expect(cardZoomTierForZoom(Number.NaN)).toBe("normal");
  });
});

describe("resolveCardDetail", () => {
  const idle = {
    density: "full" as const,
    sectionFocusActive: false,
    focused: false,
    selected: false,
  };

  it("progressively reveals content across zoom tiers", () => {
    expect(resolveCardDetail({ ...idle, zoomTier: "far" })).toMatchObject({
      zoomFar: true,
      showStatus: false,
      showBody: false,
      showMetadata: false,
    });
    expect(resolveCardDetail({ ...idle, zoomTier: "mid" })).toMatchObject({
      zoomMid: true,
      showStatus: false,
      showBody: true,
      showMetadata: false,
    });
    expect(
      resolveCardDetail({ ...idle, zoomTier: "normal" }),
    ).toMatchObject({
      showStatus: true,
      showBody: true,
      showMetadata: true,
      unclippedBody: false,
    });
    expect(resolveCardDetail({ ...idle, zoomTier: "close" })).toMatchObject({
      zoomClose: true,
      showStatus: true,
      showBody: true,
      showMetadata: true,
      unclippedBody: true,
    });
  });

  it("keeps focused and selected cards fully detailed at far zoom", () => {
    for (const override of [{ focused: true }, { selected: true }]) {
      expect(
        resolveCardDetail({ ...idle, ...override, zoomTier: "far" }),
      ).toMatchObject({
        zoomFar: false,
        zoomMid: false,
        showStatus: true,
        showBody: true,
        showMetadata: true,
      });
    }
  });

  it("preserves section-focus reduction above zoom tiers", () => {
    expect(
      resolveCardDetail({ ...base, zoomTier: "normal" }),
    ).toMatchObject({
      sectionReduced: true,
      showStatus: false,
      showBody: false,
      showMetadata: false,
    });
  });
});
