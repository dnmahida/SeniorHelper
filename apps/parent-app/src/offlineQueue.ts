// Offline HELP queue — one pending help request, stored locally.
//
// Flow (parent side only):
//   1. Parent taps HELP with no network. HomeScreen probes the backend
//      first (isBackendUnreachable); on a network failure it queues the
//      request here (one item max — a second offline tap keeps the
//      first, never a second entry) and still opens the session screen,
//      which shows its usual offline note meanwhile.
//   2. When connectivity returns, flushQueuedHelp sends the queued
//      request via POST /api/sessions and replaces the queue entry with
//      the real session. It runs on HomeScreen mount and on app
//      foreground (AppState "active", via startOfflineQueueWatcher) —
//      never by polling the network.
//   3. Duplicates: before sending, flush checks GET /api/sessions for a
//      waiting/accepted session created around the queued tap. If one
//      exists (e.g. the parent hit TRY AGAIN on the session screen and
//      it went through), the queue is dropped — the request already
//      reached the kid. The queue is cleared on success, so the same
//      tap can never send twice from here.
//   4. Not an offline case: an HTTP error from the backend (ApiError,
//      e.g. 401) means the backend IS reachable — never queued, and a
//      queued item is dropped on flush if the send is rejected that way
//      (e.g. the phone was unlinked while offline).
import AsyncStorage from "@react-native-async-storage/async-storage";
import { AppState } from "react-native";
import { ApiError, api, type HelpSession } from "./api/client";

const QUEUE_KEY = "seniorhelper.queuedHelp.v1";

// How far back (ms) a live session may predate the queued tap and still
// count as "this request already got through" — covers device/server
// clock skew plus the seconds between the tap and a session-screen retry.
const DEDUP_WINDOW_MS = 120_000;

// How long the pre-tap connectivity probe may take before HomeScreen
// gives up and navigates anyway (never delay the HELP tap on a guess).
const PROBE_TIMEOUT_MS = 3000;

type QueuedHelp = {
  /** Device time (Date.now()) of the offline HELP tap. */
  queuedAt: number;
};

/** True when the error is a network failure, not an HTTP response. */
function isNetworkError(error: unknown): boolean {
  return !(error instanceof ApiError);
}

/**
 * Queue one help request. Keeps the FIRST pending item if one already
 * exists — a second offline tap is the same ask, not a second session.
 */
export async function queueHelpRequest(): Promise<void> {
  const existing = await AsyncStorage.getItem(QUEUE_KEY);
  if (existing !== null) return;
  const item: QueuedHelp = { queuedAt: Date.now() };
  await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(item));
}

export async function hasQueuedHelp(): Promise<boolean> {
  return (await AsyncStorage.getItem(QUEUE_KEY)) !== null;
}

async function clearQueuedHelp(): Promise<void> {
  await AsyncStorage.removeItem(QUEUE_KEY);
}

/**
 * Send the queued help request, if any. Returns the session that now
 * represents the request (the newly created one, or the live one that
 * already got through), or null when nothing was queued / still offline.
 *
 * - No queued item → null, no network call.
 * - A waiting/accepted session created around the queued tap already
 *   exists → queue dropped, that session returned (no duplicate).
 * - createSession succeeds → queue cleared, created session returned.
 * - createSession fails with an HTTP error (ApiError) → queue dropped:
 *   the backend is reachable and rejected the request; retrying it
 *   later would be wrong (e.g. 401 = phone unlinked while offline).
 * - createSession fails with a network error → queue kept for the
 *   next foreground / HomeScreen mount.
 */
export async function flushQueuedHelp(): Promise<HelpSession | null> {
  const raw = await AsyncStorage.getItem(QUEUE_KEY);
  if (raw === null) return null;
  let queued: QueuedHelp;
  try {
    queued = JSON.parse(raw) as QueuedHelp;
  } catch {
    await clearQueuedHelp();
    return null;
  }

  try {
    const live = await api.listSessions();
    const alreadySent = live.find(
      (s) =>
        (s.status === "waiting" || s.status === "accepted") &&
        !Number.isNaN(new Date(s.createdAt ?? s.startedAt ?? "").getTime()) &&
        new Date(s.createdAt ?? s.startedAt ?? "").getTime() >=
          queued.queuedAt - DEDUP_WINDOW_MS,
    );
    if (alreadySent) {
      await clearQueuedHelp();
      return alreadySent;
    }
  } catch (e) {
    // listSessions failing on the network means we're still offline —
    // keep the queue. An HTTP error means the backend is reachable but
    // the request is invalid (e.g. unlinked) — drop the queue.
    if (e instanceof ApiError) await clearQueuedHelp();
    return null;
  }

  try {
    const created = await api.createSession();
    await clearQueuedHelp();
    return created;
  } catch (e) {
    if (e instanceof ApiError) await clearQueuedHelp();
    return null;
  }
}

/**
 * True when the backend cannot be reached at all (fetch itself threw —
 * no network, or the probe timed out). False when the backend answered,
 * even with an HTTP error: that is reachable, so HomeScreen must NOT
 * queue (see flushQueuedHelp).
 */
export async function isBackendUnreachable(): Promise<boolean> {
  try {
    await Promise.race([
      api.health(),
      new Promise<never>((_resolve, reject) =>
        setTimeout(() => reject(new Error("probe-timeout")), PROBE_TIMEOUT_MS),
      ),
    ]);
    return false;
  } catch (e) {
    return isNetworkError(e) || (e instanceof Error && e.message === "probe-timeout");
  }
}

let watcherStarted = false;

/**
 * Start the foreground retry watcher (once per app lifetime). On every
 * return to foreground it tries to send a queued HELP — event-driven
 * via AppState, no polling. Safe to call from HomeScreen on every
 * mount; later calls are no-ops. The listener intentionally outlives
 * HomeScreen: the parent may be sitting on the session screen when
 * connectivity returns, and the queued request should still go out.
 */
export function startOfflineQueueWatcher(): void {
  if (watcherStarted) return;
  watcherStarted = true;
  AppState.addEventListener("change", (state) => {
    if (state === "active") {
      void flushQueuedHelp();
    }
  });
}
