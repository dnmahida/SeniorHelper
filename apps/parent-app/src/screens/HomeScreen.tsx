import { useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useTheme, type Theme } from "../theme";
import { Lang, strings } from "../strings";
import { FadeIn } from "../components/FadeIn";
import { GlowBlob } from "../components/GlowBlob";
import {
  flushQueuedHelp,
  hasQueuedHelp,
  isBackendUnreachable,
  queueHelpRequest,
  startOfflineQueueWatcher,
} from "../offlineQueue";

type Props = {
  lang: Lang;
  linked: boolean;
  onHelp: () => void;
  onLangChange: (lang: Lang) => void;
  onShowPairing: () => void;
  onOpenSettings: () => void;
};

/**
 * Parent home, KYN-style: a hero card (pill status badge + big bold
 * two-line headline, second line lavender + glow blobs clipped inside), the
 * big slate-grey HELP ME circle below it, then Settings. One clear action
 * per screen; the HELP button is still the dominant element.
 */
export function HomeScreen({ lang, linked, onHelp, onLangChange, onShowPairing, onOpenSettings }: Props) {
  const theme = useTheme();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  const t = strings[lang];
  const [confirming, setConfirming] = useState(false);
  // True while a HELP tap made offline is still queued, waiting for
  // connectivity. Shown under the button so the parent knows the
  // request is held, not lost. (Inline string, not strings.ts.)
  const [queuedNotice, setQueuedNotice] = useState(false);

  // Offline queue: start the foreground watcher once, and on every
  // return home try to send a queued HELP (flush is a no-op when
  // nothing is queued or still offline).
  useEffect(() => {
    startOfflineQueueWatcher();
    let cancelled = false;
    void (async () => {
      await flushQueuedHelp();
      if (!cancelled) setQueuedNotice(await hasQueuedHelp());
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const onHelpPress = () => {
    if (!linked) {
      onShowPairing();
      return;
    }
    if (confirming) {
      setConfirming(false);
      void (async () => {
        // Offline tap? Probe first: if the backend can't be reached,
        // queue the request so it sends when connectivity returns,
        // then still open the session screen (it shows its offline
        // note meanwhile). An HTTP error means the backend IS
        // reachable — never queue that.
        if (await isBackendUnreachable()) {
          await queueHelpRequest();
          setQueuedNotice(true);
        }
        onHelp();
      })();
    } else {
      setConfirming(true);
      // Reset the confirm state if they don't tap again quickly.
      setTimeout(() => setConfirming(false), 4000);
    }
  };

  return (
    <FadeIn>
      <ScrollView style={styles.container} contentContainerStyle={styles.content}>
        <View style={styles.header}>
          <View style={styles.langSegment}>
            {(["en", "gu", "hi"] as Lang[]).map((l) => (
              <Pressable
                key={l}
                onPress={() => onLangChange(l)}
                style={[styles.langChip, lang === l && styles.langChipActive]}
                accessibilityRole="button"
              >
                <Text style={[styles.langText, lang === l && styles.langTextActive]}>
                  {l === "en" ? "English" : l === "gu" ? "ગુજરાતી" : "हिंदी"}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>

        <View style={styles.hero}>
          <GlowBlob color={theme.colors.glowSlate} size={260} style={{ top: -100, right: -80 }} />
          <GlowBlob color={theme.colors.glowLavender} size={300} style={{ bottom: -130, left: -100 }} />
          <View style={styles.badge}>
            <View style={[styles.badgeDot, linked ? styles.badgeDotOk : styles.badgeDotWarn]} />
            <Text style={styles.badgeText}>
              {linked ? t.linked : t.notLinkedTitle}
            </Text>
          </View>
          <Text style={styles.heroTitle}>Namaste</Text>
          <Text style={[styles.heroTitle, styles.heroTitleAccent]}>{t.heroAccent}</Text>
          <Text style={styles.heroSub}>{t.helpSubtitle}</Text>
          {!linked && (
            <>
              <Text style={styles.linkBody}>{t.notLinkedBody}</Text>
              <Pressable
                style={({ pressed }) => [styles.linkButton, pressed && styles.pressed]}
                onPress={onShowPairing}
                accessibilityRole="button"
              >
                <Text style={styles.linkButtonText}>{t.showMyCode}</Text>
              </Pressable>
            </>
          )}
        </View>

        <View style={styles.center}>
          <View style={styles.helpGlow}>
            <Pressable
              style={({ pressed }) => [
                styles.helpButton,
                pressed && styles.helpButtonPressed,
              ]}
              onPress={onHelpPress}
              accessibilityRole="button"
              accessibilityLabel={t.helpButton}
            >
              <Text style={styles.helpButtonText}>
                {confirming ? "✓ " : ""}
                {t.helpButton}
              </Text>
            </Pressable>
          </View>
          <Text style={styles.subtitle}>
            {confirming ? "Tap again to confirm" : t.helpSubtitle}
          </Text>
          {queuedNotice && (
            <Text style={styles.queuedNote}>
              Your help request will send when you&apos;re back online.
            </Text>
          )}
        </View>

        <Pressable
          style={({ pressed }) => [styles.settingsRow, pressed && styles.pressed]}
          onPress={onOpenSettings}
          accessibilityRole="button"
          accessibilityLabel="Settings"
        >
          <Text style={styles.settingsText}>Settings</Text>
          <Text style={styles.settingsChevron}>›</Text>
        </Pressable>
      </ScrollView>
    </FadeIn>
  );
}

const makeStyles = (theme: Theme) => StyleSheet.create({
  container: { backgroundColor: theme.colors.background, flex: 1 },
  // Scrollable: the hero card plus the 180px Help button is taller than
  // short phone screens — without scrolling the circle overlaps the card
  // above and the Settings link below it.
  content: { padding: theme.spacing.lg, paddingBottom: theme.spacing.xl },
  header: { marginTop: theme.spacing.md },
  // Segmented language control: one connected pill group.
  langSegment: {
    alignSelf: "center",
    backgroundColor: theme.colors.surfaceMuted,
    borderRadius: theme.radius.pill,
    flexDirection: "row",
    padding: theme.spacing.xs,
  },
  langChip: {
    alignItems: "center",
    borderRadius: theme.radius.pill,
    justifyContent: "center",
    minHeight: 48,
    paddingHorizontal: theme.spacing.md,
  },
  langChipActive: { backgroundColor: theme.colors.button, borderColor: theme.colors.buttonBorder, borderWidth: 1, ...theme.shadow.button },
  langText: { color: theme.colors.text, fontSize: theme.fontSize.small, fontWeight: "600" },
  langTextActive: { color: theme.colors.onButton },
  // Hero card: glow blobs clipped inside, pill badge, big bold headline.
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
  badgeDot: { borderRadius: 5, height: 10, width: 10 },
  badgeDotOk: { backgroundColor: theme.colors.success },
  badgeDotWarn: { backgroundColor: theme.colors.accent },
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
  linkBody: {
    color: theme.colors.textLight,
    fontSize: theme.fontSize.medium,
    lineHeight: 26,
    marginTop: theme.spacing.md,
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
  pressed: { opacity: 0.9, transform: [{ scale: 0.98 }] },
  linkButtonText: { color: theme.colors.onButton, fontSize: theme.fontSize.medium, fontWeight: "800" },
  center: { alignItems: "center", marginVertical: theme.spacing.lg },
  // Slate-grey halo behind the Help button — depth without gradients.
  // The button is muted slate grey, 180px — still the
  // dominant element on the screen, just less oversized.
  helpGlow: {
    alignItems: "center",
    backgroundColor: theme.colors.buttonRing,
    borderRadius: 102,
    height: 204,
    justifyContent: "center",
    width: 204,
  },
  helpButton: {
    alignItems: "center",
    backgroundColor: theme.colors.button,
    borderColor: theme.colors.buttonBorder,
    borderRadius: 90,
    borderWidth: 3,
    elevation: 8,
    height: 180,
    justifyContent: "center",
    shadowColor: theme.colors.button,
    shadowOffset: { height: 6, width: 0 },
    shadowOpacity: 0.35,
    shadowRadius: 12,
    width: 180,
  },
  helpButtonPressed: { backgroundColor: theme.colors.buttonDeep, transform: [{ scale: 0.95 }] },
  helpButtonText: { color: theme.colors.onButton, fontSize: 32, fontWeight: "800", textAlign: "center" },
  subtitle: {
    color: theme.colors.textLight,
    fontSize: theme.fontSize.medium,
    lineHeight: 26,
    marginTop: theme.spacing.lg,
    textAlign: "center",
  },
  // Queued-HELP note: same muted treatment as the subtitle, one line.
  queuedNote: {
    color: theme.colors.textLight,
    fontSize: theme.fontSize.medium,
    lineHeight: 26,
    marginTop: theme.spacing.sm,
    textAlign: "center",
  },
  // Settings is a real row button now, not an underlined text link.
  // Flat: 1px border, no shadow.
  settingsRow: {
    alignItems: "center",
    backgroundColor: theme.colors.surface,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.button,
    borderWidth: 1,
    flexDirection: "row",
    justifyContent: "space-between",
    minHeight: 56,
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.md,
  },
  settingsText: { color: theme.colors.primaryText, fontSize: theme.fontSize.medium, fontWeight: "700" },
  settingsChevron: { color: theme.colors.primaryText, fontSize: 24, fontWeight: "700" },
});
