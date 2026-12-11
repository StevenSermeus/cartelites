import { createContext } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { usePalette } from '../../theme/usePalette';
/** True below an ancestor that already paints the backdrop, so screens stay transparent. */
export const BackdropPainted = createContext(false);
/** Warm glow fading into the page colour. */
export function Backdrop() {
  const colors = usePalette(),
    height = 520;
  return (
    <View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, { backgroundColor: colors.background }]}
    >
      <Svg width="100%" height={height}>
        <Defs>
          <LinearGradient id="backdrop" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={colors.backdrop} />
            <Stop offset="1" stopColor={colors.background} />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height={height} fill="url(#backdrop)" />
      </Svg>
    </View>
  );
}
