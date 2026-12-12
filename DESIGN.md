# Skool OS / Editorial Tech Luxury

## Current direction

Porcelain / Carbon / Vermilion. This direction supersedes the earlier heritage palette and serif composition. Marketing communicates School, in sync. through confident modern grotesk typography, an original miniature campus and cohesive workflow illustrations. The user requested this more expressive direction on 2026-10-24; it supersedes the screenshot-led public composition. The application is a practical neutral workspace. Brand color is never a substitute for semantic status.

## Research and decisions

- [The First The Last](https://thefirstthelast.agency/), current homepage inspected on 2026-10-24: broad display typography, extremely compact utility navigation, small labels offset above the display baseline and an almost edge-to-edge cinematic image field. Adopt the hierarchy, negative space and scale contrast. Do not copy its slogan, imagery, typography, logo, animations or grid of video panels. Mobile and scroll interactions were not verified: the user stopped Computer Use with Escape after desktop inspection.
- [Awesome DESIGN.md](https://github.com/VoltAgent/awesome-design-md): use its distinction between agent behavior and a product design language. [Sanity](https://github.com/VoltAgent/awesome-design-md/blob/main/design-md/sanity/DESIGN.md) informs scale contrast and selective accent; [Linear](https://github.com/VoltAgent/awesome-design-md/blob/main/design-md/linear.app/DESIGN.md) informs density, surfaces and predictable states; [Vercel](https://github.com/VoltAgent/awesome-design-md/blob/main/design-md/vercel/DESIGN.md) informs crisp controls. None of their palettes or complete compositions is adopted.
- General Sans was evaluated from the official Fontshare package. Instrument Sans was selected instead: its SIL Open Font License is suitable for the public source/distribution workflow. The license is in `docs/licenses/instrument-sans-OFL.txt`. No Fontshare binaries are included.
- [Karpathy guidelines](https://github.com/multica-ai/andrej-karpathy-skills) govern incremental implementation and explicit verification, as recorded in AGENTS.md.

## Color system

Source of truth: `src/app/globals.css`; consume semantic utility names, not per-component hex values.

| Role | Light | Dark |
| --- | --- | --- |
| Page canvas | #F5F3EE | #141414 |
| Card / form / popover | #FFFFFF | #222222 |
| Secondary surface | #EBE8E2 | #292929 |
| Primary text / action | #1C1C1C | #F7F5F1 |
| Muted text | #62615E | #BDBBB7 |
| Fine divider | #DEDBD5 | #363636 |
| Input boundary | #85817B | #89857E |
| Identity accent | #E65F49 | #F0806E |
| Readable accent ink | #B53F2C | #F0806E |
| Blush | #F5D5CD | #422D29 |

Vermilion itself is for non-text identity markers and large display emphasis; its darker ink companion is for small readable text. Primary CTAs use carbon/white. Destructive actions use a distinct deeper red and explicit wording. Green/amber/red remain semantic attendance and payment states; charts can use muted, distinguishable categorical colors without coloring the whole dashboard.

The application sidebar is neutral in both themes. Dark marketing bands own a carbon surface and matching text/control tokens; their contrast must not depend on the surrounding light theme.

## Typography

Instrument Sans is the primary variable family for headings, body and UI. Use the existing Geist Mono only for keyboard hints and technical identifiers. No decorative serif is needed. Fonts are self-hosted by Next.js with swap and metric-adjusted fallbacks.

- Hero: `clamp(4rem, 11vw, 10rem)`, weight 500, line-height 0.88-0.96, deliberate two-line composition. At narrow widths scale to fit complete words; never clip the headline.
- Marketing statements: 44-96px, weight 400-500, negative tracking around -0.055em.
- Feature titles: 32-64px. Descriptive body: 16-18px, max 45-58 characters per line.
- Utility labels: 11-13px; use sentence case unless a short index/eyebrow needs tracking.
- Application page title: 26-34px; body 14-16px, labels 12-14px. Tabular numerals for money and metrics. Marketing display sizes never leak into tables/forms.

## Composition and rhythm

Use a 12-column editorial grid with an 8px subscale (4/8/12/16/24/32/48/64/96). Public gutters: 20px at 360/390, 32px at tablet, 48-64px at desktop. Public canvas grows to 1600px, while dense product content retains the existing 1440px maximum. Marketing intervals range from 64px to 144px, with fine full-width rules creating chapters.

A compact floating header groups navigation centrally and keeps sign-in and the primary action distinct. A centered, sentence-case headline leads to concise copy and actions, then a wide original campus sculpture. Use a warm architectural material palette within the artwork. Below it, explain the connected product with a five-part module diagram and consistent workflow illustrations.

Alternate an open statement, interactive school-day narrative, carbon contrast band, varied product case studies, role perspectives, comparison rows, onboarding, fine-rule pricing and an oversized final CTA. Avoid running identical card grids one after another.

## Screenshots and credibility

The public landing page uses original code-native illustrations, explicitly labeled as illustrations. Do not present them as screenshots, live data or customer evidence. Historical Demo School captures remain unchanged for other existing surfaces. Do not recolor a capture to pretend it was recaptured. No private student data is queried for public previews. No invented testimonials, prices, adoption statistics or guarantees.

## Components and operational UI

- Primary button: carbon/white, flat; secondary: transparent or white with a strong neutral boundary. Marketing actions 44-48px tall. 8px corners, visible focus and existing pending/disabled semantics.
- Application cards: 10-12px corners, 1px dividers, minimal shadow. Tables use aligned headers, clear row boundaries and existing stacked mobile representation.
- Inputs: persistent labels, strong focus, 16px on phones and existing errors/help text. Dialogs, menus and tabs retain Base UI semantics and focus management.
- Sidebar: neutral surface, grouped labels, plain active background and restrained edge marker. Preserve role/module filtering, shortcuts, collapse behavior and the mobile tab bar.
- Operational overview: compact title, readable metrics and actual priority actions. Reduce ornamental icon motion; preserve existing attendance/save handling, financial formatting, receipts, academic actions and server authorization.
- Empty states: one quiet icon, explanatory text and a relevant working action. No decorative stack animation.

## Interaction and progressive enhancement

CSS first. Short 300-400ms hero translation can introduce the type; no opacity-hidden essential copy or mandatory preloader. Hover 150ms, menus/tabs 200ms. The user-requested Three.js campus is dynamically imported after load/idle on desktop only. The 2026-10-25 motion revision adds a travelling bus and connection signals on the landing page, plus an architectural gateway and floating book on sign-in. Ambient rendering is capped at 30fps, can be paused with a keyboard-accessible control, stops offscreen/hidden and releases GPU resources on unmount. Phones, reduced motion, data-saving mode and unavailable WebGL retain the complete SVG poster. Use progressive CSS view-timeline reveals for lower chapters and a small reading-progress line in the navigation; unsupported browsers keep all content visible. No scroll-jacking, long pinned stories, remote 3D assets or extra rendering framework. Continuous ambient motion belongs only inside the pausable scene.

The desktop school day uses native details/summary selection and a corresponding workflow illustration. Mobile renders all five stories vertically. Both work without JavaScript. Role perspectives use the existing Base UI Tabs and retain keyboard navigation. Pricing uses native details for its full matrix.

## Themes and responsiveness

An icon-only sun/moon button toggles light and dark. The choice is persisted in the existing same-site cookie, rendered server-side and resolved through semantic CSS variables. Before an explicit choice, the theme follows the system preference. No inversion, injected theme script or weakened CSP.

Required widths: 360, 390, 768, 1024, 1280, 1440, 1920. Narrow layouts use a navigation sheet, controlled display wrapping, vertically arranged cases and readable artwork. Tables scroll within their own containers or use existing card layouts. Touch does not depend on hover. Images include dimensions; product evidence must not become an unreadably tiny desktop dashboard on a phone.

## Accessibility and performance

Target WCAG 2.2 AA: visible focus, semantic landmarks, labels, keyboard behavior, status text and contrast (4.5:1 normal text, 3:1 large text and meaningful control boundaries). Token calculations are supporting evidence, not a compliance certificate. Forms preserve error announcements and auth boundaries.

Targets to measure in a production browser: LCP <=2.5s, CLS <=0.1, INP <=200ms, Lighthouse performance >=90 and accessibility >=95. Do not report scores without measurements. Keep assets local/optimized and avoid adding a motion runtime for CSS transitions.

## Examples

Correct: a large typographic hero followed by an original 3D campus with a complete static fallback; a neutral fee ledger with right-aligned tabular currency and a labeled overdue status; a fine-rule pricing comparison using real plan constants.

Incorrect: the old left-copy/right-dashboard hero with recolored buttons; emerald/gold decoration; coral on every dashboard tile; oversized rounded generic features; fabricated charts; hidden mobile stories; a frontend-only permission check.
