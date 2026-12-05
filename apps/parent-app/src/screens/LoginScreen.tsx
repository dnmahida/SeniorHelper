import { useEffect, useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useTheme, type Theme } from "../theme";
import type { AppMode } from "../mode";
import { Lang } from "../strings";
import { ApiError, api } from "../api/client";
import { PairingScreen } from "./PairingScreen";
import { FadeIn } from "../components/FadeIn";
import { getPasskeySupport, loginWithPasskey, registerPasskey, type PasskeySupport } from "../passkeys";

type LoginProps = {
  mode: AppMode;
  lang: Lang;
  onLinked: (token: string) => void;
  onBack?: () => void;
};

// Login, formalized: the pairing code IS the login. A logged-out /
// unlinked device shows this screen — "Log in with your family code" —
// plus one-tap passkey login when this device has a passkey. Once
// linked, the token persists per device; the app never silently logs a
// parent out without a clear path back in (this screen).
// After a fresh link, the screen offers passkey setup right there —
// first-time setup is when each device creates its passkey — with an
// explicit Skip; the family code always stays as the recovery path.
export function LoginScreen({ mode, lang, onLinked, onBack }: LoginProps) {
  const theme = useTheme();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  const [support, setSupport] = useState<PasskeySupport | null>(null);
  const [passkeyBusy, setPasskeyBusy] = useState(false);
  const [passkeyError, setPasskeyError] = useState<string | null>(null);
  // Set once the pairing flow links this device; the passkey offer shows
  // before the app leaves the login screen.
  const [linkedToken, setLinkedToken] = useState<string | null>(null);
  const [setupState, setSetupState] = useState<"idle" | "busy" | "done" | "error">("idle");
  const [setupError, setSetupError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    getPasskeySupport().then((s) => {
      if (!cancelled) setSupport(s);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const doPasskeyLogin = async () => {
    if (passkeyBusy) return;
    setPasskeyBusy(true);
    setPasskeyError(null);
    const result = await loginWithPasskey();
    setPasskeyBusy(false);
    if (result.ok) {
      onLinked(result.result.token);
    } else if (!result.cancelled) {
      setPasskeyError(result.error);
    }
  };

  const doPasskeySetup = async () => {
    if (setupState === "busy" || !linkedToken) return;
    setSetupState("busy");
    setSetupError(null);
    const result = await registerPasskey(mode);
    if (result.ok) {
      setSetupState("done");
    } else if (!result.cancelled) {
      setSetupState("error");
      setSetupError(result.error);
    } else {
      setSetupState("idle");
    }
  };

  const finishLink = () => {
    if (linkedToken) onLinked(linkedToken);
  };

  // --- Just linked: offer passkey setup before entering the app --------
  if (linkedToken) {
    return (
      <FadeIn>
        <View style={styles.container}>
          <Text style={styles.title}>You&apos;re logged in</Text>
          <Text style={styles.body}>
            Next time, one tap is enough — set up a passkey on this phone and
            you won&apos;t need the code again. It uses your phone&apos;s own
            lock: fingerprint, face, or your device PIN.
          </Text>
          {support?.supported ? (
            <>
              <Pressable
                style={({ pressed }) => [styles.bigButton, setupState === "busy" && styles.buttonDisabled, pressed && setupState !== "busy" && styles.pressed]}
                onPress={doPasskeySetup}
                disabled={setupState === "busy" || setupState === "done"}
                accessibilityRole="button"
              >
                <Text style={styles.bigButtonText}>
                  {setupState === "busy"
                    ? "Setting up…"
                    : setupState === "done"
                      ? "Passkey ready ✓"
                      : "Set up passkey login"}
                </Text>
              </Pressable>
              {setupState === "error" && setupError && (
                <Text style={styles.error}>{setupError}</Text>
              )}
              {setupState === "done" && (
                <Text style={styles.body}>One tap will log you in from now on.</Text>
              )}
            </>
          ) : (
            <Text style={styles.body}>
              {support?.reason ?? "Passkeys aren't available on this device — your family code will log you in."}
            </Text>
          )}
          <Pressable
            style={({ pressed }) => [styles.ghostButton, pressed && styles.pressed]}
            onPress={finishLink}
            accessibilityRole="button"
          >
            <Text style={styles.ghostButtonText}>
              {setupState === "done" ? "Continue" : "Skip for now"}
            </Text>
          </Pressable>
        </View>
      </FadeIn>
    );
  }

  return (
    <FadeIn>
      <View style={styles.container}>
        <Text style={styles.title}>Log in</Text>
        <Text style={styles.body}>Log in with your family code.</Text>

        {support?.supported && (
          <>
            <Pressable
              style={({ pressed }) => [styles.bigButton, passkeyBusy && styles.buttonDisabled, pressed && !passkeyBusy && styles.pressed]}
              onPress={doPasskeyLogin}
              disabled={passkeyBusy}
              accessibilityRole="button"
            >
              <Text style={styles.bigButtonText}>
                {passkeyBusy ? "Waiting for your passkey…" : "Log in with passkey"}
              </Text>
            </Pressable>
            {passkeyError && <Text style={styles.error}>{passkeyError}</Text>}
            <Text style={styles.divider}>— or —</Text>
          </>
        )}
        {support && !support.supported && support.reason && (
          <Text style={styles.body}>{support.reason}</Text>
        )}

        <PairingScreen
          mode={mode}
          lang={lang}
          onLinked={setLinkedToken}
          onBack={onBack}
        />
      </View>
    </FadeIn>
  );
}

type PinGateProps = {
  deviceId: string;
  onUnlocked: () => void;
  onUseFamilyCode: () => void;
};

// Optional 4-digit app PIN gate (Settings can turn it on). Shown on app
// open when this device has a PIN set. The PIN itself is never stored on
// the phone — the server checks the salted hash. Forgot it? The family
// code is the way back in (re-linking starts a fresh family link).
export function PinGateScreen({ deviceId, onUnlocked, onUseFamilyCode }: PinGateProps) {
  const theme = useTheme();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (pin.length !== 4 || busy) return;
    setBusy(true);
    setError(null);
    try {
      await api.verifyPin(deviceId, pin);
      onUnlocked();
    } catch (e) {
      if (e instanceof ApiError && e.status === 429) {
        setError("Too many wrong tries — wait 15 minutes and try again.");
      } else {
        setError("Wrong PIN. Try again.");
      }
      setPin("");
    } finally {
      setBusy(false);
    }
  };

  return (
    <FadeIn>
      <View style={styles.container}>
        <Text style={styles.title}>Enter your PIN</Text>
        <Text style={styles.body}>Your 4-digit app PIN unlocks SeniorHelper on this phone.</Text>
        <TextInput
          style={styles.pinInput}
          placeholder="••••"
          placeholderTextColor={theme.colors.textLight}
          value={pin}
          onChangeText={(v) => {
            setPin(v.replace(/\D/g, "").slice(0, 4));
            setError(null);
          }}
          keyboardType="number-pad"
          maxLength={4}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          onSubmitEditing={submit}
        />
        {error && <Text style={styles.error}>{error}</Text>}
        <Pressable
          style={({ pressed }) => [styles.bigButton, pin.length !== 4 && styles.buttonDisabled, pressed && pin.length === 4 && styles.pressed]}
          onPress={submit}
          disabled={pin.length !== 4 || busy}
          accessibilityRole="button"
        >
          <Text style={styles.bigButtonText}>{busy ? "Checking…" : "Unlock"}</Text>
        </Pressable>
        <Pressable
          style={({ pressed }) => [styles.ghostButton, pressed && styles.pressed]}
          onPress={onUseFamilyCode}
          accessibilityRole="button"
        >
          <Text style={styles.ghostButtonText}>Forgot PIN? Use family code instead</Text>
        </Pressable>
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
  divider: {
    color: theme.colors.textLight,
    fontSize: theme.fontSize.medium,
    marginTop: theme.spacing.lg,
    textAlign: "center",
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
    textAlign: "center",
  },
  pinInput: {
    backgroundColor: theme.colors.inputBg,
    borderColor: theme.colors.borderStrong,
    borderRadius: theme.radius.button,
    borderWidth: 1.5,
    color: theme.colors.text,
    fontSize: 48,
    fontWeight: "800",
    letterSpacing: 12,
    marginTop: theme.spacing.xl,
    minHeight: 88,
    paddingHorizontal: theme.spacing.lg,
    textAlign: "center",
  },
});
