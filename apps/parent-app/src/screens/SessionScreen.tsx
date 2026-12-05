import { useMemo, useCallback, useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useTheme, type Theme } from "../theme";
import { Lang, strings } from "../strings";
import { ApiError, api, type HelpSession, type SessionStatus } from "../api/client";
import { hasQueuedHelp } from "../offlineQueue";
import { FadeIn } from "../components/FadeIn";

type Props = {
  lang: Lang;
  onEnd: () => void;
  onShowPairing: () => void;
};

// Parent help flow, wired to the backend:
// - On mount: POST /api/sessions (status "waiting").
// - Then polls GET /api/sessions every 5s and shows the live status:
//   waiting -> "Waiting for your child..."
//   accepted -> "Your child is helping you now."
//   resolved -> "All fixed!"
// - Ending the call PATCHes the session to "cancelled" (best effort) so the
//   kid does not keep seeing a stale waiting session.
// - If the backend cannot be reached, shows an offline note with a retry
//   button instead of a blank screen. Never crashes on network errors.
// - A 401 means this phone is not linked to a family yet: show the pairing
//   prompt instead of a session.
//
// TODO: Daily.co / WebRTC screen share. When a session is accepted, the
// parent app should join the Daily.co room the backend returns (needs
// DAILY_API_KEY, currently empty) — iOS view-only via ReplayKit, Android via
// MediaProjection. Until then the loop is status-only, no live screen share.
export function SessionScreen({ lang, onEnd, onShowPairing }: Props) {
  const theme = useTheme();
  const styles = useMemo(() => makeStyles(theme), [theme]);
  const t = strings[lang];
  const [session, setSession] = useState<HelpSession | null>(null);
  const [offline, setOffline] = useState(false);
  const [queued, setQueued] = useState(false);
  const [needsLink, setNeedsLink] = useState(false);
  const [creating, setCreating] = useState(true);
  const sessionIdRef = useRef<string | null>(null);
  const sessionRef = useRef<HelpSession | null>(null);
  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  const create = useCallback(async () => {
    setCreating(true);
    setOffline(false);
    setQueued(false);
    setNeedsLink(false);
    try {
      const created = await api.createSession();
      sessionIdRef.current = created.id;
      setSession(created);
      setOffline(false);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        setNeedsLink(true);
      } else {
        // Offline: if this HELP tap was queued (HomeScreen queues when
        // the backend can't be reached), say so — the request will send
        // when connectivity returns. Otherwise the generic offline note.
        setOffline(true);
        setQueued(await hasQueuedHelp());
      }
    } finally {
      setCreating(false);
    }
  }, []);

  useEffect(() => {
    create();
  }, [create]);

  useEffect(() => {
    if (!session) return;
    const timer = setInterval(() => {
      api
        .listSessions()
        .then((list) => {
          const mine = list.find((s) => s.id === sessionIdRef.current);
          if (mine) {
            setSession(mine);
            setOffline(false);
          }
        })
        .catch(() => {
          // Keep showing the last known status; the offline note appears
          // only if we never got a session at all (handled by `offline`).
        });
    }, 5000);
    return () => clearInterval(timer);
  }, [session !== null]);

  const endSession = useCallback(() => {
    const current = sessionRef.current;
    if (current && (current.status === "waiting" || current.status === "accepted")) {
      api.updateSession(current.id, "cancelled").catch(() => {
        // Best effort — the call ends regardless of whether the cancel lands.
      });
    }
    onEnd();
  }, [onEnd]);

  const status: SessionStatus | "creating" | "offline" | "needsLink" = needsLink
    ? "needsLink"
    : offline
      ? "offline"
      : creating
        ? "creating"
        : session?.status ?? "creating";

  const statusText =
    status === "creating"
      ? t.connecting
      : status === "offline"
        ? queued
          ? t.queuedNote
          : t.offlineNote
        : status === "needsLink"
          ? t.linkNeeded
          : status === "waiting"
            ? t.waiting
            : status === "accepted"
              ? t.helping
              : status === "resolved"
                ? t.resolved
                : t.cancelled;

  const isLive = status === "accepted";
  const isDone = status === "resolved" || status === "cancelled";
  const stepIndex =
    status === "waiting" || status === "creating"
      ? 0
      : status === "accepted"
        ? 1
        : status === "resolved"
          ? 2
          : -1;

  const steps = ["Asked", "Helping", "Fixed"];

  // Tinted ring + solid core for the status indicator.
  const statusTone =
    status === "offline" || status === "needsLink"
      ? { ring: theme.colors.dangerSoft, core: theme.colors.danger }
      : isLive
        ? { ring: theme.colors.successSoft, core: theme.colors.success }
        : isDone
          ? { ring: theme.colors.primarySoft, core: theme.colors.primary }
          : { ring: theme.colors.accentSoft, core: theme.colors.accent };

  return (
    <FadeIn>
      <View style={styles.container}>
        <View style={styles.card}>
          <View style={[styles.statusRing, { backgroundColor: statusTone.ring }]}>
            <View style={[styles.statusCore, { backgroundColor: statusTone.core }]} />
          </View>
          <Text style={styles.statusText}>{statusText}</Text>

          {stepIndex >= 0 && (
            <View style={styles.steps}>
              <View style={styles.track}>
                <View style={[styles.trackFill, { width: `${(stepIndex / 2) * 100}%` }]} />
              </View>
              {steps.map((label, i) => (
                <View key={label} style={styles.step}>
                  <View
                    style={[
                      styles.stepDot,
                      i < stepIndex && styles.stepDotDone,
                      i === stepIndex && styles.stepDotCurrent,
                    ]}
                  >
                    <Text style={[styles.stepNumber, i <= stepIndex && styles.stepNumberDone]}>
                      {i < stepIndex ? "✓" : i + 1}
                    </Text>
                  </View>
                  <Text style={[styles.stepLabel, i === stepIndex && styles.stepLabelCurrent]}>
                    {label}
                  </Text>
                </View>
              ))}
            </View>
          )}

          {status === "accepted" && (
            <Text style={styles.hint}>Keep this screen open. Your child is helping you now.</Text>
          )}
          {status === "resolved" && <Text style={styles.hint}>You can end this call now.</Text>}
        </View>

        {status === "needsLink" && (
          <Pressable
            style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
            onPress={onShowPairing}
          >
            <Text style={styles.primaryButtonText}>{t.showMyCode}</Text>
          </Pressable>
        )}

        {status === "offline" && (
          <Pressable
            style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
            onPress={create}
          >
            <Text style={styles.primaryButtonText}>{t.retry}</Text>
          </Pressable>
        )}

        <Pressable
          style={({ pressed }) => [styles.endButton, pressed && styles.pressed]}
          onPress={endSession}
        >
          <Text style={styles.endButtonText}>{isDone ? t.endCall : t.cancelHelp}</Text>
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
  card: {
    ...theme.shadow.elevated,
    alignItems: "center",
    backgroundColor: theme.colors.surface,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.card,
    borderWidth: 1,
    padding: theme.spacing.xl,
  },
  statusRing: {
    alignItems: "center",
    borderRadius: 44,
    height: 88,
    justifyContent: "center",
    width: 88,
  },
  statusCore: { borderRadius: 24, height: 48, width: 48 },
  statusText: {
    color: theme.colors.text,
    fontSize: theme.fontSize.large,
    fontWeight: "700",
    lineHeight: 32,
    marginTop: theme.spacing.lg,
    textAlign: "center",
  },
  steps: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: theme.spacing.xl,
    position: "relative",
    width: "100%",
  },
  // Connecting line behind the step dots, with a slate fill up to the
  // current step.
  track: {
    backgroundColor: theme.colors.surfaceMuted,
    borderRadius: 2,
    height: 4,
    left: 44,
    position: "absolute",
    right: 44,
    top: 20,
  },
  trackFill: { backgroundColor: theme.colors.primary, borderRadius: 2, height: 4 },
  step: { alignItems: "center", flex: 1 },
  stepDot: {
    alignItems: "center",
    backgroundColor: theme.colors.surfaceMuted,
    borderRadius: 20,
    height: 40,
    justifyContent: "center",
    width: 40,
    zIndex: 1,
  },
  stepDotDone: { backgroundColor: theme.colors.primary },
  stepDotCurrent: {
    backgroundColor: theme.colors.primary,
    borderColor: theme.colors.primarySoft,
    borderWidth: 3,
  },
  stepNumber: { color: theme.colors.textLight, fontSize: theme.fontSize.small, fontWeight: "800" },
  stepNumberDone: { color: theme.colors.onPrimary },
  stepLabel: {
    color: theme.colors.textLight,
    fontSize: theme.fontSize.small,
    fontWeight: "600",
    marginTop: theme.spacing.sm,
    textAlign: "center",
  },
  stepLabelCurrent: { color: theme.colors.text, fontWeight: "800" },
  hint: {
    color: theme.colors.textLight,
    fontSize: theme.fontSize.medium,
    lineHeight: 26,
    marginTop: theme.spacing.lg,
    textAlign: "center",
  },
  primaryButton: {
    alignItems: "center",
    backgroundColor: theme.colors.button,
    borderColor: theme.colors.buttonBorder,
    borderWidth: 1,
    borderRadius: theme.radius.button,
    marginTop: theme.spacing.lg,
    minHeight: 64,
    paddingVertical: theme.spacing.lg,
    ...theme.shadow.button,
  },
  pressed: { opacity: 0.9, transform: [{ scale: 0.98 }] },
  primaryButtonText: { color: theme.colors.onButton, fontSize: theme.fontSize.medium, fontWeight: "800" },
  endButton: {
    alignItems: "center",
    backgroundColor: theme.colors.danger,
    borderRadius: theme.radius.button,
    marginTop: theme.spacing.lg,
    minHeight: 64,
    paddingVertical: theme.spacing.lg,
    ...theme.shadow.button,
  },
  endButtonText: { color: "#FFFFFF", fontSize: theme.fontSize.medium, fontWeight: "800" },
});
