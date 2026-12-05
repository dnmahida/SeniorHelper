import { useMemo, useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useTheme, type Theme } from "../theme";
import type { AppMode } from "../mode";
import type { ThemeChoice } from "../themeChoice";
import { Lang, strings } from "../strings";
import { api } from "../api/client";
import { PairingScreen } from "./PairingScreen";
import { FadeIn } from "../components/FadeIn";

type Props = {
  mode: AppMode;
  lang: Lang;
  apiBaseUrl: string;
  linked: boolean;
  onLinked: (token: string) => void;
  onUnlink: () => void;
  onSwitchMode: (mode: AppMode) => void;
  onBack: () => void;
  themeChoice: ThemeChoice;
  onThemeChoice: (choice: ThemeChoice) => void;
};

/**
 * Settings: pairing status, switch between Parent and Child mode, theme
 * (Light / Dark / System), and see whether the backend is reachable.
 * Switching takes effect immediately and is saved.
 */
export function SettingsScreen({ mode, lang, apiBaseUrl, linked, onLinked, onUnlink, onSwitchMode, onBack, themeChoice, onThemeChoice }: Props) {
  const theme = useTheme();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  const t = strings[lang];
  const [health, setHealth] = useState<"checking" | "online" | "offline">("checking");
  const [pairingOpen, setPairingOpen] = useState(false);
  const [confirmUnlink, setConfirmUnlink] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api
      .health()
      .then(() => {
        if (!cancelled) setHealth("online");
      })
      .catch(() => {
        if (!cancelled) setHealth("offline");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (pairingOpen) {
    return (
      <PairingScreen
        mode={mode}
        lang={lang}
        onLinked={onLinked}
        onBack={() => setPairingOpen(false)}
      />
    );
  }

  return (
    <FadeIn>
    <View style={styles.container}>
      <Text style={styles.title}>Settings</Text>

      <View style={styles.card}>
        <Text style={styles.label}>This phone is in</Text>
        <Text style={styles.currentMode}>
          {mode === "parent" ? "Parent mode" : "Child mode"}
        </Text>
        <Pressable
          style={({ pressed }) => [styles.switchButton, pressed && styles.pressed]}
          onPress={() => onSwitchMode(mode === "parent" ? "child" : "parent")}
        >
          <Text style={styles.switchButtonText}>
            Switch to {mode === "parent" ? "Child mode" : "Parent mode"}
          </Text>
        </Pressable>
      </View>

      <View style={[styles.card, linked ? styles.cardOk : styles.cardWarn]}>
        <Text style={[styles.linkTitle, linked ? styles.linkTitleOk : styles.linkTitleWarn]}>
          {linked ? `✓ ${mode === "parent" ? t.linked : t.linkedChild}` : t.notLinkedTitle}
        </Text>
        {linked ? (
          <Pressable
            style={({ pressed }) => [styles.unlinkButton, pressed && styles.pressed]}
            onPress={() => {
              if (confirmUnlink) {
                setConfirmUnlink(false);
                onUnlink();
              } else {
                setConfirmUnlink(true);
                setTimeout(() => setConfirmUnlink(false), 4000);
              }
            }}
          >
            <Text style={styles.unlinkButtonText}>
              {confirmUnlink ? "Tap again to confirm" : t.unlink}
            </Text>
          </Pressable>
        ) : (
          <Pressable
            style={({ pressed }) => [styles.linkButton, pressed && styles.pressed]}
            onPress={() => setPairingOpen(true)}
          >
            <Text style={styles.linkButtonText}>
              {mode === "parent" ? t.showMyCode : t.linkParent}
            </Text>
          </Pressable>
        )}
      </View>

      <View style={styles.card}>
        <Text style={styles.label}>Appearance</Text>
        <View style={styles.themeSegment}>
          {(["light", "dark", "system"] as ThemeChoice[]).map((c) => (
            <Pressable
              key={c}
              onPress={() => onThemeChoice(c)}
              style={[styles.themeChip, themeChoice === c && styles.themeChipActive]}
              accessibilityRole="button"
            >
              <Text style={[styles.themeText, themeChoice === c && styles.themeTextActive]}>
                {c === "light" ? "Light" : c === "dark" ? "Dark" : "System"}
              </Text>
            </Pressable>
          ))}
        </View>
        <Text style={styles.themeHint}>
          {themeChoice === "system"
            ? "Follows your phone — dark at night if your phone is dark."
            : themeChoice === "dark"
              ? "Dark theme is on."
              : "Light theme is on."}
        </Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.label}>Backend</Text>
        <Text style={styles.infoText}>{apiBaseUrl}</Text>
        <Text style={[styles.infoText, health === "online" ? styles.online : health === "offline" ? styles.offline : undefined]}>
          {health === "checking"
            ? "Checking…"
            : health === "online"
              ? "● Online"
              : "● Offline — Child mode will show demo data"}
        </Text>
      </View>

      <Pressable
        style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}
        onPress={onBack}
      >
        <Text style={styles.backButtonText}>Back</Text>
      </Pressable>
    </View>
    </FadeIn>
  );
}

const makeStyles = (theme: Theme) => StyleSheet.create({
  container: {
    backgroundColor: theme.colors.background,
    flex: 1,
    padding: theme.spacing.xl,
  },
  title: {
    color: theme.colors.text,
    fontSize: theme.fontSize.title,
    fontWeight: "800",
    letterSpacing: -0.5,
    marginTop: theme.spacing.lg,
  },
  card: {
    backgroundColor: theme.colors.surface,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.card,
    borderWidth: 1,
    marginTop: theme.spacing.lg,
    padding: theme.spacing.lg,
  },
  cardOk: { borderColor: theme.colors.success, borderWidth: 1 },
  cardWarn: { borderColor: theme.colors.accent, borderWidth: 1 },
  label: { color: theme.colors.textLight, fontSize: theme.fontSize.small, fontWeight: "700", letterSpacing: 1, textTransform: "uppercase" },
  currentMode: {
    color: theme.colors.text,
    fontSize: theme.fontSize.large,
    fontWeight: "700",
    marginTop: theme.spacing.sm,
  },
  linkTitle: { fontSize: theme.fontSize.medium, fontWeight: "800" },
  linkTitleOk: { color: theme.colors.successText },
  linkTitleWarn: { color: theme.colors.warningText },
  switchButton: {
    alignItems: "center",
    backgroundColor: theme.colors.button,
    borderColor: theme.colors.buttonBorder,
    borderWidth: 1,
    borderRadius: theme.radius.button,
    marginTop: theme.spacing.md,
    minHeight: 56,
    paddingVertical: theme.spacing.md,
    ...theme.shadow.button,
  },
  pressed: { opacity: 0.9, transform: [{ scale: 0.98 }] },
  switchButtonText: {
    color: theme.colors.onButton,
    fontSize: theme.fontSize.medium,
    fontWeight: "700",
    textAlign: "center",
  },
  linkButton: {
    alignItems: "center",
    backgroundColor: theme.colors.button,
    borderColor: theme.colors.buttonBorder,
    borderWidth: 1,
    borderRadius: theme.radius.button,
    marginTop: theme.spacing.md,
    minHeight: 56,
    paddingVertical: theme.spacing.md,
    ...theme.shadow.button,
  },
  linkButtonText: { color: theme.colors.onButton, fontSize: theme.fontSize.medium, fontWeight: "800" },
  unlinkButton: {
    alignItems: "center",
    borderColor: theme.colors.danger,
    borderRadius: theme.radius.button,
    borderWidth: 2,
    marginTop: theme.spacing.md,
    minHeight: 56,
    paddingVertical: theme.spacing.md,
  },
  unlinkButtonText: { color: theme.colors.dangerText, fontSize: theme.fontSize.medium, fontWeight: "700" },
  infoText: { color: theme.colors.text, fontSize: theme.fontSize.small, marginTop: theme.spacing.sm },
  online: { color: theme.colors.successText, fontWeight: "700" },
  offline: { color: theme.colors.dangerText, fontWeight: "700" },
  backButton: {
    alignItems: "center",
    borderColor: theme.colors.primary,
    borderRadius: theme.radius.button,
    borderWidth: 2,
    marginTop: theme.spacing.xl,
    minHeight: 56,
    paddingVertical: theme.spacing.md,
  },
  backButtonText: { color: theme.colors.primaryText, fontSize: theme.fontSize.medium, fontWeight: "700" },
  themeSegment: {
    alignSelf: "flex-start",
    backgroundColor: theme.colors.surfaceMuted,
    borderRadius: theme.radius.pill,
    flexDirection: "row",
    marginTop: theme.spacing.md,
    padding: theme.spacing.xs,
  },
  themeChip: {
    alignItems: "center",
    borderRadius: theme.radius.pill,
    justifyContent: "center",
    minHeight: 48,
    paddingHorizontal: theme.spacing.md,
  },
  themeChipActive: { backgroundColor: theme.colors.button, borderColor: theme.colors.buttonBorder, borderWidth: 1, ...theme.shadow.button },
  themeText: { color: theme.colors.text, fontSize: theme.fontSize.small, fontWeight: "600" },
  themeTextActive: { color: theme.colors.onButton },
  themeHint: { color: theme.colors.textLight, fontSize: theme.fontSize.small, marginTop: theme.spacing.sm },
});
