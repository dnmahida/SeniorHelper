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
5. **Sessions are in-memory only** — a backend restart clears them.
   See "Secure layer" below for the auth that now guards them.
6. **Screen share is still TODO** — the loop is status-only until Daily.co
   is wired (needs `DAILY_API_KEY`, currently empty). See `docs/mvp.md`.

## Secure layer (built 2026-12-04)

No accounts, no passwords to remember — one pairing code links a parent
phone to a kid phone, and a bearer token guards every API call after that.

**Pairing flow**

1. Parent app: `POST /api/pairings` → `{ code, expiresAt }` (6 digits,
   15-minute TTL, single-use). The parent screen shows the code big and
   polls `GET /api/pairings/:code` every 3s until `status === "claimed"`.
2. Kid app: `POST /api/pairings/claim { code }` → `{ familyId, token }`.
   The backend creates the family (in-memory) and marks the code used.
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
  undecryptable (in-memory store, so a restart wipes them anyway).

**Limits (documented in `docs/mvp.md`):** in-memory families/sessions/
vault (restart wipes all); re-pairing creates a new family; bearer token
has no expiry/rotation; the 6-digit code is a convenience link, not a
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
- **Kid web:** `apps/kid-web` is untouched and stays deployed until the
  unified app replaces it.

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
