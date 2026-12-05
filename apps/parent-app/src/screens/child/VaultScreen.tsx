import { useMemo, useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useTheme, type Theme } from "../../theme";
import { ApiError, api, type VaultEntry } from "../../api/client";
import { OfflineBanner } from "./OfflineBanner";
import { FadeIn } from "../../components/FadeIn";

// Avatar tints rotate by service name — same warm palette, no new hues.
// Tints are resolved from the active theme at render time (light/dark).
function tintFor(theme: Theme, serviceName: string): { bg: string; fg: string } {
  const tints = [
    { bg: theme.colors.primarySoft, fg: theme.colors.primaryDeep },
    { bg: theme.colors.accentSoft, fg: theme.colors.accentDeep },
    { bg: theme.colors.dangerSoft, fg: theme.colors.dangerDeep },
    { bg: theme.colors.successSoft, fg: theme.colors.successText },
  ];
  let hash = 0;
  for (let i = 0; i < serviceName.length; i++) hash += serviceName.charCodeAt(i);
  return tints[hash % tints.length];
}

// Same entries the backend used to seed (backend/src/index.ts) — shown
// ONLY when the backend cannot be reached. A linked family never sees
// them: GET /api/vault returns only entries the family actually added,
// starting empty.
const DEMO_VAULT: VaultEntry[] = [
  { id: "1", service: "Netflix", email: "family@example.com", lastUsed: "2 days ago" },
  { id: "2", service: "Amazon Prime", email: "family@example.com", lastUsed: "1 week ago" },
  { id: "3", service: "Hotstar", phone: "+91 98XXX XXXXX", lastUsed: "3 weeks ago" },
];

// Common Indian services — tapping one fills the service name and the
// right identifier hint (phone for OTP-first services). Anything else is
// free text in the service field.
const QUICK_SERVICES: { name: string; hint: string }[] = [
  { name: "WhatsApp", hint: "Log in with a phone number + OTP." },
  { name: "Paytm", hint: "Log in with a phone number + OTP." },
  { name: "PhonePe", hint: "Log in with a phone number + OTP." },
  { name: "Jio", hint: "Log in with a phone number + OTP." },
  { name: "Hotstar", hint: "Log in with a phone number or email + OTP." },
  { name: "Netflix", hint: "Log in with an email + password." },
  { name: "Amazon", hint: "Log in with an email or phone + password." },
  { name: "IRCTC", hint: "Log in with a username + password." },
  { name: "SBI", hint: "Bank login — read the warning below before saving a password." },
  { name: "HDFC", hint: "Bank login — read the warning below before saving a password." },
  { name: "ICICI", hint: "Bank login — read the warning below before saving a password." },
  { name: "Gmail", hint: "Log in with an email + password." },
];

// Bank detection (warn, never block): match whole words so "axis" doesn't
// fire on unrelated text.
const BANK_KEYWORDS = [
  "sbi",
  "state bank",
  "hdfc",
  "icici",
  "pnb",
  "punjab national",
  "bank of baroda",
  "bob",
  "kotak",
  "axis",
  "canara",
  "union bank",
  "bank of india",
  "indian bank",
  "central bank",
  "yes bank",
  "idfc",
  "federal bank",
  "rbl",
  "indusind",
];

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function isBankService(serviceName: string): boolean {
  const lower = serviceName.toLowerCase();
  return BANK_KEYWORDS.some((k) => new RegExp(`\\b${escapeRegExp(k)}\\b`).test(lower));
}

// Port of apps/kid-web/src/screens/VaultScreen.tsx.
// Passwords live encrypted on the backend (AES-256-GCM) and are decrypted
// only for the family that owns them, via GET /api/vault/:id/reveal.
// Tap Reveal to see one; tap Hide to put it away. Add login saves a real
// login (service + password + email and/or phone); Delete removes it.
export function VaultScreen() {
  const theme = useTheme();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  const [entries, setEntries] = useState<VaultEntry[]>([]);
  const [offline, setOffline] = useState(false);
  const [needsLink, setNeedsLink] = useState(false);
  const [revealed, setRevealed] = useState<string | null>(null);
  const [revealedPassword, setRevealedPassword] = useState<string | null>(null);
  const [revealedOtp, setRevealedOtp] = useState(false);
  const [revealError, setRevealError] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [service, setService] = useState("");
  const [serviceHint, setServiceHint] = useState<string | null>(null);
  const [bankAck, setBankAck] = useState(false);
  const [email, setEmail] = useState("");
  // Indian numbers: prefilled country prefix, editable — clear it to type
  // a full number with another prefix.
  const [phone, setPhone] = useState("+91 ");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [focusedField, setFocusedField] = useState<string | null>(null);

  const loadVault = async () => {
    try {
      const list = await api.listVault();
      setEntries(list);
      setOffline(false);
      setNeedsLink(false);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        setNeedsLink(true);
        setEntries([]);
      } else {
        setEntries(DEMO_VAULT);
        setOffline(true);
      }
    }
  };

  useEffect(() => {
    void loadVault();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggleReveal = async (id: string) => {
    if (revealed === id) {
      setRevealed(null);
      setRevealedPassword(null);
      setRevealedOtp(false);
      setRevealError(false);
      return;
    }
    setRevealed(id);
    setRevealedPassword(null);
    setRevealedOtp(false);
    setRevealError(false);
    try {
      const result = await api.revealVault(id);
      setRevealedPassword(result.password);
      setRevealedOtp(result.otpLogin);
    } catch {
      // Demo data has no backend entry to reveal; show the stub note.
      setRevealError(true);
    }
  };

  const saveLogin = async () => {
    const serviceTrimmed = service.trim();
    const emailTrimmed = email.trim();
    // A bare "+91" prefix with no number after it counts as empty.
    const phoneTrimmed = phone.trim() === "+91" ? "" : phone.trim();
    if (!serviceTrimmed) {
      setFormError("Please enter the service name (e.g. Netflix).");
      return;
    }
    if (!emailTrimmed && !phoneTrimmed) {
      setFormError("Please enter an email, a phone number, or both.");
      return;
    }
    // Password is optional — blank means an OTP login (phone + SMS code).
    // Bank warning (warn, don't block): a bank + a password needs a
    // second confirming tap; OTP-only bank logins save straight away.
    if (isBankService(serviceTrimmed) && password && !bankAck) {
      setBankAck(true);
      setFormError(null);
      return;
    }
    setFormError(null);
    setSaving(true);
    try {
      await api.addVault(
        serviceTrimmed,
        emailTrimmed || undefined,
        phoneTrimmed || undefined,
        password,
      );
      setService("");
      setEmail("");
      setPhone("+91 ");
      setPassword("");
      setShowPassword(false);
      setShowForm(false);
      setServiceHint(null);
      setBankAck(false);
      await loadVault();
    } catch {
      setFormError("Could not save — check your connection and try again.");
    } finally {
      setSaving(false);
    }
  };

  const deleteEntry = async (id: string) => {
    if (confirmDeleteId !== id) {
      setConfirmDeleteId(id);
      return;
    }
    setConfirmDeleteId(null);
    try {
      await api.deleteVaultEntry(id);
      setEntries((prev) => prev.filter((e) => e.id !== id));
      if (revealed === id) {
        setRevealed(null);
        setRevealedPassword(null);
        setRevealedOtp(false);
        setRevealError(false);
      }
    } catch {
      setFormError("Could not delete — check your connection and try again.");
    }
  };

  const identifiers = (v: VaultEntry) =>
    [v.email, v.phone].filter(Boolean).join(" · ") || "No email or phone saved";

  return (
    <FadeIn>
    <ScrollView style={styles.container}>
      <Text style={styles.title}>Family vault</Text>
      <Text style={styles.muted}>
        Your parents&apos; logins, stored encrypted. Reveal one only when you
        need it to help them.
      </Text>
      <View style={styles.stats}>
        <View style={styles.statCard}>
          <Text style={styles.statLabel}>Logins saved</Text>
          <Text style={styles.statNumber}>{entries.length}</Text>
          <Text style={styles.statSub}>{offline ? "demo data" : "in your vault"}</Text>
        </View>
        <View style={styles.statCard}>
          <Text style={styles.statLabel}>OTP logins</Text>
          <Text style={styles.statNumber}>{entries.filter((e) => e.otpLogin).length}</Text>
          <Text style={styles.statSub}>no password needed</Text>
        </View>
      </View>
      {offline && <OfflineBanner />}
      {needsLink && (
        <View style={styles.linkCard}>
          <Text style={styles.linkText}>
            This phone isn&apos;t linked to a family yet. Link it in Settings
            with your parent&apos;s code.
          </Text>
        </View>
      )}

      {!needsLink && (
        <Pressable
          style={({ pressed }) => [styles.addButton, pressed && styles.pressed]}
          onPress={() => setShowForm((s) => !s)}
          accessibilityRole="button"
        >
          <Text style={styles.addButtonText}>
            {showForm ? "Cancel" : "+ Add login"}
          </Text>
        </Pressable>
      )}

      {showForm && (
        <View style={styles.form}>
          <Text style={styles.label}>Common services — tap one</Text>
          <View style={styles.chips}>
            {QUICK_SERVICES.map((q) => (
              <Pressable
                key={q.name}
                style={({ pressed }) => [
                  styles.chip,
                  service.trim().toLowerCase() === q.name.toLowerCase() && styles.chipActive,
                  pressed && styles.pressed,
                ]}
                onPress={() => {
                  setService(q.name);
                  setServiceHint(q.hint);
                  setBankAck(false);
                }}
                accessibilityRole="button"
              >
                <Text style={[styles.chipText, service.trim().toLowerCase() === q.name.toLowerCase() && styles.chipTextActive]}>
                  {q.name}
                </Text>
              </Pressable>
            ))}
          </View>
          <Text style={styles.label}>Service name</Text>
          <TextInput
            style={[styles.input, focusedField === "service" && styles.inputFocused]}
            value={service}
            onChangeText={(text) => {
              setService(text);
              setServiceHint(null);
              setBankAck(false);
            }}
            onFocus={() => setFocusedField("service")}
            onBlur={() => setFocusedField(null)}
            placeholder="Netflix, Amazon, bank…"
            placeholderTextColor={theme.colors.textLight}
            autoCapitalize="words"
            autoCorrect={false}
            returnKeyType="next"
          />
          {serviceHint && <Text style={styles.hint}>{serviceHint}</Text>}
          {isBankService(service) && (
            <View style={styles.bankWarning}>
              <Text style={styles.bankWarningTitle}>Bank login — high risk</Text>
              <Text style={styles.bankWarningText}>
                A bank password is the most damaging thing in this vault if it
                is ever opened. Safer: save only the customer ID / username
                here and keep the password out. You can still save the
                password — tap Save once more to confirm you understand.
              </Text>
            </View>
          )}
          <Text style={styles.label}>Email</Text>
          <TextInput
            style={[styles.input, focusedField === "email" && styles.inputFocused]}
            value={email}
            onChangeText={setEmail}
            onFocus={() => setFocusedField("email")}
            onBlur={() => setFocusedField(null)}
            placeholder="parent@example.com"
            placeholderTextColor={theme.colors.textLight}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
            returnKeyType="next"
          />
          <Text style={styles.label}>Phone</Text>
          <TextInput
            style={[styles.input, focusedField === "phone" && styles.inputFocused]}
            value={phone}
            onChangeText={setPhone}
            onFocus={() => setFocusedField("phone")}
            onBlur={() => setFocusedField(null)}
            placeholder="+91 98XXX XXXXX"
            placeholderTextColor={theme.colors.textLight}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="phone-pad"
            returnKeyType="next"
          />
          <Text style={styles.hint}>Enter an email, a phone number, or both.</Text>
          <Text style={styles.label}>Password (optional)</Text>
          <Text style={styles.hint}>
            Leave blank for OTP login — most Indian logins use phone + SMS code, no password.
          </Text>
          <View style={styles.passwordRow}>
            <TextInput
              style={[styles.input, styles.passwordInput, focusedField === "password" && styles.inputFocused]}
              value={password}
              onChangeText={setPassword}
              onFocus={() => setFocusedField("password")}
              onBlur={() => setFocusedField(null)}
              placeholder="Password"
              placeholderTextColor={theme.colors.textLight}
              autoCapitalize="none"
              autoCorrect={false}
              secureTextEntry={!showPassword}
              returnKeyType="done"
              onSubmitEditing={() => void saveLogin()}
            />
            <Pressable
              style={styles.showButton}
              onPress={() => setShowPassword((s) => !s)}
              accessibilityRole="button"
            >
              <Text style={styles.showButtonText}>{showPassword ? "Hide" : "Show"}</Text>
            </Pressable>
          </View>
          {formError && <Text style={styles.error}>{formError}</Text>}
          <Pressable
            style={({ pressed }) => [
              styles.saveButton,
              saving && styles.saveButtonDisabled,
              pressed && !saving && styles.pressed,
            ]}
            onPress={() => void saveLogin()}
            disabled={saving}
            accessibilityRole="button"
          >
            <Text style={styles.saveButtonText}>
              {saving
                ? "Saving…"
                : bankAck && isBankService(service.trim()) && password
                  ? "Save anyway — I understand"
                  : "Save login"}
            </Text>
          </Pressable>
        </View>
      )}

      {!offline && !needsLink && entries.length === 0 && (
        <Text style={styles.empty}>
          No logins saved yet. Tap &ldquo;Add login&rdquo; to save your
          parents&apos; first login.
        </Text>
      )}

      {entries.map((v) => {
        const tint = tintFor(theme, v.service);
        return (
        <View style={styles.card} key={v.id}>
          <View style={styles.row}>
            <View style={[styles.avatar, { backgroundColor: tint.bg }]}>
              <Text style={[styles.avatarText, { color: tint.fg }]}>{v.service.charAt(0)}</Text>
            </View>
            <View style={styles.cardText}>
              <Text style={styles.service}>{v.service}</Text>
              <Text style={styles.muted}>
                {identifiers(v)} · last used {v.lastUsed}
              </Text>
              {v.otpLogin ? (
                <View style={styles.otpTag}>
                  <Text style={styles.otpTagText}>OTP login</Text>
                </View>
              ) : null}
            </View>
            <Pressable
              style={({ pressed }) => [styles.revealButton, pressed && styles.pressed]}
              onPress={() => toggleReveal(v.id)}
              accessibilityRole="button"
            >
              <Text style={styles.revealButtonText}>
                {revealed === v.id ? "Hide" : "Reveal"}
              </Text>
            </Pressable>
          </View>
          {revealed === v.id && (
            <View style={styles.revealBox}>
              {revealError ? (
                <Text style={styles.revealNote}>
                  Password reveal needs the live backend. This is demo data —
                  link the family and reconnect to see real entries.
                </Text>
              ) : revealedOtp ? (
                <Text style={styles.revealNote}>
                  OTP login — no password saved. Your parent gets a code by
                  SMS when logging in.
                </Text>
              ) : revealedPassword === null ? (
                <Text style={styles.revealNote}>Loading…</Text>
              ) : (
                <Text style={styles.password}>{revealedPassword}</Text>
              )}
            </View>
          )}
          <Pressable
            style={styles.deleteButton}
            onPress={() => void deleteEntry(v.id)}
            accessibilityRole="button"
          >
            <Text style={styles.deleteButtonText}>
              {confirmDeleteId === v.id ? "Tap again to delete" : "Delete"}
            </Text>
          </Pressable>
        </View>
        );
      })}
    </ScrollView>
    </FadeIn>
  );
}

const makeStyles = (theme: Theme) => StyleSheet.create({
  container: { flex: 1, padding: theme.spacing.md },
  title: { color: theme.colors.text, fontSize: theme.fontSize.title, fontWeight: "800" },
  muted: { color: theme.colors.textLight, fontSize: theme.fontSize.small, lineHeight: 24, marginTop: theme.spacing.sm },
  // KYN-style 2-column stat cards: huge number, grey label + sub-label.
  // Real counts only — never invented.
  stats: { flexDirection: "row", gap: theme.spacing.md, marginTop: theme.spacing.md },
  statCard: {
    backgroundColor: theme.colors.surface,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.card,
    borderWidth: 1,
    flex: 1,
    padding: theme.spacing.lg,
  },
  statLabel: { color: theme.colors.textLight, fontSize: theme.fontSize.small, fontWeight: "600" },
  statNumber: { color: theme.colors.text, fontSize: theme.fontSize.stat, fontWeight: "800", marginTop: theme.spacing.xs },
  statSub: { color: theme.colors.textLight, fontSize: theme.fontSize.micro, marginTop: theme.spacing.xs },
  linkCard: {
    backgroundColor: theme.colors.warningBg,
    borderRadius: theme.radius.card,
    marginTop: theme.spacing.md,
    padding: theme.spacing.md,
  },
  linkText: { color: theme.colors.warningText, fontSize: theme.fontSize.small, fontWeight: "600", lineHeight: 24 },
  addButton: {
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
  addButtonText: { color: theme.colors.onButton, fontSize: theme.fontSize.medium, fontWeight: "800" },
  form: {
    backgroundColor: theme.colors.surface,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.card,
    borderWidth: 1,
    marginTop: theme.spacing.md,
    padding: theme.spacing.lg,
  },
  label: { color: theme.colors.text, fontSize: theme.fontSize.medium, fontWeight: "700", marginTop: theme.spacing.md },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.sm, marginTop: theme.spacing.sm },
  chip: {
    backgroundColor: theme.colors.surfaceMuted,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.pill,
    borderWidth: 1,
    minHeight: 44,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.sm,
  },
  chipActive: { backgroundColor: theme.colors.button, borderColor: theme.colors.buttonBorder },
  chipText: { color: theme.colors.text, fontSize: theme.fontSize.small, fontWeight: "700" },
  chipTextActive: { color: theme.colors.onButton },
  bankWarning: {
    backgroundColor: theme.colors.warningBg,
    borderColor: theme.colors.accent,
    borderRadius: theme.radius.card,
    borderWidth: 1,
    marginTop: theme.spacing.md,
    padding: theme.spacing.md,
  },
  bankWarningTitle: { color: theme.colors.warningText, fontSize: theme.fontSize.medium, fontWeight: "800" },
  bankWarningText: { color: theme.colors.warningText, fontSize: theme.fontSize.small, lineHeight: 24, marginTop: theme.spacing.sm },
  input: {
    backgroundColor: theme.colors.inputBg,
    borderColor: theme.colors.borderStrong,
    borderRadius: theme.radius.button,
    borderWidth: 1.5,
    color: theme.colors.text,
    fontSize: theme.fontSize.medium,
    marginTop: theme.spacing.sm,
    minHeight: 56,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.sm,
  },
  inputFocused: {
    backgroundColor: theme.colors.surfaceElevated,
    borderColor: theme.colors.primary,
    ...theme.shadow.button,
  },
  hint: { color: theme.colors.textLight, fontSize: theme.fontSize.small, marginTop: theme.spacing.sm },
  passwordRow: { alignItems: "center", flexDirection: "row" },
  passwordInput: { flex: 1 },
  showButton: {
    alignItems: "center",
    borderColor: theme.colors.border,
    borderRadius: theme.radius.button,
    borderWidth: 1,
    justifyContent: "center",
    marginLeft: theme.spacing.sm,
    marginTop: theme.spacing.sm,
    minHeight: 56,
    paddingHorizontal: theme.spacing.md,
  },
  showButtonText: { color: theme.colors.primaryText, fontSize: theme.fontSize.small, fontWeight: "700" },
  error: { color: theme.colors.dangerText, fontSize: theme.fontSize.small, fontWeight: "600", lineHeight: 24, marginTop: theme.spacing.md },
  saveButton: {
    alignItems: "center",
    backgroundColor: theme.colors.button,
    borderColor: theme.colors.buttonBorder,
    borderWidth: 1,
    borderRadius: theme.radius.button,
    marginTop: theme.spacing.lg,
    minHeight: 56,
    paddingVertical: theme.spacing.md,
    ...theme.shadow.button,
  },
  saveButtonDisabled: { opacity: 0.6 },
  saveButtonText: { color: theme.colors.onButton, fontSize: theme.fontSize.medium, fontWeight: "800" },
  empty: { color: theme.colors.textLight, fontSize: theme.fontSize.medium, lineHeight: 30, marginTop: theme.spacing.lg, textAlign: "center" },
  card: {
    backgroundColor: theme.colors.surface,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.card,
    borderWidth: 1,
    marginTop: theme.spacing.md,
    padding: theme.spacing.lg,
  },
  row: { alignItems: "center", flexDirection: "row" },
  avatar: {
    alignItems: "center",
    backgroundColor: theme.colors.primarySoft,
    borderRadius: 16,
    height: 52,
    justifyContent: "center",
    width: 52,
  },
  avatarText: { color: theme.colors.primaryDark, fontSize: 22, fontWeight: "800" },
  cardText: { flex: 1, marginLeft: theme.spacing.md, paddingRight: theme.spacing.md },
  service: { color: theme.colors.text, fontSize: theme.fontSize.medium, fontWeight: "700" },
  otpTag: {
    alignSelf: "flex-start",
    backgroundColor: theme.colors.accentSoft,
    borderRadius: theme.radius.pill,
    marginTop: theme.spacing.xs,
    paddingHorizontal: theme.spacing.sm,
    paddingVertical: theme.spacing.xs,
  },
  otpTagText: { color: theme.colors.accentDeep, fontSize: theme.fontSize.micro, fontWeight: "700" },
  revealButton: {
    backgroundColor: theme.colors.button,
    borderColor: theme.colors.buttonBorder,
    borderWidth: 1,
    borderRadius: theme.radius.pill,
    minHeight: 56,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.sm,
    ...theme.shadow.button,
  },
  revealButtonText: { color: theme.colors.onButton, fontSize: theme.fontSize.small, fontWeight: "700" },
  revealBox: {
    backgroundColor: theme.colors.surfaceMuted,
    borderRadius: theme.radius.button,
    marginTop: theme.spacing.md,
    padding: theme.spacing.md,
  },
  password: {
    color: theme.colors.text,
    fontSize: theme.fontSize.medium,
    fontWeight: "700",
    letterSpacing: 1,
  },
  revealNote: { color: theme.colors.textLight, fontSize: theme.fontSize.small, lineHeight: 24 },
  deleteButton: {
    alignSelf: "flex-end",
    borderTopColor: theme.colors.border,
    borderTopWidth: 1,
    marginTop: theme.spacing.md,
    minHeight: 44,
    paddingTop: theme.spacing.sm,
    paddingVertical: theme.spacing.sm,
  },
  deleteButtonText: { color: theme.colors.dangerText, fontSize: theme.fontSize.small, fontWeight: "700" },
});
