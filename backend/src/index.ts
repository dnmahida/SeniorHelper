import "dotenv/config";
import Fastify, { type FastifyReply, type FastifyRequest } from "fastify";
import cors from "@fastify/cors";
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";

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
// Families & pairing (all in-memory — a backend restart clears them)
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
type Family = { id: string; token: string; createdAt: string };

type Pairing = {
  code: string;
  expiresAt: number;
  used: boolean;
  familyId?: string;
  token?: string;
};

const PAIRING_TTL_MS = 15 * 60 * 1000;

const familiesByToken = new Map<string, Family>();
const pairingsByCode = new Map<string, Pairing>();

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
  }
}

/** Rejects the request with 401 unless a valid family token is present. */
async function requireFamily(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  const auth = req.headers.authorization;
  const headerToken = req.headers["x-family-token"];
  const token =
    typeof auth === "string" && auth.startsWith("Bearer ")
      ? auth.slice("Bearer ".length).trim()
      : typeof headerToken === "string"
        ? headerToken.trim()
        : undefined;
  const family = token ? familiesByToken.get(token) : undefined;
  if (!family) {
    return reply.status(401).send({
      error: "unauthorized — link this device with a pairing code first",
    });
  }
  req.family = family;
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
  if (!pairing.used || !pairing.familyId || !pairing.token) {
    return reply.send({ status: "pending" });
  }
  // Claimed: hand the token to the parent side, which holds the same code.
  // The record stays readable until expiry so the parent can pick it up.
  return reply.send({
    status: "claimed",
    familyId: pairing.familyId,
    token: pairing.token,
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
  const family: Family = {
    id: `fam_${randomBytes(8).toString("hex")}`,
    token: randomBytes(24).toString("hex"),
    createdAt: new Date().toISOString(),
  };
  familiesByToken.set(family.token, family);
  pairing.used = true;
  pairing.familyId = family.id;
  pairing.token = family.token;
  return reply.status(201).send({ familyId: family.id, token: family.token });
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

const vaultEntries: VaultEntry[] = [];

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

const sessions: Session[] = [];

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
    // Push to the family's CHILD devices (never blocks the response).
    void notifyFamily(
      req.family!.id,
      "child",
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
    // Push to the family's PARENT devices (never blocks the response).
    if (status === "accepted") {
      void notifyFamily(
        req.family!.id,
        "parent",
        "Your child is helping",
        "Your child accepted your help request.",
        { sessionId: session.id, type: "help-accepted" },
      );
    } else if (status === "resolved") {
      void notifyFamily(
        req.family!.id,
        "parent",
        "All fixed!",
        "Your child marked your help request as fixed.",
        { sessionId: session.id, type: "help-resolved" },
      );
    }
    return sessionPublic(session);
  },
);

// ---------------------------------------------------------------------------
// Push notifications (Expo Push) — in-memory, like everything else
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
// DeviceNotRegistered; a backend restart wipes all tokens and the apps
// re-register on their next launch.
// ---------------------------------------------------------------------------
type PushTokenEntry = {
  token: string;
  familyId: string;
  role: "parent" | "child";
  platform?: string;
  createdAt: string;
};

const pushTokens: PushTokenEntry[] = [];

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
    return { ok: true };
  },
);

app.delete<{ Body: { token?: unknown } }>(
  "/api/push-tokens",
  { preHandler: requireFamily },
  async (req) => {
    const token = req.body?.token;
    if (typeof token === "string") {
      for (let i = pushTokens.length - 1; i >= 0; i--) {
        if (pushTokens[i].token === token && pushTokens[i].familyId === req.family!.id) {
          pushTokens.splice(i, 1);
        }
      }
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
const port = Number(process.env.PORT ?? 3000);
await app.listen({ port, host: "0.0.0.0" });
