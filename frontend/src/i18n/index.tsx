import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { ar, type TranslationDict } from './ar';
import { en } from './en';

export type Lang = 'ar' | 'en';
const STORAGE_KEY = 'pos.lang';

const DICTS: Record<Lang, TranslationDict> = { ar, en };

interface LangContextValue {
  lang: Lang;
  dir: 'rtl' | 'ltr';
  setLang: (l: Lang) => void;
  toggle: () => void;
  dict: TranslationDict;
}

const LangCtx = createContext<LangContextValue | null>(null);

export function LangProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved === 'en' || saved === 'ar' ? saved : 'ar';
  });

  const dir: 'rtl' | 'ltr' = lang === 'ar' ? 'rtl' : 'ltr';

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = dir;
  }, [lang, dir]);

  const setLang = useCallback((l: Lang) => {
    localStorage.setItem(STORAGE_KEY, l);
    setLangState(l);
  }, []);

  const toggle = useCallback(() => {
    setLang(lang === 'ar' ? 'en' : 'ar');
  }, [lang, setLang]);

  return (
    <LangCtx.Provider value={{ lang, dir, setLang, toggle, dict: DICTS[lang] }}>
      {children}
    </LangCtx.Provider>
  );
}

export function useLang() {
  const ctx = useContext(LangCtx);
  if (!ctx) throw new Error('useLang must be used inside LangProvider');
  return ctx;
}

function getNested(obj: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((acc, key) => {
    if (acc && typeof acc === 'object' && key in acc) return (acc as Record<string, unknown>)[key];
    return undefined;
  }, obj);
}

export function useT() {
  const { dict, lang } = useLang();

  const t = useCallback(
    (key: string, params?: Record<string, string | number>): string => {
      const raw = getNested(dict, key) ?? getNested(en, key) ?? key;
      if (typeof raw !== 'string') return key;
      if (!params) return raw;
      return raw.replace(/\{(\w+)\}/g, (_, k) => (k in params ? String(params[k]) : `{${k}}`));
    },
    [dict],
  );

  const formatMoney = useCallback(
    (amount: number) =>
      `${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${dict.common.egp}`,
    [dict.common.egp],
  );

  const formatNumber = useCallback((n: number) => n.toLocaleString('en-US'), []);

  const formatDate = useCallback(
    (iso: string | Date, withTime = true) => {
      const d = typeof iso === 'string' ? new Date(iso) : iso;
      return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', {
        dateStyle: 'medium',
        timeStyle: withTime ? 'short' : undefined,
      }).format(d);
    },
    [lang],
  );

  const statusLabel = useCallback(
    (status: string) => (dict.statuses as Record<string, string>)[status] ?? status,
    [dict.statuses],
  );

  return { t, dict, lang, formatMoney, formatNumber, formatDate, statusLabel };
}
