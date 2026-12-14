import { describe, expect, it } from "vitest";
import { en } from "./en";
import { zh } from "./zh";
import { catalogs, LOCALES } from "./index";

describe("i18n catalogs", () => {
  it("zh covers every English key", () => {
    const enKeys = Object.keys(en).sort();
    const zhKeys = Object.keys(zh).sort();
    expect(zhKeys).toEqual(enKeys);
  });

  it("registers both locales", () => {
    expect(LOCALES).toEqual(["en", "zh"]);
    expect(Object.keys(catalogs).sort()).toEqual(["en", "zh"]);
  });

  it("has no empty translations", () => {
    for (const locale of LOCALES) {
      for (const [key, value] of Object.entries(catalogs[locale])) {
        expect(value.trim().length, `${locale}:${key}`).toBeGreaterThan(0);
      }
    }
  });

  it("keeps interpolation placeholders in sync", () => {
    const placeholders = (text: string) =>
      [...text.matchAll(/\{([a-zA-Z0-9_]+)\}/g)]
        .map((match) => match[1]!)
        .sort();
    for (const key of Object.keys(en) as Array<keyof typeof en>) {
      expect(placeholders(zh[key]), `zh:${key}`).toEqual(
        placeholders(en[key]),
      );
    }
  });
});
