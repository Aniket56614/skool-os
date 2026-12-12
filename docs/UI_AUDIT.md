# UI audit / 2026-10-24

## Repository and baseline

Next.js 16.3.5 App Router, React 19, Tailwind 4, Base UI, Lucide, Prisma 6/PostgreSQL. Branch: staging. Existing user work and the earlier uncommitted redesign are preserved. The complete 130-page inventory is in `redesign-routes.txt`.

Public routes: `/`, `/login`, password recovery/reset, `/request-trial`, `/terms`, `/privacy`, `/sitemap`. Protected modules include dashboard, students/staff, attendance, fees/ledgers/receipts, academics/exams/timetable/homework, transport, notices/messages, school administration and platform operations. Auth and authorization are server-enforced.

Reusable components: UI buttons/inputs/cards/tables/dialogs/sheets/tabs; shared PageHeader/EmptyState; dashboard hero/metrics; existing shell/sidebar/topbar/search/notifications/mobile tabs; shared AuthShell. Forms use React Hook Form/Zod and existing server actions.

Flows to preserve: exception-first attendance and save feedback; fee collection, concessions and receipts; staff/student records; academic marking and reports; transport views; family access; existing trial/demo form; Basic/Standard/Advanced entitlements sourced from `src/lib/plans.ts`.

Baseline verification from the preceding implementation: 48 test files passed, 551 tests passed, one skipped; production build/typecheck and changed-file lint passed. Full lint had 16 errors and 112 warnings including untouched bundled skill scripts. This is historical baseline evidence, not the current final check.

## Current problems to resolve

The earlier emerald/champagne palette and serif art direction conflict with the new brief. Its split hero and repeated frame/card patterns do not provide the requested editorial sequence. The school day repeats static sections rather than a desktop selected story. The sidebar still carries saturated brand treatment; metric icon rotation and stacked empty-state decoration add little operational value.

## Constraints and risks

Keep request-nonce CSP and dynamic rendering. Do not change database operations, pricing data, user permissions or seed real data for visual demonstrations. Public screenshot assets are existing Demo School captures, not live protected records. Their older blue/slate theme remains honest evidence until genuinely recaptured.

Database connectivity was rechecked after the user saved credentials: read-only SELECT succeeded and User/RateLimit/migration tables exist. The local server was restarted to clear the Prisma client that had retained the old placeholder connection. No database writes or credential changes were made by this work.

## Browser evidence

The current agency homepage was inspected with Chrome. Observed desktop composition: compact top navigation, a large single display line, offset small utility labels and a broad cinematic image field. One desktop screenshot was observed. No mobile-reference behavior is claimed.

The user subsequently resumed Chrome access. The authenticated dashboard and public layouts at 360/390/768/1024/1280px have been sampled, and the mobile header clipping found during review was corrected. See `redesign-browser-review.md` for exact observed states, interaction results and remaining checks. Do not infer full viewport, accessibility or workflow coverage from these samples.

## Regression boundaries

Shared font and color tokens touch many routes. Validate business logic with existing tests, render public/protected route responses, check contrast and compile production code. Those checks cannot prove every viewport is visually correct. Do not call the whole redesign visually validated without the remaining browser evidence.
