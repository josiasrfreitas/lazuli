"use client";

import { createContext, useContext, useState, useEffect, type ReactNode } from "react";

type Locale = "pt-BR" | "en";
type Language = {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  translate: (message: string) => string;
};

const identity = (message: string): string => message;
const LanguageContext = createContext<Language>({
  locale: "pt-BR",
  setLocale: () => {},
  translate: identity,
});
const storageKey = "lazuli-locale";

export function useLocale(): Language {
  return useContext(LanguageContext);
}

export function LocaleProvider({ children }: { children: ReactNode }): ReactNode {
  const [locale, select] = useState<Locale>("pt-BR");
  const [translate, setTranslator] = useState(() => identity);
  useEffect(() => {
    try {
      if (localStorage.getItem(storageKey) === "en") select("en");
    } catch {
      // Storage may be disabled in private browsing.
    }
  }, []);
  useEffect(() => {
    if (locale === "pt-BR") {
      setTranslator(() => identity);
      return;
    }
    let disposed = false;
    let restore: (() => void) | undefined;
    void import("./english").then(({ translate, localizeDocument }) => {
      if (disposed) return;
      restore = localizeDocument();
      setTranslator(() => translate);
    });
    return () => {
      disposed = true;
      restore?.();
    };
  }, [locale]);

  function setLocale(next: Locale): void {
    select(next);
    try {
      localStorage.setItem(storageKey, next);
    } catch {
      // Keep the selection for this session.
    }
  }
  return (
    <LanguageContext.Provider value={{ locale, setLocale, translate }}>
      {children}
    </LanguageContext.Provider>
  );
}
