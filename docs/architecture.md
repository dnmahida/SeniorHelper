# Architecture

## Stack (chosen 2026-10-17)

| Piece | Choice | Why |
|---|---|---|
| Parent app (senior) | Expo 58, React Native | One codebase for iOS + Android. Huge buttons, trilingual UI. |
| Kid console | Vite + React web app | The kid enters TV codes and passwords — that's browser work. Runs on laptop and phone, nothing to install. |
| Backend | Node + Fastify 5, TypeScript | Runs on Azure App Service free tier (F1). Same language everywhere. |
| Realtime calls | Daily.co (planned) | Don't self-host WebRTC/TURN on a free tier. Daily.co gives video rooms + screen share via one API. |
| Vault crypto | AES-256-GCM, key in env | Passwords encrypted at rest. Kid console gets 60-second reveal tokens, only inside an active session. |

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
Kid web console → Azure Static Web Apps (free tier) or any static host.
Parent app → EAS Build → TestFlight / Play internal track.
