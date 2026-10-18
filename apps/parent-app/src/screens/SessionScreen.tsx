import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { theme } from "../theme";
import { Lang, strings } from "../strings";

type Props = {
  lang: Lang;
  onEnd: () => void;
};

// TODO: wire to Daily.co / WebRTC.
// - Start ReplayKit broadcast on iOS (view-only screen share) or
//   MediaProjection on Android after the senior confirms.
// - Open the voice/video room the backend returns for this session.
export function SessionScreen({ lang, onEnd }: Props) {
  const t = strings[lang];
  const [phase, setPhase] = useState<"connecting" | "connected">("connecting");

  useEffect(() => {
    const timer = setTimeout(() => setPhase("connected"), 2500);
    return () => clearTimeout(timer);
  }, []);

  return (
    <View style={styles.container}>
      <View style={[styles.statusDot, phase === "connected" && styles.statusDotLive]} />
      <Text style={styles.statusText}>
        {phase === "connecting" ? t.connecting : t.connected}
      </Text>

      {phase === "connected" && (
        <Text style={styles.hint}>
          Keep this screen open. Your child is helping you now.
        </Text>
      )}

      <Pressable style={styles.endButton} onPress={onEnd}>
        <Text style={styles.endButtonText}>{t.endCall}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: "center",
    backgroundColor: theme.colors.background,
    flex: 1,
    justifyContent: "center",
    padding: theme.spacing.xl,
  },
  statusDot: {
    backgroundColor: theme.colors.textLight,
    borderRadius: 30,
    height: 60,
    marginBottom: theme.spacing.lg,
    width: 60,
  },
  statusDotLive: { backgroundColor: theme.colors.success },
  statusText: {
    color: theme.colors.text,
    fontSize: theme.fontSize.large,
    fontWeight: "700",
    textAlign: "center",
  },
  hint: {
    color: theme.colors.textLight,
    fontSize: theme.fontSize.medium,
    marginTop: theme.spacing.md,
    textAlign: "center",
  },
  endButton: {
    backgroundColor: theme.colors.danger,
    borderRadius: 16,
    marginTop: theme.spacing.xl,
    paddingHorizontal: theme.spacing.xl,
    paddingVertical: theme.spacing.lg,
  },
  endButtonText: { color: "#FFFFFF", fontSize: theme.fontSize.large, fontWeight: "800" },
});
