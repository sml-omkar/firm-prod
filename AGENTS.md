# FIRM – project instructions

FIRM is Sanghvi Movers Ltd's Fleet Exit Cycle app (Next.js 15 App Router, React 19, TypeScript, Tailwind, Drizzle ORM, Vitest). It decides each crane's end-of-fleet route through role-gated reviews, approvals, documents, BU offers, sales/scrap, claim-backs and SAP closing steps.

## Commands

- `npm run dev` – dev server on http://localhost:3100 (uses embedded PGlite in `data/pgdata` when `DATABASE_URL` is empty)
- `npm test` – Vitest suite on in-memory PGlite; must stay green
- `npm run typecheck` – `tsc --noEmit`
- `npm run build` – production build
- `npm run db:setup` / `npm run db:reset` – apply `drizzle/*.sql` migrations and seed demo users
- `npm run db:demo` – optional sample cycle
- `npx drizzle-kit generate --name <change>` – after editing `src/db/schema.ts`

Run `npm test`, `npm run typecheck`, and `npm run build` after changes; add or update a test for every new or changed workflow rule.

## Architecture and invariants

- `src/lib/workflow.ts` is the **only** place that mutates crane state. Every action must check role (`needRole`), stage (`needStage`), business rules, then apply a guarded update with `version` (optimistic lock) and write one timeline line via `log()`. Use `AccessDenied` / `RuleError` for failures.
- `src/app/actions.ts` holds thin server actions: read form data, call `workflow.ts`, flash a message, and revalidate via `revalidateActionPaths()`. Do **not** use `revalidatePath("/", "layout")` (targeted revalidation only) and do not use browser-native `confirm`/`alert` (use `ConfirmDialog`/`Toaster`).
- `src/lib/rules.ts` owns pure business rules (RG/Old Fleet, proposed route, approval bands, benchmarks, yield, currency conversion, SO/transfer formats). Sale benchmark = max(MPP, MRP); scrap benchmark = Max scrap value.
- `src/lib/access.ts`, `src/lib/visibility.ts`, and `src/lib/queries.ts` enforce need-to-know on every page, file download, export, and read model. Never leak MPP/WDV/prices/bids/quotes/history to roles that shouldn't see them; BUs only see cranes offered/awarded to them; inactive cranes are visible only to FP&A and Maintenance.
- `src/lib/roles.ts` defines roles and the shared `BUS` list; `src/lib/bus.ts` caches DB business units for 30 seconds. Call `invalidateBusCache()` after any BU create/update.
- `src/lib/bulk.ts` defines one spec per bulk action (template, preview, per-row apply through `workflow.ts`). `src/lib/importer.ts` handles the fleet Excel template; `src/lib/files.ts` checks extension **and** magic bytes (20 MB max) and stores uploads outside the web root.
- `src/lib/sap.ts` holds all SAP integration points (`SAP_MODE=demo` by default). Keep SO format and uniqueness validation in the workflow.
- `src/db/index.ts` provides the single process-wide DB handle (`getDb()`, `setDb()` for tests); `src/db/setup.ts` applies migrations and seeds users.

## Conventions

- Dates displayed as `dd-MMM-yyyy` in IST via `src/lib/format.ts`; DB dates are `YYYY-MM-DD`.
- Use existing UI classes (`card`, `tbl`, `ci`, `bar-input`, `Pill`, `StageChip`) from `src/app/globals.css` so light/dark themes (`firm_theme` cookie) stay consistent; keep pages usable on a 390 px viewport.
- Security headers are set in `next.config.mjs`; keep `DEMO_MODE=false` and `SESSION_SECRET` random in production.
- Documentation: `README.md` (setup/operations), `HANDOVER.md` (full flow, rule details, SAP points, next steps), `REQUESTED_CHANGES.md` (implemented change log), `QA_REPORT.md` (browser QA baseline).
