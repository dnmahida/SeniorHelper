# SeniorHelper

**Your parents never get locked out again.**

A DIY remote tech-help app for NRI kids whose parents live in India. When mom gets
logged out of Netflix on the TV or dad can't get into a website, you fix it from
your phone in minutes.

## Structure

- `apps/parent-app` — the senior side. One big Help button, huge text,
  Gujarati/Hindi/English. Expo: iOS and Android from one codebase.
- `apps/kid-web` — your side, as a website. Family vault, TV rescue flows, OTP
  relay, activity log. Runs on your laptop and phone — no install, because
  entering TV codes and passwords is browser work anyway.
- `backend` — Node + Fastify API, runs on Azure App Service (free tier).
- `infra` — Bicep template for the Azure resources.
- `docs` — product and architecture notes.

## Quickstart

Requires Node 22 (`nvm use`).

```bash
# install everything
npm install

# parent app (senior side)
npm run start --workspace=apps/parent-app

# kid console (website)
npm run dev --workspace=apps/kid-web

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
