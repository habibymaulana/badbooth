# badbooth.

A free, private client-side photobooth for Neo. Independent React + Vite application; no backend, accounts, analytics, photo uploads, or persistence.

## Run locally

Use Node.js 22.12+ (Node 24 LTS recommended) and npm.

```sh
cd /Users/apple/badbooth
npm ci
npm run dev
```

Open the localhost URL printed by Vite. Camera access works on localhost or HTTPS. On a phone, use a deployed HTTPS site; an ordinary LAN HTTP address cannot access the camera.

## Local n8n delivery & automation

`badbooth.` runs locally only alongside local Docker n8n (`http://localhost:5678`). Copy `delivery.local.env.example` to `.env.local` (already gitignored) and configure the workflow in `n8n/badbooth-automation.json` (see `n8n/README.md`):

```sh
cd /Users/apple/Badbooth
npm run dev:local
```

This serves `badbooth.` on `http://127.0.0.1:5173` (binding `0.0.0.0:5173` so Docker n8n can reach `/api/delivery/cleanup` via `http://host.docker.internal:5173`), stores opt-in 24-hour session PNGs locally under `.local-delivery/`, logs activity events into local PostgreSQL (`badbooth.activity_logs`, viewable in browser at `/logs`), and dispatches Gmail strip attachments through n8n.

```sh
npm run lint
npm run test:unit
npm run build
npm run preview
npm test
```

The Playwright configuration uses the locally installed macOS Google Chrome executable. Set `launchOptions.executablePath` in `playwright.config.js` for another system or use a locally installed Playwright browser. Tests use controlled synthetic canvas fixtures, including a synthetic MediaStream; these are never shipped in the application or represented as real camera verification.

## Screens

Initial entry displays the deliberate-click splash without camera access. `/home` contains introduction, how it works, frame previews, and about. `/frames` chooses among eight templates. `/capture` requests camera access only when Enable camera is clicked, then supports mirror, front/back switching, countdown, retake, and confirmation. `/edit` applies ten real pixel filters to the complete strip. `/result` previews and downloads a 720 × 2400 PNG.

Session-dependent routes recover to the homepage on a fresh entry rather than attempting to restore missing photos. Navigation away from a started session opens a discard confirmation; browser refresh/close uses the browser's standard unsaved-session prompt. There is no persistent gallery. Save photos before leaving.

## Structure

- `src/App.jsx`: router, session state, entry, homepage, picker, editing and result
- `src/Camera.jsx`: real MediaDevices capture and track lifecycle
- `src/components.jsx`: reusable UI and renderer-backed strip preview
- `src/studio.js`: centralized frames, crop geometry, pixel filters and PNG renderer
- `src/styles.css`: tokens, responsive styling and reduced motion
- `tests/studio.spec.js`: responsive navigation, synthetic capture, mirror/crop/filter/export, errors and route recovery
- `DESIGN.md`: visual system and component conventions
- `vercel.json`: static SPA rewrites

## Privacy and implementation

Only camera permission is requested; audio is disabled. All photo processing happens in canvas. JPEG captures remain in tab memory; they are discarded on session exit and are never sent to a server. Camera tracks stop on departure or camera switch. Late permission resolutions after unmount are stopped too. Temporary PNG object URLs are revoked after a download grace period. Filenames include the frame and timestamp. Mobile downloads depend on browser behavior: look in Downloads, or save the image if your browser opens it.

Camera switching uses a browser facing-mode preference, and the actual reported mode determines default mirroring. Devices with a single camera may keep using that camera. Preview and capture use the same centered crop and mirror orientation. Canvas filter processing uses pixels, including browsers that do not support `CanvasRenderingContext2D.filter`.

## GitHub and Vercel readiness

Repository: `habibymaulana/badbooth` (`https://badbooth.vercel.app`). `api/delivery/[action].js` and `vercel.json` support both browser-only mode (features default off when unconfigured) and full opt-in cloud delivery matching `like-a-booth`:

- Copy env keys from `delivery.env.example` into Vercel Project Settings (Production): `DELIVERY_ORIGIN=https://badbooth.vercel.app`, `DELIVERY_SIGNING_SECRET` (64+ chars), `CRON_SECRET` (32+ chars), private Vercel Blob (`BLOB_READ_WRITE_TOKEN` or `BLOB_STORE_ID`), Upstash Redis (`UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`), `DELIVERY_PRIVATE_STORE_CONFIRMED=true`, `DELIVERY_CLEANUP_CONFIGURED=true`, `DELIVERY_ENABLED=true`.
- For email delivery on Vercel, configure either a public HTTPS n8n webhook (`N8N_EMAIL_WEBHOOK_URL`, `N8N_WEBHOOK_SECRET`) or `RESEND_API_KEY` + `RESEND_FROM`, and set `DELIVERY_EMAIL_ENABLED=true`.
- For `/logs` SQL telemetry on Vercel, attach a cloud PostgreSQL database (`DATABASE_URL` or `DATABASE_URL_POOLED`) and initialize `server/schema.sql`.
- Optional scheduled cleanup config is in `vercel.delivery.example.json`.

## Manual hardware review

Automated tests do not establish real hardware permission behavior. Before release, test permission grant/deny, actual front/back cameras, orientation and mirror on physical desktop and mobile devices, interruptions from other camera apps, and PNG saving on iOS Safari and Android Chrome. Camera availability and browser download behavior vary by device.
