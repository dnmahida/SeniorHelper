import { useEffect, useRef, type ReactNode } from "react";
import { Animated, type ViewStyle } from "react-native";

/**
 * Gentle fade-in on mount (260ms, opacity only — cheap on native and web,
 * useNativeDriver supported on both). Used on every top-level screen and
 * on each child tab so navigation feels modern without motion that could
 * confuse or distract a senior. No looping or continuous animation.
 */
export function FadeIn({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  const opacity = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(opacity, {
      toValue: 1,
      duration: 260,
      useNativeDriver: true,
    }).start();
  }, [opacity]);
  return <Animated.View style={[{ opacity, flex: 1 }, style]}>{children}</Animated.View>;
}
