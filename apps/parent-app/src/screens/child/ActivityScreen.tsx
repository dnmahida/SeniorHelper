import { useMemo, useCallback, useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useTheme, type Theme } from "../../theme";
import { ApiError, api, type HelpSession } from "../../api/client";
import { OfflineBanner } from "./OfflineBanner";
import { FadeIn } from "../../components/FadeIn";

type DemoActivity = { id: string; when: string; what: string; status: string };

// Same demo entries as apps/kid-web/src/screens/ActivityScreen.tsx —
// shown only when the backend cannot be reached.
const DEMO_ACTIVITY: DemoActivity[] = [
  { id: "1", when: "Today, 9:41 PM", what: "Netflix re-login on living room TV", status: "Fixed in 3 min" },
  { id: "2", when: "Oct 12", what: "Prime Video logged out on phone", status: "Fixed in 5 min" },
  { id: "3", when: "Oct 3", what: "WhatsApp storage full", status: "Guided cleanup" },
];

const POLL_MS = 5000;

function formatStartedAt(s: HelpSession): string {
  const iso = s.createdAt ?? s.startedAt ?? "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
}

// Past sessions show a short date + time ("Dec 4 · 9:41 PM"), not the
// full locale string the live rows use.
function formatPastDate(s: HelpSession): string {
  const iso = s.createdAt ?? s.startedAt ?? "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const date = d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  const time = d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  return `${date} · ${time}`;
}

function statusLabel(status: HelpSession["status"]): string {
  switch (status) {
    case "waiting":
      return "Waiting";
    case "accepted":
      return "Helping";
    case "resolved":
      return "Resolved";
    case "cancelled":
      return "Cancelled";
  }
}

// Port of apps/kid-web/src/screens/ActivityScreen.tsx, wired to the live
// help loop: polls GET /api/sessions every 5s, flags sessions that arrived
// since the first load as "New", and lets the kid Accept / Resolve them
// (PATCH /api/sessions/:id). When the backend is unreachable the screen
// still renders with demo data and an offline note.
export function ActivityScreen() {
  const theme = useTheme();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  const [sessions, setSessions] = useState<HelpSession[] | null>(null);
  const [offline, setOffline] = useState(false);
  const [needsLink, setNeedsLink] = useState(false);
  const [newIds, setNewIds] = useState<string[]>([]);
  const [selected, setSelected] = useState<HelpSession | null>(null);
  const [acting, setActing] = useState(false);
  const seenIdsRef = useRef<Set<string> | null>(null);

  // Live = waiting (needs the kid's attention). Past = everything that
  // has been acted on (accepted / resolved / cancelled), newest first.
  // Both come from the same listSessions response — no API change.
  const liveSessions = useMemo(
    () => (sessions ?? []).filter((s) => s.status === "waiting"),
    [sessions],
  );
  const pastSessions = useMemo(
    () =>
      (sessions ?? [])
        .filter((s) => s.status !== "waiting")
        .sort((a, b) => {
          const ta = new Date(a.createdAt ?? a.startedAt ?? "").getTime();
          const tb = new Date(b.createdAt ?? b.startedAt ?? "").getTime();
          return (Number.isNaN(tb) ? 0 : tb) - (Number.isNaN(ta) ? 0 : ta);
        }),
    [sessions],
  );

  const fetchSessions = useCallback(async () => {
    const list = await api.listSessions();
    const seen = seenIdsRef.current;
    if (seen === null) {
      // First successful load: everything already here is "known".
      seenIdsRef.current = new Set(list.map((s) => s.id));
    } else {
      const fresh = list
        .filter((s) => !seen.has(s.id) && s.status === "waiting")
        .map((s) => s.id);
      if (fresh.length > 0) {
        fresh.forEach((id) => seen.add(id));
        setNewIds((prev) => [...prev, ...fresh.filter((id) => !prev.includes(id))]);
      }
    }
    setSessions(list);
    setOffline(false);
    setNeedsLink(false);
    return list;
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchSessions().catch((e) => {
      if (cancelled) return;
      if (e instanceof ApiError && e.status === 401) {
        setNeedsLink(true);
        setSessions([]);
      } else {
        setSessions(null);
        setOffline(true);
      }
    });
    const timer = setInterval(() => {
      fetchSessions().catch(() => {
        // Keep showing the last good list; a failed poll does not blank
        // the screen. The offline banner only shows if we never loaded.
      });
    }, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [fetchSessions]);

  const openSession = (s: HelpSession) => {
    setSelected(s);
    setNewIds((prev) => prev.filter((id) => id !== s.id));
  };

  const setStatus = async (status: "accepted" | "resolved") => {
    if (!selected || acting) return;
    setActing(true);
    try {
      const updated = await api.updateSession(selected.id, status);
      setSelected(updated);
      setSessions((prev) =>
        prev === null ? prev : prev.map((s) => (s.id === updated.id ? updated : s)),
      );
      if (status === "resolved") {
        setNewIds((prev) => prev.filter((id) => id !== updated.id));
      }
    } catch {
      // Leave the detail view open so the kid can retry; the error is
      // surfaced by the status staying unchanged.
    } finally {
      setActing(false);
    }
  };

  // One row, live or past: same card, same tap-to-open detail (so
  // Accept / Resolve keep working from either section). Live rows show
  // the "New" flag and the full timestamp; past rows show the short
  // date + time and never a "New" flag (only waiting sessions are new).
  const renderSessionRow = (s: HelpSession, showNew: boolean) => (
    <Pressable
      key={s.id}
      onPress={() => openSession(s)}
      accessibilityRole="button"
      style={({ pressed }) => pressed && styles.pressed}
    >
      <View style={styles.card}>
        <View style={styles.row}>
          <View style={styles.cardText}>
            <Text style={styles.what}>
              {s.parentName ? `Help session · ${s.parentName}` : "Help session"}
              {showNew && newIds.includes(s.id) ? "  ·  New" : ""}
            </Text>
            {s.issue ? <Text style={styles.muted}>{s.issue}</Text> : null}
            <Text style={styles.muted}>
              {showNew ? formatStartedAt(s) : formatPastDate(s)}
            </Text>
          </View>
          <Text style={[styles.badge, showNew && newIds.includes(s.id) && styles.badgeNew]}>
            {statusLabel(s.status)}
          </Text>
        </View>
      </View>
    </Pressable>
  );

  if (selected) {
    return (
      <FadeIn>
      <ScrollView style={styles.container}>
        <Pressable onPress={() => setSelected(null)} accessibilityRole="button" style={styles.backHit}>
          <Text style={styles.back}>‹ Back to activity</Text>
        </Pressable>
        <Text style={styles.title}>Help session</Text>
        <View style={styles.card}>
          <Text style={styles.what}>
            {selected.parentName ? `Help session · ${selected.parentName}` : "Help session"}
          </Text>
          {selected.issue ? <Text style={styles.muted}>{selected.issue}</Text> : null}
          <Text style={styles.muted}>{formatStartedAt(selected)}</Text>
          <Text style={[styles.badge, styles.badgeInline]}>
            {statusLabel(selected.status)}
          </Text>
        </View>

        {selected.status === "waiting" && (
          <Pressable
            style={({ pressed }) => [
              styles.actionButton,
              styles.acceptButton,
              pressed && styles.pressed,
            ]}
            onPress={() => setStatus("accepted")}
            disabled={acting}
          >
            <Text style={styles.actionButtonText}>
              {acting ? "Working…" : "Accept — start helping"}
            </Text>
          </Pressable>
        )}
        {selected.status === "accepted" && (
          <Pressable
            style={({ pressed }) => [
              styles.actionButton,
              styles.resolveButton,
              pressed && styles.pressed,
            ]}
            onPress={() => setStatus("resolved")}
            disabled={acting}
          >
            <Text style={styles.resolveButtonText}>
              {acting ? "Working…" : "Resolve — mark as fixed"}
            </Text>
          </Pressable>
        )}
        {selected.status === "resolved" && (
          <Text style={styles.muted}>Fixed. Nothing more to do here.</Text>
        )}
        {selected.status === "cancelled" && (
          <Text style={styles.muted}>The parent ended this request.</Text>
        )}
      </ScrollView>
      </FadeIn>
    );
  }

  return (
    <FadeIn>
    <ScrollView style={styles.container}>
      <Text style={styles.title}>Activity</Text>
      <Text style={styles.muted}>Every rescue, logged. Repeat problems surface here first.</Text>
      <View style={styles.stats}>
        <View style={styles.statCard}>
          <Text style={styles.statLabel}>Help sessions</Text>
          <Text style={styles.statNumber}>{offline ? DEMO_ACTIVITY.length : (sessions?.length ?? 0)}</Text>
          <Text style={styles.statSub}>{offline ? "demo data" : "all time"}</Text>
        </View>
        <View style={styles.statCard}>
          <Text style={styles.statLabel}>Fixed</Text>
          <Text style={styles.statNumber}>
            {offline ? 2 : (sessions?.filter((s) => s.status === "resolved").length ?? 0)}
          </Text>
          <Text style={styles.statSub}>resolved by you</Text>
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

      {offline ? (
        DEMO_ACTIVITY.map((a) => (
          <View style={styles.card} key={a.id}>
            <View style={styles.row}>
              <View style={styles.cardText}>
                <Text style={styles.what}>{a.what}</Text>
                <Text style={styles.muted}>{a.when}</Text>
              </View>
              <Text style={styles.badge}>{a.status}</Text>
            </View>
          </View>
        ))
      ) : sessions === null ? (
        <Text style={styles.muted}>Loading…</Text>
      ) : sessions.length === 0 ? (
        <View style={styles.emptyCard}>
          <View style={styles.emptyCircle}>
            <Text style={styles.emptyCircleText}>✓</Text>
          </View>
          <Text style={styles.emptyTitle}>No help sessions yet</Text>
          <Text style={styles.muted}>
            When your parent taps HELP, sessions appear here.
          </Text>
        </View>
      ) : (
        <>
          {liveSessions.map((s) => renderSessionRow(s, true))}
          {/* Past sessions: accepted / resolved / cancelled, newest
              first. Empty past list shows nothing — no empty-state noise.
              (Inline string, not strings.ts — this screen is English-only.) */}
          {pastSessions.length > 0 && (
            <>
              <Text style={styles.sectionTitle}>Past sessions</Text>
              {pastSessions.map((s) => renderSessionRow(s, false))}
            </>
          )}
        </>
      )}
    </ScrollView>
    </FadeIn>
  );
}

const makeStyles = (theme: Theme) => StyleSheet.create({
  container: { flex: 1, padding: theme.spacing.md },
  title: { color: theme.colors.text, fontSize: theme.fontSize.title, fontWeight: "800" },
  sectionTitle: {
    color: theme.colors.text,
    fontSize: theme.fontSize.large,
    fontWeight: "800",
    marginTop: theme.spacing.lg,
  },
  muted: { color: theme.colors.textLight, fontSize: theme.fontSize.small, lineHeight: 24, marginTop: theme.spacing.sm },
  backHit: { minHeight: 48, paddingVertical: theme.spacing.sm },
  back: { color: theme.colors.primaryText, fontSize: theme.fontSize.medium, fontWeight: "700" },
  linkCard: {
    backgroundColor: theme.colors.warningBg,
    borderRadius: theme.radius.card,
    marginTop: theme.spacing.md,
    padding: theme.spacing.md,
  },
  linkText: { color: theme.colors.warningText, fontSize: theme.fontSize.small, fontWeight: "600", lineHeight: 24 },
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
  emptyCard: {
    alignItems: "center",
    backgroundColor: theme.colors.surface,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.card,
    borderWidth: 1,
    marginTop: theme.spacing.md,
    padding: theme.spacing.xl,
  },
  emptyCircle: {
    alignItems: "center",
    backgroundColor: theme.colors.primarySoft,
    borderRadius: 36,
    height: 72,
    justifyContent: "center",
    marginBottom: theme.spacing.md,
    width: 72,
  },
  emptyCircleText: { color: theme.colors.primaryDeep, fontSize: 32, fontWeight: "800" },
  emptyTitle: { color: theme.colors.text, fontSize: theme.fontSize.medium, fontWeight: "800", textAlign: "center" },
  card: {
    backgroundColor: theme.colors.surface,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.card,
    borderWidth: 1,
    marginTop: theme.spacing.md,
    padding: theme.spacing.lg,
  },
  row: { alignItems: "center", flexDirection: "row", justifyContent: "space-between" },
  cardText: { flex: 1, paddingRight: theme.spacing.md },
  what: { color: theme.colors.text, fontSize: theme.fontSize.medium, fontWeight: "700", lineHeight: 28 },
  badge: {
    backgroundColor: theme.colors.primarySoft,
    borderRadius: theme.radius.pill,
    color: theme.colors.primaryDark,
    fontSize: theme.fontSize.small,
    fontWeight: "700",
    overflow: "hidden",
    paddingHorizontal: theme.spacing.sm,
    paddingVertical: 4,
  },
  badgeInline: { alignSelf: "flex-start", marginTop: theme.spacing.md },
  // "New" is a Live-style pill: pale tint + accent text.
  badgeNew: { backgroundColor: theme.colors.primarySoft, color: theme.colors.primaryDeep },
  actionButton: {
    alignItems: "center",
    borderRadius: theme.radius.button,
    marginTop: theme.spacing.md,
    minHeight: 64,
    paddingHorizontal: theme.spacing.xl,
    paddingVertical: theme.spacing.lg,
    ...theme.shadow.button,
  },
  pressed: { opacity: 0.9, transform: [{ scale: 0.98 }] },
  acceptButton: { backgroundColor: theme.colors.button, borderColor: theme.colors.buttonBorder, borderWidth: 1 },
  resolveButton: { backgroundColor: theme.colors.button, borderColor: theme.colors.buttonBorder, borderWidth: 1 },
  actionButtonText: {
    color: theme.colors.onButton,
    fontSize: theme.fontSize.medium,
    fontWeight: "800",
    textAlign: "center",
  },
  // Resolve is a muted slate-grey fill like every other primary button
  // now — white text on slate clears 7.6:1, so its label uses
  // onButton like Accept.
  resolveButtonText: {
    color: theme.colors.onButton,
    fontSize: theme.fontSize.medium,
    fontWeight: "800",
    textAlign: "center",
  },
});
