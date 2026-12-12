import { catalogs, DEFAULT_LOCALE, type Locale } from "./messages";
import type { MessageKey } from "./messages/en";

export type TranslateParams = Record<string, string | number>;

export function translate(
  locale: Locale,
  key: MessageKey,
  params?: TranslateParams,
): string {
  const catalog = catalogs[locale] ?? catalogs[DEFAULT_LOCALE];
  let text = catalog[key] ?? catalogs.en[key] ?? key;
  if (params) {
    for (const [name, value] of Object.entries(params)) {
      text = text.replaceAll(`{${name}}`, String(value));
    }
  }
  return text;
}
