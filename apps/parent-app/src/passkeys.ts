// Passkeys (WebAuthn) — app side.
//
// Two clients, one ceremony shape (the server issues the same options JSON
// to both; only the device-side call differs):
//   - Web: @simplewebauthn/browser 14.0.0 — startRegistration /
//     startAuthentication, browserSupportsWebAuthn,
//     platformAuthenticatorIsAvailable. BUILD NOW: the RP ID is the live
//     Azure web domain (seniorhelper-kid-web.azurewebsites.net; localhost
//     for local dev) and browser platform authenticators work there.
//   - Native: react-native-passkeys 0.4.2 — create() / get() take the same
//     options JSON. Loaded with a dynamic import so the web bundle never
//     evaluates the native module. PREPARED, NOT VERIFIED: native passkeys
//     need an EAS dev build (not Expo Go) + the user's free Expo account
//     + a physical device; see docs/mvp.md for the exact unblocker.
//     The @oportet/passkeys 0.5.6 fork was NOT used: it requires iOS 26+
//     and Android 15+, which would exclude phones parents actually own.
//
// NO BIOMETRICS REQUIRED: WebAuthn user verification is the phone's own
// lock — fingerprint / face OR device PIN / pattern / password
// (userVerification: "preferred" server-side). If a phone has NO screen
// lock set, passkey creation fails — the app says so plainly and offers
// the app PIN / pairing-code path instead of failing silently. Support is
// detected at runtime; login options that cannot work on this device are
// never shown.
//
// Fallback chain (a parent must NEVER be locked out):
//   passkey -> optional 4-digit app PIN (Settings) -> fresh pairing code
//   from the other side (the recovery path, unchanged).
import { Platform } from "react-native";
import {
  browserSupportsWebAuthn,
  platformAuthenticatorIsAvailable,
  startAuthentication,
  startRegistration,
} from "@simplewebauthn/browser";
import { api, type PasskeyAuthResult } from "./api/client";

export type PasskeySupport = {
  /** True when this device can do a passkey ceremony at all. */
  supported: boolean;
  /** True when the device has a built-in (platform) authenticator. */
  platformAuthenticator: boolean;
  /** Human-readable reason when supported is false (null when supported). */
  reason: string | null;
};

type RegisterResult = { ok: true } | { ok: false; error: string; cancelled?: boolean };
type LoginResult =
  | { ok: true; result: PasskeyAuthResult }
  | { ok: false; error: string; cancelled?: boolean };

type NativePasskeysModule = {
  isSupported: () => boolean;
  create: (request: Record<string, unknown>) => Promise<Record<string, unknown> | null>;
  get: (request: Record<string, unknown>) => Promise<Record<string, unknown> | null>;
};

let nativeModulePromise: Promise<NativePasskeysModule | null> | null = null;

function loadNativePasskeys(): Promise<NativePasskeysModule | null> {
  if (!nativeModulePromise) {
    nativeModulePromise = import("react-native-passkeys")
      .then((mod) => mod as unknown as NativePasskeysModule)
      .catch(() => null);
  }
  return nativeModulePromise;
}

/** Detect passkey support on this device. Never throws. */
export async function getPasskeySupport(): Promise<PasskeySupport> {
  if (Platform.OS === "web") {
    try {
      if (!browserSupportsWebAuthn()) {
        return {
          supported: false,
          platformAuthenticator: false,
          reason: "This browser doesn't support passkeys. Use your family code to log in.",
        };
      }
      const platformAuthenticator = await platformAuthenticatorIsAvailable().catch(() => false);
      if (!platformAuthenticator) {
        return {
          supported: false,
          platformAuthenticator: false,
          reason:
            "This device has no built-in passkey support. Use your family code to log in.",
        };
      }
      return { supported: true, platformAuthenticator: true, reason: null };
    } catch {
      return {
        supported: false,
        platformAuthenticator: false,
        reason: "Passkeys couldn't be checked on this device. Use your family code to log in.",
      };
    }
  }
  // Native: react-native-passkeys. In Expo Go the native module is absent
  // (dynamic import resolves but isSupported() is false) — that is
  // expected until the EAS dev build lands.
  try {
    const mod = await loadNativePasskeys();
    if (!mod || !mod.isSupported()) {
      return {
        supported: false,
        platformAuthenticator: false,
        reason:
          "Passkeys need the installed app (EAS build) — not available in Expo Go yet. Use your family code to log in.",
      };
    }
    return { supported: true, platformAuthenticator: true, reason: null };
  } catch {
    return {
      supported: false,
      platformAuthenticator: false,
      reason: "Passkeys couldn't be checked on this device. Use your family code to log in.",
    };
  }
}

const NO_LOCK_HINT =
  "If your phone has no screen lock (PIN, pattern, fingerprint or face), set one first — a passkey needs it. Or use your family code instead.";

function friendlyError(
  error: unknown,
  fallback: string,
): { error: string; cancelled?: boolean } {
  if (error instanceof Error) {
    // Cancel / timeout is the one case the UI treats quietly (no scary
    // error, just back to login). A missing screen lock also surfaces
    // as NotAllowedError on most browsers, so the hint covers both.
    if (
      error.name === "NotAllowedError" ||
      /cancel|abort|not allowed|timed out/i.test(error.message)
    ) {
      return { error: "Passkey cancelled.", cancelled: true };
    }
    if (error.name === "SecurityError") {
      return { error: "Passkeys need a secure page (https or localhost). Try your family code instead." };
    }
  }
  return { error: fallback };
}

type CeremonyOptions = Record<string, unknown> & { challengeId: string };

function stripChallengeId(options: CeremonyOptions): Record<string, unknown> {
  const { challengeId: _challengeId, ...rest } = options;
  return rest;
}

/** Create a passkey on this device for the linked family + role. */
export async function registerPasskey(
  role: "parent" | "child",
  displayName?: string,
): Promise<RegisterResult> {
  let options: CeremonyOptions;
  try {
    options = await api.passkeyRegisterOptions(role, displayName);
  } catch {
    return { ok: false, error: "Couldn't reach the server. Check your connection and try again." };
  }
  try {
    let response: unknown;
    if (Platform.OS === "web") {
      response = await startRegistration({
        optionsJSON: stripChallengeId(options) as never,
      });
    } else {
      const mod = await loadNativePasskeys();
      if (!mod) return { ok: false, error: "Passkeys aren't available on this device yet." };
      response = await mod.create(stripChallengeId(options));
      if (!response) return { ok: false, error: "Passkey cancelled.", cancelled: true };
    }
    await api.passkeyRegisterVerify(role, displayName, options.challengeId, response);
    return { ok: true };
  } catch (e) {
    return {
      ok: false,
      ...friendlyError(e, `Couldn't create the passkey. ${NO_LOCK_HINT}`),
    };
  }
}

/** Log in with a passkey (usernameless — the device picks the credential). */
export async function loginWithPasskey(): Promise<LoginResult> {
  let options: CeremonyOptions;
  try {
    options = await api.passkeyAuthOptions();
  } catch {
    return { ok: false, error: "Couldn't reach the server. Check your connection and try again." };
  }
  try {
    let response: unknown;
    if (Platform.OS === "web") {
      response = await startAuthentication({
        optionsJSON: stripChallengeId(options) as never,
      });
    } else {
      const mod = await loadNativePasskeys();
      if (!mod) return { ok: false, error: "Passkeys aren't available on this device yet." };
      response = await mod.get(stripChallengeId(options));
      if (!response) return { ok: false, error: "Passkey cancelled.", cancelled: true };
    }
    const result = await api.passkeyAuthVerify(options.challengeId, response);
    return { ok: true, result };
  } catch (e) {
    // A 401 from verify means "unknown credential" — the device holds no
    // passkey for this family. Say so plainly; never log the user out
    // (the client only calls this when logged out anyway).
    if (e instanceof Error && /401/.test(e.message)) {
      return {
        ok: false,
        error: "No passkey for this family on this device. Use your family code instead.",
      };
    }
    return {
      ok: false,
      ...friendlyError(e, "Passkey sign-in didn't work. Try your family code instead."),
    };
  }
}
