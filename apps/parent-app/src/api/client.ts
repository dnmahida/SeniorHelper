// Backend API client, adapted from apps/kid-web/src/api/client.ts.
//
// The base URL is configurable via EXPO_PUBLIC_API_URL (set it in a .env
// file or at build time) and defaults to the deployed Azure backend.
// See apps/parent-app/.env.example.
//
// Auth: after pairing, both sides hold the same family token. Every
// /api/* call attaches `Authorization: Bearer <token>`; /health stays
// public. A 401 means the device is not linked — the screens treat that
// as "show the pairing flow", not as a crash.
const rawBase = process.env.EXPO_PUBLIC_API_URL ?? "";

export const API_BASE_URL = (
  rawBase.trim() || "https://seniorhelper-api.azurewebsites.net"
).replace(/\/+$/, "");

let familyToken: string | null = null;

/** Called once at startup (and after pairing/unpairing) with the stored token. */
export function setAuthToken(token: string | null): void {
  familyToken = token;
}

/** Current family token (null when unpaired). Used by push registration. */
export function getFamilyToken(): string | null {
  return familyToken;
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

type HttpMethod = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";

async function request<T>(method: HttpMethod, path: string, body?: unknown, retry = false): Promise<T> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (familyToken) headers.Authorization = `Bearer ${familyToken}`;
  // Retry network failures only (the fetch itself throwing) — never HTTP
  // errors, and never non-idempotent calls where a retry could double-apply.
  // Used for pairing creation: the free-tier backend sleeps when idle and
  // the first call after a cold start can fail outright.
  const attempts = retry ? 3 : 1;
  let lastError: unknown = null;
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      const res = await fetch(`${API_BASE_URL}${path}`, {
        method,
        headers,
        body: body ? JSON.stringify(body) : undefined,
      });
      if (!res.ok) {
        throw new ApiError(res.status, `API ${res.status}: ${await res.text()}`);
      }
      return res.json() as Promise<T>;
    } catch (e) {
      if (e instanceof ApiError) throw e;
      lastError = e;
      if (attempt + 1 < attempts) {
        await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)));
      }
    }
  }
  throw lastError;
}

export type VaultEntry = {
  id: string;
  service: string;
  // Login identifier(s) — email, phone, or both (at least one is set).
  email?: string;
  phone?: string;
  lastUsed: string;
  // True when no password was saved (OTP login — phone + SMS code).
  otpLogin?: boolean;
};

export type VaultReveal = {
  password: string | null;
  otpLogin: boolean;
};

export type SessionStatus = "waiting" | "accepted" | "resolved" | "cancelled";

export type HelpSession = {
  id: string;
  status: SessionStatus;
  parentName?: string;
  issue?: string;
  createdAt: string;
  // Legacy field from the first backend version; new sessions use createdAt.
  startedAt?: string;
};

export type PairingCode = {
  code: string;
  expiresAt: string;
};

export type PairingStatus =
  | { status: "pending" }
  | { status: "claimed"; familyId: string; token: string };

export type ClaimResult = {
  familyId: string;
  token: string;
};

export type PushRole = "parent" | "child";

export const api = {
  health: () => request<{ ok: boolean }>("GET", "/health"),
  // Sends an explicit {} body: the backend's JSON parser rejects a POST
  // that declares Content-Type: application/json with no body at all (400),
  // which the app used to send — that was the real "Show my code" failure.
  createPairing: () => request<PairingCode>("POST", "/api/pairings", {}, true),
  pairingStatus: (code: string) =>
    request<PairingStatus>("GET", `/api/pairings/${encodeURIComponent(code)}`),
  claimPairing: (code: string) =>
    request<ClaimResult>("POST", "/api/pairings/claim", { code }),
  // Push tokens: registered after pairing (and re-sent on every app start —
  // the backend stores them in memory, so a restart wipes them). The
  // backend pushes to CHILD tokens on HELP and to PARENT tokens on
  // accept/resolve. On web these calls never happen (push is a no-op).
  registerPushToken: (expoPushToken: string, role: PushRole) =>
    request<{ ok: boolean }>("POST", "/api/push-tokens", { token: expoPushToken, role }),
  deletePushToken: (expoPushToken: string) =>
    request<{ ok: boolean }>("DELETE", "/api/push-tokens", { token: expoPushToken }),
  listVault: () => request<VaultEntry[]>("GET", "/api/vault"),
  revealVault: (id: string) =>
    request<VaultReveal>("GET", `/api/vault/${encodeURIComponent(id)}/reveal`),
  // Add a real login. email and/or phone — at least one is required
  // (the backend returns 400 otherwise). Password is optional: empty
  // means an OTP login with no password. Returns metadata, never the password.
  addVault: (service: string, email: string | undefined, phone: string | undefined, password: string) =>
    request<VaultEntry>("POST", "/api/vault", { service, email, phone, password }),
  deleteVaultEntry: (id: string) =>
    request<{ ok: boolean }>("DELETE", `/api/vault/${encodeURIComponent(id)}`),
  listSessions: () => request<HelpSession[]>("GET", "/api/sessions"),
  createSession: (parentName?: string, issue?: string) =>
    request<HelpSession>("POST", "/api/sessions", { parentName, issue }),
  updateSession: (id: string, status: SessionStatus) =>
    request<HelpSession>("PATCH", `/api/sessions/${encodeURIComponent(id)}`, { status }),
};
