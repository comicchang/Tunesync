import type zhCN from './zh-CN.json';

export type Locale = 'zh-CN' | 'en-US';

export type LocaleMessages = typeof zhCN;
export type TranslationKey = keyof LocaleMessages;
export type TranslationParams = Record<string, string | number | boolean | null | undefined>;

export interface LocaleMeta {
  code: Locale;
  label: string;
  shortLabel: string;
}

export const SUPPORTED_LOCALES: readonly LocaleMeta[] = [
  { code: 'zh-CN', label: '简体中文', shortLabel: '中文' },
  { code: 'en-US', label: 'English', shortLabel: 'EN' },
] as const;

const loadedCatalogs: Partial<Record<Locale, Record<TranslationKey, string>>> = {};
const pendingLoads: Partial<Record<Locale, Promise<void>>> = {};

export async function ensureLocaleCatalog(locale: Locale): Promise<void> {
  if (loadedCatalogs[locale]) return;
  if (pendingLoads[locale]) return pendingLoads[locale];

  const task = (
    locale === 'en-US'
      ? import('./en-US.json').then((m) => m.default)
      : import('./zh-CN.json').then((m) => m.default)
  )
    .then((catalog) => {
      loadedCatalogs[locale] = catalog as Record<TranslationKey, string>;
    })
    .finally(() => {
      delete pendingLoads[locale];
    });

  pendingLoads[locale] = task;
  return task;
}

export function interpolateMessage(template: string, params?: TranslationParams): string {
  if (!params) return template;
  return template.replace(/\{\{(\w+)\}\}/g, (match, key: string) => {
    const val = params[key];
    return val === undefined || val === null ? match : String(val);
  });
}

export function translateKey(
  locale: Locale,
  key: TranslationKey,
  params?: TranslationParams,
): string {
  const catalog = loadedCatalogs[locale] ?? loadedCatalogs['zh-CN'] ?? loadedCatalogs['en-US'];
  const template = catalog?.[key] ?? loadedCatalogs['zh-CN']?.[key] ?? key;
  return interpolateMessage(template, params);
}
