# Architecture

## Stack (chosen 2026-10-17, revised 2026-12-04)

| Piece | Choice | Why |
|---|---|---|
| Unified app | Expo 58, React Native | One app, two modes — Parent and Child. One codebase for iOS + Android + web. |
| Kid console (legacy) | Vite + React web app | The kid enters TV codes and passwords — that's browser work. Stays deployed until the unified app replaces it. Do not delete yet. |
| Backend | Node + Fastify 5, TypeScript | Runs on Azure App Service free tier (F1). Same language everywhere. |
| Realtime calls | Daily.co (planned) | Don't self-host WebRTC/TURN on a free tier. Daily.co gives video rooms + screen share via one API. |
| Vault crypto | AES-256-GCM, key in env | Passwords encrypted at rest. Kid console gets 60-second reveal tokens, only inside an active session. |

## The end-to-end help loop (wired 2026-12-04)

The loop that makes the product work, over plain REST polling (no websockets
on the free tier):

1. **Parent taps HELP** (twice to confirm) → the app `POST /api/sessions`
   (status `waiting`) and opens the session screen.
2. **Session screen polls** `GET /api/sessions` every 5s and shows the live
   status: "Waiting for your child..." → "Your child is helping you now."
   → "All fixed!". If the backend is unreachable it shows an offline note
   with a retry button. Ending the call PATCHes the session to `cancelled`
   (best effort) so the kid never sees a stale waiting session.
3. **Kid's Activity tab polls** `GET /api/sessions` every 5s. Sessions that
   arrive after the first load show a "New" badge at the top of the list.
4. **Kid taps a session** → detail view with Accept (`PATCH .../accepted`)
   and Resolve (`PATCH .../resolved`). The parent's screen updates on its
   next poll.
5. **Sessions persist on disk** — a backend restart no longer clears
   them (see "Persistent storage" below).
6. **Screen share is still TODO** — the loop is status-only until Daily.co
   is wired (needs `DAILY_API_KEY`, currently empty). See `docs/mvp.md`.

## Persistent storage (built 2026-12-05)

`backend/src/store.ts` — a small typed JSON-file store, one file per
collection in a data directory: `families.json`, `pairings.json`,
`vault.json`, `sessions.json`, `push-tokens.json`. Collections load at
startup into the same Maps/arrays the endpoints already used; every
mutation writes back synchronously (atomic temp-file + rename) before
the response is sent, so a restart never loses a just-created
family / session / vault entry.

- **Data dir:** `DATA_DIR` wins; otherwise on Azure App Service
  (`WEBSITE_SITE_NAME` set) `/home/seniorhelper-data` — the `/home`
  share persists across restarts AND zip redeploys, while `wwwroot` is
  wiped on every deploy, so data must never live in `wwwroot` or the
  repo; locally `./data` under `backend/`.
- **Token hashing:** families persist keyed by SHA-256 hash of the
  Bearer token (`tokenHash`, never the raw token). `requireFamily`
  hashes the presented token and looks the family up by hash. The raw
  token exists only in memory at claim time; the pairing-status poll
  hands it to the parent from memory, and after a restart returns
  `claimed` + `familyId` without it.
- **Vault:** unchanged — AES-256-GCM blobs at rest, never plaintext.
- **Pairings:** 15-minute TTL as before; expired ones are purged on
  load and never resurrect. Sessions have no expiry.
- **Extending:** a new collection needs no store changes —
  `store.loadCollection<T>("settings", fallback)` at startup and
  `store.saveCollection("settings", data)` after each mutation.
- **Deploy note:** the first deploy with this build starts with empty
  collections — no live data exists yet to migrate (the old backend
  was in-memory-only). The data dir is created on first boot; nothing
  to configure except keeping `VAULT_ENCRYPTION_KEY` set.

## Secure layer (built 2026-12-04)

No accounts, no passwords to remember — one pairing code links a parent
phone to a kid phone, and a bearer token guards every API call after that.

**Pairing flow**

1. Parent app: `POST /api/pairings` → `{ code, expiresAt }` (6 digits,
   15-minute TTL, single-use). The parent screen shows the code big and
   polls `GET /api/pairings/:code` every 3s until `status === "claimed"`.
2. Kid app: `POST /api/pairings/claim { code }` → `{ familyId, token }`.
   The backend creates the family (persisted, keyed by SHA-256 hash of
   the token — the raw token is never stored) and marks the code used.
   Re-claiming the same code → 409; unknown/expired code → 404. The
   family's vault starts EMPTY — nothing is seeded; the kid adds real
   logins with `POST /api/vault` (see "Vault" below).
3. Both sides store the token in AsyncStorage
   (`seniorhelper.familyToken.v1`) and attach it as
   `Authorization: Bearer <token>` (or `X-Family-Token`) on every
   `/api/*` call. `/health` stays public.

**Auth & scoping**

- `requireFamily` preHandler on all `/api/sessions` and `/api/vault`
  routes: missing/invalid token → 401. Sessions and vault entries carry
  a `familyId`; every read/write filters by the caller's family.
- Cross-family access returns 404 (same as "not found") so ids can't be
  probed. `GET /api/sessions` for a second family returns `[]`, not the
  first family's sessions — verified by the curl loop test.

**Vault encryption**

- AES-256-GCM, key from `VAULT_ENCRYPTION_KEY` (64 hex chars used
  directly; any other string is SHA-256-hashed). Unset → dev-only
  fallback key + a loud `[SECURITY]` warning at startup; the server still
  starts for local dev.
- Stored as `iv:tag:ciphertext` (base64). `GET /api/vault` returns
  metadata only (id, service, email, phone, lastUsed, otpLogin) — never
  passwords. `GET /api/vault/:id/reveal` decrypts for the owning family
  only; for password-less (OTP) entries it returns
  `{ password: null, otpLogin: true }`.
- **Adding logins:** `POST /api/vault { service, email?, phone?, password? }`
  (auth required, family-scoped). Service required; at least one of
  email/phone required (`username` accepted as an alias for email);
  password optional — empty means OTP login. Phone defaults to +91 in
  the app form (editable). `DELETE /api/vault/:id` removes an entry
  (own family only, else 404). Both validate with 400s; list responses
  never include passwords.
- **Deploy must set a real `VAULT_ENCRYPTION_KEY` as an Azure app
  setting** (`openssl rand -hex 32`) before any real passwords are
  stored. Rotating the key makes previously stored passwords
  undecryptable (they now persist on disk, so a rotation would strand
  them — same as before, except a restart no longer wipes them).

**Limits (documented in `docs/mvp.md`):** persistent families/sessions/
vault/push tokens (restart-safe); re-pairing creates a new family; bearer
token has no expiry/rotation; the 6-digit code is a convenience link, not a
password.

## Push notifications (built 2026-12-04, needs EAS build to fire)

- App: `src/push.ts` (`expo-notifications`) registers the Expo push
  token after pairing, re-sends it on every launch, and re-checks for
  rotation when permission is already granted. Web and denied
  permission are silent no-ops — polling keeps working.
- Backend: `POST /api/push-tokens` (authed, `{ token, role, platform? }`)
  and `DELETE /api/push-tokens` (unlink cleanup). HELP → push to the
  family's CHILD tokens; accept/resolve → push to the PARENT tokens,
  via Expo's push API (`https://exp.host/--/api/v2/push/send`, no key).
  Sends are fire-and-forget and never fail the API call; Expo's
  `DeviceNotRegistered` tickets drop dead tokens.
- Config: `eas.json` (preview APK + production profiles) and the
  `expo-notifications` plugin in `app.json` (teal `#0E7C6B`,
  `./assets/notification-icon.png`). ProjectId comes from `eas init`
  after the user creates a free Expo account — until then registration
  is skipped with a warning. Android push is free; iOS push needs Apple
  Developer Program ($99/year). Full steps in
  `docs/push-notifications.md`.

## One app, two modes (decided 2026-12-04)

The parent app and the kid website were two frontends for one product, so
they are now one Expo app with a mode picked on first launch:

- **First launch:** a mode picker — "I am a Parent" / "I am a Child", big
  buttons, trilingual labels. The choice is saved on the device
  (AsyncStorage key `seniorhelper.mode.v1`).
- **Parent mode:** the original experience, unchanged — big red Help button
  with tap-to-confirm, trilingual UI (English/Gujarati/Hindi), session
  screen. A small Settings link at the bottom opens mode switching.
  Before the phones are paired, tapping HELP opens the pairing screen
  (big 6-digit code) instead of starting a session.
- **Child mode:** the kid-web console ported into the app — Vault, Rescue
  and Activity tabs (English). The screens call the backend API via
  `apps/parent-app/src/api/client.ts` (adapted from the kid-web client).
  Until paired, Child mode shows the code-entry screen.
- **Mode switching:** Settings shows the current mode, the backend URL and
  its reachability, pairing status (linked / not linked, with link and
  unlink actions), and a button to switch modes. Switching takes effect
  immediately and is saved.
- **Backend URL:** configurable via `EXPO_PUBLIC_API_URL` (see
  `apps/parent-app/.env.example`); defaults to the deployed Azure API
  `https://seniorhelper-api.azurewebsites.net`.
- **Offline behaviour:** if the backend is unreachable, Child screens still
  render with demo data and a visible "Offline — showing demo data" note.
  They never crash or blank-screen.
- **Kid web:** RETIRED 2026-12-05 — `apps/kid-web` deleted, superseded by the unified app's Child mode (Vault / Rescue / Activity in `apps/parent-app`).

## iOS realities (baked into the design)

- No remote control on iOS, ever. Screen share is view-only (ReplayKit broadcast).
- No SMS/OTP auto-read. The kid sees the code because they're on the call.
- So the model is inverted: the parent's phone is a camera + voice + big
  buttons, and the kid's console does the fixing. See `docs/iphone-constraints.md`.

## What the backend does NOT do (MVP)

- No auto-login to Netflix/Prime on the parent's devices. The kid completes
  logins with the vault + activation codes, like they would today, just faster.
- No bank/UPI credentials. Entertainment + everyday websites only.

## Deploy

Backend → Azure App Service via `infra/main.bicep` (F1 free tier, Node 22).
Unified app → EAS Build → TestFlight / Play internal track (also exports to
web via `npx expo export --platform web`).
Kid web console → stays on Azure until the unified app replaces it.

<!-- BEGIN LOGIN SECTION (added 2026-12-05, login agent) -->
## Login: pairing code + passkeys + server-saved settings (built 2026-12-05)

No OTP login anywhere in the design — see `docs/mvp.md` ("Login" section)
for the decision. Login is the pairing code, formalized
(`src/screens/LoginScreen.tsx`): a logged-out device shows "Log in with
your family code" plus one-tap passkey login when the device has one.
Per-person display names are stored server-side per family + role
(`settings.displayName`) and shown on the other side's screens.

### Passkey ceremony flow

Server: `backend/src/passkeys.ts` (RP config, challenge store, PIN
hashing, types) + routes in `backend/src/index.ts`. Libraries:
`@simplewebauthn/server` 14.1.0, `@simplewebauthn/browser` 14.0.0,
`react-native-passkeys` 0.4.2 (native, prepared-not-verified).

```
Registration (device already linked by pairing code):
  App  POST /api/passkeys/register/options { role, displayName? }
       <- { ...PublicKeyCredentialCreationOptionsJSON, challengeId }
       (residentKey: preferred, userVerification: preferred,
        attestationType: none; challenge is OUR random value, passed to
        the library as raw bytes so options.challenge == stored challenge)
  Device  navigator.credentials.create() [web] or Passkeys.create() [native]
  App  POST /api/passkeys/register/verify { role, displayName?, challengeId, response }
       -> { ok: true, credentialId }
       Server verifies (expectedChallenge from the in-memory store,
       expectedOrigin list, expectedRPID, requireUserVerification: false)
       and stores ONLY { id, publicKey (base64url), counter, transports,
       deviceType, backedUp } in passkeys.json.

Login (public, discoverable / usernameless — no family id needed):
  App  POST /api/passkeys/authenticate/options {}
       <- { ...PublicKeyCredentialRequestOptionsJSON, challengeId }
  Device  navigator.credentials.get() [web] or Passkeys.get() [native]
  App  POST /api/passkeys/authenticate/verify { challengeId, response }
       -> { familyId, token, role, displayName }
       Server looks the credential up by response.id (unknown id -> same
       401 as a failed signature), verifies the assertion, checks the
       counter moved forward (replay guard; 0 is allowed), updates the
       counter, and mints a fresh 30-day auth-session token
       (auth-sessions.json stores only its SHA-256 hash).
  GET  /api/passkeys (authed) — metadata only, no public keys.
  DELETE /api/passkeys/:id (authed) — revoke one credential.
```

Challenges: in-memory Map, 5-minute TTL, single-use, never persisted.
RP ID: `RP_ID` env, else `seniorhelper-kid-web.azurewebsites.net` on
Azure, else `localhost`. Expected origins: `RP_ORIGINS` env, else
`https://<rpId>` (+ localhost ports for local dev). Native association
files live at `apps/parent-app/public/.well-known/assetlinks.json` and
`apple-app-site-association` (copied into the web export; the static
server in `deploy/web-server/server.mjs` serves the extensionless AASA
file as `application/json`). Placeholders still open: the SHA-256 cert
fingerprint in `assetlinks.json` (from `eas credentials`) and the Apple
Team ID in the AASA file (needs the Apple Developer Program, $99/year).

### Session expiry

- Family tokens (pairing) and auth-session tokens (passkey login) both
  expire 30 days after creation (`SESSION_TTL_MS` in
  `backend/src/passkeys.ts`). Families stored before this build get
  now + 30 days on first boot (grace migration, never a silent logout).
- `requireFamily` accepts either token. An expired token returns 401
  `session_expired` (expired auth-session rows are deleted when seen, so
  they can never be replayed). The app's API client turns a 401 on a
  session path (settings / sessions / vault / passkey list — never PIN
  verify or the public passkey-auth endpoints) into "clear the token,
  show the login screen", where one passkey tap re-authenticates.
- A passkey login never logs out the other side: it mints a separate
  auth-session token instead of rotating the family token.

### Settings schema (settings.json — one row per family + role)

```jsonc
{
  "familyId": "fam_…",
  "role": "parent",            // "parent" | "child"
  "theme": "dark",             // "light" | "dark" | "system"
  "language": "en",            // "en" | "gu" | "hi"
  "notificationsEnabled": true,
  "alertChannels": {
    "push": true,              // Expo push — live today (native app)
    "whatsapp": false,         // SCHEMA ONLY — dispatcher not built yet
    "email": false             // SCHEMA ONLY — dispatcher not built yet
  },
  "displayName": "Papa",       // per-role, shown on the other side
  "updatedAt": "2026-12-05T…Z"
}
```

Endpoints: `GET /api/settings?role=…[&deviceId=…]` returns the row plus
`stored` (false = no record yet; the app uploads its local values once)
and `pinSet` (per-device boolean, only when `deviceId` is given — the
PIN hash is never in this response). `PATCH /api/settings` merges a
partial update (every enum validated, unknown fields ignored) and
returns the merged row. The alerts dispatcher (a later agent) consumes
`notificationsEnabled` + `alertChannels` — WhatsApp/email toggles are
saved now so they apply when dispatch lands.

### App PIN (device-pins.json — one row per family + device)

```jsonc
{ "familyId": "fam_…", "role": "parent", "deviceId": "…",
  "salt": "…", "pinHash": "sha256(salt + ':' + pin)",
  "createdAt": "…", "updatedAt": "…" }
```

Endpoints (all authed): `GET /api/pin/status?deviceId=…` → `{ enabled }`,
`POST /api/pin/set { deviceId, pin }`, `POST /api/pin/verify
{ deviceId, pin }` (wrong → 401; 5 wrong tries per device per 15 min →
429, in-memory throttle), `POST /api/pin/remove { deviceId, pin }`
(requires the current PIN). The PIN is a soft gate for a casual snoop,
not a password — the passkey + pairing code are the real recovery path.
<!-- END LOGIN SECTION (added 2026-12-05, login agent) -->
