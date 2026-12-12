# Skool OS — School Management Platform

A multi-tenant school management app: students, staff, attendance, fees,
exams, timetable, homework, notices, leave, transport, alerts and an AI
assistant. Built with Next.js 16 (App Router), Prisma and PostgreSQL.

- [Local setup](#local-setup)
- [Environment variables](#environment-variables)
- [Database migrations](#database-migrations)
- [Deployment](#deployment)
- [Scheduled alert scan (cron)](#scheduled-alert-scan-cron)
- [Error monitoring](#error-monitoring)
- [CI](#ci)
- [Tests](#tests)

## Local setup

Requires Node.js 22 and a PostgreSQL database (a free Neon or Supabase project
works; so does a local Postgres).

```bash
npm install                 # also runs `prisma generate`
cp .env.example .env        # then fill in at least DATABASE_URL, DIRECT_URL, AUTH_SECRET
npm run db:migrate          # applies every migration to your database
npm run db:seed             # creates the first Super Admin
npm run dev                 # http://localhost:3000
```

`db:seed` prints the Super Admin's login. Unless you set
`SEED_SUPER_ADMIN_EMAIL`/`SEED_SUPER_ADMIN_PASSWORD` it is
`superadmin@platform.local` / `ChangeMe123!` — change it after first login.
From there, the Schools page onboards a school.

For a populated sandbox, `npm run db:seed:demo` fills a "Demo School" with
data in every module. All demo logins share one password, so **never run it
against a database with real school data**.

In development, emails (password resets) are printed to the server log
instead of being sent, and Sentry stays off.

## Environment variables

`.env.example` is the reference, with a comment on each variable. Summary:

| Variable | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | Yes | Pooled Postgres connection used by the app at runtime. |
| `DIRECT_URL` | Yes | Direct (non-pooled) connection, used only by Prisma migrations. |
| `AUTH_SECRET` | Yes | Signs session JWTs. Long random string; different per environment. Rotating it logs everyone out. |
| `APP_URL` | Yes, outside dev | Public base URL, used in password-reset links. |
| `EMAIL_USER`, `EMAIL_APP_PASSWORD`, `EMAIL_FROM` | Yes, outside dev | Gmail SMTP for transactional email. `EMAIL_FROM` is optional. |
| `UPLOADTHING_TOKEN` | Yes | File attachments and profile photos. |
| `CRON_SECRET` | Yes | Bearer token the scheduler must send to `/api/cron/alerts`. Without it the endpoint rejects every call. |
| `GEMINI_API_KEY` | For the AI assistant | Server-side only. `GEMINI_MODEL` optionally overrides the model. |
| `APP_ENV` | Recommended | `production`, `staging` or `development`. If unset it is derived from the git branch (`master`/`main` → production, `staging` → staging); anything unknown counts as production. |
| `FEATURE_VIEW_AS` | No | Overrides the Super Admin "View As" feature flag. Defaults on in staging, off elsewhere, and is locked off in production. |
| `NEXT_PUBLIC_SENTRY_DSN` | Recommended in staging/prod | Turns on error monitoring. See [Error monitoring](#error-monitoring). |
| `SENTRY_ORG`, `SENTRY_PROJECT`, `SENTRY_AUTH_TOKEN` | No (build time) | Upload source maps to Sentry during `next build`. |
| `SEED_SUPER_ADMIN_EMAIL`, `SEED_SUPER_ADMIN_PASSWORD` | No | Credentials for the Super Admin created by `npm run db:seed`. |

Generate secrets with:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

## Database migrations

Migrations live in `prisma/migrations/` and are the source of truth for the
database schema. There are two commands, and it matters which one you use:

| Command | Runs | Use it |
| --- | --- | --- |
| `npm run db:migrate` (`prisma migrate dev`) | Creates a new migration from changes to `schema.prisma`, then applies it. May offer to **reset** the database. | Local development only. |
| `npm run db:deploy` (`prisma migrate deploy`) | Applies pending committed migrations. Never creates migrations, never resets. | Staging and production. |

**Changing the schema:**

1. Edit `prisma/schema.prisma`.
2. Run `npm run db:migrate -- --name short_description` against your local
   or development database.
3. Commit `schema.prisma` and the new `prisma/migrations/<timestamp>_<name>/`
   folder together. CI fails if the schema has changes with no matching
   migration.

**Applying migrations to a deployed environment:** run `npm run db:deploy`
with that environment's `DATABASE_URL` and `DIRECT_URL` set, *before* the new
code goes live:

```bash
DATABASE_URL="<prod pooled url>" DIRECT_URL="<prod direct url>" npm run db:deploy
```

Prisma records applied migrations in the `_prisma_migrations` table, so
running it again is a no-op. Because the old code keeps serving traffic while
the migration runs, prefer additive changes (new tables/columns, nullable or
defaulted columns). Drop or rename columns in a later release, once no
deployed code reads them.

Never point `npm run db:migrate` at a staging or production database.

## Deployment

The app is set up for [Vercel](https://vercel.com). It is a standard Next.js
server, so any Node.js host works (`npm ci && npm run build && npm start`),
but the cron job below then needs an external scheduler.

**Environments.** Every branch runs the same code; `APP_ENV` and the feature
flags decide what differs.

| Branch | Environment | Database |
| --- | --- | --- |
| `master` | Production | Production database |
| `staging` | Staging | Separate staging database |

Give each environment its own database, `AUTH_SECRET` and `CRON_SECRET`.

**First deployment on Vercel:**

1. Import the repository in Vercel. Framework preset: Next.js; defaults for
   build command and output.
2. Under Settings → Environment Variables, add the variables from the table
   above. Scope production values to **Production** and staging values to
   **Preview** (optionally restricted to the `staging` branch). Set
   `APP_ENV=production` and `APP_ENV=staging` respectively.
3. Apply migrations to the new database: `npm run db:deploy` (see above).
4. Run `npm run db:seed` once against it to create the Super Admin, using
   `SEED_SUPER_ADMIN_EMAIL`/`SEED_SUPER_ADMIN_PASSWORD` for real credentials.
5. Deploy. Then log in, change the Super Admin password and onboard the school.

**Each release:**

1. Merge to `staging`, let CI pass, run `npm run db:deploy` against the
   staging database, and check the staging deployment.
2. Merge `staging` into `master`, run `npm run db:deploy` against the
   production database, then let the production deployment go out.

## Scheduled alert scan (cron)

The alert engine (low attendance, repeated absence, overdue fees and tasks,
syllabus falling behind, exam-score drops) runs from `GET /api/cron/alerts`. It scans every active school, opens or
resolves alerts, and sends reminders. Nothing runs it automatically unless a
scheduler calls it once a day with the header
`Authorization: Bearer <CRON_SECRET>`.

**On Vercel** it is already configured in `vercel.json`:

```json
{ "crons": [{ "path": "/api/cron/alerts", "schedule": "30 1 * * *" }] }
```

That is 01:30 UTC (07:00 IST), so alerts are ready before the school day.
When the `CRON_SECRET` environment variable is set, Vercel sends it as the
Bearer token automatically. Things to know:

- Vercel runs cron jobs **only on production deployments**, so staging gets
  no automatic scan. Trigger staging by hand (below) or add an external
  schedule for it.
- On the Hobby plan, daily jobs fire at some point within the scheduled hour.
- Check runs under Project → Settings → Cron Jobs, where you can also trigger one.
- If you change the schedule, also update `SCHEDULE` in
  `src/app/api/cron/alerts/route.ts`, which Sentry uses to detect missed runs.

**Elsewhere** (another host, or staging), call it from any scheduler, such as
cron-job.org, a GitHub Actions `schedule` workflow or system cron:

```bash
curl -fsS -H "Authorization: Bearer $CRON_SECRET" https://your-app.example.com/api/cron/alerts
```

**Manual run.** The same `curl` works any time. The scan is idempotent: open
alerts are de-duplicated and reminders follow their own interval, so an extra
run doesn't create duplicates or re-notify parents. The
response lists the per-school counts (`created`, `reopened`, `reminded`,
`resolved`). A `401` means `CRON_SECRET` is missing on the server or doesn't
match.

## Error monitoring

Errors are reported to [Sentry](https://sentry.io) when
`NEXT_PUBLIC_SENTRY_DSN` is set, and nothing is sent when it isn't. Reports cover:

- Errors thrown in Server Components, Server Actions, Route Handlers and the
  proxy (`src/instrumentation.ts`).
- Errors in the browser, including those caught by the `(app)/error.tsx`
  boundary and the root `global-error.tsx`.
- The daily alert scan, which runs as a Sentry **Cron Monitor** named
  `alert-scan`. Sentry alerts you if a run fails or never happens. A failure
  for one school is reported without stopping the scan for the others.

The app holds student and guardian data, so Sentry is configured with
`sendDefaultPii: false` (no IP addresses, cookies or request bodies) and
Session Replay is off. Shared options are in `src/lib/sentry-options.ts`.

**Setup:**

1. Create a Next.js project in Sentry and copy its DSN into
   `NEXT_PUBLIC_SENTRY_DSN` for staging and production. On Vercel, events are
   tagged with the Vercel environment (production or preview), so filter by
   environment in Sentry to separate staging from production.
2. For readable stack traces, also set `SENTRY_ORG`, `SENTRY_PROJECT` and
   `SENTRY_AUTH_TOKEN` in Vercel. Source maps are then uploaded during the
   build and deleted from the deployed output.
3. In Sentry, set up alert rules for new issues. The `alert-scan` cron
   monitor is created automatically on its first check-in.

The page Content-Security-Policy (`src/lib/csp.ts`) automatically allows the
browser to reach the DSN's ingest host.

## CI

`.github/workflows/ci.yml` runs on every pull request and on pushes to
`master` and `staging`:

1. `npm run lint`
2. `npm run typecheck`
3. `npm test`
4. Applies all migrations to a throwaway Postgres, then checks that
   `schema.prisma` matches them (catches a schema edit committed without its
   migration).
5. `npm run build`

CI never touches a real database and needs no secrets. To stop broken code
reaching production, make the **CI / check** job a required status check on
`master` and `staging` (GitHub → Settings → Branches → branch protection).

## Tests

```bash
npm test            # run once
npm run test:watch  # re-run on save
```

Tests live next to the code (`*.test.ts`) and cover fees, refunds, concessions,
late fees, marks entry, report-card results and attendance. They never touch a
database: server actions run against the in-memory Prisma mock in
`test/prisma-mock.ts`, and `test/setup.ts` points `DATABASE_URL` at an
unreachable address so a missing mock fails instead of hitting real data.
