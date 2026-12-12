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
});
