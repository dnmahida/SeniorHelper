import "dotenv/config";
import Fastify, { type FastifyReply, type FastifyRequest } from "fastify";
import cors from "@fastify/cors";
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
  type WebAuthnCredential,
} from "@simplewebauthn/server";
import {
  consumeChallenge,
  getExpectedOrigins,
  getRpId,
  hashPin,
  issueChallenge,
  newPinSalt,
  passkeyPublic,
  pinHashesEqual,
  sessionExpiryFrom,
  RP_NAME,
  type AuthSession,
  type PasskeyCredential,
} from "./passkeys.js";
import { JsonStore } from "./store.js";
import { createDispatcher, getAlertsStatus } from "./alerts.js";

const app = Fastify({ logger: true });
await app.register(cors, { origin: true });

// ===========================================================================
// Vault encryption (AES-256-GCM)
// ---------------------------------------------------------------------------
// Key comes from VAULT_ENCRYPTION_KEY:
//   - 64 hex chars (32 bytes) -> used directly (generate: openssl rand -hex 32)
//   - any other string       -> SHA-256 of the string (documented, deterministic)
//   - unset                  -> dev-only fallback key + a LOUD startup warning.
//     The server still starts so local dev works, but the fallback key is
//     public knowledge — the deploy step MUST set a real VAULT_ENCRYPTION_KEY
//     as an Azure app setting. See docs/mvp.md.
// Passwords are encrypted before storage and decrypted only when served to
// the family that owns them (GET /api/vault/:id/reveal).
// ===========================================================================
const DEV_FALLBACK_KEY_MATERIAL = "seniorhelper-dev-only-fallback-key-NOT-FOR-PRODUCTION";

function loadVaultKey(): Buffer {
  const raw = process.env.VAULT_ENCRYPTION_KEY;
  if (raw && raw.trim()) {
    if (/^[0-9a-fA-F]{64}$/.test(raw.trim())) {
      return Buffer.from(raw.trim(), "hex");
    }
    return createHash("sha256").update(raw).digest();
  }
  app.log.warn(
    "[SECURITY] VAULT_ENCRYPTION_KEY is NOT set — using a dev-only fallback key. " +
      "Vault passwords are NOT securely encrypted. Set a real VAULT_ENCRYPTION_KEY " +
      "as an Azure app setting before any real passwords are stored.",
  );
  return createHash("sha256").update(DEV_FALLBACK_KEY_MATERIAL).digest();
}

const VAULT_KEY = loadVaultKey();

function encryptSecret(plaintext: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", VAULT_KEY, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  // iv:tag:ciphertext, base64 — one opaque string, easy to store.
  return `${iv.toString("base64")}:${tag.toString("base64")}:${ciphertext.toString("base64")}`;
}

function decryptSecret(blob: string): string {
  const [ivB64, tagB64, cipherB64] = blob.split(":");
  if (!ivB64 || !tagB64 || !cipherB64) throw new Error("malformed encrypted value");
  const decipher = createDecipheriv(
    "aes-256-gcm",
    VAULT_KEY,
    Buffer.from(ivB64, "base64"),
  );
  decipher.setAuthTag(Buffer.from(tagB64, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(cipherB64, "base64")),
    decipher.final(),
  ]).toString("utf8");
}

// ===========================================================================
// Persistent storage (JSON files — see src/store.ts)
// ---------------------------------------------------------------------------
// Collections live on disk (one file per collection) and are loaded into
// memory at startup; every mutation is written back synchronously before
// the response is sent, so a restart never loses a just-created
// family / pairing / session / vault entry / push token. Vault passwords
// are stored ONLY as AES-256-GCM blobs (passwordEnc) — the plaintext is
// never written to disk.
// Pairing codes still expire after 15 minutes, and expired pairings are
// purged on load so they can never resurrect after a restart.
// ===========================================================================
const store = new JsonStore();

// --- Token hashing ----------------------------------------------------------
// Family Bearer tokens are NEVER stored in plaintext — not in memory maps
// keyed by the raw token, and never on disk. What is persisted is the
// SHA-256 hex digest (`tokenHash`); the raw token exists only in memory at
// creation/claim time and is returned once, in the claim response (and to
// the parent side via the pairing-status poll, from the in-memory pairing
// record — see below). A stolen data file hands an attacker nothing usable:
// a hash cannot be presented as a Bearer token, and it cannot be reversed.
// Auth hashes the presented token and compares digests.
function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

type Family = {
  id: string;
  tokenHash: string;
  createdAt: string;
  /** Family (pairing) tokens expire 30 days after creation / migration —
      see passkeys.ts SESSION_TTL_MS. Families stored before this build
      get now + 30 days on first load (grace migration, never a logout). */
  expiresAt?: string;
};

type Pairing = {
  code: string;
  expiresAt: number;
  used: boolean;
  familyId?: string;
  /** Raw token — MEMORY ONLY. Never written to disk: persistAll() strips it
      (see toPairingRecord). After a restart this is gone, so the
      pairing-status endpoint can no longer hand the token to the parent —
      the parent polls every few seconds and will already hold it. */
  token?: string;
};

// What a pairing looks like on disk: everything except the raw token.
type PairingRecord = {
  code: string;
  expiresAt: number;
  used: boolean;
  familyId?: string;
};

function toPairingRecord(p: Pairing): PairingRecord {
  return {
    code: p.code,
    expiresAt: p.expiresAt,
    used: p.used,
    ...(p.familyId ? { familyId: p.familyId } : {}),
  };
}

const PAIRING_TTL_MS = 15 * 60 * 1000;

// --- Load collections from disk -------------------------------------------
// familiesByTokenHash stays a Map at runtime (fast lookup by token hash);
// pairingsByCode stays a Map keyed by code;
// vaultEntries / sessions / pushTokens stay arrays (insertion order).
const familiesByTokenHash = new Map<string, Family>(
  store
    .loadCollection<Family[]>("families", [])
    // Skip any record without a hash (e.g. a pre-hashing file, if one
    // somehow exists) — it can never authenticate.
    .filter((f) => typeof f.tokenHash === "string" && f.tokenHash.length > 0)
    .map((f) => [f.tokenHash, f]),
);
const pairingsByCode = new Map<string, Pairing>(
  store
    .loadCollection<PairingRecord[]>("pairings", [])
    // Expired pairings never resurrect: drop them on load.
    .filter((p) => Date.now() <= p.expiresAt)
    .map((p) => [p.code, p]),
);
const vaultEntries: VaultEntry[] = store.loadCollection<VaultEntry[]>("vault", []);
const sessions: Session[] = store.loadCollection<Session[]>("sessions", []);
const pushTokens: PushTokenEntry[] = store.loadCollection<PushTokenEntry[]>(
  "push-tokens",
  [],
);
// --- Login collections (passkeys / auth sessions / settings / device PINs) -
// See src/passkeys.ts and docs/architecture.md. All four are plain JSON
// collections in the same store — no store changes needed.
const passkeyCredentials: PasskeyCredential[] = store.loadCollection<
  PasskeyCredential[]
>("passkeys", []);
const authSessions: AuthSession[] = store.loadCollection<AuthSession[]>(
  "auth-sessions",
  [],
);
const settingsRows: FamilySettings[] = store.loadCollection<FamilySettings[]>(
  "settings",
  [],
);
const devicePins: DevicePin[] = store.loadCollection<DevicePin[]>(
  "device-pins",
  [],
);

// Migration: families stored before session expiry existed have no
// expiresAt — give them now + 30 days (grace, never a silent logout).
// Families created from now on get createdAt + 30 days at claim time.
for (const family of familiesByTokenHash.values()) {
  if (!family.expiresAt) {
    family.expiresAt = sessionExpiryFrom();
  }
}
// Expired auth sessions are NOT purged on load: requireFamily must be
// able to tell an expired session (401 session_expired — "tap your
// passkey again") from an unknown token (401 unauthorized). Expired
// rows are removed when requireFamily sees one, and when a new auth
// session is created for the family.

/** Write every collection back to disk (atomic per file). Called after each
    mutation, before the response is sent. Raw tokens are never persisted:
    families store only tokenHash, pairings are stripped via toPairingRecord,
    auth sessions store only tokenHash, PINs store only salt + hash. */
function persistAll(): void {
  store.saveCollection("families", [...familiesByTokenHash.values()]);
  store.saveCollection(
    "pairings",
    [...pairingsByCode.values()].map(toPairingRecord),
  );
  store.saveCollection("vault", vaultEntries);
  store.saveCollection("sessions", sessions);
  store.saveCollection("push-tokens", pushTokens);
  store.saveCollection("passkeys", passkeyCredentials);
  store.saveCollection("auth-sessions", authSessions);
  store.saveCollection("settings", settingsRows);
  store.saveCollection("device-pins", devicePins);
}

// --- Settings + device PIN types -------------------------------------------
// Settings are per family + role (parent/child). `alertChannels` is the
// schema the alerts dispatcher consumes (see src/alerts.ts): push goes
// via Expo, email via Resend, WhatsApp via Meta's Cloud API — each
// gated on its toggle AND on the contact below being on file.
// The email address / WhatsApp number are the family's OWN contacts
// (returned by GET /api/settings to the owning family only); the
// provider keys themselves live in env vars and are never stored here.
export type FamilySettings = {
  familyId: string;
  role: "parent" | "child";
  theme: "light" | "dark" | "system";
  language: "en" | "gu" | "hi";
  notificationsEnabled: boolean;
  alertChannels: { push: boolean; whatsapp: boolean; email: boolean };
  /** Where email alerts go (the role's own address). Empty = unset. */
  emailAddress?: string;
  /** Where WhatsApp alerts go, E.164 (e.g. +919876543210). Empty = unset. */
  whatsappNumber?: string;
  displayName?: string;
  updatedAt: string;
};

export type DevicePin = {
  familyId: string;
  role: "parent" | "child";
  deviceId: string;
  salt: string;
  pinHash: string;
  createdAt: string;
  updatedAt: string;
};

const DEFAULT_SETTINGS: Omit<FamilySettings, "familyId" | "role" | "updatedAt"> = {
  theme: "dark",
  language: "en",
  notificationsEnabled: true,
  alertChannels: { push: true, whatsapp: false, email: false },
};

function settingsPublic(
  row: FamilySettings,
  pinSet?: boolean,
): FamilySettings & { stored: boolean; pinSet?: boolean } {
  return { ...row, stored: true, ...(pinSet !== undefined ? { pinSet } : {}) };
}

function findSettings(familyId: string, role: "parent" | "child"): FamilySettings | undefined {
  return settingsRows.find((s) => s.familyId === familyId && s.role === role);
}

function isValidRole(value: unknown): value is "parent" | "child" {
  return value === "parent" || value === "child";
}

// Persist once at startup so an expired-pairing purge (or a first run that
// created the data dir) is reflected on disk immediately.
persistAll();
app.log.info(`[store] data directory: ${store.dir}`);

// ===========================================================================
// Families & pairing
// ---------------------------------------------------------------------------
// Pairing flow:
//   1. Parent app: POST /api/pairings -> { code, expiresAt }.
//      Shows the big 6-digit code on screen.
//   2. Kid app:   POST /api/pairings/claim { code } -> { familyId, token }.
//      Code is single-use and expires after 15 minutes.
//   3. Parent app polls GET /api/pairings/:code until status === "claimed",
//      then reads the same token from the response and stores it.
// Both sides then call the API with `Authorization: Bearer <token>` (or the
// X-Family-Token header). A family sees ONLY its own sessions and vault.
// Re-pairing creates a NEW family; old sessions/vault entries do not carry
// over. That is an accepted MVP limitation — see docs/mvp.md.
// ===========================================================================
function newPairingCode(): string {
  // 6 digits, no leading zero so it reads cleanly on a big screen.
  for (let attempt = 0; attempt < 10; attempt++) {
    const code = String(100000 + Math.floor(Math.random() * 900000));
    const existing = pairingsByCode.get(code);
    if (!existing || existing.used || Date.now() > existing.expiresAt) return code;
  }
  return String(100000 + Math.floor(Math.random() * 900000));
}

declare module "fastify" {
  interface FastifyRequest {
    family?: Family;
    /** Role of the device that authenticated (from its passkey credential). */
    authRole?: "parent" | "child";
    authMethod?: "passkey" | "pairing";
  }
}

/**
 * Rejects the request with 401 unless a valid, non-expired token is
 * present — either the family token from pairing, or an auth-session
 * token from a passkey login. An expired token gets 401 with
 * error "session_expired" (not the generic message) so the app can
 * prompt one passkey tap instead of showing the full login screen.
 * Auth-session tokens never invalidate the family token or each other:
 * a passkey login on one device leaves the other side logged in.
 */
async function requireFamily(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  const auth = req.headers.authorization;
  const headerToken = req.headers["x-family-token"];
  const token =
    typeof auth === "string" && auth.startsWith("Bearer ")
      ? auth.slice("Bearer ".length).trim()
      : typeof headerToken === "string"
        ? headerToken.trim()
        : undefined;
  if (!token) {
    return reply.status(401).send({
      error: "unauthorized — link this device with a pairing code first",
    });
  }
  const tokenHash = hashToken(token);
  const family = familiesByTokenHash.get(tokenHash);
  if (family) {
    if (family.expiresAt && Date.now() > new Date(family.expiresAt).getTime()) {
      return reply.status(401).send({
        error: "session_expired — sign in again with a passkey or family code",
      });
    }
    req.family = family;
    req.authMethod = "pairing";
    return;
  }
  const authSessionIndex = authSessions.findIndex((s) => s.tokenHash === tokenHash);
  const authSession = authSessionIndex >= 0 ? authSessions[authSessionIndex] : undefined;
  if (authSession) {
    if (Date.now() > new Date(authSession.expiresAt).getTime()) {
      // Expired: drop the row so it can never be replayed, and tell the
      // app it expired (not "unknown") so it prompts one passkey tap.
      authSessions.splice(authSessionIndex, 1);
      persistAll();
      return reply.status(401).send({
        error: "session_expired — sign in again with a passkey or family code",
      });
    }
    const owner = [...familiesByTokenHash.values()].find(
      (f) => f.id === authSession.familyId,
    );
    if (!owner) {
      return reply.status(401).send({
        error: "unauthorized — link this device with a pairing code first",
      });
    }
    req.family = owner;
    req.authRole = authSession.role;
    req.authMethod = authSession.authMethod;
    return;
  }
  return reply.status(401).send({
    error: "unauthorized — link this device with a pairing code first",
  });
}

// ---------------------------------------------------------------------------
// Health (public — no auth)
// ---------------------------------------------------------------------------
app.get("/health", async () => ({ ok: true }));

// ---------------------------------------------------------------------------
// Pairing endpoints (public — the code itself is the secret)
// ---------------------------------------------------------------------------
app.post("/api/pairings", async (_req, reply) => {
  const code = newPairingCode();
  const pairing: Pairing = {
    code,
    expiresAt: Date.now() + PAIRING_TTL_MS,
    used: false,
  };
  pairingsByCode.set(code, pairing);
  persistAll();
  return reply.status(201).send({
    code,
    expiresAt: new Date(pairing.expiresAt).toISOString(),
  });
});

app.get<{ Params: { code: string } }>("/api/pairings/:code", async (req, reply) => {
  const pairing = pairingsByCode.get(req.params.code);
  if (!pairing || Date.now() > pairing.expiresAt) {
    return reply.status(404).send({ error: "code not found or expired" });
  }
  // NOTE: do NOT gate on pairing.token here — it lives in memory only and
  // is gone after a restart, while used/familyId survive on disk. A claimed
  // pairing must still report "claimed" after a restart (just without the
  // token, which the parent already holds by then).
  if (!pairing.used || !pairing.familyId) {
    return reply.send({ status: "pending" });
  }
  // Claimed: hand the token to the parent side, which holds the same code.
  // The record stays readable until expiry so the parent can pick it up.
  // Note: pairing.token lives in memory only. If the backend restarted
  // after the claim, the token is gone from memory and this returns
  // claimed + familyId without a token — the parent polls every few
  // seconds and will already hold it. (The persisted pairing record never
  // contains the raw token, only the family's tokenHash in families.json.)
  return reply.send({
    status: "claimed",
    familyId: pairing.familyId,
    ...(pairing.token ? { token: pairing.token } : {}),
  });
});

app.post<{ Body: { code?: unknown } }>("/api/pairings/claim", async (req, reply) => {
  const code = typeof req.body?.code === "string" ? req.body.code.trim() : "";
  if (!/^\d{6}$/.test(code)) {
    return reply.status(400).send({ error: "code must be 6 digits" });
  }
  const pairing = pairingsByCode.get(code);
  if (!pairing || Date.now() > pairing.expiresAt) {
    return reply.status(404).send({ error: "code not found or expired" });
  }
  if (pairing.used) {
    return reply.status(409).send({ error: "code already used" });
  }
  // The raw token is generated here, returned once in this response, and
  // kept only in the in-memory pairing record (for the parent-side poll).
  // What is persisted is its SHA-256 hash — never the raw token.
  const rawToken = randomBytes(24).toString("hex");
  const family: Family = {
    id: `fam_${randomBytes(8).toString("hex")}`,
    tokenHash: hashToken(rawToken),
    createdAt: new Date().toISOString(),
    expiresAt: sessionExpiryFrom(),
  };
  familiesByTokenHash.set(family.tokenHash, family);
  pairing.used = true;
  pairing.familyId = family.id;
  pairing.token = rawToken;
  persistAll();
  return reply.status(201).send({ familyId: family.id, token: rawToken });
});

// ---------------------------------------------------------------------------
// Passkeys (WebAuthn) — see src/passkeys.ts and docs/architecture.md
// ---------------------------------------------------------------------------
// Registration (authed — the device is already linked by pairing code):
//   POST /api/passkeys/register/options { role, displayName? }
//     -> { ...options, challengeId }  (challenge: memory-only, 5 min)
//   POST /api/passkeys/register/verify { role, displayName?, challengeId, response }
//     -> { ok: true, credentialId }   (only public key + id are stored)
// Login (public — usernameless/discoverable credentials):
//   POST /api/passkeys/authenticate/options {} -> { ...options, challengeId }
//   POST /api/passkeys/authenticate/verify { challengeId, response }
//     -> { familyId, token, role, displayName }
//     The token is a fresh 30-day auth-session token (hash only on disk).
//     A wrong-device / unknown credential is rejected with 401 and the
//     credential is never revealed as existing or not — same 401 either way.
//   GET  /api/passkeys (authed) — this family's credentials, metadata only.
//   DELETE /api/passkeys/:id (authed) — revoke one credential.
// userVerification is "preferred" on both ceremonies and
// requireUserVerification is false at verify time: the phone's own lock
// (fingerprint / face OR device PIN / pattern / password) satisfies it,
// and a device without user verification does not hard-fail.
// ---------------------------------------------------------------------------

function asRole(value: unknown): "parent" | "child" | undefined {
  return isValidRole(value) ? value : undefined;
}

function asDisplayName(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim().slice(0, 50);
  return trimmed || undefined;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

app.post<{
  Body: { role?: unknown; displayName?: unknown };
}>(
  "/api/passkeys/register/options",
  { preHandler: requireFamily },
  async (req, reply) => {
    const role = asRole(req.body?.role);
    if (!role) {
      return reply.status(400).send({ error: "role must be parent or child" });
    }
    const displayName = asDisplayName(req.body?.displayName) ?? role;
    const family = req.family!;
    const existing = passkeyCredentials.filter(
      (c) => c.familyId === family.id && c.role === role,
    );
    const { id: challengeId, challenge } = issueChallenge("register", family.id);
    const options = await generateRegistrationOptions({
      rpName: RP_NAME,
      rpID: getRpId(),
      userName: displayName,
      userID: new TextEncoder().encode(family.id),
      userDisplayName: displayName,
      // Pass OUR challenge in: the browser signs exactly this value, and
      // verify checks it against the same one from the challenge store.
      // (If the library generated its own, verify would always fail.)
      // NOTE: pass raw BYTES, not the base64url string — the library
      // UTF-8-encodes a string challenge and re-encodes it, which would
      // make options.challenge differ from the stored one.
      challenge: Buffer.from(challenge, "base64url"),
      attestationType: "none",
      excludeCredentials: existing.map((c) => ({
        id: c.id,
        transports: c.transports as ("usb" | "nfc" | "ble" | "internal" | "hybrid")[] | undefined,
      })),
      authenticatorSelection: {
        residentKey: "preferred",
        userVerification: "preferred",
      },
    });
    // The challenge in `options` is the one the browser must sign; the
    // challengeId is how the verify call finds it server-side.
    return { ...options, challengeId };
  },
);

app.post<{
  Body: { role?: unknown; displayName?: unknown; challengeId?: unknown; response?: unknown };
}>(
  "/api/passkeys/register/verify",
  { preHandler: requireFamily },
  async (req, reply) => {
    const role = asRole(req.body?.role);
    if (!role) {
      return reply.status(400).send({ error: "role must be parent or child" });
    }
    if (!isPlainObject(req.body?.response)) {
      return reply.status(400).send({ error: "response must be an object" });
    }
    const family = req.family!;
    const expectedChallenge = consumeChallenge(req.body.challengeId, "register", family.id);
    if (!expectedChallenge) {
      return reply
        .status(400)
        .send({ error: "challenge expired or invalid — start registration again" });
    }
    let verification;
    try {
      verification = await verifyRegistrationResponse({
        response: req.body.response as unknown as RegistrationResponseJSON,
        expectedChallenge,
        expectedOrigin: getExpectedOrigins(),
        expectedRPID: getRpId(),
        requireUserVerification: false,
      });
    } catch {
      return reply.status(400).send({ error: "registration response could not be verified" });
    }
    if (!verification.verified || !verification.registrationInfo) {
      return reply.status(400).send({ error: "registration could not be verified" });
    }
    const { credential, credentialDeviceType, credentialBackedUp } =
      verification.registrationInfo;
    const displayName = asDisplayName(req.body?.displayName);
    // Re-registering the same credential replaces it (same id, new counter).
    const existingIndex = passkeyCredentials.findIndex((c) => c.id === credential.id);
    const record: PasskeyCredential = {
      id: credential.id,
      familyId: family.id,
      role,
      displayName,
      publicKey: Buffer.from(credential.publicKey).toString("base64url"),
      counter: credential.counter,
      transports: credential.transports,
      deviceType: credentialDeviceType,
      backedUp: credentialBackedUp,
      createdAt:
        existingIndex >= 0
          ? passkeyCredentials[existingIndex].createdAt
          : new Date().toISOString(),
    };
    if (existingIndex >= 0) passkeyCredentials[existingIndex] = record;
    else passkeyCredentials.push(record);
    persistAll();
    return { ok: true, credentialId: credential.id };
  },
);

app.get("/api/passkeys", { preHandler: requireFamily }, async (req) => {
  return passkeyCredentials
    .filter((c) => c.familyId === req.family!.id)
    .map(passkeyPublic);
});

app.delete<{ Params: { id: string } }>(
  "/api/passkeys/:id",
  { preHandler: requireFamily },
  async (req, reply) => {
    const index = passkeyCredentials.findIndex(
      (c) => c.id === req.params.id && c.familyId === req.family!.id,
    );
    if (index < 0) {
      // Same 404 whether the credential doesn't exist or belongs to
      // another family — don't leak other families' credential ids.
      return reply.status(404).send({ error: "passkey not found" });
    }
    passkeyCredentials.splice(index, 1);
    persistAll();
    return { ok: true };
  },
);

app.post("/api/passkeys/authenticate/options", async () => {
  const { id: challengeId, challenge } = issueChallenge("authenticate");
  const options = await generateAuthenticationOptions({
    rpID: getRpId(),
    // Pass OUR challenge in as raw bytes (same reason as registration).
    challenge: Buffer.from(challenge, "base64url"),
    // allowCredentials left undefined: discoverable (usernameless) login —
    // the browser offers whichever passkey for this RP the device holds.
    userVerification: "preferred",
  });
  return { ...options, challengeId };
});

app.post<{
  Body: { challengeId?: unknown; response?: unknown };
}>("/api/passkeys/authenticate/verify", async (req, reply) => {
  if (!isPlainObject(req.body?.response) || typeof req.body.response.id !== "string") {
    return reply.status(400).send({ error: "response must be an object with an id" });
  }
  const expectedChallenge = consumeChallenge(req.body.challengeId, "authenticate");
  if (!expectedChallenge) {
    return reply
      .status(400)
      .send({ error: "challenge expired or invalid — start sign-in again" });
  }
  // Unknown credential id -> same 401 as a failed verification. Never
  // reveal whether a credential id exists.
  const responseBody = req.body.response as Record<string, unknown>;
  const credential = passkeyCredentials.find((c) => c.id === responseBody.id);
  if (!credential) {
    return reply.status(401).send({ error: "passkey not recognized on this device" });
  }
  const storedCredential: WebAuthnCredential = {
    id: credential.id,
    publicKey: Buffer.from(credential.publicKey, "base64url"),
    counter: credential.counter,
    transports: credential.transports,
  };
  let verification;
  try {
    verification = await verifyAuthenticationResponse({
      response: req.body.response as unknown as AuthenticationResponseJSON,
      expectedChallenge,
      expectedOrigin: getExpectedOrigins(),
      expectedRPID: getRpId(),
      credential: storedCredential,
      requireUserVerification: false,
    });
  } catch {
    return reply.status(401).send({ error: "passkey not recognized on this device" });
  }
  if (!verification.verified) {
    return reply.status(401).send({ error: "passkey not recognized on this device" });
  }
  const { newCounter } = verification.authenticationInfo;
  // Replay guard: a counter that went backwards (and is not 0, which some
  // authenticators report) means a possible cloned authenticator.
  if (newCounter !== 0 && newCounter <= credential.counter) {
    return reply.status(401).send({ error: "passkey not recognized on this device" });
  }
  credential.counter = newCounter;
  credential.lastUsedAt = new Date().toISOString();
  // Fresh 30-day session token — hash only on disk, raw token returned once.
  const rawToken = randomBytes(32).toString("hex");
  const now = new Date().toISOString();
  // Drop this family's expired sessions while we're here (bounded growth).
  for (let i = authSessions.length - 1; i >= 0; i--) {
    if (
      authSessions[i].familyId === credential.familyId &&
      Date.now() > new Date(authSessions[i].expiresAt).getTime()
    ) {
      authSessions.splice(i, 1);
    }
  }
  authSessions.push({
    tokenHash: hashToken(rawToken),
    familyId: credential.familyId,
    role: credential.role,
    displayName: credential.displayName,
    authMethod: "passkey",
    createdAt: now,
    expiresAt: sessionExpiryFrom(),
    lastUsedAt: now,
  });
  persistAll();
  return {
    familyId: credential.familyId,
    token: rawToken,
    role: credential.role,
    displayName: credential.displayName,
  };
});

// ---------------------------------------------------------------------------
// Server-saved settings (per family + role) — see docs/architecture.md
// ---------------------------------------------------------------------------
//   GET   /api/settings?role=parent|child[&deviceId=...]
//     -> { theme, language, notificationsEnabled, alertChannels,
//          displayName?, stored, pinSet }
//     `stored` is false when this role has never saved settings — the app
//     uses it for migration: first launch after this build uploads the
//     device's local theme/language once; afterwards the server wins.
//     `pinSet` is a per-device boolean (only when deviceId is given).
//     The PIN hash is NEVER in this response (it lives in device-pins).
//   PATCH /api/settings { role, theme?, language?, notificationsEnabled?,
//                         alertChannels?, displayName?, emailAddress?,
//                         whatsappNumber? }
//     -> the merged settings. Validates every enum; unknown fields ignored.
//     emailAddress / whatsappNumber are the role's own alert contacts:
//     "" (or null) clears them; an invalid email / non-E.164 number is 400.
// AsyncStorage stays only as the offline cache — the server is the source
// of truth and the app loads from it on launch, saving on every change.
// ---------------------------------------------------------------------------
//   GET /api/alerts/status (public, no auth — returns booleans only,
//   never any key or contact):
//     -> { email, whatsapp, push } — whether each alert provider is
//        configured on this server. The app shows a plain-language
//        "not set up yet" line per channel from this.
// ---------------------------------------------------------------------------
app.get<{
  Querystring: { role?: string; deviceId?: string };
}>("/api/settings", { preHandler: requireFamily }, async (req) => {
  const role = asRole(req.query.role) ?? req.authRole ?? "parent";
  const row = findSettings(req.family!.id, role);
  const deviceId = typeof req.query.deviceId === "string" ? req.query.deviceId : undefined;
  const pinSet = deviceId
    ? devicePins.some(
        (p) => p.familyId === req.family!.id && p.deviceId === deviceId,
      )
    : false;
  if (!row) {
    return {
      ...DEFAULT_SETTINGS,
      familyId: req.family!.id,
      role,
      stored: false,
      pinSet,
    };
  }
  return settingsPublic(row, pinSet);
});

app.patch<{
  Body: {
    role?: unknown;
    theme?: unknown;
    language?: unknown;
    notificationsEnabled?: unknown;
    alertChannels?: unknown;
    emailAddress?: unknown;
    whatsappNumber?: unknown;
    displayName?: unknown;
  };
}>("/api/settings", { preHandler: requireFamily }, async (req, reply) => {
  const role = asRole(req.body?.role) ?? req.authRole;
  if (!role) {
    return reply.status(400).send({ error: "role must be parent or child" });
  }
  const body = req.body ?? {};
  const patch: Partial<FamilySettings> = {};
  if (body.theme !== undefined) {
    if (body.theme !== "light" && body.theme !== "dark" && body.theme !== "system") {
      return reply.status(400).send({ error: "theme must be light, dark or system" });
    }
    patch.theme = body.theme;
  }
  if (body.language !== undefined) {
    if (body.language !== "en" && body.language !== "gu" && body.language !== "hi") {
      return reply.status(400).send({ error: "language must be en, gu or hi" });
    }
    patch.language = body.language;
  }
  if (body.notificationsEnabled !== undefined) {
    if (typeof body.notificationsEnabled !== "boolean") {
      return reply.status(400).send({ error: "notificationsEnabled must be a boolean" });
    }
    patch.notificationsEnabled = body.notificationsEnabled;
  }
  if (body.alertChannels !== undefined) {
    if (!isPlainObject(body.alertChannels)) {
      return reply.status(400).send({ error: "alertChannels must be an object" });
    }
    const channels = body.alertChannels as Record<string, unknown>;
    // Merge with the stored channels (or defaults) so a partial PATCH
    // only changes the keys the caller sent.
    const existing = findSettings(req.family!.id, role);
    const next = { ...(existing?.alertChannels ?? DEFAULT_SETTINGS.alertChannels) };
    for (const key of ["push", "whatsapp", "email"] as const) {
      if (channels[key] !== undefined) {
        if (typeof channels[key] !== "boolean") {
          return reply
            .status(400)
            .send({ error: `alertChannels.${key} must be a boolean` });
        }
        next[key] = channels[key];
      }
    }
    patch.alertChannels = next;
  }
  if (body.emailAddress !== undefined) {
    if (body.emailAddress !== null && typeof body.emailAddress !== "string") {
      return reply.status(400).send({ error: "emailAddress must be a string" });
    }
    const address =
      typeof body.emailAddress === "string" ? body.emailAddress.trim().slice(0, 200) : "";
    if (address && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) {
      return reply.status(400).send({ error: "emailAddress must be a valid email address" });
    }
    // Empty string clears the address (same convention as displayName).
    patch.emailAddress = address || undefined;
  }
  if (body.whatsappNumber !== undefined) {
    if (body.whatsappNumber !== null && typeof body.whatsappNumber !== "string") {
      return reply.status(400).send({ error: "whatsappNumber must be a string" });
    }
    // Tolerate spaces / dashes / brackets typed by hand, then require
    // E.164 (+ country code, 8–15 digits after the +).
    const number =
      typeof body.whatsappNumber === "string"
        ? body.whatsappNumber.replace(/[\s\-()]/g, "")
        : "";
    if (number && !/^\+[1-9]\d{7,14}$/.test(number)) {
      return reply
        .status(400)
        .send({ error: "whatsappNumber must be in E.164 format, e.g. +919876543210" });
    }
    patch.whatsappNumber = number || undefined;
  }
  if (body.displayName !== undefined) {
    if (body.displayName !== null && typeof body.displayName !== "string") {
      return reply.status(400).send({ error: "displayName must be a string" });
    }
    patch.displayName =
      typeof body.displayName === "string" && body.displayName.trim()
        ? body.displayName.trim().slice(0, 50)
        : undefined;
  }
  const now = new Date().toISOString();
  const existing = findSettings(req.family!.id, role);
  if (existing) {
    Object.assign(existing, patch, { updatedAt: now });
    // Clearing a display name: PATCH { displayName: "" } means "remove it".
    if (body.displayName === "") delete existing.displayName;
    if (body.emailAddress === "" || body.emailAddress === null) {
      delete existing.emailAddress;
    }
    if (body.whatsappNumber === "" || body.whatsappNumber === null) {
      delete existing.whatsappNumber;
    }
    persistAll();
    return settingsPublic(existing);
  }
  const row: FamilySettings = {
    familyId: req.family!.id,
    role,
    ...DEFAULT_SETTINGS,
    ...patch,
    updatedAt: now,
  };
  settingsRows.push(row);
  persistAll();
  return settingsPublic(row);
});

// ---------------------------------------------------------------------------
// Alert provider status (public — booleans only, no secrets, no contacts)
// ---------------------------------------------------------------------------
app.get("/api/alerts/status", async () => getAlertsStatus());

// ---------------------------------------------------------------------------
// Optional 4-digit app PIN (per device) — see src/passkeys.ts
// ---------------------------------------------------------------------------
// Off by default. When set, the app asks for it on open. Only a salted
// SHA-256 hash is stored (device-pins.json) — never plaintext, never in
// logs, never returned by any API. Verify is throttled in memory: 5
// wrong tries per device per 15 minutes -> 429. The PIN is a soft gate
// for a casual snoop, not a password — the passkey + pairing code are
// the real recovery path and always work without it.
//   GET  /api/pin/status?deviceId=... -> { enabled }
//   POST /api/pin/set    { deviceId, pin } -> { ok: true }
//   POST /api/pin/verify { deviceId, pin } -> { ok: true } / 401 / 429
//   POST /api/pin/remove { deviceId, pin } -> { ok: true } (pin required)
// ---------------------------------------------------------------------------
const PIN_FAILURES = new Map<string, { count: number; resetAt: number }>();
const PIN_MAX_FAILURES = 5;
const PIN_FAILURE_WINDOW_MS = 15 * 60 * 1000;

function pinFailureKey(familyId: string, deviceId: string): string {
  return `${familyId}:${deviceId}`;
}

function pinIsThrottled(familyId: string, deviceId: string): boolean {
  const entry = PIN_FAILURES.get(pinFailureKey(familyId, deviceId));
  if (!entry) return false;
  if (Date.now() > entry.resetAt) {
    PIN_FAILURES.delete(pinFailureKey(familyId, deviceId));
    return false;
  }
  return entry.count >= PIN_MAX_FAILURES;
}

function pinRecordFailure(familyId: string, deviceId: string): void {
  const key = pinFailureKey(familyId, deviceId);
  const entry = PIN_FAILURES.get(key);
  if (!entry || Date.now() > entry.resetAt) {
    PIN_FAILURES.set(key, { count: 1, resetAt: Date.now() + PIN_FAILURE_WINDOW_MS });
  } else {
    entry.count += 1;
  }
}

function asDeviceId(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim().slice(0, 100);
  return trimmed || undefined;
}

function asPin(value: unknown): string | undefined {
  return typeof value === "string" && /^\d{4}$/.test(value) ? value : undefined;
}

app.get<{
  Querystring: { deviceId?: string };
}>("/api/pin/status", { preHandler: requireFamily }, async (req) => {
  const deviceId = asDeviceId(req.query.deviceId);
  if (!deviceId) return { enabled: false };
  return {
    enabled: devicePins.some(
      (p) => p.familyId === req.family!.id && p.deviceId === deviceId,
    ),
  };
});

app.post<{
  Body: { deviceId?: unknown; pin?: unknown };
}>("/api/pin/set", { preHandler: requireFamily }, async (req, reply) => {
  const deviceId = asDeviceId(req.body?.deviceId);
  const pin = asPin(req.body?.pin);
  if (!deviceId || !pin) {
    return reply.status(400).send({ error: "deviceId and a 4-digit pin are required" });
  }
  const role = req.authRole ?? "parent";
  const salt = newPinSalt();
  const now = new Date().toISOString();
  const existing = devicePins.find(
    (p) => p.familyId === req.family!.id && p.deviceId === deviceId,
  );
  if (existing) {
    existing.salt = salt;
    existing.pinHash = hashPin(pin, salt);
    existing.role = role;
    existing.updatedAt = now;
  } else {
    devicePins.push({
      familyId: req.family!.id,
      role,
      deviceId,
      salt,
      pinHash: hashPin(pin, salt),
      createdAt: now,
      updatedAt: now,
    });
  }
  persistAll();
  return { ok: true };
});

app.post<{
  Body: { deviceId?: unknown; pin?: unknown };
}>("/api/pin/verify", { preHandler: requireFamily }, async (req, reply) => {
  const deviceId = asDeviceId(req.body?.deviceId);
  const pin = asPin(req.body?.pin);
  if (!deviceId || !pin) {
    return reply.status(400).send({ error: "deviceId and a 4-digit pin are required" });
  }
  const familyId = req.family!.id;
  if (pinIsThrottled(familyId, deviceId)) {
    return reply
      .status(429)
      .send({ error: "too many wrong tries — wait 15 minutes and try again" });
  }
  const stored = devicePins.find((p) => p.familyId === familyId && p.deviceId === deviceId);
  // No PIN set on this device: nothing to verify — the app treats that
  // as "no gate". (The app only shows the PIN screen when status said
  // enabled, so this is a race / stale-state path, not a bypass: with
  // no PIN stored there is nothing to unlock.)
  if (!stored) return { ok: true };
  if (!pinHashesEqual(hashPin(pin, stored.salt), stored.pinHash)) {
    pinRecordFailure(familyId, deviceId);
    return reply.status(401).send({ error: "wrong PIN" });
  }
  PIN_FAILURES.delete(pinFailureKey(familyId, deviceId));
  return { ok: true };
});

app.post<{
  Body: { deviceId?: unknown; pin?: unknown };
}>("/api/pin/remove", { preHandler: requireFamily }, async (req, reply) => {
  const deviceId = asDeviceId(req.body?.deviceId);
  if (!deviceId) {
    return reply.status(400).send({ error: "deviceId is required" });
  }
  const familyId = req.family!.id;
  const index = devicePins.findIndex(
    (p) => p.familyId === familyId && p.deviceId === deviceId,
  );
  if (index < 0) return { ok: true };
  // Removing requires the current PIN — otherwise anyone holding the
  // family token could silently drop the gate.
  const pin = asPin(req.body?.pin);
  if (!pin || !pinHashesEqual(hashPin(pin, devicePins[index].salt), devicePins[index].pinHash)) {
    return reply.status(401).send({ error: "wrong PIN" });
  }
  devicePins.splice(index, 1);
  persistAll();
  return { ok: true };
});

// ---------------------------------------------------------------------------
// Vault (auth required, scoped to the calling family)
// ---------------------------------------------------------------------------
// Vault entries are ONLY what a family adds (POST /api/vault) — a newly
// linked family starts empty. The old 3 demo entries (Netflix / Amazon
// Prime / Hotstar) no longer come from the backend at all; they live only
// in the app's OFFLINE demo fallback, shown when the backend is unreachable.
type VaultEntry = {
  id: string;
  familyId: string;
  service: string;
  email?: string; // login identifier — email, phone, or both (one required)
  phone?: string;
  passwordEnc: string; // AES-256-GCM blob; never sent to the client as-is
  lastUsed: string;
};

function vaultPublic(e: VaultEntry) {
  return {
    id: e.id,
    service: e.service,
    email: e.email,
    phone: e.phone,
    lastUsed: e.lastUsed,
    otpLogin: e.passwordEnc === "",
  };
}

app.get("/api/vault", { preHandler: requireFamily }, async (req) => {
  return vaultEntries.filter((e) => e.familyId === req.family!.id).map(vaultPublic);
});

app.get<{ Params: { id: string } }>(
  "/api/vault/:id/reveal",
  { preHandler: requireFamily },
  async (req, reply) => {
    const entry = vaultEntries.find(
      (e) => e.id === req.params.id && e.familyId === req.family!.id,
    );
    if (!entry) {
      return reply.status(404).send({ error: "vault entry not found" });
    }
    // No password stored (OTP login) — say so explicitly instead of
    // decrypting an empty value.
    if (!entry.passwordEnc) {
      return { password: null, otpLogin: true };
    }
    return { password: decryptSecret(entry.passwordEnc), otpLogin: false };
  },
);

function asOptionalIdentifier(value: unknown, maxLength: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, maxLength) : undefined;
}

app.post<{
  Body: { service?: unknown; email?: unknown; phone?: unknown; username?: unknown; password?: unknown };
}>("/api/vault", { preHandler: requireFamily }, async (req, reply) => {
  const body = req.body ?? {};
  const service = asOptionalIdentifier(body.service, 100);
  // `username` is accepted as an alias for email (backwards compatibility);
  // the app sends email/phone.
  const email = asOptionalIdentifier(body.email, 200) ?? asOptionalIdentifier(body.username, 200);
  const phone = asOptionalIdentifier(body.phone, 200);
  // Password is OPTIONAL — most Indian logins are phone + OTP with no
  // password at all. Empty means "OTP login"; stored as an empty blob and
  // the reveal endpoint reports otpLogin: true instead of a password.
  const password =
    typeof body.password === "string" && body.password.trim() ? body.password : undefined;
  if (!service) {
    return reply.status(400).send({ error: "service is required" });
  }
  if (!email && !phone) {
    return reply.status(400).send({ error: "at least one of email or phone is required" });
  }
  const entry: VaultEntry = {
    id: `${req.family!.id.slice(0, 8)}-vault-${Date.now()}-${randomBytes(2).toString("hex")}`,
    familyId: req.family!.id,
    service,
    email,
    phone,
    passwordEnc: password ? encryptSecret(password) : "",
    lastUsed: "just now",
  };
  vaultEntries.unshift(entry);
  persistAll();
  return reply.status(201).send(vaultPublic(entry));
});

app.delete<{ Params: { id: string } }>(
  "/api/vault/:id",
  { preHandler: requireFamily },
  async (req, reply) => {
    const index = vaultEntries.findIndex(
      (e) => e.id === req.params.id && e.familyId === req.family!.id,
    );
    if (index < 0) {
      // Same 404 whether the entry doesn't exist or belongs to another
      // family — don't leak other families' entry ids.
      return reply.status(404).send({ error: "vault entry not found" });
    }
    vaultEntries.splice(index, 1);
    persistAll();
    return { ok: true };
  },
);

// ---------------------------------------------------------------------------
// Help sessions (auth required, scoped to the calling family)
// ---------------------------------------------------------------------------
type SessionStatus = "waiting" | "accepted" | "resolved" | "cancelled";

type Session = {
  id: string;
  familyId: string;
  status: SessionStatus;
  parentName?: string;
  issue?: string;
  createdAt: string;
};

const UPDATABLE_STATUSES: SessionStatus[] = ["accepted", "resolved", "cancelled"];

function sessionPublic(s: Session) {
  return {
    id: s.id,
    status: s.status,
    parentName: s.parentName,
    issue: s.issue,
    createdAt: s.createdAt,
  };
}

function asOptionalText(value: unknown, maxLength: number): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, maxLength) : undefined;
}

app.get("/api/sessions", { preHandler: requireFamily }, async (req) => {
  return sessions.filter((s) => s.familyId === req.family!.id).map(sessionPublic);
});

app.post<{ Body: { parentName?: unknown; parentId?: unknown; issue?: unknown } }>(
  "/api/sessions",
  { preHandler: requireFamily },
  async (req, reply) => {
    if (req.body !== null && typeof req.body !== "object") {
      return reply.status(400).send({ error: "body must be an object" });
    }
    if (
      (req.body?.parentName !== undefined && typeof req.body.parentName !== "string") ||
      (req.body?.parentId !== undefined && typeof req.body.parentId !== "string") ||
      (req.body?.issue !== undefined && typeof req.body.issue !== "string")
    ) {
      return reply.status(400).send({ error: "parentName and issue must be strings" });
    }
    const parentName =
      asOptionalText(req.body?.parentName, 100) ?? asOptionalText(req.body?.parentId, 100);
    const issue = asOptionalText(req.body?.issue, 200);
    const session: Session = {
      id: `sess_${Date.now()}`,
      familyId: req.family!.id,
      status: "waiting",
      parentName,
      issue,
      createdAt: new Date().toISOString(),
    };
    sessions.unshift(session);
    persistAll();
    // Alert the family's CHILD devices on every enabled channel
    // (push / email / WhatsApp — never blocks the response).
    void dispatchAlert(
      req.family!.id,
      "child",
      "help-request",
      "Your parent needs help",
      parentName
        ? `${parentName} pressed Help${issue ? `: ${issue}` : ""}`
        : "Your parent pressed the Help button",
      { sessionId: session.id, type: "help-request" },
    );
    return reply.status(201).send(sessionPublic(session));
  },
);

app.patch<{ Params: { id: string }; Body: { status?: unknown } }>(
  "/api/sessions/:id",
  { preHandler: requireFamily },
  async (req, reply) => {
    const session = sessions.find(
      (s) => s.id === req.params.id && s.familyId === req.family!.id,
    );
    if (!session) {
      // Same 404 whether the session doesn't exist or belongs to another
      // family — don't leak other families' session ids.
      return reply.status(404).send({ error: "session not found" });
    }
    const status = req.body?.status;
    if (typeof status !== "string" || !UPDATABLE_STATUSES.includes(status as SessionStatus)) {
      return reply
        .status(400)
        .send({ error: "status must be one of: accepted, resolved, cancelled" });
    }
    session.status = status as SessionStatus;
    persistAll();
    // Alert the family's PARENT devices (never blocks the response).
    if (status === "accepted") {
      void dispatchAlert(
        req.family!.id,
        "parent",
        "help-accepted",
        "Your child is helping",
        "Your child accepted your help request.",
        { sessionId: session.id, type: "help-accepted" },
      );
    } else if (status === "resolved") {
      void dispatchAlert(
        req.family!.id,
        "parent",
        "help-resolved",
        "All fixed!",
        "Your child marked your help request as fixed.",
        { sessionId: session.id, type: "help-resolved" },
      );
    }
    return sessionPublic(session);
  },
);

// ---------------------------------------------------------------------------
// Push notifications (Expo Push) — tokens persist in push-tokens.json, so a
// backend restart no longer wipes them; the apps still re-register on each
// launch (upsert by token) which keeps the list fresh.
// ---------------------------------------------------------------------------
// Flow: the app registers its Expo push token (POST /api/push-tokens)
// tagged with its role. When the parent presses HELP the backend pushes
// to that family's CHILD tokens; when the child accepts/resolves it pushes
// to the PARENT tokens. Sending goes through Expo's push API
// (https://exp.host/--/api/v2/push/send) — no API key needed, Expo
// handles delivery to FCM (Android) / APNs (iOS) using the credentials
// configured in the Expo dashboard at build time.
// Push sending NEVER fails an API call: every send is wrapped in try/catch
// and fired without awaiting it. A dead token is dropped when Expo reports
// DeviceNotRegistered; tokens persist on disk and the apps re-register
// on their next launch (upsert by token).
// ---------------------------------------------------------------------------
type PushTokenEntry = {
  token: string;
  familyId: string;
  role: "parent" | "child";
  platform?: string;
  createdAt: string;
};

function isExpoPushToken(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.startsWith("ExponentPushToken[") &&
    value.endsWith("]") &&
    value.length < 500
  );
}

app.post<{ Body: { token?: unknown; role?: unknown; platform?: unknown } }>(
  "/api/push-tokens",
  { preHandler: requireFamily },
  async (req, reply) => {
    const { token, role, platform } = req.body ?? {};
    if (!isExpoPushToken(token)) {
      return reply.status(400).send({ error: "token must be an Expo push token" });
    }
    if (role !== "parent" && role !== "child") {
      return reply.status(400).send({ error: "role must be parent or child" });
    }
    if (platform !== undefined && typeof platform !== "string") {
      return reply.status(400).send({ error: "platform must be a string" });
    }
    // Upsert: one entry per token (a token moving between roles re-tags).
    const existing = pushTokens.findIndex((t) => t.token === token);
    if (existing >= 0) pushTokens.splice(existing, 1);
    pushTokens.push({
      token,
      familyId: req.family!.id,
      role,
      platform: typeof platform === "string" ? platform.slice(0, 50) : undefined,
      createdAt: new Date().toISOString(),
    });
    persistAll();
    return { ok: true };
  },
);

app.delete<{ Body: { token?: unknown } }>(
  "/api/push-tokens",
  { preHandler: requireFamily },
  async (req) => {
    const token = req.body?.token;
    if (typeof token === "string") {
      let removed = false;
      for (let i = pushTokens.length - 1; i >= 0; i--) {
        if (pushTokens[i].token === token && pushTokens[i].familyId === req.family!.id) {
          pushTokens.splice(i, 1);
          removed = true;
        }
      }
      if (removed) persistAll();
    }
    return { ok: true };
  },
);

type ExpoPushMessage = {
  to: string;
  title: string;
  body: string;
  sound?: "default";
  data?: Record<string, unknown>;
};

type ExpoPushTicket = {
  status: "ok" | "error";
  id?: string;
  message?: string;
  details?: { error?: string };
};

/** Send messages via the Expo push API. Never throws. */
async function sendExpoPush(messages: ExpoPushMessage[]): Promise<void> {
  if (messages.length === 0) return;
  try {
    const res = await fetch("https://exp.host/--/api/v2/push/send", {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify(messages),
    });
    const data: unknown = await res.json().catch(() => null);
    const tickets: ExpoPushTicket[] = Array.isArray(
      (data as { data?: unknown } | null)?.data,
    )
      ? ((data as { data: ExpoPushTicket[] }).data ?? [])
      : [];
    // Drop tokens Expo says are gone; log the rest for diagnosis.
    tickets.forEach((ticket, i) => {
      const token = messages[i]?.to;
      if (ticket.status === "error" && ticket.details?.error === "DeviceNotRegistered" && token) {
        for (let j = pushTokens.length - 1; j >= 0; j--) {
          if (pushTokens[j].token === token) pushTokens.splice(j, 1);
        }
        persistAll();
        app.log.info(`[push] dropped unregistered token ${token.slice(0, 24)}…`);
      } else if (ticket.status === "error") {
        app.log.warn(`[push] ticket error for ${token?.slice(0, 24)}…: ${ticket.message}`);
      }
    });
    if (!res.ok) {
      app.log.warn(`[push] Expo push API returned HTTP ${res.status}`);
    }
  } catch (e) {
    app.log.warn({ err: e }, "[push] send failed (session flow unaffected)");
  }
}

/** Push to one role of one family. Never throws; fire-and-forget. */
async function notifyFamily(
  familyId: string,
  role: "parent" | "child",
  title: string,
  body: string,
  data?: Record<string, unknown>,
): Promise<void> {
  const tokens = pushTokens.filter((t) => t.familyId === familyId && t.role === role);
  if (tokens.length === 0) return;
  await sendExpoPush(
    tokens.map((t) => ({ to: t.token, title, body, sound: "default" as const, data })),
  );
}

// ---------------------------------------------------------------------------
// Alert dispatcher — one entry point for every help-loop alert.
// See src/alerts.ts: reads the family's per-role settings and sends on
// each enabled channel (push via notifyFamily above, email via Resend,
// WhatsApp via Meta). Every session event above calls this, never
// notifyFamily directly, so a channel choice applies everywhere.
// The dispatcher never throws and never blocks the API response.
// ---------------------------------------------------------------------------
const dispatchAlert = createDispatcher({
  getSettings: (familyId, role) => findSettings(familyId, role),
  sendPush: notifyFamily,
  log: app.log,
});

// ---------------------------------------------------------------------------
const port = Number(process.env.PORT ?? 3000);
await app.listen({ port, host: "0.0.0.0" });
