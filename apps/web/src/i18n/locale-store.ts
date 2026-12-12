import { create } from "zustand";
import {
  DEFAULT_LOCALE,
  LOCALES,
  type Locale,
} from "./messages";

const STORAGE_KEY = "weave.locale";

function detectLocale(): Locale {
  if (typeof window === "undefined") return DEFAULT_LOCALE;
  const saved = window.localStorage.getItem(STORAGE_KEY);
  if (saved && (LOCALES as string[]).includes(saved)) {
    return saved as Locale;
  }
  const nav = window.navigator.language.toLowerCase();
  return nav.startsWith("zh") ? "zh" : "en";
}

interface LocaleState {
  locale: Locale;
  setLocale: (locale: Locale) => void;
}

export const useLocaleStore = create<LocaleState>((set) => ({
  locale: detectLocale(),
  setLocale: (locale) => {
    window.localStorage.setItem(STORAGE_KEY, locale);
    document.documentElement.lang = locale === "zh" ? "zh-CN" : "en";
    set({ locale });
  },
}));

/** Sync <html lang> on first load. */
export function applyDocumentLang(locale: Locale = useLocaleStore.getState().locale) {
  if (typeof document === "undefined") return;
  document.documentElement.lang = locale === "zh" ? "zh-CN" : "en";
}
