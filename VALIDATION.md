# Validation — 12 November 2026

- Dependency installation: successful; consistent npm lockfile included.
- `npm run lint`: passed.
- `npm run build`: passed; static output in `dist/`.
- `npm audit --omit=dev`: zero known vulnerabilities at validation time. Initial full installation audit also reported zero vulnerabilities.
- `npm test`: 8 tests passed in 43.4 seconds in local headless Google Chrome.

## Automated checks

1. Splash requires deliberate entry. Homepage, frame picker and capture navigation render at 1440px desktop, 768px tablet and 390px mobile.
2. Eight selectable frames; active selection; leave/cancel/discard confirmation.
3. No horizontal overflow on homepage, picker, editor or results at all three widths.
4. All eight frame configurations render at 720 × 2400 and produce distinct outputs.
5. All ten pixel filters produce distinct outputs on controlled synthetic fixtures.
6. Center cropping preserves slot aspect; mirror reverses a two-color fixture correctly.
7. Synthetic MediaStream capture exercises the real video/canvas capture path, three-second countdown, retake, four confirmations, editing and download.
8. Captured pixels match default mirrored preview orientation on the synthetic stream; stream stops on leaving capture.
9. PNG download event and filename verified; synthetic exported PNG retained in ignored `test-results/`.
10. Unsupported-camera and permission-denied errors are actionable and permit retry.
11. Missing session recovery, reduced-motion animation suppression and keyboard focus for the skip link.
12. No uncaught browser page errors in responsive navigation or the complete synthetic session.

Screenshots for all widths are in ignored `test-results/`; desktop/mobile homepage, mobile editor, and tablet results were also visually inspected. Test images contain synthetic color panels, not camera photos. A retake stream-attachment bug and a discard-navigation race found during testing were fixed before the passing final run.

## Unverified / release review

Physical camera hardware, actual browser permission dialogs, real front/back camera selection, device rotation, and mobile Safari/Android download behavior were not verified. Automated permission responses and synthetic streams are not substitutes for those checks. No formal screen-reader or WCAG audit was performed; keyboard focus, semantic controls, native modal confirmation, reduced motion and responsive rendering have basic coverage.

The app has no known failing automated checks. Deployment, GitHub repository creation, staging, commits and pushes were not performed. Build and SPA routing configuration are prepared for Vercel; no hosted deployment has been validated.

## Camera workspace follow-up

Scoped camera responsiveness changes: centered 1160px capture page, 640px camera maximum, 4:3 preview, separate progress panel, and smaller camera on desktop windows at most 800px high. Mobile stacks the workspace with 44px minimum controls. Video and review images use contain sizing, preserving their aspect without extra preview cropping. A portrait guide is calculated from actual video dimensions and the existing export geometry; the guide indicates the exact center crop used for capture and export. This does not increase a camera's native field of view. Mirror is a horizontal reflection only; no magnifying transform or zoom constraint is used.

Final follow-up verification:

- `npm run lint` and `npm run build`: passed.
- `npm test`: all 11 tests passed in 1.5 minutes.
- Live synthetic stream screenshots and bounds checked at 1440 × 900, 1440 × 768, 1024 × 768, 768 × 900, and 390 × 844. No horizontal overflow; desktop capture buttons fit within the tested viewport heights. All requested widths were also visually inspected.
- Synthetic 1280 × 960, 1920 × 1080 and 720 × 1280 streams verify guide geometry, mirror on/off, upright orientation, captured pixel positions and matching export crop. Camera-switch facing-mode request checked; this does not prove physical camera switching.
- Existing countdown, retake, four-photo confirmation, cleanup, filters and PNG download regression passed. The cleanup assertion now waits for React's asynchronous unmount effect rather than sampling before it finishes.
- No runtime console errors in the new camera framing tests.

Physical webcam and phone-camera behavior remains unverified. No new dependencies, Git operations, or deployment were performed.
