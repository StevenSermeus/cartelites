import { usePalette } from './usePalette';
import { shopCurrency, shopTimezone } from './shopFormatting';
import { useAuth } from '../providers/AuthProvider';
/** Feature controls share the native shell palette; no separate UI theme is mounted. */
export function useTheme() {
  const p = usePalette(),
    auth = useAuth();
  const colors = {
    background: p.background,
    surface: p.surface,
    raised: p.selected,
    text: p.foreground,
    secondary: p.muted,
    placeholder: p.muted,
    border: p.border,
    accent: p.primary,
    onAccent: p.onPrimary,
    accentSoft: p.selected,
    danger: p.dark ? '#ff8b89' : '#b42318',
    dangerSoft: p.selected,
    success: p.dark ? '#8fdbac' : '#236a41',
    successSoft: p.selected,
    warning: p.dark ? '#ffd391' : '#815900',
    warningSoft: p.selected,
    info: p.foreground,
    infoSoft: p.selected,
    shadow: '#000000',
    overlay: 'rgba(0,0,0,0.55)',
    signature: p.foreground,
    primary: p.primary,
    onPrimary: p.onPrimary,
    secondaryFill: p.selected,
    onSecondary: p.foreground,
  };
  return {
    colors,
    dark: p.dark,
    reduceMotion: true,
    currency: shopCurrency(),
    timezone: shopTimezone(),
    shopName: auth.shopName ?? '',
    shopLogo: '',
  };
}
export type ThemeColors = ReturnType<typeof useTheme>['colors'];
