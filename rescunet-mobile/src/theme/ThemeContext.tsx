import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useColorScheme } from 'react-native';
import { loadThemePref, saveThemePref, type ThemePref } from '@/lib/storage';

export interface Palette {
  background: string;
  surface: string;
  surfaceAlt: string;
  border: string;
  text: string;
  textMuted: string;
  primary: string;
  danger: string;
  success: string;
  /** Waiting states, e.g. a pin awaiting the requester's confirmation. */
  warning: string;
  onPrimary: string;
  tabBar: string;
  overlay: string;
}

const light: Palette = {
  background: '#F1F5F9',
  surface: '#FFFFFF',
  surfaceAlt: '#F8FAFC',
  border: '#E2E8F0',
  text: '#0F172A',
  textMuted: '#64748B',
  primary: '#2563EB',
  danger: '#E11D48',
  success: '#16A34A',
  warning: '#D97706',
  onPrimary: '#FFFFFF',
  tabBar: '#FFFFFF',
  overlay: 'rgba(255,255,255,0.92)',
};

const dark: Palette = {
  background: '#0B1120',
  surface: '#111827',
  surfaceAlt: '#1E293B',
  border: '#334155',
  text: '#F1F5F9',
  textMuted: '#94A3B8',
  primary: '#60A5FA',
  danger: '#FB7185',
  success: '#4ADE80',
  warning: '#FBBF24',
  onPrimary: '#0B1120',
  tabBar: '#0F172A',
  overlay: 'rgba(15,23,42,0.92)',
};

interface ThemeValue {
  colors: Palette;
  scheme: 'light' | 'dark';
  pref: ThemePref;
  setPref: (p: ThemePref) => void;
}

const ThemeContext = createContext<ThemeValue | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const system = useColorScheme();
  const [pref, setPrefState] = useState<ThemePref>('system');

  useEffect(() => {
    loadThemePref().then(setPrefState);
  }, []);

  const value = useMemo<ThemeValue>(() => {
    const scheme = pref === 'system' ? (system === 'dark' ? 'dark' : 'light') : pref;
    return {
      scheme,
      colors: scheme === 'dark' ? dark : light,
      pref,
      setPref: (p) => {
        setPrefState(p);
        saveThemePref(p);
      },
    };
  }, [pref, system]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used inside ThemeProvider');
  return ctx;
}
