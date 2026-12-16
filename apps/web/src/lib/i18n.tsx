import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  SUPPORTED_LOCALES,
  ensureLocaleCatalog,
  translateKey,
  type Locale,
  type TranslationKey,
  type TranslationParams,
} from '../locales';

export { SUPPORTED_LOCALES, type Locale, type TranslationKey, type TranslationParams };

export const LOCALE_STORAGE_KEY = 'tunesync:locale';

export type TranslateFn = (key: TranslationKey, params?: TranslationParams) => string;

export interface I18nContextValue {
  locale: Locale;
  isEn: boolean;
  setLocale: (next: Locale) => void;
  toggleLocale: () => void;
  t: TranslateFn;
}

type EnBackendLocalizerModule = typeof import('../locales/en-backend-localizer');
let enBackendMod: EnBackendLocalizerModule | null = null;
let enBackendPromise: Promise<void> | null = null;

async function ensureEnBackendLocalizer(): Promise<void> {
  if (enBackendMod) return;
  if (enBackendPromise) return enBackendPromise;
  enBackendPromise = import('../locales/en-backend-localizer')
    .then((mod) => {
      enBackendMod = mod;
    })
    .finally(() => {
      enBackendPromise = null;
    });
  return enBackendPromise;
}

export function readStoredLocale(): Locale {
  try {
    if (typeof window !== 'undefined') {
      const stored = window.localStorage.getItem(LOCALE_STORAGE_KEY);
      if (stored === 'en-US' || stored === 'zh-CN') {
        return stored;
      }
    }
  } catch {
    // Ignore storage access errors
  }
  return 'zh-CN';
}

export async function ensureLocaleReady(locale: Locale): Promise<void> {
  if (locale === 'en-US') {
    await Promise.all([ensureLocaleCatalog('en-US'), ensureEnBackendLocalizer()]);
  } else {
    await ensureLocaleCatalog('zh-CN');
  }
}

let activeLocale: Locale = readStoredLocale();

export function getActiveLocale(): Locale {
  return activeLocale;
}

function applyDocumentLang(locale: Locale): void {
  activeLocale = locale;
  if (typeof document === 'undefined') return;
  document.documentElement.lang = locale;
}

function makeTranslate(locale: Locale): TranslateFn {
  return (key: TranslationKey, params?: TranslationParams): string =>
    translateKey(locale, key, params);
}

const defaultI18nContext: I18nContextValue = {
  locale: 'zh-CN',
  isEn: false,
  setLocale: () => {},
  toggleLocale: () => {},
  t: makeTranslate('zh-CN'),
};

const I18nContext = createContext<I18nContextValue>(defaultI18nContext);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(readStoredLocale);

  const commitLocale = useCallback((next: Locale) => {
    void ensureLocaleReady(next).then(() => {
      applyDocumentLang(next);
      try {
        window.localStorage.setItem(LOCALE_STORAGE_KEY, next);
      } catch {
        // Ignore storage write errors
      }
      setLocaleState(next);
    });
  }, []);

  const setLocale = useCallback(
    (next: Locale) => {
      commitLocale(next);
    },
    [commitLocale],
  );

  const toggleLocale = useCallback(() => {
    const next: Locale = activeLocale === 'en-US' ? 'zh-CN' : 'en-US';
    commitLocale(next);
  }, [commitLocale]);

  useEffect(() => {
    applyDocumentLang(locale);
  }, [locale]);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== LOCALE_STORAGE_KEY) return;
      const next: Locale = event.newValue === 'en-US' ? 'en-US' : 'zh-CN';
      void ensureLocaleReady(next).then(() => {
        applyDocumentLang(next);
        setLocaleState(next);
      });
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const t = useMemo<TranslateFn>(() => makeTranslate(locale), [locale]);

  const value = useMemo<I18nContextValue>(
    () => ({
      locale,
      isEn: locale === 'en-US',
      setLocale,
      toggleLocale,
      t,
    }),
    [locale, setLocale, toggleLocale, t],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}

export function localizeMatchReason(raw: string | null | undefined, isEn: boolean): string {
  if (!raw || !isEn) return raw ?? '';
  return enBackendMod ? enBackendMod.localizeMatchReason(raw, true) : raw;
}

export function localizeAuditMessage(raw: string | null | undefined, isEn: boolean): string {
  if (!raw || !isEn) return raw ?? '';
  return enBackendMod ? enBackendMod.localizeAuditMessage(raw, true) : raw;
}

export function localizeHealthMessage(raw: string | null | undefined, isEn: boolean): string {
  if (!raw || !isEn) return raw ?? '';
  return enBackendMod ? enBackendMod.localizeHealthMessage(raw, true) : raw;
}

export function localizeDeadDetail(raw: string | null | undefined, isEn: boolean): string {
  if (!raw || !isEn) return raw ?? '';
  return enBackendMod ? enBackendMod.localizeDeadDetail(raw, true) : raw;
}

export function localizeRunError(raw: string | null | undefined, isEn: boolean): string {
  if (!raw || !isEn) return raw ?? '';
  return enBackendMod ? enBackendMod.localizeRunError(raw, true) : raw;
}

export function localizeEventMessage(raw: string | null | undefined, isEn: boolean): string {
  if (!raw || !isEn) return raw ?? '';
  return enBackendMod ? enBackendMod.localizeEventMessage(raw, true) : raw;
}

export function localizeAlertMessage(raw: string | null | undefined, isEn: boolean): string {
  if (!raw || !isEn) return raw ?? '';
  return enBackendMod ? enBackendMod.localizeAlertMessage(raw, true) : raw;
}
