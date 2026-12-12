# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Skool OS serves every role in a school, and all four groups below are primary; no single audience outranks the others.

- **School admin / office staff** (School Admin, HR Admin, Accountant): admissions, student and staff records, fee collection and installments, imports. Long data-entry sessions on a desktop.
- **Teachers**: mark attendance, enter exam marks, set homework, message parents. Fast, repeated tasks squeezed between classes, often on a phone.
- **Principal / leadership** (Principal, Vice Principal, Academic Coordinator): executive dashboard, reports, approvals (leave, etc.). Want a quick, trustworthy overview.
- **Parents & students**: check fees due, notices, homework, results and bus location. Mostly on phones.

Also present: Super Admin (platform operator who onboards schools), Transport Manager and Driver.

## Product Purpose

A multi-tenant school management platform: students, staff, attendance, fees, exams, timetable, homework, notices, leave, transport (with GPS), messages, tasks, reports, alerts and an AI assistant. Success means a school can run its daily operations in one place without training-heavy legacy software.

## Positioning

- **AI assistant + smart alerts:** the product proactively surfaces problems (scheduled alert scans for things like absences and dues) and answers questions, rather than only storing records.
- **All-in-one:** every school module in a single platform with shared data, instead of separate tools.
- **Simple and fast:** usable by staff and parents without formal training, unlike legacy school ERPs.
- **Built for Indian schools:** ₹ currency with `en-IN` formatting, fee installments, and local school workflows and terminology.

## Operating Context

- Admin/office work happens on desktops in the school office; teachers, parents and students largely use phones.
- Many users are on low-end Android phones and slow or metered mobile data.
- Receipts, report cards and reports are printed (`/fees/receipts/[id]`, `/exams/[id]/report-card/[studentId]`, `/reports`).
- Role-based access across 12 roles; Super Admin "View As" exists behind a staging-only feature flag.

## Capabilities and Constraints

- Stack: Next.js 16 App Router, Prisma, PostgreSQL, shadcn-style components (`components.json`) on Base UI, lucide icons.
- Per-request CSP nonces keep every page dynamically rendered; any new external asset source needs CSP review.
- Interface language is English only for now; regional-language support is not a current requirement.
- Bulk CSV imports exist for students, staff, attendance and fees.

## Brand Commitments

- Product name: **Skool OS**. Tagline in metadata: "The operating system for modern schools."
- No logo, brand palette or voice guide has been confirmed; the current dark theme is incumbent, not a binding commitment.

## Evidence on Hand

- `npm run db:seed:demo` creates a populated "Demo School" sandbox with data in every module.
- No real customer schools, testimonials, metrics or case studies are on hand; future work must not invent them.

## Product Principles

1. **Every role is first-class.** A screen serves the role using it; don't design admin density into parent views or parent simplicity into admin tools.
2. **Usable without training.** Plain labels, obvious next actions, forgiving errors; assume limited computer comfort.
3. **Light on the device and the network.** Pages must stay fast and readable on budget Android phones over slow data.
4. **Surface what needs attention.** Alerts and the assistant should bring problems to the user, not wait to be searched for.
5. **Print is a real output.** Receipts, report cards and reports must print cleanly.

## Accessibility & Inclusion

- Design for non-technical users and small, low-end phone screens: legible type, generous touch targets, clear contrast.
- Printed documents must remain legible in black and white.
