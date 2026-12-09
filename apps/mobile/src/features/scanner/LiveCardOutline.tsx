import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedProps,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import type { PreviewQuad } from '../../../modules/cardcorpus-runtime/liveQuad';
const AnimatedPath = Animated.createAnimatedComponent(Path);
export type LiveCardOutlineRef = { update(corners: PreviewQuad | null): void; clear(): void };
/** iOS briefly holds a lost outline for presentation only; capture uses raw detector events. */
export const LiveCardOutline = forwardRef<LiveCardOutlineRef>(function LiveCardOutline(_, ref) {
  const corners = useSharedValue<number[]>([0, 0, 0, 0, 0, 0, 0, 0]);
  const visible = useSharedValue(0),
    width = useSharedValue(0),
    height = useSharedValue(0);
  const expiry = useRef<ReturnType<typeof setTimeout> | null>(null);
  const detected = useRef(false);
  const loss = useRef<ReturnType<typeof setTimeout> | null>(null);
  function clear() {
    if (loss.current) clearTimeout(loss.current);
    loss.current = null;
    if (expiry.current) clearTimeout(expiry.current);
    expiry.current = null;
    detected.current = false;
    visible.value = 0;
    cancelAnimation(corners);
  }
  useImperativeHandle(ref, () => ({
    clear,
    update(quad) {
      if (!quad) {
        if (Platform.OS === 'ios' && detected.current) {
          // Repeated misses must not extend the grace period indefinitely.
          if (!loss.current) loss.current = setTimeout(clear, 250);
        } else clear();
        return;
      }
      if (loss.current) clearTimeout(loss.current);
      loss.current = null;
      if (expiry.current) clearTimeout(expiry.current);
      const target = quad.flatMap((point) => [point[0], point[1]]);
      corners.value = detected.current
        ? withTiming(target, { duration: 110, easing: Easing.out(Easing.quad) })
        : target;
      detected.current = true;
      visible.value = 1;
      // Also clear if the detector stops sending events unexpectedly.
      expiry.current = setTimeout(clear, 1000);
    },
  }));
  useEffect(
    () => () => {
      clear();
    },
    [],
  );
  const animatedProps = useAnimatedProps(() => {
    const c = corners.value,
      w = width.value,
      h = height.value;
    return {
      d: `M ${c[0] * w} ${c[1] * h} L ${c[2] * w} ${c[3] * h} L ${c[4] * w} ${c[5] * h} L ${c[6] * w} ${c[7] * h} Z`,
      opacity: visible.value,
    };
  });
  return (
    <View
      pointerEvents="none"
      accessible={false}
      style={StyleSheet.absoluteFill}
      onLayout={(event) => {
        width.value = event.nativeEvent.layout.width;
        height.value = event.nativeEvent.layout.height;
      }}
    >
      <Svg width="100%" height="100%">
        <AnimatedPath
          animatedProps={animatedProps}
          fill="none"
          stroke="#ff8a00"
          strokeWidth={3}
          strokeLinejoin="round"
        />
      </Svg>
    </View>
  );
});
