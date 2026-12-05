import { StyleSheet, View, type ViewStyle } from "react-native";

type Props = {
  /** Glow color — use theme.colors.glowLavender / glowSlate. */
  color: string;
  /** Outer diameter in px. */
  size: number;
  /** Position it: absolute top/left/right/bottom. */
  style?: ViewStyle;
};

/**
 * Soft glow blob, KYN-style: two nested low-opacity circles — a big faint
 * outer halo and a smaller brighter core — so the edge falls off instead
 * of ending hard. React Native has no radial gradients, so this is the
 * closest honest fake. Absolutely positioned; put it inside a parent
 * with overflow hidden (or a hero card) and pointerEvents off.
 */
export function GlowBlob({ color, size, style }: Props) {
  return (
    <View
      pointerEvents="none"
      style={[styles.outer, { backgroundColor: color, borderRadius: size / 2, height: size, width: size }, style]}
    >
      <View
        style={{
          backgroundColor: color,
          borderRadius: size / 4,
          height: size / 2,
          width: size / 2,
          opacity: 0.55,
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  outer: { alignItems: "center", justifyContent: "center", position: "absolute" },
});
