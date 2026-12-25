import { describe, expect, it } from "vitest";
import {
  CARD_NAVIGATOR_DEFAULT_HEIGHT,
  CARD_NAVIGATOR_DEFAULT_INSET,
  CARD_NAVIGATOR_DEFAULT_WIDTH,
  CARD_NAVIGATOR_EDGE_MARGIN,
  CARD_NAVIGATOR_MIN_HEIGHT,
  CARD_NAVIGATOR_MIN_WIDTH,
  clampCardNavigatorRect,
  defaultCardNavigatorRect,
  moveCardNavigatorRect,
  normalizeCardNavigatorRect,
  resizeCardNavigatorRect,
} from "./card-navigator-geometry";

describe("card navigator floating geometry", () => {
  it("opens on the right side of the canvas by default", () => {
    const bounds = { width: 1200, height: 800 };
    const rect = defaultCardNavigatorRect(bounds);
    expect(rect).toEqual({
      x: 1200 - CARD_NAVIGATOR_DEFAULT_WIDTH - CARD_NAVIGATOR_DEFAULT_INSET,
      y: CARD_NAVIGATOR_DEFAULT_INSET,
      width: CARD_NAVIGATOR_DEFAULT_WIDTH,
      height: CARD_NAVIGATOR_DEFAULT_HEIGHT,
    });
  });

  it("shrinks the default size to stay inside a small canvas", () => {
    const rect = defaultCardNavigatorRect({ width: 320, height: 420 });
    expect(rect.x).toBeGreaterThanOrEqual(CARD_NAVIGATOR_EDGE_MARGIN);
    expect(rect.y).toBeGreaterThanOrEqual(CARD_NAVIGATOR_EDGE_MARGIN);
    expect(rect.x + rect.width).toBeLessThanOrEqual(
      320 - CARD_NAVIGATOR_EDGE_MARGIN,
    );
    expect(rect.y + rect.height).toBeLessThanOrEqual(
      420 - CARD_NAVIGATOR_EDGE_MARGIN,
    );
  });

  it("clamps a restored position and size into the current canvas", () => {
    const rect = clampCardNavigatorRect(
      { x: 900, y: 700, width: 800, height: 900 },
      { width: 1000, height: 720 },
    );
    expect(rect.x + rect.width).toBeLessThanOrEqual(
      1000 - CARD_NAVIGATOR_EDGE_MARGIN,
    );
    expect(rect.y + rect.height).toBeLessThanOrEqual(
      720 - CARD_NAVIGATOR_EDGE_MARGIN,
    );
    expect(rect.x).toBeGreaterThanOrEqual(CARD_NAVIGATOR_EDGE_MARGIN);
  });

  it("moves freely but keeps the panel within canvas margins", () => {
    const bounds = { width: 1000, height: 700 };
    const start = defaultCardNavigatorRect(bounds);
    const moved = moveCardNavigatorRect(start, -300, 40, bounds);
    expect(moved.x).toBe(start.x - 300);
    expect(moved.y).toBe(start.y + 40);

    const clampedLeft = moveCardNavigatorRect(start, -5000, -5000, bounds);
    expect(clampedLeft.x).toBe(CARD_NAVIGATOR_EDGE_MARGIN);
    expect(clampedLeft.y).toBe(CARD_NAVIGATOR_EDGE_MARGIN);

    const clampedRight = moveCardNavigatorRect(start, 5000, 5000, bounds);
    expect(clampedRight.x + clampedRight.width).toBe(
      bounds.width - CARD_NAVIGATOR_EDGE_MARGIN,
    );
    expect(clampedRight.y + clampedRight.height).toBe(
      bounds.height - CARD_NAVIGATOR_EDGE_MARGIN,
    );
  });

  it("resizes from an east or south edge and observes min/max bounds", () => {
    const bounds = { width: 1000, height: 700 };
    const start = { x: 100, y: 80, width: 360, height: 420 };
    const larger = resizeCardNavigatorRect(start, "se", 120, 90, bounds);
    expect(larger).toEqual({
      x: 100,
      y: 80,
      width: 480,
      height: 510,
    });

    const minimum = resizeCardNavigatorRect(start, "se", -999, -999, bounds);
    expect(minimum.width).toBe(CARD_NAVIGATOR_MIN_WIDTH);
    expect(minimum.height).toBe(CARD_NAVIGATOR_MIN_HEIGHT);

    const maximum = resizeCardNavigatorRect(start, "se", 9999, 9999, bounds);
    expect(maximum.x + maximum.width).toBe(
      bounds.width - CARD_NAVIGATOR_EDGE_MARGIN,
    );
    expect(maximum.y + maximum.height).toBe(
      bounds.height - CARD_NAVIGATOR_EDGE_MARGIN,
    );
  });

  it("resizes from a west or north edge without moving the opposite edge", () => {
    const bounds = { width: 1000, height: 700 };
    const start = { x: 300, y: 200, width: 360, height: 360 };
    const right = start.x + start.width;
    const bottom = start.y + start.height;

    const larger = resizeCardNavigatorRect(start, "nw", -80, -50, bounds);
    expect(larger.x).toBe(start.x - 80);
    expect(larger.y).toBe(start.y - 50);
    expect(larger.x + larger.width).toBe(right);
    expect(larger.y + larger.height).toBe(bottom);

    const minimum = resizeCardNavigatorRect(start, "nw", 999, 999, bounds);
    expect(minimum.width).toBe(CARD_NAVIGATOR_MIN_WIDTH);
    expect(minimum.height).toBe(CARD_NAVIGATOR_MIN_HEIGHT);
    expect(minimum.x + minimum.width).toBe(right);
    expect(minimum.y + minimum.height).toBe(bottom);
  });
});

describe("card navigator geometry persistence validation", () => {
  it("accepts finite positive rectangles and rejects malformed values", () => {
    expect(
      normalizeCardNavigatorRect({ x: 10, y: 20, width: 360, height: 600 }),
    ).toEqual({ x: 10, y: 20, width: 360, height: 600 });
    expect(normalizeCardNavigatorRect(null)).toBeNull();
    expect(normalizeCardNavigatorRect("nope")).toBeNull();
    expect(
      normalizeCardNavigatorRect({
        x: Number.NaN,
        y: 0,
        width: 300,
        height: 300,
      }),
    ).toBeNull();
    expect(
      normalizeCardNavigatorRect({ x: 0, y: 0, width: 0, height: 300 }),
    ).toBeNull();
  });
});
