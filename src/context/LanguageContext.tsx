import React, { createContext, useContext, useState, useEffect, useCallback, ReactNode } from 'react';
import { stripDualLabel, normalizeDomLanguage } from '../utils/i18nEngine';

export type Language = 'bn' | 'en';

interface LanguageContextType {
  language: Language;
  setLanguage: (lang: Language) => void;
  toggleLanguage: () => void;
  t: (bn: string, en?: string) => string;
}

const LanguageContext = createContext<LanguageContextType>({
  language: 'bn',
  setLanguage: () => {},
  toggleLanguage: () => {},
  t: (bn) => bn,
});

export const LanguageProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [language, setLanguageState] = useState<Language>(() => {
    try {
      const saved = localStorage.getItem('kenax_language') || localStorage.getItem('reseller_dashboard_language');
      if (saved === 'en' || saved === 'bn') return saved;
    } catch {}
    return 'bn'; // Default to pure Bangla
  });

  const setLanguage = (lang: Language) => {
    setLanguageState(lang);
    try {
      localStorage.setItem('kenax_language', lang);
      localStorage.setItem('reseller_dashboard_language', lang);
    } catch {}
  };

  const toggleLanguage = () => {
    const next = language === 'bn' ? 'en' : 'bn';
    setLanguage(next);
  };

  useEffect(() => {
    document.documentElement.lang = language;
    if (typeof document !== 'undefined' && document.body) {
      let isNormalizing = false;
      const runNormalize = (node: Node) => {
        if (isNormalizing) return;
        isNormalizing = true;
        try {
          normalizeDomLanguage(node, language);
        } finally {
          isNormalizing = false;
        }
      };

      runNormalize(document.body);

      const observer = new MutationObserver((mutations) => {
        if (isNormalizing) return;
        for (const m of mutations) {
          if (m.type === 'childList') {
            m.addedNodes.forEach((node) => {
              if (node.nodeType === Node.ELEMENT_NODE || node.nodeType === Node.TEXT_NODE) {
                runNormalize(node);
              }
            });
          } else if (m.type === 'characterData' && m.target) {
            runNormalize(m.target);
          }
        }
      });
      observer.observe(document.body, { childList: true, subtree: true, characterData: true });
      return () => observer.disconnect();
    }
  }, [language]);

  const t = useCallback((bn: string, en?: string): string => {
    const cleanBn = stripDualLabel(bn || en || '', 'bn');
    const cleanEn = stripDualLabel(en || bn || '', 'en');
    return language === 'bn' ? (cleanBn || cleanEn) : (cleanEn || cleanBn);
  }, [language]);

  return (
    <LanguageContext.Provider value={{ language, setLanguage, toggleLanguage, t }}>
      {children}
    </LanguageContext.Provider>
  );
};

export const useLanguage = () => useContext(LanguageContext);

