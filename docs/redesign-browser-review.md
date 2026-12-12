# Browser verification / 2026-10-24

Chrome native UI, using an isolated incognito window for public routes and the user's existing signed-in Demo School session for read-only dashboard inspection. The production preview runs at `http://localhost:3001`; development remains on port 3000.

## Findings and corrections

- At 390px, the header's trial link remained visible because its raw button classes included `inline-flex` alongside `hidden`. Merging those classes with the existing `cn` utility removes the conflicting display class. The corrected 360px and 390px screenshots show the logo, theme selector and navigation trigger fitting in the viewport.
- The desktop sign-in product preview made the two-column layout taller than its viewport. The auth layout now constrains the preview with grid rows and keeps the form column independently scrollable. A 1440 x 844px production screenshot confirms that the sign-in form, preview, caption and footer figures fit within the viewport.
- Lighthouse found an extra wrapper between a definition-list group and its terms/descriptions in the India-usability section. Removing it while moving the same padding to the group corrected both reported accessibility failures.
- Lighthouse identified the teacher-register preview as the mobile LCP image. It was lazy-loaded while the hidden desktop image was preloaded. The phone preview now loads eagerly at high priority, and the hidden desktop preview uses normal lazy loading.
- Native `content-visibility: auto` defers layout/paint for narrative sections below the initial hero and product reveal. Pricing and school-day anchors were visually rechecked after this change; content appears at the destination and the Accounts ledger image loads correctly.

## Observed states

| State | Evidence / limit |
| --- | --- |
| Signed-in dashboard | Desktop screenshot inspected: neutral sidebar, readable heading, priority actions and metric row. No database writes or workflow submissions performed |
| System/dark public page | Desktop and 390px screenshots inspected; neutral carbon surfaces and high-contrast type |
| Explicit light theme | Selected through the native theme control; subsequent page navigation retained the light preference |
| 360px | Hero/header/CTAs and teacher story inspected; no visible horizontal clipping in those sampled states |
| 390px | Hero/header/CTAs, phone reveal and navigation sheet inspected after the header correction |
| 768px | Hero/header/CTAs and wide product reveal inspected |
| 1024px | Desktop navigation and hero inspected; links and trial CTA fit |
| 1280px | Hero/header/CTAs and start of wide reveal inspected |
| 1440px / 1920px | System/dark hero/header/CTAs inspected; navigation fits and the wide canvas retains its maximum width |
| Navigation sheet | Opened in Chrome at 390px; links and actions visible; Escape dismissed it. Focus return/trapping not yet independently confirmed |
| School day | Mobile teacher story inspected. On desktop, selecting Accounts closed Teacher and showed the Accounts text, caption and loaded ledger image in the final production build |
| Role tabs | Clicking Teachers changed the panel. Arrow Right moved focus and Enter activated Finance team with the corresponding heading and ledger image |
| Production Lighthouse | Final: 85 performance / 100 accessibility / 100 best practices / 100 SEO. Performance remains below the 90 target; see measurements below |

This is a sampled visual review, not a claim that every page, theme and viewport combination has been tested. Chrome's active-input protection paused actions when input was detected in the review window; the user subsequently resumed access and the remaining width samples above were inspected.

## Additional production HTML checks

`/`, `/login`, `/request-trial`, `/privacy` and `/terms` each rendered one main landmark and one H1, no duplicate IDs, no images without an alt attribute, and no broken same-page fragment targets. These source checks do not replace assistive-technology or browser accessibility testing.

## Production lab measurements

Chrome DevTools Lighthouse 13.4.1, mobile navigation audit, simulated network and 4x CPU slowdown, local Next production server. Each row is one measured run; normal run-to-run variation applies.

| Build | Performance | Accessibility | LCP | TBT | CLS |
| --- | ---: | ---: | ---: | ---: | ---: |
| Before audit corrections | 75 | 94 | 4.63s | 368ms | 0 |
| Correct list markup / eager phone image | 80 | 100 | 3.29s | 477ms | 0 |
| Final / defer below-fold layout | 85 | 100 | 3.28s | 314ms | 0 |

Final FCP: 1.40s; Speed Index: 1.91s. Best practices and SEO scored 100 in all three runs. The final raw report is `lighthouse-mobile-final.json`; `lighthouse-mobile.json` preserves the intermediate run. LCP still exceeds the 2.5s target, and the performance score remains below 90. These are local lab measurements, not production field Core Web Vitals or an INP measurement.

Remaining manual coverage: every width in both themes, full focus trapping/return review, screen-reader review, all five mobile stories, and authenticated create/save/payment workflows. Existing regression tests cover business logic, but this browser review did not mutate live records. A Lighthouse accessibility score of 100 is not a WCAG compliance certificate.
