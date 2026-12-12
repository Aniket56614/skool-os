# Motion and sign-in / 2026-10-25

The user requested a more creative, animated landing page, Three.js on sign-in and use of REA. No new dependency was needed.

## REA investigation

The REA skill at `C:/Users/visha/.agents/skills/reverse-engineer-anything/SKILL.md` was applied. The attempted passive browser inventory at `http://127.0.0.1:9222` returned `provider_unavailable / endpoint_unreachable`. No browser configuration or security setting was changed.

REA then inspected this app's existing production JavaScript at `.next/static/chunks`, without executing it. It parsed 190 JavaScript files / 6,646,341 bytes with zero parse failures. Expanded relationship and semantic coverage was **partial**, constrained by analyzer budgets. These results do not establish runtime execution, visual appearance or authentication behavior.

- Parent analysis: `ev_bf2ab91549d406ce1ba692a7ec29cb35f7538c13f405a54e2683ce9a2bb10e86`
- Summary: `ev_a72ef51e40bb4e77b2695236c113d7c595f6442cd99b7906437b425aaa930f0a`
- Campus entry module: `114xrkkze79js.js`, SHA-256 `4109756c0ed0f667fbda4267c9507414fdd2e910e73080a096f1382dcf323bb4`
- Focused module Evidence: `ev_63d4115bff04b0ac8adfb4cda7fc2a153f89de3ddf2576f0fb1733cc488abf67`
- Baseline directory digest: `9507ea11e080109c2ff0ebde90f42cc45a4082212faefac077108f0a35fa762a`

Source inspection separately established that the earlier campus only eased pointer movement and that AuthShell still used the original teacher-register screenshot. Those source findings, rather than a claim of live REA observation, guided the implementation.

## Implemented behavior

- Shared Three.js lifecycle with campus and portal variants. The campus bus travels along a foreground lane, and small signals follow an elliptical path. Sign-in uses a coral gateway, gently floating book and orbiting record cards.
- Maximum 30 render frames per second while visible. Time stops while paused or hidden so returning to the page does not jump the animation forward. The loop is suspended offscreen/hidden and releases geometry, materials, shadow maps, listeners and observers on unmount.
- Pause/play controls work through the shared controller and also pause CSS poster/tag animation. Narrow/coarse-pointer, reduced-motion, data-saving and unavailable WebGL conditions keep the complete SVG poster. The auth artwork is hidden on narrow layouts so the form stays primary.
- Scroll-linked chapter reveals, an understated reading-progress line, a finite hero entrance and deliberate hover treatments. Content remains visible when scroll animation support is absent. Reduced motion disables these additions.
- AuthShell has a coordinated carbon art panel and clearer form hierarchy. Existing login fields, handlers, notices, two-factor flow and server authorization were not changed. The shared shell also serves trial and recovery pages.

## Verification

| Check | Actual result |
| --- | --- |
| Changed-file lint | Passed for the changed landing/auth TS/TSX files after the final camera and control corrections |
| Auth regression tests | 13 tests passed across validation and TOTP suites. The first sandboxed attempt could not load Vitest config; the authorized rerun passed |
| Production build / TypeScript | Final build passed, including TypeScript, page-data collection and all 87 static outputs |
| Production HTTP / markup | `/`, `/login`, `/request-trial` and `/forgot-password` returned 200. Each rendered one H1/main, the correct scene and one pause control, no duplicate IDs/broken same-page fragments and no old screenshot images. Auth pages retained their forms |
| Diff check | `git diff --check` passed |
| Live REA browser observation | Unavailable: no reachable CDP endpoint |
| Visual/mobile/performance checks | Not repeated; the prior request to finish without further browser control was respected. No new Lighthouse or compliance claim |

This ledger distinguishes REA artifact evidence, source inspection, implementation choices and unverified runtime behavior. Previous Lighthouse scores and full-suite results belong to earlier revisions.
