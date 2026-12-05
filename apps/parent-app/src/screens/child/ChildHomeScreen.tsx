import { useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useTheme, type Theme } from "../../theme";
import { VaultScreen } from "./VaultScreen";
import { RescueScreen } from "./RescueScreen";
import { ActivityScreen } from "./ActivityScreen";
import { PairingScreen } from "../PairingScreen";
import { FadeIn } from "../../components/FadeIn";

type Tab = "vault" | "rescue" | "activity";

const TABS: { id: Tab; label: string; hint: string }[] = [
  { id: "vault", label: "Vault", hint: "Logins" },
  { id: "rescue", label: "Rescue", hint: "Fix it now" },
  { id: "activity", label: "Activity", hint: "Past help" },
];

type Props = {
  linked: boolean;
  onLinked: (token: string) => void;
  onOpenSettings: () => void;
  onSwitchToParent: () => void;
};

/** Child mode home: the kid-web console (Vault / Rescue / Activity) inside the app. */
export function ChildHomeScreen({ linked, onLinked, onOpenSettings, onSwitchToParent }: Props) {
  const theme = useTheme();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  const [tab, setTab] = useState<Tab>("rescue");

  if (!linked) {
    return (
      <FadeIn>
        <View style={styles.container}>
          <View style={styles.header}>
            <Text style={styles.logo}>SeniorHelper · Child</Text>
          </View>
          <PairingScreen mode="child" lang="en" onLinked={onLinked} />
          <Pressable
            onPress={onSwitchToParent}
            accessibilityRole="button"
            accessibilityLabel="Switch to Parent mode"
            style={({ pressed }) => [styles.switchCard, pressed && styles.pressed]}
          >
            <Text style={styles.switchLink}>I&apos;m a parent — switch to Parent mode</Text>
            <Text style={styles.switchChevron}>›</Text>
          </Pressable>
        </View>
      </FadeIn>
    );
  }

  return (
    <FadeIn>
      <View style={styles.container}>
        <View style={styles.header}>
          <View style={styles.headerMark}>
            <Text style={styles.headerMarkText}>C</Text>
          </View>
          <Text style={styles.logo}>SeniorHelper · Child</Text>
          <Pressable
            onPress={onOpenSettings}
            accessibilityRole="button"
            accessibilityLabel="Settings"
            style={({ pressed }) => [styles.settingsPill, pressed && styles.pressed]}
          >
            <Text style={styles.settingsLink}>Settings</Text>
          </Pressable>
        </View>

        <View style={styles.body}>
          {tab === "vault" && <VaultScreen />}
          {tab === "rescue" && <RescueScreen />}
          {tab === "activity" && <ActivityScreen />}
        </View>

        <View style={styles.tabBar}>
          {TABS.map((t) => (
            <Pressable
              key={t.id}
              style={[styles.tab, tab === t.id && styles.tabActive]}
              onPress={() => setTab(t.id)}
              accessibilityRole="button"
            >
              <Text style={[styles.tabText, tab === t.id && styles.tabTextActive]}>
                {t.label}
              </Text>
              <Text style={[styles.tabHint, tab === t.id && styles.tabHintActive]}>
                {t.hint}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>
    </FadeIn>
  );
}

const makeStyles = (theme: Theme) => StyleSheet.create({
  container: { backgroundColor: theme.colors.background, flex: 1 },
  header: {
    alignItems: "center",
    flexDirection: "row",
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.md,
  },
  headerMark: {
    alignItems: "center",
    backgroundColor: theme.colors.primary,
    borderRadius: 14,
    height: 44,
    justifyContent: "center",
    width: 44,
    ...theme.shadow.button,
  },
  headerMarkText: { color: theme.colors.onPrimary, fontSize: 22, fontWeight: "800" },
  logo: { color: theme.colors.text, flex: 1, fontSize: theme.fontSize.medium, fontWeight: "800", letterSpacing: -0.3, marginLeft: theme.spacing.md },
  settingsPill: {
    alignItems: "center",
    borderColor: theme.colors.primary,
    borderRadius: theme.radius.pill,
    borderWidth: 1.5,
    justifyContent: "center",
    minHeight: 56,
    paddingHorizontal: theme.spacing.md,
  },
  pressed: { opacity: 0.85, transform: [{ scale: 0.97 }] },
  switchCard: {
    alignItems: "center",
    backgroundColor: theme.colors.surface,
    borderColor: theme.colors.borderStrong,
    borderRadius: theme.radius.button,
    borderWidth: 1.5,
    flexDirection: "row",
    justifyContent: "space-between",
    marginHorizontal: theme.spacing.md,
    marginTop: theme.spacing.lg,
    minHeight: 56,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.sm,
    ...theme.shadow.card,
  },
  switchLink: { color: theme.colors.primaryText, flex: 1, fontSize: theme.fontSize.medium, fontWeight: "700" },
  switchChevron: { color: theme.colors.primaryText, fontSize: 24, fontWeight: "700" },
  settingsLink: { color: theme.colors.primaryText, fontSize: theme.fontSize.small, fontWeight: "700" },
  body: { flex: 1 },
  // Floating pill tab bar — flat, 1px border; active tab is slate grey.
  tabBar: {
    backgroundColor: theme.colors.surface,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.card,
    borderWidth: 1,
    flexDirection: "row",
    marginBottom: theme.spacing.md,
    marginHorizontal: theme.spacing.md,
    marginTop: theme.spacing.sm,
    padding: 6,
  },
  tab: { alignItems: "center", borderRadius: 14, flex: 1, justifyContent: "center", minHeight: 56, paddingVertical: theme.spacing.sm },
  tabActive: { backgroundColor: theme.colors.button, borderColor: theme.colors.buttonBorder, borderWidth: 1, ...theme.shadow.button },
  tabText: { color: theme.colors.textLight, fontSize: theme.fontSize.small, fontWeight: "700" },
  tabTextActive: { color: theme.colors.onButton, fontWeight: "800" },
  tabHint: { color: theme.colors.textLight, fontSize: theme.fontSize.micro, marginTop: 2 },
  tabHintActive: { color: theme.colors.onButton, opacity: 0.85 },
});
