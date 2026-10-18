import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { theme } from "../theme";
import { Lang, strings } from "../strings";

type Props = {
  lang: Lang;
  onHelp: () => void;
  onLangChange: (lang: Lang) => void;
};

export function HomeScreen({ lang, onHelp, onLangChange }: Props) {
  const t = strings[lang];
  const [confirming, setConfirming] = useState(false);

  return (
    <View style={styles.container}>
      <View style={styles.langRow}>
        {(["en", "gu", "hi"] as Lang[]).map((l) => (
          <Pressable
            key={l}
            onPress={() => onLangChange(l)}
            style={[styles.langChip, lang === l && styles.langChipActive]}
          >
            <Text style={[styles.langText, lang === l && styles.langTextActive]}>
              {l === "en" ? "English" : l === "gu" ? "ગુજરાતી" : "हिंदी"}
            </Text>
          </Pressable>
        ))}
      </View>

      <View style={styles.center}>
        <Pressable
          style={({ pressed }) => [
            styles.helpButton,
            pressed && styles.helpButtonPressed,
          ]}
          onPress={() => {
            if (confirming) {
              setConfirming(false);
              onHelp();
            } else {
              setConfirming(true);
              // Reset the confirm state if they don't tap again quickly.
              setTimeout(() => setConfirming(false), 4000);
            }
          }}
          accessibilityRole="button"
          accessibilityLabel={t.helpButton}
        >
          <Text style={styles.helpButtonText}>
            {confirming ? "✓ " : ""}
            {t.helpButton}
          </Text>
        </Pressable>
        <Text style={styles.subtitle}>
          {confirming ? "Tap again to confirm" : t.helpSubtitle}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { backgroundColor: theme.colors.background, flex: 1, padding: theme.spacing.lg },
  langRow: { flexDirection: "row", justifyContent: "center", gap: theme.spacing.sm, marginTop: theme.spacing.lg },
  langChip: {
    borderColor: theme.colors.primary,
    borderRadius: 20,
    borderWidth: 2,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.sm,
  },
  langChipActive: { backgroundColor: theme.colors.primary },
  langText: { color: theme.colors.primary, fontSize: theme.fontSize.medium, fontWeight: "600" },
  langTextActive: { color: "#FFFFFF" },
  center: { alignItems: "center", flex: 1, justifyContent: "center" },
  helpButton: {
    alignItems: "center",
    backgroundColor: theme.colors.danger,
    borderRadius: 140,
    elevation: 6,
    height: 280,
    justifyContent: "center",
    shadowColor: "#000",
    shadowOffset: { height: 4, width: 0 },
    shadowOpacity: 0.3,
    shadowRadius: 6,
    width: 280,
  },
  helpButtonPressed: { backgroundColor: "#B3261E", transform: [{ scale: 0.96 }] },
  helpButtonText: { color: "#FFFFFF", fontSize: theme.fontSize.huge, fontWeight: "800", textAlign: "center" },
  subtitle: {
    color: theme.colors.textLight,
    fontSize: theme.fontSize.medium,
    marginTop: theme.spacing.lg,
    textAlign: "center",
  },
});
