import { useColorScheme } from 'react-native';
export function usePalette() {
  const dark = useColorScheme() === 'dark';
  return {
    dark,
    primary: dark ? '#e2bd7f' : '#805c24',
    onPrimary: dark ? '#271c0c' : '#ffffff',
    background: dark ? '#191a1d' : '#f6f7f9',
    backdrop: dark ? '#30281a' : '#f1e3c6',
    surface: dark ? '#24262b' : '#ffffff',
    card: dark ? 'rgba(39,41,47,0.86)' : 'rgba(255,255,255,0.92)',
    foreground: dark ? '#f4f3ef' : '#202329',
    muted: dark ? '#b1b5bf' : '#626977',
    border: dark ? '#3c3e45' : '#e4e6eb',
    hairline: dark ? 'rgba(255,255,255,0.07)' : 'rgba(32,35,41,0.08)',
    selected: dark ? '#3d3324' : '#f4ead8',
  };
}
