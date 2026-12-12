import { useCallback } from "react";
import { useLocaleStore } from "./locale-store";
import { translate, type TranslateParams } from "./translate";
import type { MessageKey } from "./messages/en";
import type { Locale } from "./messages";

export type TFunction = (
  key: MessageKey,
  params?: TranslateParams,
) => string;

export function useI18n(): {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: TFunction;
} {
  const locale = useLocaleStore((s) => s.locale);
  const setLocale = useLocaleStore((s) => s.setLocale);
  const t = useCallback<TFunction>(
    (key, params) => translate(locale, key, params),
    [locale],
  );
  return { locale, setLocale, t };
}

/** Non-React callers (e.g. command error helpers). */
export function tNow(key: MessageKey, params?: TranslateParams): string {
  return translate(useLocaleStore.getState().locale, key, params);
}
