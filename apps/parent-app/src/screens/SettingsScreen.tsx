import { useMemo, useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useTheme, type Theme } from "../theme";
import type { AppMode } from "../mode";
import type { ThemeChoice } from "../themeChoice";
import { Lang, strings } from "../strings";
import { ApiError, api, type AlertChannels, type PasskeyInfo } from "../api/client";
import { PairingScreen } from "./PairingScreen";
import { FadeIn } from "../components/FadeIn";
import { getPasskeySupport, registerPasskey, type PasskeySupport } from "../passkeys";

type Props = {
  mode: AppMode;
  lang: Lang;
  onLangChange: (lang: Lang) => void;
  apiBaseUrl: string;
  linked: boolean;
  displayName: string | null;
  onDisplayNameChange: (name: string) => void;
  deviceId: string | null;
  onLinked: (token: string) => void;
  onUnlink: () => void;
  onSwitchMode: (mode: AppMode) => void;
  onBack: () => void;
  themeChoice: ThemeChoice;
  onThemeChoice: (choice: ThemeChoice) => void;
};

/**
 * Settings: pairing status, display name ("logged in as"), switch between
 * Parent and Child mode, theme (Light / Dark / System), language, alert
 * channels, passkey login, optional 4-digit app PIN, and whether the
 * backend is reachable. Switching takes effect immediately and is saved.
 *
 * Server-saved: theme, language, display name, notifications and alert
 * channels live in GET/PATCH /api/settings (per family + role); the app
 * loads them on launch. The PIN hash and passkey public keys live
 * server-side too (device-pins.json / passkeys.json) and are never shown
 * here — only "set / not set" states.
 */
export function SettingsScreen({ mode, lang, onLangChange, apiBaseUrl, linked, displayName, onDisplayNameChange, deviceId, onLinked, onUnlink, onSwitchMode, onBack, themeChoice, onThemeChoice }: Props) {
  const theme = useTheme();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  const t = strings[lang];
  const [health, setHealth] = useState<"checking" | "online" | "offline">("checking");
  const [pairingOpen, setPairingOpen] = useState(false);
  const [confirmUnlink, setConfirmUnlink] = useState(false);

  // --- Display name ("logged in as") --------------------------------------
  const [nameDraft, setNameDraft] = useState(displayName ?? "");
  const [nameSaved, setNameSaved] = useState(false);
  useEffect(() => {
    setNameDraft(displayName ?? "");
  }, [displayName]);

  // --- Notifications + alert channels (server-saved) ------------------------
  const [notificationsOn, setNotificationsOn] = useState(true);
  const [channels, setChannels] = useState<AlertChannels>({ push: true, whatsapp: false, email: false });
  const [channelsLoaded, setChannelsLoaded] = useState(false);
  // Alert contacts for this role (server-saved with the channels).
  const [emailDraft, setEmailDraft] = useState("");
  const [whatsappDraft, setWhatsappDraft] = useState("");
  const [contactsSaved, setContactsSaved] = useState(false);
  const [contactsBusy, setContactsBusy] = useState(false);
  const [contactsError, setContactsError] = useState<string | null>(null);
  // Which alert providers the server can actually send on (booleans
  // only — no keys). Null until loaded; status lines stay hidden then.
  const [alertsStatus, setAlertsStatus] = useState<{ email: boolean; whatsapp: boolean; push: boolean } | null>(null);
  // Shown when a channel can't be turned on yet (no contact on file).
  const [channelHint, setChannelHint] = useState<string | null>(null);
  useEffect(() => {
    if (!linked) return;
    let cancelled = false;
    api
      .getSettings(mode, deviceId ?? undefined)
      .then((s) => {
        if (cancelled) return;
        setNotificationsOn(s.notificationsEnabled);
        setChannels(s.alertChannels);
        setEmailDraft(s.emailAddress ?? "");
        setWhatsappDraft(s.whatsappNumber ?? "");
        setChannelsLoaded(true);
      })
      .catch(() => {
        // Offline — keep defaults; the toggles still work locally and
        // sync on the next launch.
      });
    api
      .getAlertsStatus()
      .then((s) => {
        if (!cancelled) setAlertsStatus(s);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [linked, mode, deviceId]);

  const toggleNotifications = () => {
    const next = !notificationsOn;
    setNotificationsOn(next);
    api.patchSettings(mode, { notificationsEnabled: next }).catch(() => {});
  };

  const toggleChannel = (key: keyof AlertChannels) => {
    const turningOn = !channels[key];
    if (turningOn) {
      // A channel needs its contact on file before it can be turned on.
      if (key === "email" && !emailDraft.trim()) {
        setChannelHint("Add your email address below first, then turn Email on.");
        return;
      }
      if (key === "whatsapp" && !whatsappDraft.trim()) {
        setChannelHint("Add your WhatsApp number below first, then turn WhatsApp on.");
        return;
      }
    }
    setChannelHint(null);
    const next = { ...channels, [key]: turningOn };
    setChannels(next);
    api.patchSettings(mode, { alertChannels: next }).catch(() => {});
  };

  const saveContacts = async () => {
    if (contactsBusy) return;
    setContactsBusy(true);
    setContactsError(null);
    setContactsSaved(false);
    setChannelHint(null);
    try {
      const saved = await api.patchSettings(mode, {
        emailAddress: emailDraft.trim(),
        whatsappNumber: whatsappDraft.trim(),
      });
      setEmailDraft(saved.emailAddress ?? "");
      setWhatsappDraft(saved.whatsappNumber ?? "");
      setContactsSaved(true);
      // Warn if a channel is on but its contact was just cleared.
      if (channels.email && !saved.emailAddress) {
        setChannelHint("Email is on but has no address now — add one or turn it off.");
      } else if (channels.whatsapp && !saved.whatsappNumber) {
        setChannelHint("WhatsApp is on but has no number now — add one or turn it off.");
      }
    } catch {
      setContactsError("Couldn't save the contacts. Check the connection and try again.");
    } finally {
      setContactsBusy(false);
    }
  };

  // --- Passkeys ---------------------------------------------------------------
  const [passkeySupport, setPasskeySupport] = useState<PasskeySupport | null>(null);
  const [passkeys, setPasskeys] = useState<PasskeyInfo[]>([]);
  const [passkeyBusy, setPasskeyBusy] = useState(false);
  const [passkeyError, setPasskeyError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const refreshPasskeys = () => {
    if (!linked) return;
    api.listPasskeys().then(setPasskeys).catch(() => {});
  };

  useEffect(() => {
    if (!linked) return;
    let cancelled = false;
    getPasskeySupport().then((s) => {
      if (!cancelled) setPasskeySupport(s);
    });
    refreshPasskeys();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linked, mode]);

  const addPasskey = async () => {
    if (passkeyBusy) return;
    setPasskeyBusy(true);
    setPasskeyError(null);
    const result = await registerPasskey(mode, displayName ?? undefined);
    setPasskeyBusy(false);
    if (result.ok) {
      refreshPasskeys();
    } else if (!result.cancelled) {
      setPasskeyError(result.error);
    }
  };

  const deletePasskey = async (id: string) => {
    if (confirmDeleteId !== id) {
      setConfirmDeleteId(id);
      setTimeout(() => setConfirmDeleteId((c) => (c === id ? null : c)), 4000);
      return;
    }
    setConfirmDeleteId(null);
    try {
      await api.deletePasskey(id);
      refreshPasskeys();
    } catch {
      setPasskeyError("Couldn't remove that passkey. Try again.");
    }
  };

  // --- App PIN (per device, optional, off by default) --------------------------
  const [pinEnabled, setPinEnabled] = useState(false);
  const [pinDraft, setPinDraft] = useState("");
  const [pinCurrent, setPinCurrent] = useState("");
  const [pinBusy, setPinBusy] = useState(false);
  const [pinError, setPinError] = useState<string | null>(null);
  const [pinMessage, setPinMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!linked || !deviceId) return;
    let cancelled = false;
    api
      .getPinStatus(deviceId)
      .then((s) => {
        if (!cancelled) setPinEnabled(s.enabled);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [linked, deviceId]);

  const setPin = async () => {
    if (!deviceId || pinDraft.length !== 4 || pinBusy) return;
    setPinBusy(true);
    setPinError(null);
    setPinMessage(null);
    try {
      await api.setPin(deviceId, pinDraft);
      setPinEnabled(true);
      setPinDraft("");
      setPinMessage("PIN set. You'll enter it each time you open the app.");
    } catch {
      setPinError("Couldn't save the PIN. Try again.");
    } finally {
      setPinBusy(false);
    }
  };

  const removePin = async () => {
    if (!deviceId || pinCurrent.length !== 4 || pinBusy) return;
    setPinBusy(true);
    setPinError(null);
    setPinMessage(null);
    try {
      await api.removePin(deviceId, pinCurrent);
      setPinEnabled(false);
      setPinCurrent("");
      setPinMessage("PIN removed.");
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        setPinError("Wrong PIN.");
      } else if (e instanceof ApiError && e.status === 429) {
        setPinError("Too many wrong tries — wait 15 minutes.");
      } else {
        setPinError("Couldn't remove the PIN. Try again.");
      }
    } finally {
      setPinBusy(false);
    }
  };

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
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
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
        {linked && (
          <>
            <Text style={styles.infoText}>
              Logged in as {displayName ? displayName : "— no name set yet"}
              {displayName ? "" : " (the other side sees your role instead)"}
            </Text>
            <Text style={styles.label}>Your name (shown to the other side)</Text>
            <TextInput
              style={styles.nameInput}
              placeholder={mode === "parent" ? "e.g. Papa" : "e.g. Dharam"}
              placeholderTextColor={theme.colors.textLight}
              value={nameDraft}
              onChangeText={(v) => {
                setNameDraft(v);
                setNameSaved(false);
              }}
              maxLength={50}
              autoCapitalize="words"
              autoCorrect={false}
            />
            <Pressable
              style={({ pressed }) => [styles.switchButton, pressed && styles.pressed]}
              onPress={() => {
                onDisplayNameChange(nameDraft.trim());
                setNameSaved(true);
              }}
            >
              <Text style={styles.switchButtonText}>Save name</Text>
            </Pressable>
            {nameSaved && <Text style={styles.savedNote}>Saved.</Text>}
          </>
        )}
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

      {linked && (
        <View style={styles.card}>
          <Text style={styles.label}>Passkey login</Text>
          <Text style={styles.infoText}>
            One tap to log in — fingerprint, face, or your device PIN. No
            password to remember. The server stores only the public key.
          </Text>
          {passkeySupport && !passkeySupport.supported ? (
            <Text style={styles.infoText}>{passkeySupport.reason}</Text>
          ) : (
            <>
              {passkeys.length === 0 ? (
                <Text style={styles.infoText}>No passkey on this family yet.</Text>
              ) : (
                passkeys.map((p) => (
                  <View key={p.id} style={styles.passkeyRow}>
                    <Text style={styles.infoText}>
                      {p.role === "parent" ? "Parent" : "Child"}
                      {p.displayName ? ` — ${p.displayName}` : ""}
                      {p.backedUp ? " (backed up)" : ""}
                    </Text>
                    <Pressable
                      onPress={() => void deletePasskey(p.id)}
                      style={({ pressed }) => [styles.miniDanger, pressed && styles.pressed]}
                    >
                      <Text style={styles.miniDangerText}>
                        {confirmDeleteId === p.id ? "Tap again" : "Remove"}
                      </Text>
                    </Pressable>
                  </View>
                ))
              )}
              <Pressable
                style={({ pressed }) => [styles.switchButton, passkeyBusy && styles.buttonDisabled, pressed && !passkeyBusy && styles.pressed]}
                onPress={() => void addPasskey()}
                disabled={passkeyBusy}
              >
                <Text style={styles.switchButtonText}>
                  {passkeyBusy ? "Setting up…" : "Add passkey on this device"}
                </Text>
              </Pressable>
              {passkeyError && <Text style={styles.errorText}>{passkeyError}</Text>}
            </>
          )}
        </View>
      )}

      {linked && deviceId && (
        <View style={styles.card}>
          <Text style={styles.label}>App PIN (optional)</Text>
          <Text style={styles.infoText}>
            A 4-digit PIN asked on app open. Off by default. Only a salted
            hash is stored — never the PIN itself. If you forget it, log in
            with a fresh family code.
          </Text>
          {pinEnabled ? (
            <>
              <Text style={styles.infoText}>PIN is on for this phone.</Text>
              <TextInput
                style={styles.nameInput}
                placeholder="Current PIN"
                placeholderTextColor={theme.colors.textLight}
                value={pinCurrent}
                onChangeText={(v) => {
                  setPinCurrent(v.replace(/\D/g, "").slice(0, 4));
                  setPinError(null);
                }}
                keyboardType="number-pad"
                maxLength={4}
                secureTextEntry
                autoCapitalize="none"
                autoCorrect={false}
              />
              <Pressable
                style={({ pressed }) => [styles.unlinkButton, pressed && styles.pressed]}
                onPress={() => void removePin()}
              >
                <Text style={styles.unlinkButtonText}>Remove PIN</Text>
              </Pressable>
            </>
          ) : (
            <>
              <TextInput
                style={styles.nameInput}
                placeholder="Choose a 4-digit PIN"
                placeholderTextColor={theme.colors.textLight}
                value={pinDraft}
                onChangeText={(v) => {
                  setPinDraft(v.replace(/\D/g, "").slice(0, 4));
                  setPinError(null);
                }}
                keyboardType="number-pad"
                maxLength={4}
                secureTextEntry
                autoCapitalize="none"
                autoCorrect={false}
              />
              <Pressable
                style={({ pressed }) => [styles.switchButton, pinDraft.length !== 4 && styles.buttonDisabled, pressed && pinDraft.length === 4 && styles.pressed]}
                onPress={() => void setPin()}
                disabled={pinDraft.length !== 4 || pinBusy}
              >
                <Text style={styles.switchButtonText}>{pinBusy ? "Saving…" : "Set PIN"}</Text>
              </Pressable>
            </>
          )}
          {pinError && <Text style={styles.errorText}>{pinError}</Text>}
          {pinMessage && <Text style={styles.savedNote}>{pinMessage}</Text>}
        </View>
      )}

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
        <Text style={styles.label}>Language</Text>
        <View style={styles.themeSegment}>
          {(["en", "gu", "hi"] as Lang[]).map((l) => (
            <Pressable
              key={l}
              onPress={() => onLangChange(l)}
              style={[styles.themeChip, lang === l && styles.themeChipActive]}
              accessibilityRole="button"
            >
              <Text style={[styles.themeText, lang === l && styles.themeTextActive]}>
                {l === "en" ? "English" : l === "gu" ? "ગુજરાતી" : "हिंदी"}
              </Text>
            </Pressable>
          ))}
        </View>
        <Text style={styles.themeHint}>Saved to the server — your other phone picks it up too.</Text>
      </View>

      {linked && (
        <View style={styles.card}>
          <Text style={styles.label}>Alerts</Text>
          <Pressable
            style={({ pressed }) => [styles.toggleRow, pressed && styles.pressed]}
            onPress={toggleNotifications}
            accessibilityRole="button"
          >
            <Text style={styles.infoText}>Notifications</Text>
            <Text style={styles.toggleState}>{notificationsOn ? "On" : "Off"}</Text>
          </Pressable>
          <Text style={styles.themeHint}>
            Turning Notifications off silences every alert for this phone.
          </Text>
          {(["push", "whatsapp", "email"] as (keyof AlertChannels)[]).map((key) => (
            <Pressable
              key={key}
              style={({ pressed }) => [styles.toggleRow, pressed && styles.pressed]}
              onPress={() => toggleChannel(key)}
              accessibilityRole="button"
            >
              <Text style={styles.infoText}>
                {key === "push" ? "Push" : key === "whatsapp" ? "WhatsApp" : "Email"}
              </Text>
              <Text style={styles.toggleState}>{channels[key] ? "On" : "Off"}</Text>
            </Pressable>
          ))}
          {channelHint && <Text style={styles.errorText}>{channelHint}</Text>}
          {alertsStatus && (
            <>
              <Text style={styles.themeHint}>
                Push: works on the installed phone app; the web app polls instead.
              </Text>
              {!alertsStatus.whatsapp && (
                <Text style={styles.themeHint}>
                  WhatsApp isn&apos;t set up on the server yet — it needs a
                  WhatsApp Business number and token before alerts can go out.
                </Text>
              )}
              {!alertsStatus.email && (
                <Text style={styles.themeHint}>
                  Email isn&apos;t set up on the server yet — it needs a Resend
                  key before alerts can go out.
                </Text>
              )}
            </>
          )}
          <Text style={styles.label}>Where alerts go</Text>
          <Text style={styles.infoText}>
            These contacts belong to this side of the family — the parent&apos;s
            alerts go to the parent&apos;s contacts, the child&apos;s to the child&apos;s.
          </Text>
          <TextInput
            style={styles.nameInput}
            placeholder="Email address"
            placeholderTextColor={theme.colors.textLight}
            value={emailDraft}
            onChangeText={(v) => {
              setEmailDraft(v);
              setContactsSaved(false);
            }}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
          />
          <TextInput
            style={styles.nameInput}
            placeholder="WhatsApp number, e.g. +919876543210"
            placeholderTextColor={theme.colors.textLight}
            value={whatsappDraft}
            onChangeText={(v) => {
              setWhatsappDraft(v);
              setContactsSaved(false);
            }}
            keyboardType="phone-pad"
            autoCapitalize="none"
            autoCorrect={false}
          />
          <Text style={styles.themeHint}>
            WhatsApp needs the full number with country code (+91 for India).
            Leave a field blank to stop alerts on that channel.
          </Text>
          <Pressable
            style={({ pressed }) => [styles.switchButton, contactsBusy && styles.buttonDisabled, pressed && !contactsBusy && styles.pressed]}
            onPress={() => void saveContacts()}
            disabled={contactsBusy}
          >
            <Text style={styles.switchButtonText}>
              {contactsBusy ? "Saving…" : "Save alert contacts"}
            </Text>
          </Pressable>
          {contactsError && <Text style={styles.errorText}>{contactsError}</Text>}
          {contactsSaved && <Text style={styles.savedNote}>Saved.</Text>}
          {!channelsLoaded && <Text style={styles.themeHint}>Loading saved choices…</Text>}
        </View>
      )}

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
    </ScrollView>
    </FadeIn>
  );
}

const makeStyles = (theme: Theme) => StyleSheet.create({
  container: {
    backgroundColor: theme.colors.background,
    flex: 1,
  },
  content: {
    padding: theme.spacing.xl,
    paddingBottom: theme.spacing.xxl,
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
  label: { color: theme.colors.textLight, fontSize: theme.fontSize.small, fontWeight: "700", letterSpacing: 1, textTransform: "uppercase", marginTop: theme.spacing.md },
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
  buttonDisabled: { opacity: 0.45 },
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
  nameInput: {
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
  savedNote: { color: theme.colors.successText, fontSize: theme.fontSize.small, fontWeight: "700", marginTop: theme.spacing.sm },
  errorText: { color: theme.colors.dangerText, fontSize: theme.fontSize.small, fontWeight: "600", marginTop: theme.spacing.sm },
  toggleRow: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: theme.spacing.md,
    minHeight: 48,
  },
  toggleState: { color: theme.colors.primaryText, fontSize: theme.fontSize.small, fontWeight: "800" },
  passkeyRow: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: theme.spacing.sm,
  },
  miniDanger: {
    borderColor: theme.colors.danger,
    borderRadius: theme.radius.pill,
    borderWidth: 1.5,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.sm,
  },
  miniDangerText: { color: theme.colors.dangerText, fontSize: theme.fontSize.small, fontWeight: "700" },
});
