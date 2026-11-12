# badbooth design system

Neo Editorial Photo Studio: oversized grotesque headings, italic serif emphasis, warm paper backgrounds, fine rules, asymmetric frame studies, and restrained acid-lime accents. Original canvas line illustrations introduce the frames without pretending to show captured photographs.

## Tokens

All global values are defined in `src/styles.css` under `:root`.

| Token | Value / purpose |
| --- | --- |
| Background | #F7F6F2 |
| Ink | #171717 |
| Surface | #FFFFFF |
| Primary accent | #D9FF70 |
| Secondary accent | #D6D0FF |
| Muted | #77746E |
| Border | #DDDBD5 |
| Interface font | Arial / Helvetica / sans-serif, a local modern grotesque stack |
| Editorial emphasis | Georgia italic |
| Spacing base | 8px; typical sections 24–84px |
| Card radius | 14px |
| Controls | 999px pill or circular icon button |
| Shadow | 0 16px 45px #17171712 |
| Transition | 180ms ease |
| Content width | 1320px |

Responsive breakpoints: 700px mobile, 1000px tablet, 1500px large desktop. These literal CSS media-query boundaries are documented here because custom properties cannot be used in media query conditions. Mobile frames use two columns, camera contact sheets use four thumbnails, and editing becomes a single column.

Display type scales from 43px studio headings to 104px hero type and a fluid splash wordmark. Body copy is 13–15px, supporting labels 8–12px. Small labels are uppercase with tracking; never use them for essential instructions. The muted palette is reserved for supporting information.

## Components

`src/components.jsx` provides Navbar, Button, IconButton, SectionHeading, FrameCard, FilterCard, ProgressIndicator, Dialog, Toast, LoadingState, EmptyState, Footer, and Strip. Buttons use verbs; icon-only buttons require labels. Primary actions use black pills; lime is reserved for entry and active highlights. Cards have consistent radii and active outlines. State must be conveyed by text and ARIA as well as color.

The native modal dialog traps focus, closes on Escape, and asks before discarding a session. Progress is an ordered list with `aria-current`. Selected filters and frames use `aria-pressed`. Error messages use alerts and nonurgent notifications use status regions. Focus outlines are visible and a skip link leads to main content. No emojis or external social links are used.

Motion is limited to a slow marquee, rotating decorative asterisk, and short hover transitions. `prefers-reduced-motion` removes animation, transition, smooth scrolling, and decorative strip rotation. No animation blocks entry.

## Frame and photo conventions

`src/studio.js` is the source of truth for eight original frames. The renderer controls illustration, decoration, typography, four portrait photo slots, and footer. Picker, editor, result, and export all use this renderer. PNG output is 720 × 2400; photo slots are 400 × 462 with center-cover cropping and no stretching. Wider side margins preserve the portrait aspect in this tall-strip format. Captures are 800 × 924 for local detail without unbounded source images.

Filters alter pixel channels directly rather than relying on browser canvas-filter support. Original captures are immutable JPEG data URLs in React memory. Filter swatches are abstract CSS illustrations indicating mood; the full strip is the accurate processed preview. Export always rebuilds from the original captures and selected configuration. Decorative silhouettes appear only in empty frame previews, never in a downloadable result.
