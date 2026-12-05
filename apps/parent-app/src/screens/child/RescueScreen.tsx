import { useMemo, useState } from "react";
import { Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useTheme, type Theme } from "../../theme";
import { FadeIn } from "../../components/FadeIn";

// Port of apps/kid-web/src/screens/RescueScreen.tsx.
export function RescueScreen() {
  const theme = useTheme();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  const [tvCode, setTvCode] = useState("");
  const [otp, setOtp] = useState("");
  const [focusedField, setFocusedField] = useState<string | null>(null);
  const tvReady = tvCode.trim().length >= 4;

  return (
    <FadeIn>
    <ScrollView style={styles.container}>
      <Text style={styles.title}>Rescue console</Text>
      <Text style={styles.muted}>
        They called for help. Fix the login here while you talk to them.
      </Text>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>TV activation code</Text>
        <Text style={styles.muted}>
          Ask them to read the code on the TV (or point their camera at it).
          Type it here, then complete the login in your browser.
        </Text>
        <TextInput
          style={[styles.input, focusedField === "tv" && styles.inputFocused]}
          placeholder="e.g. A1B2-C3D4"
          placeholderTextColor={theme.colors.textLight}
          value={tvCode}
          onChangeText={setTvCode}
          onFocus={() => setFocusedField("tv")}
          onBlur={() => setFocusedField(null)}
          autoCapitalize="characters"
          autoCorrect={false}
        />
        <View style={styles.buttonRow}>
          <Pressable
            style={({ pressed }) => [
              styles.button,
              !tvReady && styles.buttonDisabled,
              pressed && tvReady && styles.pressed,
            ]}
            disabled={!tvReady}
            onPress={() => Linking.openURL("https://www.netflix.com/activate")}
          >
            <Text style={styles.buttonText}>Open Netflix TV login</Text>
          </Pressable>
          <Pressable
            style={({ pressed }) => [
              styles.button,
              !tvReady && styles.buttonDisabled,
              pressed && tvReady && styles.pressed,
            ]}
            disabled={!tvReady}
            onPress={() => Linking.openURL("https://www.amazon.com/mytv")}
          >
            <Text style={styles.buttonText}>Open Prime TV login</Text>
          </Pressable>
        </View>
        {tvReady && <Text style={styles.codeDisplay}>{tvCode.toUpperCase()}</Text>}
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>OTP relay</Text>
        <Text style={styles.muted}>
          The code landed on their phone. Have them read the 6 digits aloud,
          type them here, and finish the login yourself.
        </Text>
        <TextInput
          style={[styles.input, focusedField === "otp" && styles.inputFocused]}
          placeholder="6-digit code"
          placeholderTextColor={theme.colors.textLight}
          value={otp}
          onChangeText={(t) => setOtp(t.replace(/\D/g, ""))}
          onFocus={() => setFocusedField("otp")}
          onBlur={() => setFocusedField(null)}
          keyboardType="number-pad"
          maxLength={6}
        />
        {otp.length === 6 && <Text style={styles.codeDisplay}>{otp}</Text>}
      </View>

      <View style={[styles.card, styles.dashedCard]}>
        <Text style={styles.badge}>Coming soon</Text>
        <Text style={[styles.cardTitle, styles.cardTitleSpaced]}>Screen share</Text>
        <Text style={styles.muted}>
          TODO: embed the Daily.co call here. On iOS the parent&apos;s share is
          view-only; on Android you get the same view. Talk them through the
          fix while watching.
        </Text>
      </View>
    </ScrollView>
    </FadeIn>
  );
}

const makeStyles = (theme: Theme) => StyleSheet.create({
  container: { flex: 1, padding: theme.spacing.md },
  title: { color: theme.colors.text, fontSize: theme.fontSize.title, fontWeight: "800" },
  muted: { color: theme.colors.textLight, fontSize: theme.fontSize.small, lineHeight: 24, marginTop: theme.spacing.sm },
  card: {
    backgroundColor: theme.colors.surface,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.card,
    borderWidth: 1,
    marginTop: theme.spacing.md,
    padding: theme.spacing.lg,
  },
  // "Coming soon" card: dashed border, per the KYN audit.
  dashedCard: { borderColor: theme.colors.borderStrong, borderStyle: "dashed" },
  cardTitle: { color: theme.colors.text, fontSize: theme.fontSize.medium, fontWeight: "700" },
  cardTitleSpaced: { marginTop: theme.spacing.sm },
  input: {
    backgroundColor: theme.colors.inputBg,
    borderColor: theme.colors.borderStrong,
    borderRadius: theme.radius.button,
    borderWidth: 1.5,
    color: theme.colors.text,
    fontSize: theme.fontSize.medium,
    marginTop: theme.spacing.md,
    minHeight: 56,
    paddingHorizontal: theme.spacing.md,
  },
  inputFocused: {
    backgroundColor: theme.colors.surfaceElevated,
    borderColor: theme.colors.primary,
    ...theme.shadow.button,
  },
  buttonRow: { flexDirection: "row", gap: theme.spacing.sm, marginTop: theme.spacing.md },
  button: {
    alignItems: "center",
    backgroundColor: theme.colors.button,
    borderColor: theme.colors.buttonBorder,
    borderWidth: 1,
    borderRadius: theme.radius.button,
    flex: 1,
    minHeight: 56,
    paddingHorizontal: theme.spacing.sm,
    paddingVertical: theme.spacing.md,
    ...theme.shadow.button,
  },
  pressed: { opacity: 0.9, transform: [{ scale: 0.98 }] },
  buttonDisabled: { opacity: 0.4 },
  buttonText: { color: theme.colors.onButton, fontSize: theme.fontSize.small, fontWeight: "700", textAlign: "center" },
  codeDisplay: {
    backgroundColor: theme.colors.primarySoft,
    borderRadius: theme.radius.button,
    color: theme.colors.text,
    fontSize: theme.fontSize.large,
    fontWeight: "800",
    letterSpacing: 4,
    marginTop: theme.spacing.md,
    padding: theme.spacing.lg,
    textAlign: "center",
  },
  // "Coming soon": white/grey fill, thin grey border, grey text.
  badge: {
    alignSelf: "flex-start",
    backgroundColor: theme.colors.surface,
    borderColor: theme.colors.borderStrong,
    borderRadius: theme.radius.pill,
    borderWidth: 1,
    color: theme.colors.textLight,
    fontSize: theme.fontSize.small,
    fontWeight: "700",
    overflow: "hidden",
    paddingHorizontal: theme.spacing.md,
    paddingVertical: 6,
  },
});
