# Alerts (push, WhatsApp, email)

One dispatcher sends every help-loop alert on every channel the family
has turned on. When the parent presses HELP, the kid is alerted; when
the kid accepts / resolves, the parent is alerted. Built 2026-12-05.

## How it works

**Dispatcher** (`backend/src/alerts.ts` — `dispatchAlert(familyId, role,
event, title, body, data)`):

- Called by `POST /api/sessions` (HELP → alert the CHILD) and by
  `PATCH /api/sessions` to `accepted` / `resolved` (alert the PARENT).
- Reads the family's per-role settings (`settings.json`) and sends on
  each ENABLED channel: push, WhatsApp, email. Channels run in
  parallel and are independent — a failure in one never blocks the
  others or the API response (fire-and-forget, exactly like push was).
- The master `Notifications` switch gates ALL channels for that role.
  A channel with no contact on file, or whose provider is not
  configured on the server, is skipped and logged — never an error.
- Families with no settings row yet get the defaults: notifications
  on, push on, WhatsApp/email off.

**Channels:**

| Channel | Sender | Needs on the server |
| --- | --- | --- |
| Push | Expo push API (`https://exp.host/--/api/v2/push/send`, no key) | Nothing — always "configured". Needs the EAS-built phone app + notification permission to actually arrive. |
| Email | Resend (`backend/src/email.ts`, plain fetch) | `RESEND_API_KEY`, `RESEND_FROM` |
| WhatsApp | Meta WhatsApp Business Cloud API (`backend/src/whatsapp.ts`, plain fetch) | `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` |

**Contacts** (per family + role, in `GET`/`PATCH /api/settings`):
`emailAddress` and `whatsappNumber` (E.164, e.g. `+919876543210` —
spaces/dashes typed by hand are stripped). The parent's alerts go to
the parent's contacts, the child's to the child's. Empty string clears
a contact; an invalid email / non-E.164 number is a 400. These are the
family's own contacts — returned to the owning family only, never to
anyone else.

**Provider status** (`GET /api/alerts/status`, public — booleans only,
no secrets, no contacts): `{ email, whatsapp, push }` = whether each
provider is configured on this server. The Settings screen reads it
and shows a plain-language "not set up yet" line per channel.

**App side** (`apps/parent-app/src/screens/SettingsScreen.tsx`,
"Alerts" section): per-channel toggles (Push / WhatsApp / Email) wired
to `GET`/`PATCH /api/settings`, editable email + WhatsApp number
fields (WhatsApp placeholder shows the +91 format), and a status line
per channel when its provider is not configured. Turning a channel on
with no contact on file shows a prompt to add the contact first
instead of turning it on. Client helpers: `getAlertsStatus()` in
`src/api/client.ts` (`getSettings` / `patchSettings` already existed).

**Secrets:** provider keys live ONLY in env vars (Azure app settings).
They are sent only in the `Authorization` header to their provider,
never logged, never returned by any API, never in an error message.
Logs carry only channel + event + HTTP status + the provider's short
error message.

## Push notifications (built 2026-12-04)

Real push alerts for the help loop. When the parent presses HELP, the
kid's phone buzzes even with the app closed.

**App side** (`apps/parent-app/src/push.ts`, `expo-notifications`):

1. On launch (when linked), the app syncs its push token: it asks for
   notification permission once, gets the Expo push token
   (`ExponentPushToken[...]`), stores it in AsyncStorage
   (`seniorhelper.expoPushToken.v1`) and sends it to the backend with
   the family token, tagged with the device's role (`parent` / `child`).
2. The token is re-sent on every app launch — the backend stores tokens
   in `push-tokens.json` (they survive a restart) and the next launch
   self-heals if anything changed.
3. If the OS rotates the token, the next launch picks up the new one
   (permission is only re-checked, never re-prompted, after the first
   grant). There is intentionally no `addPushTokenListener`: it receives
   the *native* device token, not the Expo token, and Expo warns against
   calling the token getter inside it.
4. Denied permission, simulator, or web: registration is skipped
   silently and the app keeps working on its 5-second polling alone.
   Nothing crashes, nothing blocks.

**Backend side** (`backend/src/index.ts`):

- `POST /api/push-tokens` (authed) — store `{ token, role, platform? }`
  per family. `DELETE /api/push-tokens` — remove a device's token
  (called on unlink, before the family token is cleared).
- Sending goes through Expo's push API
  (`POST https://exp.host/--/api/v2/push/send`, no API key needed).
  Expo delivers to FCM (Android) / APNs (iOS) with the credentials
  configured in the Expo dashboard at build time.
- Push sending **never fails an API call**: sends are fire-and-forget,
  wrapped in try/catch, and the normal session response is returned
  either way. A token Expo reports as `DeviceNotRegistered` is dropped
  from storage; other ticket errors are logged.

**Web:** push is a no-op — `getExpoPushTokenAsync` is not supported on
web, so `src/push.ts` returns early on `Platform.OS === "web"` and the
web app keeps polling. Real push needs the phone app (EAS build).

## EAS build config (push)

- `apps/parent-app/eas.json`: `preview` profile (Android APK, internal
  distribution) and `production` profile (Android app bundle + iOS
  release).
- `apps/parent-app/app.json`: `expo-notifications` plugin with the
  notification icon (`./assets/notification-icon.png`, white "S" on
  transparent). Package/bundle id is `com.seniorhelper.app` on both
  platforms.

## What the user must do next — per channel

### Push (free, no account beyond Expo)

1. **Create a free Expo account** at https://expo.dev (email + password,
   no card). This is the one step only the user can do.
2. In `apps/parent-app`, run:
   ```sh
   npm install -g eas-cli
   eas login
   eas init            # writes the real projectId into app.json (extra.eas.projectId)
   ```
   Until `eas init` runs, `src/push.ts` uses the placeholder projectId
   and skips registration with a warning — the app still works.
3. **Android build** (free):
   ```sh
   eas build --platform android --profile preview
   ```
   Install the APK on the phones. Android push works via Expo's push
   service with FCM configured in the Expo dashboard — free, no extra
   account needed.
4. **iOS build — NOT $0:** iPhone push needs an Apple Developer Program
   membership, **$99/year**. Without it there is no iOS build with push
   (and no TestFlight). The user tests on an iPhone, so the first real
   push test will be Android unless they pay the $99. State this
   plainly; do not build an iOS release and pretend it is free.

While push is not built yet, nothing breaks: the web app polls every
5 seconds and the session screen still updates.

### Email (free tier — Resend)

1. **Create a free Resend account** at https://resend.com (email +
   password, no card). Free tier: 100 emails/day, 3,000/month.
2. In the Resend dashboard, create an **API key** (API Keys → Create).
3. **Verify a sender domain** (Domains → Add Domain, add the DNS
   records Resend shows) — Resend only sends from verified domains.
   For a first test you can skip this: the backend defaults the sender
   to `onboarding@resend.dev`, but Resend only delivers those test
   emails to the Resend account owner's own address.
4. Set two **Azure app settings** on `seniorhelper-api` (or env vars
   locally): `RESEND_API_KEY=<the key>` and
   `RESEND_FROM=SeniorHelper <alerts@yourdomain.com>` (use the verified
   domain; omit `RESEND_FROM` to keep the `onboarding@resend.dev`
   test sender). Restart the backend (or redeploy) so it picks them up.
5. In the app, Settings → Alerts: add the email address for each side
   (parent / child) and turn Email on. `GET /api/alerts/status` flips
   `email` to `true` once the key is set, and the "not set up yet" line
   disappears.

While `RESEND_API_KEY` is unset: email is skipped and logged
(`[email] channel not configured`), the help loop is unaffected, and
the Settings screen says email isn't set up yet.

### WhatsApp (free to set up — Meta WhatsApp Business)

1. **Create a Meta developer app** at https://developers.facebook.com
   (free, no card) and add the **WhatsApp** product to it.
2. In the app's WhatsApp → API Setup, note the **Phone number ID** of
   the test/business number, and create a **permanent access token**
   (or a temporary one for testing — those expire in 24 hours).
   A real production number needs a WhatsApp Business number and
   Meta business verification; the test number works for trying it out.
3. **Create the message template** in WhatsApp Manager → Message
   templates: name `seniorhelper_alert`, category **UTILITY**,
   language `en_US`, body with two parameters, e.g.
   `{{1}}` on one line and `{{2}}` below it — the backend sends the
   alert title as `{{1}}` and the alert body as `{{2}}`. Wait for Meta
   to **approve** the template — unapproved / missing templates are
   rejected with a 400/401-style error and no message goes out.
   (Template text is an example — write the wording however you like,
   as long as it has exactly two `{{n}}` body parameters in order.)
4. Set two **Azure app settings** on `seniorhelper-api` (or env vars
   locally): `WHATSAPP_TOKEN=<the token>` and
   `WHATSAPP_PHONE_NUMBER_ID=<the phone number ID>`. Restart the
   backend (or redeploy).
5. In the app, Settings → Alerts: add the WhatsApp number for each
   side in E.164 format (`+91…` for India) and turn WhatsApp on.
   `GET /api/alerts/status` flips `whatsapp` to `true` once both vars
   are set.

While either var is unset: WhatsApp is skipped and logged
(`[whatsapp] channel not configured`), the help loop is unaffected,
and the Settings screen says WhatsApp isn't set up yet. Note the
Meta test number can only message numbers added as test recipients
until the business number is verified — if messages don't arrive,
check that first, then the template approval status.

## Limits

- Tokens are in `push-tokens.json` and survive restarts; apps
  re-register on next launch.
- The Expo push API is a best-effort delivery service: a push can be
  delayed or dropped by FCM/APNs. The 5-second in-app poll remains the
  reliable path while the app is open.
- Web push is not implemented (needs VAPID + a service worker + the site
  added to the iPhone home screen). If the web app is the only client,
  there are no push alerts — polling only.
- Email/WhatsApp alerts are plain text, one per help-loop event (HELP /
  accepted / resolved). No replies, no threading, no delivery receipts
  — the in-app session screen is the source of truth for status.
- Resend free tier caps at 100 emails/day; WhatsApp template messages
  are metered by Meta (the test tier is enough for a family, but check
  Meta's pricing before scaling beyond it).
