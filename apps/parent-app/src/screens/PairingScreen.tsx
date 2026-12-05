import { useMemo, useCallback, useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useTheme, type Theme } from "../theme";
import type { AppMode } from "../mode";
import { Lang, strings } from "../strings";
import { ApiError, api } from "../api/client";
import { FadeIn } from "../components/FadeIn";

type Props = {
  mode: AppMode;
  lang: Lang;
  onLinked: (token: string) => void;
  onBack?: () => void;
};

const POLL_MS = 3000;

// Pairing, in plain language:
// - Parent side: shows one big 6-digit code. The kid enters it once.
// - Child side: type the code your parent is showing you.
// - The parent screen polls until the kid claims the code, then both sides
//   hold the same family token. Re-pairing creates a new family.
export function PairingScreen({ mode, lang, onLinked, onBack }: Props) {
  const theme = useTheme();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  const t = strings[lang];

  // --- Parent side: show a code -------------------------------------------
  const [code, setCode] = useState<string | null>(null);
  const [codeError, setCodeError] = useState(false);
  const [claimed, setClaimed] = useState(false);
  const codeRef = useRef<string | null>(null);
  const claimedRef = useRef(false);

  const fetchCode = useCallback(async () => {
    setCodeError(false);
    try {
      const created = await api.createPairing();
      codeRef.current = created.code;
      setCode(created.code);
    } catch {
      setCodeError(true);
    }
  }, []);

  useEffect(() => {
    if (mode !== "parent") return;
    fetchCode();
  }, [mode, fetchCode]);

  useEffect(() => {
    if (mode !== "parent" || !code || claimed) return;
    const timer = setInterval(() => {
      api
        .pairingStatus(code)
        .then((status) => {
          if (status.status === "claimed" && !claimedRef.current) {
            claimedRef.current = true;
            setClaimed(true);
            onLinked(status.token);
          }
        })
        .catch(() => {
          // Keep waiting; the code stays valid for 15 minutes.
        });
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [mode, code, claimed, onLinked]);

  // --- Child side: enter a code -------------------------------------------
  const [entered, setEntered] = useState("");
  const [claimError, setClaimError] = useState(false);
  const [claiming, setClaiming] = useState(false);
  const [inputFocused, setInputFocused] = useState(false);

  const claim = useCallback(async () => {
    const digits = entered.replace(/\D/g, "");
    if (digits.length !== 6 || claiming) return;
    setClaiming(true);
    setClaimError(false);
    try {
      const result = await api.claimPairing(digits);
      onLinked(result.token);
    } catch (e) {
      setClaimError(true);
      if (e instanceof ApiError) {
        // 404/409 both mean "this code can't be used" — same message.
      }
    } finally {
      setClaiming(false);
    }
  }, [entered, claiming, onLinked]);

  if (mode === "child") {
    return (
      <FadeIn>
        <View style={styles.container}>
          <Text style={styles.title}>Link your parent</Text>
          <Text style={styles.body}>
            Your parent sees a big 6-digit code on their phone. Type it here.
          </Text>
          <TextInput
            style={[styles.codeInput, inputFocused && styles.codeInputFocused]}
            placeholder="123456"
            placeholderTextColor={theme.colors.textLight}
            value={entered}
            onChangeText={(v) => {
              setEntered(v.replace(/\D/g, "").slice(0, 6));
              setClaimError(false);
            }}
            onFocus={() => setInputFocused(true)}
            onBlur={() => setInputFocused(false)}
            keyboardType="number-pad"
            maxLength={6}
            autoCapitalize="none"
            autoCorrect={false}
          />
          {claimError && <Text style={styles.error}>{t.invalidCode}</Text>}
          <Pressable
            style={({ pressed }) => [
              styles.bigButton,
              entered.length !== 6 && styles.buttonDisabled,
              pressed && entered.length === 6 && styles.pressed,
            ]}
            onPress={claim}
            disabled={entered.length !== 6 || claiming}
            accessibilityRole="button"
          >
            <Text style={styles.bigButtonText}>
              {claiming ? "Linking…" : t.linkParent}
            </Text>
          </Pressable>
          {onBack && (
            <Pressable
              style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}
              onPress={onBack}
            >
              <Text style={styles.backButtonText}>Back</Text>
            </Pressable>
          )}
        </View>
      </FadeIn>
    );
  }

  return (
    <FadeIn>
      <View style={styles.container}>
        <Text style={styles.title}>{t.yourCode}</Text>
        <Text style={styles.body}>{t.notLinkedBody}</Text>

        {codeError ? (
          <View style={styles.card}>
            <Text style={styles.body}>{t.offlineNote}</Text>
            <Pressable
              style={({ pressed }) => [styles.bigButton, styles.retryButton, pressed && styles.pressed]}
              onPress={fetchCode}
            >
              <Text style={styles.bigButtonText}>{t.retry}</Text>
            </Pressable>
          </View>
        ) : code === null ? (
          <Text style={styles.body}>Getting your code…</Text>
        ) : (
          <View style={styles.codeCard}>
            <View style={styles.digitRow}>
              {code.split("").map((digit, i) => (
                <View key={i} style={styles.digitBox}>
                  <Text style={styles.digit}>{digit}</Text>
                </View>
              ))}
            </View>
            <Text style={styles.codeHint}>{t.codeExpires}</Text>
            <View
              style={[
                styles.statusPill,
                claimed ? styles.statusPillClaimed : styles.statusPillWaiting,
              ]}
            >
              <Text
                style={[
                  styles.statusPillText,
                  claimed ? styles.statusPillTextClaimed : styles.statusPillTextWaiting,
                ]}
              >
                {claimed ? t.codeClaimed : t.codeWaiting}
              </Text>
            </View>
          </View>
        )}

        {code !== null && !claimed && (
          <Pressable
            style={({ pressed }) => [styles.ghostButton, pressed && styles.pressed]}
            onPress={fetchCode}
          >
            <Text style={styles.ghostButtonText}>{t.getNewCode}</Text>
          </Pressable>
        )}
        {onBack && (
          <Pressable
            style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}
            onPress={onBack}
          >
            <Text style={styles.backButtonText}>Back</Text>
          </Pressable>
        )}
      </View>
    </FadeIn>
  );
}

const makeStyles = (theme: Theme) => StyleSheet.create({
  container: {
    backgroundColor: theme.colors.background,
    flex: 1,
    justifyContent: "center",
    padding: theme.spacing.xl,
  },
  title: {
    color: theme.colors.text,
    fontSize: theme.fontSize.title,
    fontWeight: "800",
    letterSpacing: -0.5,
    textAlign: "center",
  },
  body: {
    color: theme.colors.textLight,
    fontSize: theme.fontSize.medium,
    lineHeight: 26,
    marginTop: theme.spacing.md,
    textAlign: "center",
  },
  card: {
    ...theme.shadow.elevated,
    backgroundColor: theme.colors.surface,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.card,
    borderWidth: 1,
    marginTop: theme.spacing.xl,
    padding: theme.spacing.lg,
  },
  codeCard: {
    ...theme.shadow.elevated,
    alignItems: "center",
    backgroundColor: theme.colors.surface,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.card,
    borderWidth: 1,
    marginTop: theme.spacing.xl,
    padding: theme.spacing.xl,
  },
  // One box per digit — the modern OTP look, still one big readable code.
  digitRow: {
    flexDirection: "row",
    gap: theme.spacing.sm,
    justifyContent: "center",
  },
  digitBox: {
    alignItems: "center",
    backgroundColor: theme.colors.inputBg,
    borderColor: theme.colors.borderStrong,
    borderRadius: theme.radius.sm,
    borderWidth: 1.5,
    height: 60,
    justifyContent: "center",
    width: 46,
  },
  digit: { color: theme.colors.text, fontSize: 32, fontWeight: "800" },
  codeHint: {
    color: theme.colors.textLight,
    fontSize: theme.fontSize.medium,
    marginTop: theme.spacing.md,
    textAlign: "center",
  },
  statusPill: {
    borderRadius: theme.radius.pill,
    marginTop: theme.spacing.md,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.sm,
  },
  statusPillWaiting: { backgroundColor: theme.colors.accentSoft },
  statusPillClaimed: { backgroundColor: theme.colors.successSoft },
  statusPillText: { fontSize: theme.fontSize.small, fontWeight: "700", textAlign: "center" },
  statusPillTextWaiting: { color: theme.colors.accentDeep },
  statusPillTextClaimed: { color: theme.colors.successText },
  codeInput: {
    backgroundColor: theme.colors.inputBg,
    borderColor: theme.colors.borderStrong,
    borderRadius: theme.radius.button,
    borderWidth: 1.5,
    color: theme.colors.text,
    fontSize: 48,
    fontWeight: "800",
    letterSpacing: 8,
    marginTop: theme.spacing.xl,
    minHeight: 88,
    paddingHorizontal: theme.spacing.lg,
    textAlign: "center",
  },
  codeInputFocused: {
    backgroundColor: theme.colors.surfaceElevated,
    borderColor: theme.colors.primary,
    ...theme.shadow.button,
  },
  error: {
    color: theme.colors.dangerText,
    fontSize: theme.fontSize.medium,
    fontWeight: "600",
    marginTop: theme.spacing.md,
    textAlign: "center",
  },
  bigButton: {
    alignItems: "center",
    backgroundColor: theme.colors.button,
    borderColor: theme.colors.buttonBorder,
    borderWidth: 1,
    borderRadius: theme.radius.button,
    marginTop: theme.spacing.xl,
    minHeight: 64,
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.lg,
    ...theme.shadow.button,
  },
  pressed: { opacity: 0.9, transform: [{ scale: 0.98 }] },
  retryButton: { marginTop: theme.spacing.lg },
  buttonDisabled: { opacity: 0.45 },
  bigButtonText: {
    color: theme.colors.onButton,
    fontSize: theme.fontSize.medium,
    fontWeight: "800",
    textAlign: "center",
  },
  ghostButton: {
    alignItems: "center",
    borderColor: theme.colors.primary,
    borderRadius: theme.radius.button,
    borderWidth: 2,
    marginTop: theme.spacing.lg,
    minHeight: 56,
    paddingVertical: theme.spacing.md,
  },
  ghostButtonText: {
    color: theme.colors.primaryText,
    fontSize: theme.fontSize.medium,
    fontWeight: "700",
  },
  backButton: {
    alignItems: "center",
    marginTop: theme.spacing.lg,
    minHeight: 56,
    paddingVertical: theme.spacing.md,
  },
  backButtonText: {
    color: theme.colors.textLight,
    fontSize: theme.fontSize.medium,
    fontWeight: "700",
  },
});
