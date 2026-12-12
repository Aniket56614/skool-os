# Landing visual refresh / 2026-10-24

The user requested a better header, stronger imagery and Three.js where useful. This update changes the public landing page; the existing application and server authorization remain intact.

## Delivered

- Floating navigation bar with a clearer brand area, grouped desktop links, separate sign-in and a compact primary action. Appearance selection is available in the mobile sheet and footer.
- Centered, sentence-case display typography with restrained coral emphasis and clearer actions.
- Original miniature campus in Three.js: classroom wings, an open archway, courtyard, trees and school bus. The camera frames the model from its projected bounds. Pointer movement produces gentle, demand-rendered parallax.
- A complete server-rendered SVG campus poster. The Three.js chunk loads after load/idle only at widths of at least 768px with a fine pointer, no reduced-motion preference and no data-saving preference. Narrow/touch layouts and unsupported WebGL retain the poster.
- Renderer pauses when settled, offscreen or hidden. Geometry, materials, shadow resources, observers, listeners and the renderer are disposed on unmount. Lost WebGL contexts reveal the poster.
- Original, consistently styled attendance, receipt, focus, transport and family illustrations replace the old screenshots throughout the public narrative. They are labeled as workflow illustrations and contain no private records or invented customer statistics.
- A five-part connected-module diagram replaces the old full dashboard reveal. Existing story disclosures, Base UI role tabs, pricing data, trial/demo destinations and legal/contact links remain.

Three.js 0.186.1 is the only new runtime dependency; @types/three is development-only. No rendering wrapper, remote model, texture download or post-processing package was added.

## Verification

| Check | Result |
| --- | --- |
| Production build / TypeScript | Final build passed, including the fine-pointer guard, lifecycle cleanup, TypeScript and all 87 static outputs |
| Changed-file ESLint | All seven changed/new landing TS/TSX files passed; the final campus-scene guard follow-up also passed |
| Rendered HTML | One H1, no duplicate IDs, no broken same-page fragments, campus poster present, and no old `/landing/` product images rendered |
| Business logic / authorization | No new changes to actions, auth, plans, Prisma or proxy. No database writes performed |
| Desktop Chrome | Floating header, centered hero, working 3D model and illustrated transport section were observed. Initial campus clipping was corrected by deriving camera bounds from the model; the final framing correction has not been visually rechecked |
| Further browser checks | User chose to finish without more browser checks after active input interrupted control. Mobile widths, final framing, reduced-motion/device fallbacks, refreshed interaction tests and production Lighthouse are unverified for this revision |
| Diff check | `git diff --check` passed |

Historical regression results and Lighthouse scores in the other redesign documents apply to the previous version. They are not measurements of this new visual revision. No new WCAG-compliance or performance-score claim is made.
