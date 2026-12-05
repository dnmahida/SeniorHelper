# MVP

## What it is

SeniorHelper lets an adult child (the "kid", usually an NRI) help their
parents in India with everyday phone/TV tech — clearing WhatsApp storage,
logging back into Netflix and other sites, setting up new devices, ordering
online. The kid pays; the parent just taps one big button.

## One app, two modes

One Expo app (`apps/parent-app`) serves both sides. First launch asks who is
using the phone; the choice is saved on the device and switchable in
Settings.

### Parent mode

- One huge red HELP button (tap twice to confirm), trilingual
  (English / Gujarati / Hindi).
- Tapping HELP creates a session (`POST /api/sessions`) and opens the
  session screen, which polls the live status every 5s: waiting → accepted
  → resolved, with a 3-step progress indicator (Asked → Helping → Fixed).
  Offline shows a retry note, never a blank screen. Ending the call
  cancels the session on the backend. If HELP is tapped with no
  network, the request is queued on the phone (AsyncStorage, one
  pending item) and sent automatically when connectivity returns —
  on app foreground or return to Home — with a "will send when you're
  back online" note; an HTTP error from the backend is never queued.
- The call itself is still TODO: Daily.co room + view-only screen share
  (iOS allows view-only sharing, never remote control).

### Pairing & security (built 2026-12-04)

A parent's Help press and vault entries are visible ONLY to their own
linked kid. No accounts, no passwords to remember — one pairing code:

1. **Parent** shows a big 6-digit code (Settings → "Show my code", or
   automatically when tapping HELP before linking). Code expires after
   15 minutes and is single-use.
2. **Kid** enters the code once in Child mode. The backend creates a
   family and returns a random token; both phones store it
   (AsyncStorage key `seniorhelper.familyToken.v1`).
3. **Every `/api/*` call** (except public `/health`) carries
   `Authorization: Bearer <token>`. Missing or wrong token → 401.
   Sessions and vault entries are scoped by familyId — a family sees
   only its own data. A wrong-family PATCH/reveal returns 404 (same as
   "not found", so ids can't be probed).
4. **Vault encryption:** passwords are stored AES-256-GCM encrypted with
   `VAULT_ENCRYPTION_KEY` (64 hex chars, or any string hashed with
   SHA-256). The list endpoint never returns passwords; the kid reveals
   one at a time via `GET /api/vault/:id/reveal`, which decrypts only for
   the owning family. If the env var is unset the server starts with a
   dev-only fallback key and logs a loud warning — never store real
   passwords until a real key is set.

**Stated limits (MVP-grade, not bank-grade):**

- **Persistent storage (built 2026-12-05):** families, pairings,
  sessions, vault entries and push tokens are stored as JSON files
  (`backend/src/store.ts`, one file per collection) and survive a
  backend restart. Data dir: `DATA_DIR` if set; on Azure App Service
  `/home/seniorhelper-data` (the `/home` share survives restarts AND
  zip redeploys, while `wwwroot` is wiped on deploy — never store data
  there); locally `./data` under `backend/`. Writes are atomic
  (temp file + rename) and synchronous before the response is sent.
  Pairings still expire after 15 minutes, and expired ones are purged
  on load so they never resurrect. Re-pairing creates a NEW family;
  old sessions and vault entries do not carry over.
- **Token hashing:** the family Bearer token is NEVER stored in
  plaintext — `families.json` holds only its SHA-256 hash
  (`tokenHash`); the raw token exists only in memory at claim time and
  is returned once in the claim response. Auth hashes the presented
  token and compares digests. The pairing-status poll hands the token
  to the parent from the in-memory record; after a restart it returns
  `claimed` + `familyId` without the token (the parent polls every few
  seconds and will already hold it). A stolen data file hands an
  attacker nothing usable. The vault AES-256-GCM encryption is
  unchanged — passwords stay encrypted blobs at rest.
- The family token is a bearer token stored on the device — anyone with
  physical access to the phone can use it. Tokens now EXPIRE after 30
  days (family token + passkey session tokens; see "Login" at the end of
  this file) — on expiry the app shows the login screen and one passkey
  tap (or the family code) gets back in. There is still no per-device
  revocation of the family token itself (unlinking only clears the token
  on that phone); individual passkeys CAN be revoked in Settings.
- The pairing code is 6 digits and visible on screen — it is a
  convenience link, not a password. Don't share it outside the family.
- No Daily.co yet — the loop is status-only, no live screen share.

### Child mode

- **Vault:** parents' logins, fetched live from `GET /api/vault`
  (auth required, family-scoped). A linked family starts EMPTY — the
  old 3 demo entries (Netflix / Amazon Prime / Hotstar) no longer come
  from the backend; they live only in the app's offline demo fallback,
  shown when the backend is unreachable. The kid adds real logins with
  "Add login" (`POST /api/vault`): service name (required), email
  and/or phone (at least one required — phone defaults to +91, editable),
  password **optional** (blank = OTP login, no password). Quick-pick
  buttons cover common Indian services (WhatsApp, Paytm, PhonePe, Jio,
  Hotstar, Netflix, Amazon, IRCTC, SBI, HDFC, ICICI, Gmail) with the
  right identifier hint. A bank service name shows a warning before a
  password is saved (high-risk — suggests customer ID only) but never
  blocks saving. Entries can be deleted (two-tap confirm,
  `DELETE /api/vault/:id`). Passwords are stored AES-256-GCM encrypted
  on the backend and revealed one at a time via
  `GET /api/vault/:id/reveal` — never in the list response; for OTP
  entries reveal returns `{ password: null, otpLogin: true }`.
- **Rescue:** TV activation-code entry (opens the Netflix / Prime TV login
  in the browser) and OTP relay. Screen share via Daily.co is TODO.
- **Activity:** help sessions from `GET /api/sessions` (auth required,
  family-scoped), polled every 5s; new sessions get a "New" badge;
  tapping one opens Accept / Resolve (`PATCH /api/sessions/:id`).
  Below the live (waiting) sessions, a "Past sessions" section lists
  accepted / resolved / cancelled sessions, newest first, with short
  date + time, status, and parent name / issue. Empty state when there
  are none yet.
- If the backend is unreachable, Child screens render demo data with a
  clear "Offline — showing demo data" note instead of failing. The vault
  demo data (Netflix / Amazon Prime / Hotstar) is offline-only — a linked
  family never sees fake passwords from the live API.

### Push notifications + email / WhatsApp alerts (built 2026-12-04/05, providers env-gated)

- App registers its Expo push token (`src/push.ts`) after pairing and
  re-sends it on every launch (backend stores tokens in
  `push-tokens.json` — they survive a restart).
- HELP pressed → alert to the family's CHILD contacts; accept/resolve →
  alert to the PARENT contacts. One dispatcher (`backend/src/alerts.ts`)
  sends on each ENABLED channel — push (Expo, needs the EAS build),
  email (Resend, needs `RESEND_API_KEY` + `RESEND_FROM`), WhatsApp
  (Meta Cloud API, needs `WHATSAPP_TOKEN` + `WHATSAPP_PHONE_NUMBER_ID`
  + an approved `seniorhelper_alert` template). Contacts
  (`emailAddress`, `whatsappNumber`) live per family + role in
  `GET`/`PATCH /api/settings`; `GET /api/alerts/status` reports which
  providers are configured. While a provider is unconfigured its
  channel is skipped and logged — the help loop never breaks. Sending
  never fails the API call. See `docs/push-notifications.md` (now the
  alerts doc) for the exact next steps per channel (free Expo account +
  `eas init` + Android build for push; free Resend account + key +
  verified sender for email; Meta app + number + token + approved
  template for WhatsApp; iOS push needs Apple Developer Program,
  $99/year, not $0). Sessions and tokens persist on disk
  (see "Persistent storage" above), so a restart no longer clears
  them. Child mode shows a "link your family" prompt until paired
  (Settings → enter the parent's code).

## UX (Pearl + Slate, Combo 1 — 2026-12-04)

Redesigned against kynindia.com, the look the user pointed at and
called modern. **Dark is the flagship and the default for fresh
installs** (the user: "It's dark. You can change dark."). Dark:
near-black navy background (#080D18), dark navy cards (#101828)
with thin slate borders (#1E293B), white bold type, gray-blue
secondary (#94A3B8). Light: warm off-white page #F7F6F2, white
cards, 1px warm-stone borders #E8E6E1, near-black text #16181D,
slate-grey secondary #5F6F7E. Restraint is the whole look: flat
cards defined by 1px borders, NOT elevation — only the hero keeps a
very soft diffuse shadow. No gradients on text, no bright saturated
color, no photos.

**Banned colors (user: "No green/teal and amber"):** no green, teal,
or amber hex anywhere in the app — not in theme tokens, buttons,
pills, focus rings, status dots, or the notification accent (slate
#475569). The user hated the green HELP button, then the amber
buttons ("Amber looks shit"), so both are gone entirely.

Structure (same in both themes): hero card with a small pill badge
(thin border, slate dot, ~13px semibold grey text) + big bold
two-line headline (46px, 800, tight tracking; line 2 is the accent)
+ ~17px grey subhead, with two large soft glow washes clipped by
the hero card — lavender top-right, slate bottom-left — never
overlapping text. Radii: hero 24px, cards/stats 16px, inputs
12–14px, pills fully round. Gaps 20–24px between cards, generous
(~48px) hero padding. Stat cards are 2-column, huge 32px extra-bold
numbers, grey labels — real counts only (Vault: logins saved / OTP
logins; Activity: help sessions / fixed). Status pills: "Live"/"New"
= pale tint + accent text; "Coming soon" = grey fill + thin grey
border + grey text, dashed border on the card.

Body text is a normal modern-app 17px (the old 20px floor was dropped
at the user's request — he found it too big); section headings 26–28px
bold. What stays big: buttons at least 56px tall, the 180px HELP ME
button, the 64px pairing code, and one clear action per screen.
English/Gujarati/Hindi kept on parent screens. Inputs are dark
near-black (#05080F) in dark mode, white in light, with a slate
focus ring. Every screen fades in gently (260ms opacity); buttons
give scale/opacity press feedback; no looping animation. No extra
steps or tiny text for the sake of looking modern.

- **Themes:** Light / Dark / System in Settings (default **Dark**).
  Choice is saved in AsyncStorage (`seniorhelper.theme.v1`) and applies
  app-wide instantly, no restart. Contrast checked numerically (WCAG):
  dark — button text 11.97:1, headline accent ~13:1, body ~19.4:1,
  muted ~7.6:1; light — button text 11.97:1, headline accent ~5.8:1
  on the page (~6.3:1 on white), muted ~4.8:1.
- **Buttons are soft lavender-grey now (2026-12-05 — user: "Change
  the color same as what you used for help is one tap away text"):**
  EVERY primary button — HELP ME (180px circle), Show my code,
  Add login, Save, Link my parent, Accept, Resolve, Rescue
  open-links, switch-mode buttons, active language/theme chips,
  active tab — uses lavender-grey fill `#C7D2FE` in BOTH themes
  with dark text `#0F172A` (11.97:1). Pressed state is a deeper
  lavender `#A5B4FC` (8.96:1). The fill is EXACTLY the headline's second
  line in dark ("Help is one tap away." is `#C7D2FE`) — buttons
  match the headline. (The muted slate-grey `#475569` buttons were
  built the same night and replaced; before that the soft-white
  pearl fill `#F1F5F9` / `#F8FAFC` was "too bright white".) The
  HELP ME halo is the same lavender. Headline second line is soft
  lavender-grey `#C7D2FE` in dark, muted slate-indigo `#4F46E5` in
  light — `#C7D2FE` as text on the light page is only 1.38:1, too
  weak to read, so the light headline keeps the indigo while the
  light buttons still use the `#C7D2FE` fill (contrast there is
  measured text-on-fill). Red is kept only where it means danger:
  End/Cancel, Delete, errors, unlink. "Success" states are neutral
  slate now (green is banned) — meaning is carried by the words.

- **Browser back button (2026-12-04):** the web app mirrors every
  main-screen navigation into a `window.history` entry
  (`src/navigation.ts`), so the browser/phone back button walks back
  through the app instead of leaving the site: mode picker →
  Parent/Child home → session / pairing / Settings, one step per
  press. Child tabs (Vault / Rescue / Activity) never push entries.
  In-app back controls (Settings Back, pairing Back, session End)
  call `history.back()`, so browser back and in-app back share one
  path (`popstate` → apply screen) and can never disagree. At the
  root (mode picker on first launch, otherwise the saved mode's home)
  there is nothing to pop — the browser back button exits the site
  as normal; the user is never trapped. The Settings-internal
  pairing view is a sub-view, not a main screen — browser back from
  it closes Settings entirely. All history access is guarded, so the
  native phone app is unaffected. Page reload resets to the root
  screen; no deep links yet.

## What the backend does NOT do (MVP)

- No auto-login to Netflix/Prime on the parent's devices. The kid completes
  logins with the vault + activation codes, like they would today, just faster.
- No bank/UPI credentials. Entertainment + everyday websites only.

## Still to build (after MVP)

- Daily.co call rooms + screen share wiring.
- Native passkeys verified on a real device (see "Login" below — the
  server ceremony is verified; the native path needs an EAS dev build +
  a physical device, and iOS needs the Apple Developer Program).
- EAS builds → run `eas init` + build (needs a free Expo account; see
  `docs/push-notifications.md`). Android first; iOS push needs Apple
  Developer Program ($99/year).
- ~~Retire `apps/kid-web` once the unified app is live.~~ RETIRED 2026-12-05: `apps/kid-web` deleted (recoverable trash until 2027-01-04) — superseded by the unified app's Child mode; the unified app is live and verified.

## Deploy

- Backend: Azure App Service F1 (free tier), `https://seniorhelper-api.azurewebsites.net`.
  **Before the new backend goes live, set `VAULT_ENCRYPTION_KEY` as an
  Azure app setting** (generate: `openssl rand -hex 32`). Without it the
  server runs on a dev-only fallback key and logs a warning.
- Unified app: EAS Build; web export via `npx expo export --platform web`.
  The web export must be redeployed together with the backend — the new
  app sends the family token on every API call.
- Web app is a PWA: `public/manifest.json` + icons (192/512, maskable,
  Apple touch icon) are copied into the export, and
  `scripts/inject-pwa-links.mjs` (run by `npm run export:web`) adds the
  manifest + apple-touch-icon links to `dist/index.html` — Expo 58's
  export does not link the manifest itself. App name "SeniorHelper",
  standalone display, dark-navy theme color `#080D18`.
- Kid web: stays deployed on Azure until the unified app replaces it.

<!-- BEGIN LOGIN SECTION (added 2026-12-05, login agent) -->
## Login: pairing code + passkeys + app PIN (built 2026-12-05)

### Login decision: pairing-code login, deliberately NOT OTP login

The login is the pairing code, formalized: a logged-out / unlinked device
shows "Log in with your family code" (`src/screens/LoginScreen.tsx`) —
the parent shows the big 6-digit code, the child enters it, and the token
persists per device afterwards. An OTP login (SMS / email code) was
explicitly rejected as the design: OTP recreates the exact lockout problem
this app exists to solve (a parent locked out of their phone / email can't
receive a code), and it needs paid providers. There are NO OTP endpoints,
no phone OTP, no email OTP anywhere in the backend. If a future agent
proposes OTP login, this paragraph is the decision to re-read first.

### Passkeys — the day-to-day login

- First-time setup = the pairing code links parent and child; during that
  same setup each device creates its passkey (offered right after linking,
  and any time later in Settings → Passkey login). Day-to-day login = one
  passkey tap. Server stores ONLY public keys + credential IDs
  (`passkeys.json`) — never a private key, never a secret.
- Libraries (verified from the installed packages, 2026-12-05):
  `@simplewebauthn/server` 14.1.0 + `@simplewebauthn/browser` 14.0.0
  (web) and `react-native-passkeys` 0.4.2 (native, `create` / `get` take
  the same options JSON the server issues). The `@oportet/passkeys`
  0.5.6 fork was NOT used: it requires iOS 26+ and Android 15+, which
  would exclude phones parents actually own. `expo-passkeys` was avoided
  (self-declared not production-ready). Note: SimpleWebAuthn v14 dropped
  the `identifyRegistrationError` / `identifyAuthenticationError`
  helpers — the app maps errors by `error.name` instead. And a string
  challenge passed to `generateRegistrationOptions` gets UTF-8-encoded
  and re-encoded by the library — the backend passes the challenge as
  raw bytes (`Buffer.from(challenge, "base64url")`) so the stored
  challenge, the options challenge, and the verified challenge agree.
- NO BIOMETRICS REQUIRED: user verification is `preferred` — the phone's
  own lock (fingerprint / face OR device PIN / pattern / password)
  satisfies it. If a phone has NO screen lock set, passkey creation fails
  — the app says so plainly and offers the PIN / pairing-code path, never
  a silent failure. Support is detected at runtime
  (`src/passkeys.ts` → `getPasskeySupport()`); login options that cannot
  work on that device are never shown.
- Fallback chain (a parent must NEVER be locked out): passkey → optional
  4-digit app PIN (Settings, off by default; only a salted SHA-256 hash
  is stored server-side per device, verify throttled to 5 wrong tries
  per 15 minutes → 429; forgot it → log in with a fresh family code) →
  fresh pairing code from the other side (the recovery path, unchanged).
- Sessions EXPIRE after 30 days (family token and passkey session tokens
  alike). On expiry the app prompts one passkey tap to re-authenticate —
  the token is time-limited, not a permanent credential. An expired token
  gets 401 `session_expired` (distinct from generic 401) so the app can
  tell "tap your passkey again" from "unknown token". A passkey login on
  one device never logs out the other side: it mints a separate
  auth-session token (`auth-sessions.json`, hash only on disk).
- Ceremony endpoints: `POST /api/passkeys/register/options` + `/verify`
  (authed), `GET /api/passkeys` (metadata only), `DELETE /api/passkeys/:id`
  (revoke), `POST /api/passkeys/authenticate/options` + `/verify` (public,
  discoverable/usernameless). Challenges live in memory only (5-minute
  TTL, single-use); a restart invalidates an in-flight ceremony.
- RP ID: `RP_ID` env, else `seniorhelper-kid-web.azurewebsites.net` on
  Azure, else `localhost`. Expected origins: `RP_ORIGINS` env, else
  `https://<rpId>` (+ `http://localhost:8081/19006/8080` for local dev).
- VERIFICATION STATUS (2026-12-05): the server ceremony is verified
  end-to-end with a real WebAuthn cryptographic flow (software ES256
  authenticator, fmt "none": registration stores the public key,
  authentication yields a session that calls `/api/sessions`, unknown
  credential / tampered signature → 401, replayed challenge → 400;
  see `/tmp/test-login.mjs`, `/tmp/test-persist.mjs`). The WEB client
  (`@simplewebauthn/browser` calls in `src/passkeys.ts`) is built and
  bundled but has NOT been run in a real browser yet — verify one
  registration + one login in the deployed web app before calling web
  passkeys done. NATIVE is PREPARED, NOT VERIFIED: library installed,
  `assetlinks.json` + `apple-app-site-association` hosted under
  `public/.well-known/` (copied into the web export), native code path
  in `src/passkeys.ts` via dynamic import — but it needs an EAS dev
  build (not Expo Go) + the user's free Expo account + a physical
  device. Two placeholders MUST be filled before native works:
  the SHA-256 cert fingerprint in `assetlinks.json` (from
  `eas credentials` after the first build) and the Apple Team ID in
  `apple-app-site-association` (needs the Apple Developer Program,
  $99/year — iOS is blocked on that; Android-first).

### app.json additions passkeys need (DOCUMENTED ONLY — do not edit app.json here)

```json
{
  "expo": {
    "android": {
      "package": "com.seniorhelper.app"
    },
    "ios": {
      "bundleIdentifier": "com.seniorhelper.app",
      "associatedDomains": ["webcredentials:seniorhelper-kid-web.azurewebsites.net"]
    },
    "plugins": [
      ["expo-build-properties", { "ios": { "deploymentTarget": "15.0" }, "android": { "compileSdkVersion": 34 } }]
    ]
  }
}
```

`react-native-passkeys` itself needs no config plugin (Expo module,
autolinked); the associated domain + build properties above are what
`app.json` is missing. Android `compileSdkVersion` must be at least 34
(per the library README). Apply with the EAS build, not by hand-editing
here — another agent owns `app.json` (PWA config).

### Server-saved settings (per family + role)

`GET /api/settings?role=parent|child[&deviceId=...]` and
`PATCH /api/settings` (`settings.json`). Settings: theme
(light/dark/system), language (en/gu/hi), notifications on/off, alert
channels `{ push, whatsapp, email }`, display name. The app loads from
the server on launch and saves on every change; AsyncStorage stays only
as the offline cache. Migration: families linked before this build keep
working untouched — on next launch, if the server has no settings record
for the role (`stored: false`), the device uploads its local
theme/language once; afterwards the server wins. Alert channels are
live since 2026-12-05 (dispatcher in `backend/src/alerts.ts`, email via
Resend, WhatsApp via Meta — both env-gated, see the "Push notifications
+ email / WhatsApp alerts" section above); contacts (`emailAddress`,
`whatsappNumber`) are set in Settings → Alerts.
The PIN hash is NEVER in a settings response — only a per-device
`pinSet` boolean. Display names are set in Settings and shown on the
other side's screens ("Logged in as …").

### Three-layer fallback status

Passkeys are the built path (web client built, server verified,
native prepared-not-verified). The three-layer fallback
(expo-secure-store on native, httpOnly Secure cookie on web, hashed
tokens on server) was NOT built — it is only needed if passkeys prove
infeasible, and they did not. Do not build it unless a real check
fails; if that ever happens, note the API/web-app cross-subdomain
cookie question in the brief (azurewebsites.net is on the Public
Suffix List — verify whether SameSite=Lax is actually sent on a
cross-subdomain fetch, else SameSite=None; Secure).

### Session-screen wording (2026-12-05)

When a help request is queued offline, the session screen shows "Your
help request will send when you're back online." (strings key
`queuedNote`, EN/GU/HI) instead of the generic offline note, decided
via `src/offlineQueue.ts` → `hasQueuedHelp()`. Nothing else about the
session screen changed.
<!-- END LOGIN SECTION (added 2026-12-05, login agent) -->
