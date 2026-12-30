# FIRM – developer handover

A fresh build of FIRM that implements the agreed flow and closes, by design, the issues listed in *FIRM QA Final.xlsx*. It is meant to replace the old app, not patch it.

## Stack

Next.js 15 (App Router, server components + server actions) · React 19 · TypeScript · Tailwind · Drizzle ORM on PostgreSQL (or embedded PGlite for local use) · jose (session cookie) · bcryptjs · exceljs · Vitest.

## Where things are

| Path | What it does |
|---|---|
| `src/lib/workflow.ts` | **Every state change.** Each function checks role → stage → business rule, moves the crane with an optimistic lock (`version`), and writes one history line. Pages never change data themselves. |
| `src/lib/access.ts` | Who can see which crane, who must act next (`pendingWith`), the one-line status text. |
| `src/lib/queries.ts` | Read side for pages, already filtered per role (MPP, yields, bids, quotes, files, history). |
| `src/lib/rules.ts` | Pure rules: RG / Old Fleet flags, proposed route, approval band, yield, CSO check, SO / transfer formats. |
| `src/lib/importer.ts` | Fleet Excel template + row validation. DB cross-checks are in `workflow.previewImport`. |
| `src/lib/bulk.ts` | Bulk upload: one spec per action (who, which cranes, info columns, input columns, how a row is applied via workflow.ts). Excel template, preview, apply with per-row results; documents matched by file name. |
| `src/lib/files.ts` | Upload checks (extension **and** file signature, 20 MB), storage outside the web root. |
| `src/lib/auth.ts` | Sign-in, 12-hour httpOnly session, user and roles re-read on every request. |
| `src/lib/email.ts`, `src/lib/reset-token.ts` | Microsoft 365 / Entra SMTP mail (from `.env`: `SMTP_HOST=smtp.office365.com`, `SMTP_PORT=587`, `SMTP_USER`, `SMTP_PASS` app password; all three `AZURE_*` values switch automatically to OAuth2 / XOAUTH2), test email, welcome email with temporary password and reset link, single-use SHA-256 token helpers (48 h). |
| `src/lib/alert-templates.ts`, `src/lib/alerts.ts` | 20 role-based “crane in your My actions bin” email templates, need-to-know body rendering, recipient resolution from `pendingWith()`, and `email_alerts` dedupe; `notifyActions()` is called from `workflow.ts` after crane changes. |
| `src/lib/approval-links.ts`, `src/app/approval/` | Single-use 72-hour Approve / Reject links in approval emails (only SHA-256 hashes stored), comment capture for rejections, and green / red result screens. |
| `src/app/reset-password/` | Public *Set your password* page and form; on success redirects to `/login`. |
| `src/db/schema.ts` | Tables. Migrations in `drizzle/` (`npx drizzle-kit generate` after schema changes). |
| `src/app/actions.ts` | Thin server actions: read form → call workflow → show result. |
| `src/app/(app)/…` | Pages: My actions (inbox + leadership summary), Cranes, Crane page, Cycles, Cycle page (upload, finalise, close), Admin users / settings. |
| `src/app/api/` | File download (access-checked, always as attachment), Excel template, Excel export. |
| `tests/*.test.ts` | 95 tests (plus QA_REPORT.md for the browser QA) on an in-memory database: full flow + access control + active/inactive cranes + Marketable + Deployable routing + NOC and Sales forecast rules + welcome email and reset + role-based action alerts and approval links + old bugs. |

## The flow as built

Seven stages instead of 21 statuses: **Under review → Documents → BU offer / Finding buyer → Pending approval → Closing → Closed** (outcome: Transferred to BU, Sold, Scrapped, Retained – rented domestically, Retained in fleet, Not in FIRM, Carried to next cycle). Only Transferred / Sold / Scrapped are exits that block a crane from future cycles.

1. **FP&A** creates the cycle (only one open) and uploads the fleet. The upload includes **Active/Inactive** (blank = Active). Each row is checked before anything is saved; FP&A sees a preview and imports valid rows. Every crane enters *Under review*; young RG cranes do not close during import. Inactive cranes are visible only to FP&A and Maintenance.
2. **Sales** reviews NRG only (marketable + expected rental months + expected yield and expected utilisation, each 0–100%, when Marketable). **Maintenance** reviews every crane (deployable, reason if not, hours / KM / date / location, load chart optional – reused across cycles when present). An inactive crane remains Maintenance-only until either Maintenance outcome is saved; the review then sets it Active, and an NRG crane appears in Business Team’s Sales review. Routing is applied when the required reviews are complete. Both review grids receive all cranes still in `IN_REVIEW`; “Not reviewed” is the default filter, and “Reviewed” / “All” keep completed rows available for changes.
3. **Routing is automatic** after the required reviews: Non-deployable → Documents. Old Fleet / NRG not marketable → Documents, then BU offer after the three document steps. **Marketable + Deployable → *Not in FIRM* for both Old Fleet and non-Old-Fleet cranes**, in either review order. Deployable young RG → *Not in FIRM*. FP&A can change a route (with a reason) until a BU has bid or a price has been sent – crane page or Bulk upload → Change route.
4. **Strategy** offers to chosen BUs with a reply window. **BUs** bid (currency, rate, months, earliest start ≥ the crane's **Available from** date, customer) or decline with a reason; they see only their own offers and never MPP, yields or other bids. If everyone declines, the sale route is applied and completed documents move the crane to Finding buyer. Strategy awards with a reason; if the bid isn't the best or is below the yield threshold, **CSO** approves. A CSO rejection marks that bid unusable. Strategy records the transfer (AT-…), not before the Available from date.
5. **Documents:** Marketing catalogue, Insurance RC, Treasury NOC (or hold with a reason). Treasury first asks whether the crane is hypothecated: **yes** requires a NOC document when issuing NOC (a new upload or an existing NOC file), **no** allows direct issue without an upload, and **hold** always requires a reason. NOC files use the same extension and magic-byte checks as other documents. The crane, Treasury approval list, and Excel/bulk paths all enforce the rule. When all three document steps are done → For sale, or BU offer for BU-routed cranes.
6. **Crane Sales** sells the crane: adds buyer quotes, sends one for approval, or moves the crane to scrap with a reason. **SCM handles scrap only**: scrap quotes, approval request and retirement. The system picks the approver against the benchmark (sale: higher of MPP and MRP; scrap: Max scrap value): at/above → **SCM Head**, up to 15 % below → **CEO**, more than 15 % below → **MD**. Only that person can decide. Rejected quotes can't be resent. **International** quotes are entered in the buyer's currency (USD, EUR, AED…); FIRM converts them to ₹ at the FX rate in Settings on the day the quote is added, stores both, and compares the ₹ value with the benchmark. Approvers see both amounts and the FX rate. **Need-to-know:** SCM never sees sale quotes, sale prices or sale history; Crane Sales never sees scrap quotes (`quoteKindsFor` in `src/lib/visibility.ts`). After approval the seller clicks **Retire in SAP** → Sold / Scrapped.
7. **Claim-back:** at any open step Sales can claim a crane for domestic rental. It pauses the step and goes to **CBO**, showing any competing BU bid or pending sale. Approve → rental SO due in 15 days → Rented. Reject → crane returns exactly where it was.
8. **Close cycle** → anything still open is *Carried forward*.

**Visibility:** CEO, MD, CBO, CSO and Strategy see everything except inactive cranes. **Only FP&A and Maintenance can view an inactive crane**, including its detail, files, exports and aggregate counts, until Maintenance review activates it. MPP also to FP&A and SCM Head; quotes also to SCM (without the % vs MPP); history, status lines, bids and claim-backs follow `src/lib/visibility.ts` (need-to-know). Administrator manages users and settings only and can't act on cranes.

## Old issues closed by design (from FIRM QA Final.xlsx)

| Old problem | How the new build handles it | Test |
|---|---|---|
| Scrap approval never reached SCM Head; banding unclear | One `approverForVariance` for sale and scrap; only that role can decide | `scrap goes to the band owner…`, `band routing…` |
| BU could open other BUs' cranes by URL | Every page / file / export goes through `canViewCrane`; 404 otherwise | `a BU only sees…`, `BU never sees MPP…` |
| Blank / zero BU bids accepted | Server-side validation of every field | `blank / zero bids rejected` |
| .exe / .html accepted as documents | Extension + magic-byte check, downloads forced as attachment | `rejects .exe and .html…` |
| CSO decision could be bypassed | Rejected bid gets `REJECTED_BY_CSO`, can't be awarded again; non-best award must go to CSO | `non-best bid needs CSO…` |
| Sold cranes could be uploaded again | Import checks every earlier cycle for exited cranes, serial and registration clashes | `a crane that already exited…` |
| "Completed – Sold" before an SO existed | Outcome is set only when the SAP retirement / transfer / rental SO is recorded; format + uniqueness enforced | `scrap goes to…`, `SO number must be unique` |
| Double submits / two people acting at once | Optimistic lock on every move | `two people acting at once…` |
| Too many statuses, approve → validate → confirm chains | 8 stages, one action per step, confirm only for irreversible steps | – |
| Raw ISO dates, mixed formats | One format everywhere: dd-MMM-yyyy, IST | – |
| Demo accounts and one-click admin on the public site, no security headers, X-Powered-By | Demo panel only when `DEMO_MODE=true`; CSP, X-Frame-Options, nosniff, Referrer-Policy, optional HSTS; no X-Powered-By; robots noindex | – |

Items in the QA sheet that are about wording, layout or labels on specific old screens don't map one-to-one, because those screens no longer exist.

## Financial values and the approval benchmark

The fleet upload carries **Capitalisation cost, WDV, MPP, MRP, Min scrap value and Max scrap value** (₹), and an optional **Available from** date (blank = SO end, or now if idle; from SAP later). New database columns in this release come in migration `drizzle/0003_sale_currency_availability.sql` – `npm run db:setup` applies it. FP&A can correct any of them (crane page, or Bulk upload → Financial values) with a reason.

- **Sale benchmark = the higher of MPP and MRP.** The approver band (SCM Head / CEO / MD) is worked out against it.
- **Scrap benchmark = Max scrap value.** Min scrap value is shown as a floor for reference.
- Price approvers also see **WDV and the gain / loss** of the quote against WDV.
- These values are visible to FP&A, SCM Head, CXOs and Strategy; SCM sees only the scrap range.
- One rule lives in `src/lib/rules.ts` (`saleBenchmark`, `scrapBenchmark`): change it there if the policy changes.

## SAP integration points (to build)

Only the domestic claim-back rental **fetches** an SO from SAP. Everything else is **posted from FIRM to SAP**: asset retirement for a sale or scrap, asset transfer for a BU award. All SAP calls go through **`src/lib/sap.ts`**. With `SAP_MODE=demo` (default) it returns simulated numbers so the flow works today; set `SAP_MODE=live` once the functions below are implemented. FIRM still checks every value it gets back (SO format, uniqueness, dates, "not before the current SO ends").

| Button in FIRM | Who | Function | What it should do in SAP |
|---|---|---|---|
| **Fetch SO** on approved claim-backs | Business Team | `fetchRentalSo(crane, claim)` | Find the rental SO for this equipment and customer created after CBO approval; return SO no., rental start and end. |
| **Retire in SAP** on approved sales / scraps | Crane Sales (sale) / SCM (scrap) | `retireAsset(crane, sale)` | Post the asset retirement (with revenue to the approved buyer for a sale; scrapping for scrap) for this equipment; return the SAP document no. (stored as `retirement_no`). |
| **Transfer in SAP** on BU awards | Strategy | `createAssetTransfer(crane, bu)` | Post the inter-company asset transfer from SML to the BU's company code; return the transfer document no. |
| **Available from** (today: upload template column) | FP&A upload / nightly job | `fetchAvailability(crane)` | Return the date the crane can be handed over (end of rental, planned release); FIRM stores it in `cranes.available_from`. Blank in the template = SO end. |

Other SAP points worth adding later: pull the fleet master (YOM, SAP status, current SO, yield, utilisation) instead of the Excel upload, and push the final status back to the asset master.

## Welcome email, password reset and mixed demo / real users

When an Administrator adds a person in *Users → Add a person*, `workflow.saveUser()` hashes the temporary password, stores a single-use `reset_token_hash` and `reset_expires_at` (48 hours) on the `users` row (migration `0008_user_password_reset.sql`), and sends the temporary password plus `/reset-password?token=…` link via `src/lib/email.ts`. `workflow.completePasswordReset()` validates and clears the token, sets the new bcrypt hash and logs the event; the user then signs in at `/login`. Only the token hash is stored. Multi-role users switch dashboards using *Act as* in the user menu (`switchRole` checks that the role is in `actor.roles`). With `DEMO_MODE=true`, demo accounts and real accounts live in the same `users` table and share all cycles/cranes; set `DEMO_MODE=false` before go-live.

## “My actions” email alerts and one-click approvals

After every crane state change, `notifyActions(craneId)` (`src/lib/alerts.ts`) resolves the roles waiting via `pendingWith()` and sends each matching template from `ALERT_TEMPLATES` (20 templates, listed in `EMAIL_TRIGGER_TEMPLATES.pdf`, regenerated with `python3 scripts/alert-templates-pdf.py`). Every email states the exact action needed on that crane and links to `/cranes/<id>`. A person with multiple roles receives one email per applicable role template. The `email_alerts` ledger deduplicates by `(crane, role, user, template, stage entry)` so unrelated actions do not spam. Need-to-know rules are enforced on both recipients and body facts (no MPP / quotes / other BUs' bids to unauthorized roles; inactive cranes only to FP&A and Maintenance).

The six approval templates (SCM Head, CEO, MD price approvals; CSO award approval; CBO and CSO claim approvals) include **Approve** and **Reject (comment required)** buttons backed by single-use, 72-hour tokens in `approval_tokens` (SHA-256 hashes only). Approve completes on one click through the normal workflow checks and shows a green **You have approved** screen; Reject opens a comment box when the workflow requires a reason and then shows a red **You have rejected** screen. Used, stale or expired links are rejected.

## Not built yet (next steps)

- **Company sign-in (Microsoft Entra ID / SSO):** add a provider in `src/lib/auth.ts`; keep the role table as is.
- **Teams alerts / reminders** for overdue steps (`dashboard().overdue` already computes them).
- Audit export for Internal Audit; Hindi labels if needed.

## Working on it

```bash
npm run dev            # http://localhost:3100, demo users
npm test               # keep green
npm run typecheck
npx drizzle-kit generate --name <change>   # after editing schema.ts; db:setup applies it
```

Rule of thumb: any new action goes in `workflow.ts` with a role check, a stage check and a `log()` line, plus a test.

## Business units (BUs)

BUs live in the `business_units` table (migration `0004_business_units.sql` creates it with BU1 SFRPL, BU2 Botswana, BU3 SMME). The administrator adds, renames and deactivates BUs under **Admin → Business units**; codes (BU4, BU5 …) are given automatically and never reused. A deactivated BU can't receive new offers or new BU users, and can't be deactivated while it has a live bid; its history stays readable. The list is loaded through a short-lived cache in `src/lib/bus.ts` into the shared `BUS` array in `src/lib/roles.ts`; the cache is invalidated whenever a BU is created or updated. Browser components get names through `BuNamesProvider`. A BU's bid currency must have an FX rate in Settings.

## Changing a review in bulk

Sales and Maintenance can change a review while the crane is still Under review. Every change needs a reason (5+ characters):
- On screen: the reason box on the row turns amber when it's required; the floating bar has a "Reason for change" box for ticked rows; saving is blocked with a list of cranes that still need a reason.
- In Excel: the Sales and Maintenance sheets list reviewed cranes pre-filled, with a "Reason for change" column. Rows left as they are report "No change".

## Active/inactive cranes

Migration `0007_crane_active.sql` adds `cranes.active` as a non-null boolean defaulting to `true`, so existing cranes remain Active. The FP&A importer accepts `Active` or `Inactive` in the **Active/Inactive** column and defaults a blank value to Active. `canSeeInactive()` allows only FP&A and Maintenance to view inactive cranes; `canViewCrane()` applies that rule to details and file access, while list, export, inbox, cycle and dashboard reads apply the same restriction. `salesReview()` rejects inactive cranes, and `afterReview()` does not route them. `maintReview()` sets `active = true` after either valid Deployable or Non-Deployable review and records the activation in the audit event.

## Sales forecast fields

A Marketable Sales review requires expected rental months, expected yield (%) and expected utilisation (%), with both percentages validated from 0 through 100. They are stored separately from the fleet-upload `yield_pct` and `util_pct` values in `cranes.sales_expected_yield_pct` and `cranes.sales_expected_util_pct` (migration `0006_sales_expected_metrics.sql`), so the Business Team forecast does not overwrite the asset’s original classification data. Not marketable clears the forecast. The crane form, dashboard grid and Sales Excel spec all pass the values through `salesReview()`; changing an existing review still requires a reason.

## Look and feel

Sidebar + top bar layout matching the original FIRM. Light theme by default; the moon/sun button switches to dark and is remembered per browser (`firm_theme` cookie). Dark colours are in `src/app/globals.css` (section "Dark theme"). New screens should use the existing classes (`card`, `tbl`, `ci`, `bar-input`, `Pill`, `StageChip`) so both themes stay correct.

## Claim-backs (domestic, joint, international)

| Who raises | When (stages) | Who decides | If approved |
| --- | --- | --- | --- |
| Business Team – domestic rental | BU offer, Documents, Finding buyer, Pending approval | CBO | Closing → Sales fetches the rental SO (deadline in Settings) |
| Business Team, while a BU has a live bid or a BU award is waiting for the CSO | same | **CBO and CSO jointly** (either order; either rejecting ends it) | same |
| A BU for itself (only cranes once offered to it) or Strategy for any active BU – international claim-back | Documents, Finding buyer, Pending approval | CSO | Closing → Strategy does Transfer in SAP to that BU |

- One claim per crane at a time. A rejected claim returns the crane exactly where it was (including a pending price or award approval).
- Joint approval is stored as `approver_role = "CBO,CSO"`; each approval removes that role. Decisions are recorded on the claim (`cbo_decision`, `cso_decision`). Logic: `claimBack`, `intlClaimBack`, `decideClaim` in `src/lib/workflow.ts`. Migration `0005_claim_kinds.sql`.
- An approved international claim becomes an awarded bid on the crane, so the normal BU transfer (and SAP point) is reused.
- BUs can open cranes once offered to them while those cranes can still be claimed back. They see a neutral status, catalogue and load chart only, never prices or quotes.
- Approval lists: CBO "Claim-backs" (its own and joint), CSO "BU awards" and "Claim-backs" (international and joint). Excel: `cbo` (CBO), `claims` (CSO).

