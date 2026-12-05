import { useMemo } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useTheme, type Theme } from "../theme";
import type { AppMode } from "../mode";
import { FadeIn } from "../components/FadeIn";
import { GlowBlob } from "../components/GlowBlob";

type Props = {
  onChoose: (mode: AppMode) => void;
};

/**
 * First-launch screen, KYN-style: dark navy, soft lavender accent, big bold
 * headline, glow blobs behind a hero card, then the two mode choices as
 * dark cards. Whoever opens the app picks whose phone this is; the choice
 * is saved on the device and can be changed later in Settings.
 */
export function ModePickerScreen({ onChoose }: Props) {
  const theme = useTheme();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  return (
    <FadeIn>
      <ScrollView style={styles.container} contentContainerStyle={styles.content}>
        <View style={styles.header}>
          <View style={styles.logoMark}>
            <Text style={styles.logoLetter}>S</Text>
          </View>
          <Text style={styles.wordmark}>SeniorHelper</Text>
        </View>

        <View style={styles.hero}>
          <GlowBlob color={theme.colors.glowSlate} size={280} style={{ top: -110, right: -90 }} />
          <GlowBlob color={theme.colors.glowLavender} size={320} style={{ bottom: -140, left: -110 }} />
          <View style={styles.badge}>
            <View style={styles.badgeDot} />
            <Text style={styles.badgeText}>Parent &amp; Child · One app</Text>
          </View>
          <Text style={styles.heroTitle}>Help your parents.</Text>
          <Text style={[styles.heroTitle, styles.heroTitleAccent]}>One tap away.</Text>
          <Text style={styles.heroSub}>
            They tap HELP. You fix it from anywhere.
          </Text>
          <Text style={styles.heroSubSmall}>
            આ ફોન કોણ વાપરે છે? · यह फ़ोन कौन इस्तेमाल कर रहा है?
          </Text>
        </View>

        <Pressable
          style={({ pressed }) => [styles.choice, pressed && styles.pressed]}
          onPress={() => onChoose("parent")}
          accessibilityRole="button"
          accessibilityLabel="I am a Parent"
        >
          <View style={[styles.iconCircle, styles.parentIcon]}>
            <Text style={[styles.iconLetter, styles.parentIconLetter]}>P</Text>
          </View>
          <View style={styles.choiceText}>
            <Text style={styles.choiceTitle}>I am a Parent</Text>
            <Text style={styles.choiceSub}>મદદ જોઈએ છે · मुझे मदद चाहिए</Text>
            <Text style={styles.choiceHint}>Big help button, in your language</Text>
          </View>
          <Text style={styles.chevron}>›</Text>
        </Pressable>

        <Pressable
          style={({ pressed }) => [styles.choice, pressed && styles.pressed]}
          onPress={() => onChoose("child")}
          accessibilityRole="button"
          accessibilityLabel="I am a Child"
        >
          <View style={[styles.iconCircle, styles.childIcon]}>
            <Text style={[styles.iconLetter, styles.childIconLetter]}>C</Text>
          </View>
          <View style={styles.choiceText}>
            <Text style={styles.choiceTitle}>I am a Child</Text>
            <Text style={styles.choiceSub}>I help my parents from far away</Text>
            <Text style={styles.choiceHint}>Vault, rescue console &amp; activity</Text>
          </View>
          <Text style={styles.chevron}>›</Text>
        </Pressable>
      </ScrollView>
    </FadeIn>
  );
}

const makeStyles = (theme: Theme) => StyleSheet.create({
  container: { backgroundColor: theme.colors.background, flex: 1 },
  content: { padding: theme.spacing.lg, paddingBottom: theme.spacing.xl },
  header: {
    alignItems: "center",
    flexDirection: "row",
    gap: theme.spacing.sm,
    marginTop: theme.spacing.md,
  },
  logoMark: {
    alignItems: "center",
    backgroundColor: theme.colors.primary,
    borderRadius: 12,
    height: 44,
    justifyContent: "center",
    width: 44,
    ...theme.shadow.button,
  },
  logoLetter: { color: theme.colors.onPrimary, fontSize: 24, fontWeight: "800" },
  wordmark: { color: theme.colors.text, fontSize: theme.fontSize.medium, fontWeight: "800", letterSpacing: -0.3 },
  // Hero card: dark navy, slate border, glow blobs clipped inside.
  // Generous padding (48px) per the KYN audit; only the hero keeps a
  // soft diffuse shadow — the choice cards below are flat, border-only.
  hero: {
    ...theme.shadow.elevated,
    backgroundColor: theme.colors.surface,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.xl,
    borderWidth: 1,
    marginTop: theme.spacing.lg,
    overflow: "hidden",
    padding: 48,
  },
  badge: {
    alignItems: "center",
    alignSelf: "flex-start",
    borderColor: theme.colors.borderStrong,
    borderRadius: theme.radius.pill,
    borderWidth: 1,
    flexDirection: "row",
    gap: theme.spacing.sm,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.sm,
  },
  badgeDot: { backgroundColor: theme.colors.primary, borderRadius: 5, height: 10, width: 10 },
  badgeText: { color: theme.colors.textLight, fontSize: theme.fontSize.micro, fontWeight: "700" },
  heroTitle: {
    color: theme.colors.text,
    fontSize: theme.fontSize.hero,
    fontWeight: "800",
    letterSpacing: -1,
    lineHeight: 52,
    marginTop: theme.spacing.lg,
  },
  heroTitleAccent: { color: theme.colors.primaryText, marginTop: 0 },
  heroSub: {
    color: theme.colors.textLight,
    fontSize: theme.fontSize.medium,
    lineHeight: 26,
    marginTop: theme.spacing.lg,
  },
  heroSubSmall: {
    color: theme.colors.textLight,
    fontSize: theme.fontSize.small,
    marginTop: theme.spacing.sm,
  },
  // Flat cards: 1px border, no shadow (KYN restraint — only the hero
  // has a soft shadow).
  choice: {
    alignItems: "center",
    backgroundColor: theme.colors.surface,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.card,
    borderWidth: 1,
    flexDirection: "row",
    gap: theme.spacing.md,
    marginTop: theme.spacing.md,
    minHeight: 120,
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.lg,
  },
  pressed: { opacity: 0.9, transform: [{ scale: 0.98 }] },
  iconCircle: {
    alignItems: "center",
    borderRadius: 32,
    height: 64,
    justifyContent: "center",
    width: 64,
  },
  parentIcon: { backgroundColor: theme.colors.primarySoft },
  parentIconLetter: { color: theme.colors.primaryDeep },
  childIcon: { backgroundColor: theme.colors.accentSoft },
  childIconLetter: { color: theme.colors.accentDeep },
  iconLetter: { fontSize: 32, fontWeight: "800" },
  choiceText: { flex: 1 },
  choiceTitle: {
    color: theme.colors.text,
    fontSize: theme.fontSize.large,
    fontWeight: "800",
  },
  choiceSub: {
    color: theme.colors.text,
    fontSize: theme.fontSize.medium,
    fontWeight: "600",
    marginTop: theme.spacing.xs,
  },
  choiceHint: {
    color: theme.colors.textLight,
    fontSize: theme.fontSize.small,
    marginTop: theme.spacing.xs,
  },
  chevron: { color: theme.colors.primaryText, fontSize: 32, fontWeight: "700" },
});
