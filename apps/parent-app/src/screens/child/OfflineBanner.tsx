import { useMemo } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useTheme, type Theme } from "../../theme";

/** Shown whenever a Child screen could not reach the backend. */
export function OfflineBanner() {
  const theme = useTheme();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  return (
    <View style={styles.banner}>
      <View style={styles.dot} />
      <Text style={styles.text}>Offline — showing demo data. Check your connection.</Text>
    </View>
  );
}

const makeStyles = (theme: Theme) => StyleSheet.create({
  banner: {
    alignItems: "center",
    backgroundColor: theme.colors.warningBg,
    borderColor: theme.colors.accent,
    borderRadius: theme.radius.button,
    borderWidth: 1,
    flexDirection: "row",
    gap: theme.spacing.sm,
    marginTop: theme.spacing.md,
    padding: theme.spacing.md,
  },
  dot: { backgroundColor: theme.colors.accent, borderRadius: 5, height: 10, width: 10 },
  text: { color: theme.colors.warningText, flex: 1, fontSize: theme.fontSize.small, fontWeight: "600", lineHeight: 22 },
});
