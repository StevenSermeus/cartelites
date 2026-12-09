import { useEffect, type ReactNode } from 'react';
export type Appearance = 'system' | 'light' | 'dark';
export function readAppearance(): Appearance {
  try {
    const value = localStorage.getItem('shop-appearance');
    return value === 'light' || value === 'dark' ? value : 'system';
  } catch {
    return 'system';
  }
}
function apply() {
  const preference = readAppearance();
  const dark =
    preference === 'dark' ||
    (preference === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
  document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
}
export function setAppearance(value: Appearance) {
  try {
    localStorage.setItem('shop-appearance', value);
  } catch {}
  apply();
}
export function AppearanceProvider({ children }: { children: ReactNode }) {
  useEffect(() => {
    apply();
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    media.addEventListener('change', apply);
    window.addEventListener('storage', apply);
    return () => {
      media.removeEventListener('change', apply);
      window.removeEventListener('storage', apply);
    };
  }, []);
  return children;
}
