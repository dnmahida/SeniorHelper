import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, SafeAreaView, StyleSheet, View, useColorScheme } from "react-native";
import { StatusBar } from "expo-status-bar";
import { HomeScreen } from "./src/screens/HomeScreen";
import { SessionScreen } from "./src/screens/SessionScreen";
import { ModePickerScreen } from "./src/screens/ModePickerScreen";
import { SettingsScreen } from "./src/screens/SettingsScreen";
import { PairingScreen } from "./src/screens/PairingScreen";
import { LoginScreen, PinGateScreen } from "./src/screens/LoginScreen";
import { ChildHomeScreen } from "./src/screens/child/ChildHomeScreen";
import { Lang } from "./src/strings";
import { ThemeContext, darkTheme, lightTheme } from "./src/theme";
import { AppMode, loadMode, saveMode } from "./src/mode";
import { loadThemeChoice, saveThemeChoice, type ThemeChoice } from "./src/themeChoice";
import { clearToken, loadDeviceId, loadToken, saveToken } from "./src/auth";
import { API_BASE_URL, ApiError, api, setAuthToken, setUnauthorizedHandler } from "./src/api/client";
import { initPushHandler, syncPushToken, unregisterPush } from "./src/push";
import { FadeIn } from "./src/components/FadeIn";
import {
  onHistoryPop,
  popHistoryEntry,
  pushHistoryEntry,
  replaceHistoryEntry,
  type AppScreen,
  type HistoryEntry,
} from "./src/navigation";

type ParentRoute = "home" | "session" | "pairing";

/**
 * One app, two modes. On first launch the user picks Parent or Child mode;
 * the choice is saved on the device and can be changed in Settings.
 * Parent mode is the original big-Help-button experience; Child mode is the
 * kid-web console (Vault / Rescue / Activity) inside the app.
 *
 * Pairing: both sides hold the same family token (AsyncStorage key
 * seniorhelper.familyToken.v1). The parent shows a one-time 6-digit code,
 * the kid enters it once, and from then on every API call carries the
 * token — a family sees only its own sessions and vault. Unpaired, the
 * parent's Help button opens the pairing screen instead of a session.
 *
 * Theme: Light / Dark / System (follow the device), picked in Settings and
 * saved under seniorhelper.theme.v1. Default is Dark — the KYN-modern
 * look. The resolved theme is provided to every screen via ThemeContext,
 * so switching re-renders the whole app immediately — no restart.
 */
export default function App() {
  const [mode, setMode] = useState<AppMode | null>(null);
  const [modeLoaded, setModeLoaded] = useState(false);
  const [route, setRoute] = useState<ParentRoute>("home");
  const [lang, setLang] = useState<Lang>("en");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [themeChoice, setThemeChoice] = useState<ThemeChoice>("dark");
  const systemScheme = useColorScheme();
  // --- Login + server settings ------------------------------------------------
  // deviceId scopes the optional app PIN to this phone. pinLocked gates
  // the whole app on open when this device has a PIN set (in-memory only:
  // relaunching re-checks the server). serverDisplayName is the
  // per-role display name from GET /api/settings ("logged in as").
  const [deviceId, setDeviceId] = useState<string | null>(null);
  const deviceIdRef = useRef<string | null>(null);
  const [pinLocked, setPinLocked] = useState(false);
  const [serverDisplayName, setServerDisplayName] = useState<string | null>(null);

  // --- Browser-history navigation (web only; no-ops on native) --------
  // `depthRef` counts our history entries above the root entry. The root
  // screen (mode picker on first launch, otherwise the saved mode's
  // home) is anchored at depth 0 once the saved mode has loaded.
  const depthRef = useRef(0);
  const rootRef = useRef<AppScreen>("picker");
  const rootAnchoredRef = useRef(false);

  /**
   * Apply a screen to the app state. This is the single path every
   * navigation takes — forward pushes, browser back/forward (popstate),
   * and in-app back (which calls history.back() and lands here via
   * popstate) — so the app and the browser can never disagree.
   * History-driven applies do NOT re-save the mode: persistence is an
   * explicit-choice concern (chooseMode), history is a view concern.
   */
  const applyScreen = useCallback((screen: AppScreen) => {
    switch (screen) {
      case "picker":
        setMode(null);
        setRoute("home");
        setSettingsOpen(false);
        break;
      case "parent-home":
        setMode("parent");
        setRoute("home");
        setSettingsOpen(false);
        break;
      case "parent-session":
        setMode("parent");
        setRoute("session");
        setSettingsOpen(false);
        break;
      case "parent-pairing":
        setMode("parent");
        setRoute("pairing");
        setSettingsOpen(false);
        break;
      case "child-home":
        setMode("child");
        setRoute("home");
        setSettingsOpen(false);
        break;
      case "settings":
        // Overlay only — the underlying mode/home is left untouched.
        setSettingsOpen(true);
        break;
    }
  }, []);

  const applyScreenRef = useRef(applyScreen);
  applyScreenRef.current = applyScreen;

  /** Forward navigation: apply the screen and push (or replace) a history entry. */
  const navigate = useCallback((screen: AppScreen, opts?: { replace?: boolean }) => {
    applyScreen(screen);
    if (opts?.replace) {
      replaceHistoryEntry(screen, depthRef.current);
    } else {
      depthRef.current += 1;
      pushHistoryEntry(screen, depthRef.current);
    }
  }, [applyScreen]);

  /**
   * In-app back: step one entry back in browser history. The popstate
   * handler below applies the previous screen. At the root (depth 0)
   * this is a no-op — the browser back button exits the site instead,
   * and in-app back controls never appear at the root anyway.
   */
  const goBack = useCallback(() => {
    if (depthRef.current <= 0) return;
    popHistoryEntry();
  }, []);

  // Anchor the root history entry once the saved mode is known, and
  // listen for browser back/forward for the life of the app.
  useEffect(() => {
    if (!modeLoaded || rootAnchoredRef.current) return;
    rootAnchoredRef.current = true;
    const root: AppScreen =
      mode === null ? "picker" : mode === "parent" ? "parent-home" : "child-home";
    rootRef.current = root;
    replaceHistoryEntry(root, 0);
  }, [modeLoaded, mode]);

  useEffect(() => {
    return onHistoryPop((entry: HistoryEntry | null) => {
      if (entry === null) {
        // Landed on an entry with no navigation state (below our root):
        // show the root screen. If the user keeps going back from
        // there, the browser leaves the site as normal.
        depthRef.current = 0;
        applyScreenRef.current(rootRef.current);
        return;
      }
      depthRef.current = entry.depth;
      applyScreenRef.current(entry.screen);
    });
  }, []);

  useEffect(() => {
    initPushHandler();
    // Session expiry (or revocation): any authenticated call coming back
    // 401 clears the token and shows the login screen — one passkey tap
    // (or the family code) gets back in. Never a silent logout with no
    // path back: the login screen IS the path.
    setUnauthorizedHandler(() => {
      clearToken();
      setAuthToken(null);
      setToken(null);
      setPinLocked(false);
      setServerDisplayName(null);
    });
    Promise.all([loadMode(), loadToken(), loadThemeChoice(), loadDeviceId()]).then(
      async ([m, t, tc, d]) => {
        setMode(m);
        setToken(t);
        setAuthToken(t);
        setThemeChoice(tc);
        setDeviceId(d);
        deviceIdRef.current = d;
        setModeLoaded(true);
        // Server settings (only when linked): the server is the source of
        // truth; AsyncStorage is the offline cache. First launch after
        // this build uploads this device's local theme/language once
        // (server has no record yet); afterwards the server wins.
        if (m && t) {
          const { pinSet } = await loadServerSettingsRef.current(m, tc, "en", d);
          if (pinSet) setPinLocked(true);
        }
      },
    );
    // Wake the free-tier backend early: it sleeps when idle and the first
    // real call after a cold start can fail. Fire-and-forget on purpose.
    api.health().catch(() => {});
    return () => setUnauthorizedHandler(null);
  }, []);

  // Load server settings for a role; returns whether this device has a
  // PIN set. Offline (or any non-401 failure) keeps the local values and
  // never blocks the app — the local cache is the fallback.
  const loadServerSettings = useCallback(
    async (m: AppMode, localTheme: ThemeChoice, localLang: Lang, d: string | null) => {
      try {
        const s = await api.getSettings(m, d ?? undefined);
        setServerDisplayName(s.displayName ?? null);
        if (!s.stored) {
          // Migration: no server record yet — upload local values once.
          await api.patchSettings(m, { theme: localTheme, language: localLang }).catch(() => {});
          return { pinSet: s.pinSet ?? false };
        }
        setThemeChoice(s.theme);
        saveThemeChoice(s.theme);
        setLang(s.language);
        return { pinSet: s.pinSet ?? false };
      } catch (e) {
        // 401 is handled by the unauthorized handler (token cleared).
        if (!(e instanceof ApiError && e.status === 401)) {
          // Offline — keep local values.
        }
        return { pinSet: false };
      }
    },
    [],
  );
  const loadServerSettingsRef = useRef(loadServerSettings);
  loadServerSettingsRef.current = loadServerSettings;

  // Push: once linked, make sure the backend has this device's token
  // (re-sent on every launch — the backend stores tokens in memory).
  // On web this is a no-op; denied permission is skipped silently.
  useEffect(() => {
    if (!modeLoaded || mode === null || token === null) return;
    void syncPushToken(mode);
  }, [modeLoaded, mode, token]);

  const chooseMode = (m: AppMode) => {
    saveMode(m);
    // From Settings, the settings entry is replaced by the new home —
    // going back must not land back in the other mode's Settings.
    // Everywhere else the new home is pushed on top of the picker.
    navigate(m === "parent" ? "parent-home" : "child-home", {
      replace: settingsOpen,
    });
  };

  const chooseTheme = (c: ThemeChoice) => {
    setThemeChoice(c);
    saveThemeChoice(c);
    // Server is the source of truth — save every change there too
    // (fire-and-forget; offline changes apply locally and sync next launch).
    if (token && mode) {
      api.patchSettings(mode, { theme: c }).catch(() => {});
    }
  };

  const chooseLang = (l: Lang) => {
    setLang(l);
    if (token && mode) {
      api.patchSettings(mode, { language: l }).catch(() => {});
    }
  };

  const handleDisplayNameChange = (name: string) => {
    setServerDisplayName(name || null);
    if (token && mode) {
      api.patchSettings(mode, { displayName: name }).catch(() => {});
    }
  };

  const handleLinked = (t: string) => {
    saveToken(t);
    setAuthToken(t);
    setToken(t);
    // Fresh link: pull server settings (none yet — this uploads the
    // device's local theme/language once, the migration path).
    if (mode) {
      void loadServerSettings(mode, themeChoice, lang, deviceIdRef.current);
    }
    // The pairing / settings screen that led here was pushed on the
    // history stack — pop it so the browser back button agrees with the
    // app (pairing reached from a session returns to that session).
    // The child unlinked pairing view is embedded in child-home, not a
    // pushed screen, so it needs no history change.
    if (settingsOpen || route === "pairing") {
      goBack();
    }
  };

  const handleUnlink = () => {
    // Remove this device's push token BEFORE clearing the family token —
    // the DELETE call needs auth.
    void unregisterPush();
    clearToken();
    setAuthToken(null);
    setToken(null);
    setPinLocked(false);
    setServerDisplayName(null);
  };

  const isDark = themeChoice === "dark" || (themeChoice === "system" && systemScheme === "dark");
  const activeTheme = isDark ? darkTheme : lightTheme;

  if (!modeLoaded) {
    return (
      <View style={[styles.container, styles.loading, { backgroundColor: activeTheme.colors.background }]}>
        <ActivityIndicator size="large" color={activeTheme.colors.primary} />
      </View>
    );
  }

  // Screen key re-mounts the fade wrapper on navigation, so every screen
  // change fades in gently (260ms, opacity only).
  const screenKey = settingsOpen
    ? "settings"
    : mode === null
      ? "picker"
      : mode === "parent"
        ? `parent-${route}`
        : "child";

  // PIN gate: this device has a PIN set — nothing else renders until it
  // is entered. "Use family code instead" clears the token and shows the
  // login screen (re-linking starts a fresh family link, which has no PIN).
  if (pinLocked && token !== null && deviceId !== null) {
    return (
      <ThemeContext.Provider value={activeTheme}>
        <SafeAreaView style={[styles.container, { backgroundColor: activeTheme.colors.background }]}>
          <StatusBar style={isDark ? "light" : "dark"} />
          <PinGateScreen
            deviceId={deviceId}
            onUnlocked={() => setPinLocked(false)}
            onUseFamilyCode={handleUnlink}
          />
        </SafeAreaView>
      </ThemeContext.Provider>
    );
  }

  // Login gate: a mode is picked but this device holds no (valid) token —
  // show the login screen (family code + passkey), never the home screens.
  if (mode !== null && token === null) {
    return (
      <ThemeContext.Provider value={activeTheme}>
        <SafeAreaView style={[styles.container, { backgroundColor: activeTheme.colors.background }]}>
          <StatusBar style={isDark ? "light" : "dark"} />
          <FadeIn key="login">
            <LoginScreen
              mode={mode}
              lang={lang}
              onLinked={handleLinked}
              onBack={goBack}
            />
          </FadeIn>
        </SafeAreaView>
      </ThemeContext.Provider>
    );
  }

  return (
    <ThemeContext.Provider value={activeTheme}>
      <SafeAreaView style={[styles.container, { backgroundColor: activeTheme.colors.background }]}>
        <StatusBar style={isDark ? "light" : "dark"} />
        <FadeIn key={screenKey}>
        {settingsOpen && mode !== null ? (
          <SettingsScreen
            mode={mode}
            lang={lang}
            onLangChange={chooseLang}
            apiBaseUrl={API_BASE_URL}
            linked={token !== null}
            displayName={serverDisplayName}
            onDisplayNameChange={handleDisplayNameChange}
            deviceId={deviceId}
            onLinked={handleLinked}
            onUnlink={handleUnlink}
            onSwitchMode={chooseMode}
            onBack={goBack}
            themeChoice={themeChoice}
            onThemeChoice={chooseTheme}
          />
        ) : mode === null ? (
          <ModePickerScreen onChoose={chooseMode} />
        ) : mode === "parent" ? (
          route === "home" ? (
            <HomeScreen
              lang={lang}
              linked={token !== null}
              onLangChange={chooseLang}
              onHelp={() => navigate("parent-session")}
              onShowPairing={() => navigate("parent-pairing")}
              onOpenSettings={() => navigate("settings")}
            />
          ) : route === "pairing" ? (
            <PairingScreen
              mode="parent"
              lang={lang}
              onLinked={handleLinked}
              onBack={goBack}
            />
          ) : (
            <SessionScreen
              lang={lang}
              onEnd={goBack}
              onShowPairing={() => navigate("parent-pairing")}
            />
          )
        ) : (
          <ChildHomeScreen
            linked={token !== null}
            onLinked={handleLinked}
            onOpenSettings={() => navigate("settings")}
            onSwitchToParent={() => chooseMode("parent")}
          />
        )}
        </FadeIn>
      </SafeAreaView>
    </ThemeContext.Provider>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  loading: { alignItems: "center", justifyContent: "center" },
});
