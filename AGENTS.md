<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Working on Skool OS

Apply the [Karpathy guidelines](https://github.com/multica-ai/andrej-karpathy-skills):

- Understand the existing routes, permissions, dependencies and tests before editing. State consequential assumptions; resolve ordinary implementation details using the existing product.
- Use the smallest maintainable change. Reuse Next.js, Tailwind, Base UI and Lucide. Add a dependency only for a demonstrated need.
- Keep changes surgical. Preserve server authorization, database operations, pricing entitlements, working forms and approved product claims. Remove only code made unused by your changes.
- Define observable acceptance criteria. Run relevant checks, inspect the actual result where tools permit, and report failures and unverified states honestly.

`DESIGN.md` defines the visual system. `docs/REDESIGN_PLAN.md` records scope, risks, acceptance criteria and verification. Do not fabricate school/customer evidence or bypass authentication for a preview.
