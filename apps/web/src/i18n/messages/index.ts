import { en, type MessageKey } from "./en";
import { zh } from "./zh";

export type { MessageKey } from "./en";
export type Locale = "en" | "zh";

export const LOCALES: Locale[] = ["en", "zh"];

export const catalogs: Record<Locale, Record<MessageKey, string>> = {
  en,
  zh,
};

export const DEFAULT_LOCALE: Locale = "zh";
