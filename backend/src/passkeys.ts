// Passkeys (WebAuthn) — server side.
//
// Libraries (verified from the installed packages, 2026-12-05):
//   - @simplewebauthn/server 14.1.0 — generateRegistrationOptions,
//     verifyRegistrationResponse (registrationInfo.credential: { id,
//     publicKey: Uint8Array, counter, transports }), generateAuthenticationOptions,
//     verifyAuthenticationResponse. `userID` must be a Uint8Array.
//   - @simplewebauthn/browser 14.0.0 (web client) and react-native-passkeys
//     0.4.2 (native client, create/get take the same options JSON).
//   - The @oportet/passkeys 0.5.6 fork was NOT used: it requires iOS 26+
//     and Android 15+ with Google Play services, which would exclude
//     phones the parents actually own. react-native-passkeys 0.4.2 needs
//     only iOS 15+ / Android API 28+.
//
// Design (see docs/architecture.md):
//   - First-time setup = the existing pairing code links parent and child;
//     during that same setup each device creates a passkey (Settings, or
//     the offer right after linking). Day-to-day login = one passkey tap.
//   - NO BIOMETRICS REQUIRED: userVerification is "preferred" — the phone's
//     own lock (fingerprint / face OR device PIN / pattern / password)
//     satisfies it. A phone with NO screen lock set cannot create a
//     passkey at all; the app explains that and offers the PIN /
//     pairing-code path instead of failing silently.
//   - The server stores ONLY the public key + credential ID per family
//     member — never a private key, never a secret. A passkey ceremony
//     yields an auth-session token (see AuthSession below) the same way
//     the pairing claim yields the family token.
//   - Challenges live in memory only (Map, 5-minute TTL, single-use).
//     A backend restart invalidates an in-flight ceremony; the app just
//     starts a new one. Challenges are never persisted.
//
// RP ID / origins:
//   - RP_ID env wins. Otherwise on Azure (WEBSITE_SITE_NAME set) the live
//     web domain seniorhelper-kid-web.azurewebsites.net; locally
//     "localhost" (allowed for local testing).
//   - RP_ORIGINS env (comma-separated) wins. Otherwise https://<rpId>,
//     plus http://localhost:8081/19006/8080 for local dev when rpId is
//     localhost. The browser's origin MUST be in this list or verification
//     fails — that is the single most common first-passkey failure.
import { randomBytes, createHash, timingSafeEqual } from "node:crypto";

export const RP_NAME = "SeniorHelper";

export function getRpId(): string {
  const env = process.env.RP_ID?.trim();
  if (env) return env;
  if (process.env.WEBSITE_SITE_NAME) return "seniorhelper-kid-web.azurewebsites.net";
  return "localhost";
}

export function getExpectedOrigins(): string[] {
  const env = process.env.RP_ORIGINS?.trim();
  if (env) return env.split(",").map((s) => s.trim()).filter(Boolean);
  const rpId = getRpId();
  if (rpId === "localhost") {
    return ["http://localhost:8081", "http://localhost:19006", "http://localhost:8080"];
  }
  return [`https://${rpId}`];
}

// --- Session expiry ---------------------------------------------------------
// Auth-session tokens (from a passkey login) live 30 days. On expiry the
// app prompts one passkey tap to re-authenticate — the token is
// time-limited, not a permanent credential. The original family token
// from pairing gets the same 30-day expiry (see index.ts migration:
// families stored without one get now + 30 days on first boot after
// this build, so already-linked families keep working untouched).
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export function sessionExpiryFrom(nowMs: number = Date.now()): string {
  return new Date(nowMs + SESSION_TTL_MS).toISOString();
}

// --- Stored passkey credential (passkeys.json) ------------------------------
// ONLY the public key + credential ID are stored. The private key never
// leaves the device's authenticator / OS password manager.
export type PasskeyCredential = {
  /** base64url credential ID (also the lookup key). */
  id: string;
  familyId: string;
  role: "parent" | "child";
  displayName?: string;
  /** base64url of the credential's public key bytes. */
  publicKey: string;
  counter: number;
  transports?: string[];
  deviceType?: string;
  backedUp?: boolean;
  createdAt: string;
  lastUsedAt?: string;
};

export function passkeyPublic(cred: PasskeyCredential) {
  return {
    id: cred.id,
    role: cred.role,
    displayName: cred.displayName,
    deviceType: cred.deviceType,
    backedUp: cred.backedUp,
    createdAt: cred.createdAt,
    lastUsedAt: cred.lastUsedAt,
  };
}

// --- Auth session (auth-sessions.json) --------------------------------------
// One row per passkey login (and, in future, per device). The raw token is
// returned once at login and only its SHA-256 hash is stored — same rule
// as the family token. requireFamily accepts either the family token or
// a non-expired auth-session token, so a passkey login on one device
// never logs out the other side of the family.
export type AuthSession = {
  tokenHash: string;
  familyId: string;
  role: "parent" | "child";
  displayName?: string;
  authMethod: "passkey" | "pairing";
  createdAt: string;
  expiresAt: string;
  lastUsedAt: string;
};

// --- Challenges (memory only, 5-minute TTL, single-use) --------------------
export type ChallengePurpose = "register" | "authenticate";

type ChallengeEntry = {
  challenge: string;
  purpose: ChallengePurpose;
  familyId?: string;
  expiresAt: number;
};

const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const challenges = new Map<string, ChallengeEntry>();

function purgeExpiredChallenges(): void {
  const now = Date.now();
  for (const [id, entry] of challenges) {
    if (now > entry.expiresAt) challenges.delete(id);
  }
}

/** Issue a challenge; returns the id the client echoes back at verify time. */
export function issueChallenge(
  purpose: ChallengePurpose,
  familyId?: string,
): { id: string; challenge: string } {
  purgeExpiredChallenges();
  const id = randomBytes(16).toString("hex");
  const challenge = randomBytes(32).toString("base64url");
  challenges.set(id, {
    challenge,
    purpose,
    familyId,
    expiresAt: Date.now() + CHALLENGE_TTL_MS,
  });
  return { id, challenge };
}

/**
 * Consume a challenge (single-use). Returns the challenge string, or null
 * when the id is unknown, expired, for the wrong purpose, or (for
 * registration) for a different family.
 */
export function consumeChallenge(
  id: unknown,
  purpose: ChallengePurpose,
  familyId?: string,
): string | null {
  if (typeof id !== "string") return null;
  const entry = challenges.get(id);
  if (!entry) return null;
  challenges.delete(id);
  if (entry.purpose !== purpose) return null;
  if (Date.now() > entry.expiresAt) return null;
  if (purpose === "register" && entry.familyId !== familyId) return null;
  return entry.challenge;
}

// --- App PIN hashing --------------------------------------------------------
// A 4-digit app PIN is stored ONLY as SHA-256(salt + ":" + pin) with a
// per-device random salt — never plaintext, never in logs, never
// returned by any API. (A 4-digit PIN is a soft gate against a casual
// snoop on an unlocked phone, not a password; verify is throttled to
// 5 failures per device per 15 minutes — see index.ts.)
export function newPinSalt(): string {
  return randomBytes(16).toString("hex");
}

export function hashPin(pin: string, salt: string): string {
  return createHash("sha256").update(`${salt}:${pin}`).digest("hex");
}

/** Constant-time comparison of two hex digests. */
export function pinHashesEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}
