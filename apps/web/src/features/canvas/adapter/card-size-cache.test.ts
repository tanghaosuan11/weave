import { beforeEach, describe, expect, it } from "vitest";
import {
  cachedCardHeight,
  rememberCardHeight,
  resetCardSizeCacheForTests,
} from "./card-size-cache";

beforeEach(() => {
  resetCardSizeCacheForTests();
});

describe("card size cache", () => {
  it("remembers heights per object revision and width", () => {
    rememberCardHeight("o1", "rev1", 300, 268.4);
    expect(cachedCardHeight("o1", "rev1", 300)).toBe(268);
    expect(cachedCardHeight("o1", "rev1", 320)).toBeUndefined();
    expect(cachedCardHeight("o1", "rev2", 300)).toBeUndefined();
    expect(cachedCardHeight("o2", "rev1", 300)).toBeUndefined();
  });

  it("ignores invalid measurements", () => {
    rememberCardHeight("o1", "rev1", 300, Number.NaN);
    rememberCardHeight("o1", "rev1", 300, 0);
    rememberCardHeight("o1", "rev1", 300, 10_000);
    rememberCardHeight("o1", "rev1", 0, 220);
    expect(cachedCardHeight("o1", "rev1", 300)).toBeUndefined();
  });
});
