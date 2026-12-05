/**
 * Browser-history integration for the web app.
 *
 * The app is a single-page app with internal state-based navigation (no
 * router), so the browser back button used to exit the site. This module
 * mirrors each main-screen navigation into a `window.history` entry, so
 * the browser back button walks back through the app instead of leaving.
 *
 * How it works
 * - Every forward navigation between main screens pushes a history entry
 *   carrying { screen, depth }. Child tabs (Vault / Rescue / Activity)
 *   are NOT main screens and never push.
 * - A `popstate` listener reads the entry we land on and applies that
 *   screen. Browser back, browser forward, and in-app back all flow
 *   through the same apply path, so they can never disagree.
 * - In-app back controls call `history.back()` (via goBack in App.tsx)
 *   instead of setting state directly — the popstate event then applies
 *   the previous screen. At the root (depth 0) there is nothing to pop,
 *   so in-app back is a no-op and the browser back button exits the
 *   site as normal — the user is never trapped.
 * - The root entry is anchored with replaceState once the saved mode
 *   has loaded, so a back-press at the root leaves the site.
 * - Everything here is a no-op on native (no window/history) — the
 *   phone app is unaffected and behaves exactly as before.
 *
 * Screens are the main screens only: mode picker, parent home/session/
 * pairing, child home, and settings (an overlay over a home screen).
 */

export type AppScreen =
  | "picker"
  | "parent-home"
  | "parent-session"
  | "parent-pairing"
  | "child-home"
  | "settings";

export interface HistoryEntry {
  screen: AppScreen;
  /** Number of our entries above the root entry. 0 at the root. */
  depth: number;
}

const STATE_KEY = "seniorhelper.nav.v1";

const KNOWN_SCREENS: AppScreen[] = [
  "picker",
  "parent-home",
  "parent-session",
  "parent-pairing",
  "child-home",
  "settings",
];

function isWeb(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.history !== "undefined" &&
    typeof window.history.pushState === "function"
  );
}

function readEntry(state: unknown): HistoryEntry | null {
  if (state === null || typeof state !== "object") return null;
  const stored = (state as Record<string, unknown>)[STATE_KEY];
  if (stored === null || typeof stored !== "object") return null;
  const { screen, depth } = stored as Record<string, unknown>;
  if (typeof screen !== "string" || typeof depth !== "number") return null;
  if (!KNOWN_SCREENS.includes(screen as AppScreen)) return null;
  return { screen: screen as AppScreen, depth };
}

/** Anchor the root entry (depth 0) with the screen the app loaded on. */
export function replaceHistoryEntry(screen: AppScreen, depth: number): void {
  if (!isWeb()) return;
  try {
    window.history.replaceState({ [STATE_KEY]: { screen, depth } }, "");
  } catch {
    // History can throw in sandboxed frames — navigation still works
    // in-app; only the browser back button loses sync.
  }
}

/** Push a history entry for a forward navigation to `screen`. */
export function pushHistoryEntry(screen: AppScreen, depth: number): void {
  if (!isWeb()) return;
  try {
    window.history.pushState({ [STATE_KEY]: { screen, depth } }, "");
  } catch {
    // Same as above: in-app navigation is unaffected.
  }
}

/** Go one entry back in browser history (fires a popstate we handle). */
export function popHistoryEntry(): void {
  if (!isWeb()) return;
  try {
    window.history.back();
  } catch {
    // Ignore — the caller keeps the app on its current screen.
  }
}

/**
 * Subscribe to browser back/forward. The callback receives the entry we
 * landed on, or null when it carries no navigation state (e.g. the
 * entry below our root) — callers treat null as "the root screen".
 * Returns an unsubscribe function. No-op on native.
 */
export function onHistoryPop(cb: (entry: HistoryEntry | null) => void): () => void {
  if (!isWeb()) return () => {};
  const handler = (e: PopStateEvent) => cb(readEntry(e.state));
  window.addEventListener("popstate", handler);
  return () => window.removeEventListener("popstate", handler);
}
