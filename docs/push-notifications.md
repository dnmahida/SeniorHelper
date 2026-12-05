# Push notifications

Real push alerts for the help loop, built 2026-12-04. When the parent
presses HELP, the kid's phone buzzes even with the app closed.

## How it works

**App side** (`apps/parent-app/src/push.ts`, `expo-notifications`):

1. On launch (when linked), the app syncs its push token: it asks for
   notification permission once, gets the Expo push token
   (`ExponentPushToken[...]`), stores it in AsyncStorage
   (`seniorhelper.expoPushToken.v1`) and sends it to the backend with
   the family token, tagged with the device's role (`parent` / `child`).
2. The token is re-sent on every app launch — the backend stores tokens
   in memory, so a restart wipes them and the next launch self-heals.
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
- On `POST /api/sessions` (HELP pressed): pushes to the family's CHILD
  tokens — "Your parent needs help" (+ parent name / issue when present).
- On `PATCH /api/sessions` to `accepted` / `resolved`: pushes to the
  family's PARENT tokens — "Your child is helping" / "All fixed!".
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

## EAS build config

- `apps/parent-app/eas.json`: `preview` profile (Android APK, internal
  distribution) and `production` profile (Android app bundle + iOS
  release).
- `apps/parent-app/app.json`: `expo-notifications` plugin with the teal
  accent color (`#0E7C6B`) and notification icon
  (`./assets/notification-icon.png`, white "S" on transparent).
  Package/bundle id is `com.seniorhelper.app` on both platforms.

## What the user must do next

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

## Limits

- Tokens are in-memory, like everything else — a backend restart wipes
  them; apps re-register on next launch.
- The Expo push API is a best-effort delivery service: a push can be
  delayed or dropped by FCM/APNs. The 5-second in-app poll remains the
  reliable path while the app is open.
- Web push is not implemented (needs VAPID + a service worker + the site
  added to the iPhone home screen). If the web app is the only client,
  there are no push alerts — polling only.
