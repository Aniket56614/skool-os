# Editorial redesign implementation plan

## Operational features / 2026-11-09

Scope: implement the requested teacher question bank, verified student pickup and regional-language messages inside the existing authenticated app. See [FEATURE_GUIDE.md](./FEATURE_GUIDE.md) for routes, roles, demo accounts and instructions. This is operational feature work beyond the earlier visual-only revisions below.

- Question bank: validated school/class/subject records; existing teacher examination scope; edit/archive ownership; saved question/answer snapshots; student and teacher print copies. The new permission follows the existing Examinations entitlement, without changing plan prices.
- Pickup: parents can authorise only linked active children; leadership/HR can issue an office pass with a guardian authorisation note. Codes are random eight-digit values stored as HMACs, expire in 15 minutes, are rate limited and are consumed with a conditional database update. Staff must confirm the identity check. Replacements revoke old pending passes; history and audit records retain the handover.
- Languages: own-account preference, school approval of Hindi/Marathi templates, English fallback, per-recipient in-app snapshots and queued delivery language. Absences, fee reminders, overdue balances and pickup confirmations carry structured source values. Unsupported messages keep their original text. Existing sender configuration, event switches and opt-outs remain in force.
- Database: migration adds three school-scoped models and message-language fields. The school purge removes the new dependent rows before their referenced records. Local runtime uses a separate loopback-only `skool_demo` database and fictional seeded accounts; no authentication bypass or hosted database is used.

Acceptance: teachers cannot use another class/subject or edit another author's question; parent/student roles cannot read answer keys; a parent cannot authorise an unrelated child or verify a gate pass; expired/revoked/used codes cannot complete handover; unapproved translations use English; template interpolation preserves source values; all three pages are available together in separate tabs with usage instructions.

Verification so far: full regression suite 624 passed / one skipped; four additional notification-language integration tests passed; TypeScript and Prisma validation passed; full ESLint passed with zero errors / 17 existing warnings. The seed test clock now starts before the seed module loads, and bundled `.agents/skills` tooling is excluded from application lint in the same way as `.claude/skills`.

Authenticated local browser checks: saved a question, generated/reopened a paper, viewed the labelled answer key and checked print-media isolation; issued/verified/consumed a pickup pass and observed reuse rejection; saved a language preference, approved Hindi and created a sample in-app notification. All three pages fit a 390px viewport without horizontal overflow and were returned to desktop width. Only the seeded principal session was exercised in the browser; other roles are covered by server-action permission tests. WhatsApp/SMS was not delivered externally; the local provider is console-only. Production build passed, including TypeScript and 90 prerendered outputs.

Read DESIGN.md for the product language and UI_AUDIT.md for architecture/baseline/risks.

## Current revision / motion and sign-in

### Local sign-in repair (2026-10-28)

Confirmed on the local checkout: no `.env`/`.env.local`, `DATABASE_URL` or `AUTH_SECRET` was configured, so authentication could not query PostgreSQL or sign a session. Next.js also rejected `127.0.0.1` dev resources. Add only loopback hosts to `allowedDevOrigins`, retain the existing LAN addresses, and preserve production origin checks. Login now returns a safe configuration/unavailability message; its redirect stays outside the error handler. The client handles transport failures and preserves Next.js control-flow exceptions. Explicit POST prevents unhydrated submissions from putting credentials in the URL.

Acceptance: local dev assets load without 403; setup failures render in the form; successful authentication still creates a session and redirects; invalid credentials and rate limits keep their behavior. No authentication bypass, new user, database migration or change to school permissions is part of this patch. A working database and session secret are still required to verify a real account sign-in.

CI follow-up: GitHub run 40203166488 stopped at lint with 15 CommonJS-import errors in bundled `.claude/skills` scripts and one render-purity error in platform approvals. ESLint now excludes that vendor tooling; approval rows and their timestamp are loaded together after the existing permission check. `typecheck` now runs `next typegen` before `tsc` for clean checkouts, as required by the installed Next.js guide. Local verification: full lint passed with zero errors / 17 warnings; TypeScript passed; 551 unit tests passed / one skipped. Vercel separately reports a blocked deployment; its authenticated detail message is still needed.

Theme-control follow-up: replace the shared dropdown with an accessible icon-only sun/moon button. Toggle the effective current theme, retain cookie persistence and system default before the first explicit choice, and remove obsolete select-specific header classes. Verify changed-file lint, production compilation and rendered button markup.

Theme-control verification: changed-file ESLint and production build/TypeScript passed. Login HTTP checks for light, dark and system cookies each rendered the correct root theme, one labeled icon button and zero select elements. Browser interaction was not repeated.

The 2026-10-25 request adds more creative animation to the landing page, a Three.js sign-in experience and an explicit REA investigation. `rea-motion-audit.md` records the evidence and limitations.

Acceptance criteria: the campus gains a moving bus and routed signals; sign-in gets a distinct animated portal; both scenes offer pause/play and honor reduced-motion/data-saving/device fallbacks; hidden/offscreen loops stop and resources are released. Scroll effects preserve visible content without JavaScript-dependent reveals. Auth actions, validation, two-factor logic, plan data and permissions remain unchanged. TypeScript, changed-file lint, the existing auth suites and production render checks must pass. Browser/runtime claims require actual observations.

## Previous revision / header and illustration direction

The user requested a stronger header, better imagery and Three.js where useful. This revision changes the public landing page only.

- Replace the flat header with a compact floating navigation bar; retain working links and the Base UI mobile sheet. Move appearance selection to the sheet/footer to simplify the header.
- Replace the screenshot-led hero with a large centered headline and an original miniature school campus. Add only Three.js and its development type definitions, without a React rendering wrapper.
- Load the renderer separately after load/idle on eligible desktops. A server-rendered SVG remains complete on phones, reduced motion, data-saving mode and unavailable WebGL.
- Replace old public product screenshots with consistent, clearly labeled workflow artwork. Preserve pricing/entitlements, forms, auth and all database behavior.
- Verify TypeScript, changed-file lint, production build and real browser output. Acceptance: header fits at 360/390/768/1024/1440px; complete scene is framed; illustrations have accessible descriptions; desktop stories/role tabs/navigation remain functional; mobile does not load the renderer. Report new measurements separately from historical scores below.

Current verification is recorded in `landing-visual-refresh.md`.

## Earlier editorial implementation

| Phase | Files / smallest change | Acceptance / verification |
| --- | --- | --- |
| 1 Audit | UI_AUDIT.md, existing routes/components/tests | Architecture, flows, reference observations and constraints recorded |
| 2 Foundation | globals.css, layout.tsx, shared brand/controls | Porcelain/carbon semantic themes; open-license grotesk; strong text/input contrast; compact operational hierarchy |
| 3 Prototype | landing header, hero, product reveal, first story and landing.css | Typography-dominant hero, genuine wide preview, deliberate mobile composition; source/HTTP checks and browser width samples recorded |
| 4 Marketing | landing page, school day, role preview | Fourteen-section narrative, native desktop story selection, complete mobile stories, varied cases, accurate pricing and working links |
| 5 Shell | sidebar/topbar/mobile navigation and AuthShell | Neutral navigation, consistent themes, original filtering and shortcuts intact |
| 6 Operations | PageHeader, metric/empty states, table primitives | Refined density, figures and control geometry; original behavior and permission tests pass |
| 7 Polish | typography/wrap/reduced motion/contrast review | Automated checks, sampled width review and role-tab keyboard checks recorded with explicit coverage limits |
| 8 Delivery | tests/typecheck/lint/build/HTTP checks | Record actual results below; keep server running locally; no invented scores |

## Risk mitigation

The current visual revision adds Three.js and its development types. No API contracts, database writes, migration changes, auth shortcuts or price changes are needed. The original app screenshots stay unaltered. Native details and the existing Base UI components avoid new interaction libraries. Explicit theme choice remains cookie-persisted. All layouts include reduced-motion behavior.

## Earlier results / before this visual revision

Implementation is present across the public page, theme foundation, neutral shell and shared operational components. This does not mean every visual quality gate is validated.

| Check | Actual result |
| --- | --- |
| Standalone TypeScript | `npm run typecheck` passed after the final source corrections |
| Changed-file ESLint | All modified/new TS/TSX components passed; the final dashboard/auth follow-up also passed |
| Unit/regression suite | 48 files passed; 551 tests passed; one skipped, matching the baseline |
| HTTP/render checks | 11 routes passed; unauthenticated protected routes redirected to login |
| Theme checks | Light, dark, system and invalid-cookie fallback rendered correctly |
| Content/navigation | All fragment targets exist; five native story disclosures render; all referenced public image files exist; original plan tiers remain present |
| Contrast | 24/24 solid text/control token pairs meet AA thresholds; see redesign-contrast.md |
| Identity | No rejected palette tokens remain in the current theme, public CSS, logo or root layout |
| Diff check | `git diff --check` passed; Git reports an LF/CRLF normalization advisory for the formatted landing file |
| Protected architecture | No action, Prisma, permission, plan-data, package.json or package-lock.json changes |
| Repository-wide lint | The earlier full run failed with 16 errors and 112 warnings, including bundled helper scripts. Those untouched files/configurations remain outside this change; the changed-file checks above are current |
| Production build | `npm run build` passed on the final source, including the header/auth, definition-list, image-loading and layout-deferral fixes; TypeScript, page-data collection and 87 static outputs completed |
| Browser QA / screenshots | Chrome review resumed. All seven requested widths sampled; mobile clipping corrected, desktop auth sizing verified, role-tab keyboard activation confirmed. See redesign-browser-review.md for exact coverage |
| Lighthouse / Core Web Vitals | Final mobile production lab run: 85 performance / 100 accessibility / 100 best practices / 100 SEO. LCP 3.28s, TBT 314ms, CLS 0. Performance/LCP targets remain unmet; no field-CWV or INP claim. Raw report: lighthouse-mobile-final.json |

The final code uses Instrument Sans, porcelain/carbon tokens and restrained vermilion. It replaces the split hero with a full-width type composition and a separate actual-product reveal. Native school-day disclosures switch the desktop product image; mobile shows all five stories vertically. Administration, finance and transport use varied case compositions. Role perspectives, accurate plan data, comparison, onboarding, FAQ, final CTA and contact/legal destinations remain available.

The shared workspace uses neutral navigation, clearer page headings, quiet metrics, simple empty states and consistent table boundaries. Original role/module filtering and server authorization remain intact. No project or runtime dependency was added.

Outstanding evidence: every width/theme combination, complete keyboard/focus and screen-reader coverage, and authenticated workflow submissions. Desktop story switching and image loading were verified. Production lab measurements are recorded, with performance still below target. The signed-in dashboard was inspected read-only; no live business records were mutated for visual QA.
