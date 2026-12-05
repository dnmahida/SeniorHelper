# SeniorHelper

**Your parents never get locked out again.**

A DIY remote tech-help app for NRI kids whose parents live in India. When mom gets
logged out of Netflix on the TV or dad can't get into a website, you fix it from
your phone in minutes.

## Structure

- `apps/parent-app` — one app, two modes. Parent mode: one big Help button, huge text,
  Gujarati/Hindi/English. Child mode: family vault, TV rescue flows, OTP
  relay, activity log. Expo: iOS and Android from one codebase.
  (The old separate `apps/kid-web` console was retired 2026-12-05 — Child
  mode replaces it.)
- `backend` — Node + Fastify API, runs on Azure App Service (free tier).
- `infra` — Bicep template for the Azure resources.
- `docs` — product and architecture notes.

## Quickstart

Requires Node 22 (`nvm use`).

```bash
# install everything
npm install

# parent app (senior + child modes)
npm run start --workspace=apps/parent-app

# backend
npm run dev --workspace=backend
```

Open the apps with Expo Go, or `npm run ios` / `npm run android` for simulators.

## Deploy the backend to Azure

```bash
az login
az deployment group create \
  --resource-group seniorhelper-rg \
  --template-file infra/main.bicep
```

See `docs/architecture.md` for stack decisions and the realtime-call plan.
