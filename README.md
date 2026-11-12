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

```sh
npm run lint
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

Create a GitHub repository named `badbooth` when ready. No Git history, staging, commit, push, or deployment has been performed. Import it into Vercel using the Vite preset, `npm run build`, output `dist`, and a current supported Node LTS. No environment variables or service credentials are required. The SPA rewrite configuration supports direct routes. Vercel provides HTTPS for camera access.

## Manual hardware review

Automated tests do not establish real hardware permission behavior. Before release, test permission grant/deny, actual front/back cameras, orientation and mirror on physical desktop and mobile devices, interruptions from other camera apps, and PNG saving on iOS Safari and Android Chrome. Camera availability and browser download behavior vary by device.
