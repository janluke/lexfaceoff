import { useEffect, useRef } from 'react';
import { AccessibilityInfo, Animated, Easing, Platform } from 'react-native';

/** Native driver where available; react-native-web animates in JS either way. */
export const nativeDriver = Platform.OS !== 'web';

let reduceMotion = false;
void AccessibilityInfo.isReduceMotionEnabled?.().then((v) => { reduceMotion = v; }).catch(() => {});
AccessibilityInfo.addEventListener?.('reduceMotionChanged', (v) => { reduceMotion = v; });
/** True when the system asks for reduced motion: animations then jump to their end state. */
export const prefersReducedMotion = () => reduceMotion;

/** Fade and slide up once on mount, after `delay` ms (staggered lists, menu cards). */
export function useEntrance(delay = 0) {
  const v = useRef(new Animated.Value(prefersReducedMotion() ? 1 : 0)).current;
  useEffect(() => {
    Animated.timing(v, { toValue: 1, duration: 320, delay, easing: Easing.out(Easing.cubic), useNativeDriver: nativeDriver }).start();
  }, [v, delay]);
  return { opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }] };
}

/** Horizontal shake used for wrong answers. */
export function shake(value: Animated.Value, amplitude = 10) {
  if (prefersReducedMotion()) return;
  Animated.sequence([1, -1, 0.7, -0.7, 0.4, -0.4, 0].map((k) =>
    Animated.timing(value, { toValue: k * amplitude, duration: 45, useNativeDriver: nativeDriver }))).start();
}
