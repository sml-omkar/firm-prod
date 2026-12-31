# Requested Changes Log

This file maps the change requests from this working session to the implementation in the repository. Paths are relative to the repository root. Line numbers are approximate and refer to the code at the time this file was created.

## 1. Reduce crane-register tab-count reads

**Request:** Calculate open, closed, and total crane tab counts from one read instead of three additional full `listCranes()` calls.

**Changed files:**

- `src/app/(app)/cranes/page.tsx`

**Implementation:**

- Replaced the three count-specific `listCranes()` calls with one `listCranes()` call using `view: "all"`.
- Derived the three tab counts from that result:
  - Open: stages other than `CLOSED`.
  - Closed: stage `CLOSED`.
  - All: total rows returned.
- Preserved the existing behavior that tab counts respect cycle and role visibility but ignore the other table filters.
- The register now makes two total `listCranes()` calls: one for the displayed rows and one for tab counts, instead of four.

## 2. Avoid full crane rows for the navigation inbox badge

**Request:** Stop loading complete crane rows just to display the navigation inbox count.

**Changed files:**

- `src/lib/queries.ts`
- `src/app/(app)/layout.tsx`

**Implementation:**

- Added `inboxCount()` in `src/lib/queries.ts`.
- It selects only the crane fields required for visibility and pending-action checks instead of constructing full register rows.
- It reuses `canViewCrane()` and `isMyAction()` so the badge follows the same role rules as the full inbox.
- It skips unrelated quote and load-chart work used by the full register read model.
- Updated the app layout to use `inboxCount()` for the badge total.
- Kept the existing `inboxCounts()` API available for other callers.

## 3. Replace broad root-layout revalidation

**Request:** Stop invalidating the entire root layout after every button action and revalidate only the affected routes.

**Changed files:**

- `src/app/actions.ts`

**Implementation:**

- Added `revalidateActionPaths()`.
- It reads the current pathname from the request `referer` header.
- It revalidates the current route, including crane detail routes, plus the main dashboard and crane-register routes.
- It falls back safely to the dashboard and register paths if request headers are unavailable.
- Removed all `revalidatePath("/", "layout")` calls from `src`.
- Updated regular actions, bulk actions, document uploads, and BU actions to use the targeted helper.
- Removed duplicate BU-specific revalidation calls because the main action wrapper now handles revalidation.

## 4. Cache the business-unit lookup

**Request:** Avoid querying business units on every authenticated request; cache or request-scope the lookup while keeping BU edits current.

**Changed files:**

- `src/lib/bus.ts`
- `src/lib/workflow.ts`
- `src/lib/roles.ts`
- `HANDOVER.md`

**Implementation:**

- Added a 30-second BU cache in `src/lib/bus.ts`.
- The cache is keyed by the active database handle so replacing the database does not reuse stale data.
- Added `invalidateBusCache()` and call it after BU creation and update operations in `src/lib/workflow.ts`.
- Added generation tracking so an older in-flight read cannot overwrite a newer invalidation.
- Cache hits still publish the current list into the shared `BUS` array without another database query.
- Updated the related comments and handover documentation.

## 5. Require Maintenance review for young RG cranes

**Request:** Young RG and not-old cranes must not automatically become `NOT_IN_FIRM` at import. Maintenance must classify them first. Deployable cranes should then become `NOT_IN_FIRM`; non-deployable cranes should follow the sale/scrap route.

**Changed files:**

- `src/lib/workflow.ts`
- `src/lib/rules.ts`
- `src/lib/stages.ts`
- `src/app/(app)/cycles/[id]/page.tsx`
- `src/app/(app)/cranes/[id]/page.tsx`
- `scripts/demo-data.ts`
- `tests/flow.test.ts`
- `HANDOVER.md`

**Implementation:**

- Changed `commitImport()` so every valid imported crane starts in `IN_REVIEW`, including young RG cranes.
- Removed the import-time automatic `NOT_IN_FIRM` outcome.
- Added `isNotInFirm()` in `src/lib/rules.ts` to centralize the rule: RG, not old fleet, and Maintenance-deployable.
- Updated `afterReview()` so young RG cranes receive their outcome only after Maintenance completes:
  - Deployable young RG: `CLOSED` with `NOT_IN_FIRM`.
  - Non-deployable young RG: sale/scrap documents route.
- Sales remains NRG-only; Maintenance remains mandatory for every crane.
- Updated cycle-page import/preview text, closed-crane text, stage help, demo logging, handover documentation, and tests.
- Updated tests to cover both deployable and non-deployable young-RG outcomes and to ensure the closed-crane claim-back test uses an actually closed crane.

## 6. Make the Maintenance load chart optional

**Request:** Remove the mandatory load-chart upload requirement during deployable and non-deployable Maintenance classification.

**Changed files:**

- `src/lib/workflow.ts`
- `src/app/(app)/cranes/[id]/page.tsx`
- `src/lib/bulk.ts`
- `src/components/Worklists.tsx`
- `src/components/CraneTable.tsx`
- `src/app/(app)/page.tsx`
- `tests/flow.test.ts`
- `README.md`
- `HANDOVER.md`

**Implementation:**

- Removed the server-side `hasChart` check and the exception that rejected a missing chart.
- Removed the existing-chart database query from `maintReview()` because it was only needed for that requirement.
- Uploading a chart remains supported when a file is supplied.
- Removed the HTML `required` attribute from the crane-detail load-chart input.
- Changed labels and bulk/dashboard/table text to identify the chart as optional instead of “missing” or “upload first.”
- Updated tests to prove both deployable and non-deployable classifications succeed with `loadChart: null`.

## 7. Require documents before BU/Strategy offers

**Request:** Old Fleet and other BU-routed cranes must first go through Treasury NOC, Marketing documents/details, and Insurance before reaching Strategy, instead of going directly to Strategy after automatic routing.

**Changed files:**

- `src/lib/workflow.ts`
- `src/lib/stages.ts`
- `src/lib/access.ts`
- `src/app/(app)/page.tsx`
- `src/app/(app)/cycles/[id]/page.tsx`
- `src/app/(app)/cranes/[id]/page.tsx`
- `src/app/actions.ts`
- `HANDOVER.md`
- `tests/flow.test.ts`
- `tests/bulk.test.ts`
- `tests/sap.test.ts`
- `tests/v9.test.ts`
- `tests/v10.test.ts`
- `tests/v11.test.ts`
- `tests/visibility.test.ts`

**Implementation:**

- BU and sale routes now enter `DOCUMENTS` after the required reviews; `KEEP` retains its existing direct-close behavior.
- Made `afterDocs()` route-aware:
  - BU route: completed documents move the crane to `OFFERED` for Strategy.
  - Sale route: completed documents move the crane to `FOR_SALE` for Finding buyer.
- Updated route changes and Strategy/BU decline paths to re-evaluate document completion instead of leaving cranes stuck.
- Renamed the stage label from “Sale documents” to “Documents” and updated help text for sale and BU-offer flows.
- Updated dashboard hints for Marketing and Insurance to include BU offers.
- Updated workflow tests so later-stage tests explicitly complete catalogue, RC, and NOC before offering to BUs.
- Preserved a legacy test setup for the existing claim-back-from-Sale-documents case.

## 8. Confirm Strategy rerouting reuses documents

**Request:** Check whether Strategy rerouting a crane to sale/scrap makes it repeat the three document teams.

**Changed files:**

- `tests/flow.test.ts`
- `README.md`

**Implementation:**

- Confirmed the requested behavior: existing catalogue, RC, and NOC documents are reused; the crane does not repeat the three teams.
- Did not introduce a document reset for this request.
- Added the regression test `Strategy reroute to sale reuses the completed documents` in `tests/flow.test.ts`.
- The test verifies that Strategy rerouting reaches `FOR_SALE`, keeps route `SALE`, and preserves the approved NOC.
- Updated the README automated-test count to 62.

## 9. Rename Domestic Sales to Business Team

**Request:** Rename Domestic Sales to Business Team.

**Changed files:**

- `src/lib/roles.ts`
- `src/db/setup.ts`
- `src/app/(app)/cranes/[id]/page.tsx`
- `src/components/Worklists.tsx`
- `src/components/ApprovalList.tsx`
- `src/lib/bulk.ts`
- `README.md`
- `HANDOVER.md`
- `QA_REPORT.md`

**Implementation:**

- Changed the role display label from `Domestic Sales` to `Business Team`.
- Changed the demo account display name to `Business Team`.
- Updated related forms, bulk-help text, README, handover, and QA-report references.
- Kept the internal `SALES` role code unchanged.
- Kept the `sales@firm.local` demo email unchanged.
- Kept domestic-rental terminology unchanged.
- Confirmed that no “Domestic Sales” references remain in the repository search scope.

## 10. Enable Treasury NOC upload and ask about hypothecation

**Request:** Enable NOC upload in Treasury. Ask first whether the crane is hypothecated: if yes, NOC upload is needed; if no, NOC can be issued directly; if Treasury keeps it on hold, a reason is required.

**Changed files:**

- `src/lib/files.ts`
- `src/lib/workflow.ts`
- `src/app/actions.ts`
- `src/components/NocDecision.tsx` (new)
- `src/components/ApprovalList.tsx`
- `src/app/(app)/cranes/[id]/page.tsx`
- `src/lib/bulk.ts`
- `src/db/schema.ts` (file-kind comment)
- `tests/noc.test.ts` (new)
- `tests/bulk.test.ts`
- `README.md`
- `HANDOVER.md`
- `REQUESTED_CHANGES.md`

**Implementation:**

- Added `NOC` as a supported file kind with PDF, PNG, JPG and JPEG extension/signature validation and the existing 20 MB limit. NOC files use the existing `files` table and download permission checks.
- Added a dedicated crane-page `NocDecision` form. It requires a yes/no hypothecation answer before a decision, shows the NOC upload for a hypothecated crane, requires that file when issuing, allows direct issue when not hypothecated, and retains the mandatory hold reason.
- Extended the Treasury workflow with `addNoc()` and hypothecation/file input for `nocDecide()`. Issuing for a hypothecated crane accepts a new valid NOC file or an existing NOC file; invalid files do not change the decision. The hypothecation answer is written to the NOC audit event.
- Added per-row hypothecation and NOC file fields to the Treasury dashboard approval list, including selected-row/bulk decisions. Server actions pass the per-crane values through instead of using one shared answer.
- Updated the grid and bulk server actions so missing hypothecation input is rejected rather than silently treated as “No.” The bulk workflow now requires per-crane input.
- Added a required **Hypothecated?** column to the NOC Excel template and enabled Treasury NOC uploads by Equipment ID through **Bulk upload → Upload NOC documents by file name**. Excel issue for a hypothecated crane reuses an existing NOC file or requires one to be uploaded first.
- Added six focused NOC workflow tests plus an Excel regression test covering upload enforcement, direct issue, existing-file reuse, hold reasons, invalid files, and bulk validation.

## 11. Require expected yield and utilisation for Marketable Sales reviews

**Request:** Business Team (Domestic Sales) must provide expected yield and utilisation when marking a crane Marketable.

**Changed files:**

- `src/db/schema.ts`
- `drizzle/0006_sales_expected_metrics.sql` and `drizzle/meta/0006_snapshot.json` / `_journal.json` (new migration)
- `src/lib/workflow.ts`
- `src/app/actions.ts`
- `src/lib/queries.ts`
- `src/components/SalesReviewForm.tsx` (new)
- `src/components/Worklists.tsx`
- `src/lib/bulk.ts`
- `src/app/(app)/cranes/[id]/page.tsx`
- `tests/flow.test.ts`
- `tests/bulk.test.ts`
- `tests/v10.test.ts`
- `tests/sales-review.test.ts` (new)
- `README.md`
- `HANDOVER.md`
- `REQUESTED_CHANGES.md`

**Implementation:**

- Added nullable `sales_expected_yield_pct` and `sales_expected_util_pct` numeric columns through migration `0006_sales_expected_metrics.sql`.
- Kept the original fleet-upload `yield_pct` and `util_pct` unchanged; the new values are Business Team forecasts stored separately on the crane.
- `salesReview()` now requires expected rental months, expected yield and expected utilisation when Marketable is selected. Both percentages are validated from 0 through 100. Not marketable clears the forecast.
- Added a client `SalesReviewForm` for the crane page. Months, expected yield and expected utilisation are required and enabled only when Marketable is selected.
- Added separate fleet and expected metric columns to the Sales dashboard grid, plus bulk forecast inputs and required-field/change-reason validation. Updated grid synchronization to include the new saved values.
- Added **Expected yield (%)** and **Expected utilisation (%)** to the Sales Excel template, prefill, change detection and workflow call. Excel and grid actions pass the values through to the same server rule.
- Added the forecast to crane-detail Sales review details and kept it hidden from BU users. Updated existing Marketable test fixtures and added tests for validation, persistence, fleet-metric preservation, clearing on Not marketable, and Excel saving.

## 12. Keep all under-review cranes available in the Maintenance review tab

**Request:** Check why a crane was not showing in the Maintenance team’s review tab and ensure each team’s review list shows the cranes that need review correctly.

**Changed files:**

- `src/app/(app)/page.tsx`
- `README.md`
- `HANDOVER.md`
- `REQUESTED_CHANGES.md`

**Implementation:**

- Found that the Maintenance dashboard used `pick()` over `mine`, so it passed only cranes where Maintenance was still the pending action. A crane already reviewed by Maintenance but still waiting for Sales disappeared from the grid.
- Changed the Maintenance section to pass every crane with `stage === "IN_REVIEW"` to `MaintGrid`, matching the Sales review grid’s approach. `pick()` is still used only to prevent duplicate entries in other dashboard sections.
- The grid still defaults to **Not reviewed** when unreviewed cranes exist. **Reviewed** and **All** now correctly include completed Maintenance reviews so they can be inspected or changed.
- The navigation/action badge continues to use the existing `mine` / pending-action rules; it is separate from the review worklist contents.

## 13. Support Active/Inactive cranes in FP&A upload and Maintenance activation

**Request:** FP&A must be able to upload active and inactive cranes. Only FP&A and Maintenance should see inactive cranes. When Maintenance reviews an inactive crane as either Deployable or Non-Deployable, it should become active and enter the normal flow; NRG cranes should then appear in Business Team review.

**Changed files:**

- `src/db/schema.ts`
- `drizzle/0007_crane_active.sql` and `drizzle/meta/0007_snapshot.json` / `_journal.json` (new migration)
- `src/lib/importer.ts`
- `src/lib/workflow.ts`
- `src/lib/access.ts`
- `src/lib/queries.ts`
- `src/app/(app)/page.tsx`
- `src/app/(app)/cranes/page.tsx`
- `src/app/(app)/cranes/[id]/page.tsx`
- `src/app/(app)/cycles/page.tsx`
- `src/app/(app)/cycles/[id]/page.tsx`
- `src/components/CraneTable.tsx`
- `src/components/Worklists.tsx`
- `tests/active.test.ts` (new)
- `README.md`
- `HANDOVER.md`
- `REQUESTED_CHANGES.md`

**Implementation:**

- Added `cranes.active` as a non-null boolean with default `true` through migration `0007_crane_active.sql`; existing cranes remain Active.
- Added an optional **Active/Inactive** column to the FP&A fleet template and parser. Values are validated as Active or Inactive, and a blank value defaults to Active. Import preview and audit logs identify inactive rows.
- Added `canSeeInactive()` for FP&A and Maintenance and applied the inactive-crane restriction in `canViewCrane()`. This covers crane details and file downloads; list, export, inbox, cycle and dashboard reads apply the same visibility rule to inactive rows and counts.
- While a crane is inactive, `pendingWith()` does not assign Sales review. Maintenance is the pending team, and direct `salesReview()` calls are rejected. `afterReview()` does not route an inactive crane.
- `maintReview()` now sets `active = true` after either valid Deployable or Non-Deployable review and records activation in the audit event. NRG cranes then appear in Business Team review; RG cranes continue through the existing RG rules.
- Added inactive labels to the register, review grids and crane details, plus an explanatory crane-page notice.
- Added tests for import/default validation, role visibility and aggregate counts, pending-team behavior, both Maintenance activation outcomes, and the subsequent Business Team flow.

## 14. Close Marketable + Deployable cranes as Not in FIRM

**Request:** When Business Team marks a crane **Marketable** and Maintenance marks it **Deployable**, the crane must leave the FIRM cycle as `CLOSED` / `NOT_IN_FIRM`, whether it is Old Fleet or not Old Fleet. This must work regardless of which review is completed first.

**Changed files:**

- `src/lib/rules.ts`
- `src/lib/workflow.ts`
- `src/lib/stages.ts`
- `src/app/(app)/cranes/[id]/page.tsx`
- `tests/flow.test.ts`
- `tests/not-in-firm.test.ts` (new)
- `README.md`
- `HANDOVER.md`
- `REQUESTED_CHANGES.md`

**Implementation:**

- `isNotInFirm()` now closes a crane when Maintenance is Deployable and either it is young RG or Business Team has marked it Marketable. Marketable + Deployable therefore applies to both Old Fleet and non-Old-Fleet NRG cranes.
- `proposeRoute()` gives Marketable + Deployable priority over Old Fleet BU routing. The internal route remains `KEEP`, while the final outcome is `NOT_IN_FIRM` and the stage is `CLOSED`.
- Routing works in either review order because the final route is recalculated after both required reviews are present.
- Existing young-RG Deployable → `NOT_IN_FIRM` behavior is preserved. Non-deployable cranes still follow the sale/scrap route.
- Updated the automatic routing reason, outcome label, closed-crane explanation and flow expectation. Added regression coverage for Old Fleet and young NRG cranes with both review orders.
- `EXIT_OUTCOMES` remains `TRANSFERRED`, `SOLD` and `SCRAPPED`; this change does not make `NOT_IN_FIRM` a permanent exit from future cycles. No database migration is required.

## 15. Improve Treasury NOC decision buttons

**Request:** Make the Treasury **Issue NOC** and **Reject NOC** buttons clear, consistent, and usable in the UI.

**Changed files:**

- `src/components/ApprovalList.tsx`
- `src/components/NocDecision.tsx`
- `src/components/ConfirmDialog.tsx`
- `src/app/(app)/page.tsx`
- `REQUESTED_CHANGES.md`

**Implementation:**

- Treasury approval rows and the crane-detail form now use the explicit labels **Issue NOC** and **Reject NOC**.
- Issue NOC uses a filled green primary button; Reject NOC uses a red outlined button. Treasury bulk actions use matching green/red treatments.
- Added responsive desktop/mobile action layout, visible keyboard focus states, dialog semantics, and crane-specific accessible labels.
- Added helper text and confirmation messaging explaining that **Reject NOC puts the crane on hold and requires a reason**.
- The existing hypothecation, NOC-file, hold-reason, server validation, and workflow behavior remain unchanged.

## 16. Make Crane Sales quote and scrap actions easy to find

**Request:** On the Crane Sales crane page, make **Add quote** and **No buyer? Move to scrap (goes to SCM)** easier to find and improve the **Your action** UI.

**Changed files:**

- `src/app/(app)/cranes/[id]/page.tsx`
- `REQUESTED_CHANGES.md`

**Implementation:**

- Added a dedicated **Add quote** section with a short explanation before the existing quote form.
- Added a separate **Send quote for approval** section whenever an open quote is available, explaining the approval handoff.
- Replaced the collapsed Crane Sales scrap `<details>` control with a visible red **No buyer? Move to scrap (goes to SCM)** section. It explains that open sale quotes close and SCM takes over.
- Kept the existing quote, approval, scrap validation, server actions, and SCM UI behavior unchanged.

## 17. Improve MD approval buttons

**Request:** Make the MD screen's **Approve** and **Reject** buttons look good and easy to use.

**Changed files:**

- `src/components/ApprovalList.tsx`
- `src/app/(app)/page.tsx`
- `REQUESTED_CHANGES.md`

**Implementation:**

- Added an MD-only prominent-action mode to the shared price-approval list.
- MD **Approve** is now a filled green button and **Reject** is a red outlined button, with larger targets and visible keyboard focus states.
- Applied the same clear presentation to mobile row actions and bulk-selection actions, with crane-specific accessible labels.
- Added a short MD review hint: check the quote and variance before deciding; rejection requires a reason.
- Other approval roles and all approval/confirmation workflow logic remain unchanged.

## 18. Add a Business Team shortcut to Your action

**Request:** Make it easy for Business Team users to reach the **Your action** section when opening a crane.

**Changed files:**

- `src/app/(app)/cranes/[id]/page.tsx`
- `REQUESTED_CHANGES.md`

**Implementation:**

- Added a Business Team-only **Go to Your action** button to the crane page header.
- The button jumps to the anchored **Your action** panel for Business Team reviews, rental SO actions, and available claim-back actions.
- The shortcut is shown only when one of those actions is available; other roles and workflow behavior are unchanged.

## 19. Improve admin user management and Add a person

**Request:** Make the admin side UI look good, especially the **Add a person** section.

**Changed files:**

- `src/app/(app)/admin/users/page.tsx`
- `REQUESTED_CHANGES.md`

**Implementation:**

- Moved **Add a person** into a full-width card with separate **Personal details**, **Login and BU access**, and **Roles and access** sections.
- Added useful placeholders, password/BU guidance, and larger role checkbox cards for easier form completion.
- Reworked the user list into expandable cards with an avatar initial, email, active/inactive badge, role pills, and a people count.
- Preserved all existing user save, password-reset, activation, role, and BU field names and server actions.

## 20. Welcome email with temporary password and reset link for new people (demo + real users on shared data)

**Request:** When an administrator adds a person from **Add a person** with a real company email, email them the set temporary password and a link to reset the password; after resetting they can sign in with their assigned access and switch dashboards with **Act as** when they have multiple roles. Demo users and real users should be able to log in and work on the same data, with the demo administrator used for now.

**Changed files:**

- `.env.example`
- `package.json`, `package-lock.json` (`nodemailer`, `@types/nodemailer`)
- `src/db/schema.ts`, `drizzle/0008_user_password_reset.sql`, `drizzle/meta/_journal.json`, `drizzle/meta/0008_snapshot.json`
- `src/lib/email.ts`, `src/lib/reset-token.ts`
- `src/lib/workflow.ts`
- `src/app/actions.ts`
- `src/app/reset-password/page.tsx`, `src/app/reset-password/ResetForm.tsx`
- `src/app/(app)/admin/users/page.tsx`, `src/app/(app)/admin/settings/page.tsx`, `src/app/login/page.tsx`
- `README.md`, `HANDOVER.md`
- `tests/invite.test.ts`
- `REQUESTED_CHANGES.md`

**Implementation:**

- Added SMTP config in `.env` (`SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `APP_URL`) so the company app password stays out of the database; `src/lib/email.ts` sends through nodemailer (STARTTLS on 587, TLS on 465) and builds the reset URL from `APP_URL` or the request host. Admin → *Settings* shows whether email delivery is configured.
- Added `reset_token_hash` and `reset_expires_at` to `users` in migration `0008_user_password_reset.sql`. Only a SHA-256 hash of a single-use 32-byte token is stored, valid for 48 hours (`src/lib/reset-token.ts`).
- `workflow.saveUser()` now hashes the temporary password, issues the reset token, and sends a welcome email containing the login email, temporary password, assigned role labels, and the `/reset-password?token=…` link. If SMTP is unconfigured or fails, the user is still created and the admin gets a clear message to share the password securely; success and failure are recorded in the audit log.
- Added the public **Set your password** page (`src/app/reset-password/`) and `resetPasswordWithTokenAction`; `workflow.completePasswordReset()` checks token validity/expiry/user status, enforces a 10+ character password, updates the bcrypt hash, clears the token, and logs the event. On success the user is directed to `/login` to sign in with their new password.
- Verified the existing **Act as** switcher in the app layout and `switchRole()` gate: multi-role users can switch between their assigned dashboards, and no extra role access is granted.
- Kept `DEMO_MODE=true` one-click demo accounts (demo admin `admin@firm.local` / `firm-demo-2026`) alongside real accounts in the same `users` table and shared cycles/cranes; updated the login demo notice and admin copy accordingly.

## 21. Microsoft 365 / Entra SMTP credentials, OAuth2 option, and test email

**Request:** We are using Microsoft Entra (Microsoft 365) SMTP credentials for the welcome / password-reset emails.

**Changed files:**

- `.env.example`
- `src/lib/email.ts`, `src/lib/workflow.ts`
- `src/app/actions.ts`, `src/app/(app)/admin/settings/page.tsx`
- `README.md`, `HANDOVER.md`
- `tests/invite.test.ts`
- `REQUESTED_CHANGES.md`

**Implementation:**

- Defaulted SMTP to Microsoft 365 / Exchange Online (`SMTP_HOST=smtp.office365.com`, `SMTP_PORT=587`, STARTTLS) and documented the Entra per-mailbox setup: enable **Authenticated SMTP** on the sending mailbox, use the full mailbox address (UPN) as `SMTP_USER`, and the Entra SMTP app password as `SMTP_PASS`.
- Added `mailErrorHint()` so common Microsoft 365 failures (`535 5.7.3 Authentication unsuccessful`, `AUTH not supported`) return actionable admin guidance instead of a generic error; shown in the Add a person result and in the audit log.
- Added an optional Entra OAuth2 / XOAUTH2 mode for tenants where Basic SMTP AUTH is disabled: setting all three `AZURE_TENANT_ID`, `AZURE_CLIENT_ID` and `AZURE_CLIENT_SECRET` selects OAuth2 automatically (no `SMTP_AUTH` switch needed; an app-password setup works with only `SMTP_USER` and `SMTP_PASS`). A `client_credentials` token is requested for `https://outlook.office365.com/.default` and passed to nodemailer as `OAuth2`. Setup steps for `SMTP.SendAsApp` and the Exchange service principal / mailbox permission are in `.env.example`.
- Added a **Send test email** button in Administrator → *Settings* that sends a test message to the signed-in administrator's mailbox and surfaces the exact SMTP error (or confirmation) so credentials can be verified before adding people.

## 22. Role-based “My actions” email triggers, one-click approval buttons, and template PDF

**Request:** Trigger an email for each role when a crane drops into that person's **My actions** bin, saying exactly what action they need to take on that crane. If one user holds multiple roles, send every applicable role template to that person. For CBO / CSO / MD and the other approval roles, put Approve / Reject buttons behind hyperlinks in the email: Approve or Reject redirects to a green / red confirmation screen showing what was done on that crane, and when the flow requires a comment the link opens a comment box first. Deliver a PDF listing all configured email trigger templates and log this as the next change in `REQUESTED_CHANGES.md`.

**Changed files:**

- `src/db/schema.ts`, `drizzle/0009_action_email_alerts.sql`, `drizzle/0010_approval_email_links.sql`, `drizzle/meta/_journal.json`, `drizzle/meta/0009_snapshot.json`, `drizzle/meta/0010_snapshot.json`
- `src/lib/alert-templates.ts`, `src/lib/alerts.ts`, `src/lib/approval-links.ts`, `src/lib/email.ts`, `src/lib/workflow.ts`
- `src/app/approval/[token]/page.tsx`, `src/app/approval/actions.ts`
- `vitest.config.mts`, `tests/alerts.test.ts`
- `scripts/alert-templates-pdf.py`, `EMAIL_TRIGGER_TEMPLATES.pdf`
- `REQUESTED_CHANGES.md`

**Implementation:**

- Added `ALERT_TEMPLATES` in `src/lib/alert-templates.ts`: **20 templates**, one per role + actionable handoff, mirroring `pendingWith()` in `src/lib/access.ts` across `IN_REVIEW`, `OFFERED`, `DOCUMENTS`, `FOR_SALE`, `AWAITING_APPROVAL` and `CLOSING`. Each template carries the exact trigger, subject, action-to-take wording, where to act, and need-to-know facts allowed for that role.
- Added `notifyActions(craneId)` in `src/lib/alerts.ts`, called from every state-changing action in `src/lib/workflow.ts`. It resolves the roles waiting on the crane, finds active users assigned to each role (for International BU, only users of the invited BU), filters them through `canViewCrane()`, and sends a plain-text + HTML email per (recipient, role, template). A multi-role user therefore receives one email for every role whose bin the crane entered, with an “Act as” reminder; all links point to `/cranes/<id>`.
- Sensitive facts are gated by the same need-to-know rules as the app: BUs never receive MPP, WDV, quotes, prices or other BUs' bids; inactive cranes only go to FP&A and Maintenance; claim, quote and status text only to roles allowed to see them.
- Added the `email_alerts` ledger (migration `0009`) keyed by `(crane_id, role, user_id, action_key)` where `action_key` is template + stage entry, so unrelated actions or retries never re-spam the same person while a fresh handoff into a stage sends a new alert. SMTP failures are caught, the ledger claim is released, and an actionable line is written to the crane timeline without failing the workflow action.
- Added `approval_tokens` (migration `0010`) and `src/lib/approval-links.ts`. The six approval templates (SCM Head / CEO / MD price approvals, CSO award approval, CBO / CSO claim approvals) include **Approve** and **Reject (comment required)** buttons with 72-hour single-use signed links; only SHA-256 hashes are stored.
- Added `/approval/[token]`: Approve records through the normal `workflow.ts` role/stage/business-rule checks and shows a **green “You have approved”** screen; Reject opens a **comment box** because the workflow requires a reason, then shows a **red “You have rejected”** screen. Both show the crane details permitted for that role. Used, expired, stale or tampered links are refused; `submitApprovalDecision` in `src/app/approval/actions.ts` handles the comment form.
- Generated `EMAIL_TRIGGER_TEMPLATES.pdf` from the live `ALERT_TEMPLATES` catalogue using `scripts/alert-templates-pdf.py`; it lists all 20 templates with trigger, subject, exact action wording, where to act, allowed facts, approval-link flag, and multi-role / approval examples.

## 23. Add direct Strategy action shortcuts

**Request:** In the Strategy UI, make it easy to open a particular crane's **Your action** section and find **Don't transfer – send to sale instead**.

**Changed files:**

- `src/components/CraneTable.tsx`
- `src/components/Worklists.tsx`
- `src/app/(app)/page.tsx`
- `src/app/(app)/cranes/[id]/page.tsx`
- `REQUESTED_CHANGES.md`

**Implementation:**

- Added **Review** and **Send to sale** buttons to Strategy crane-register rows and the **Bids to decide** table, including mobile layouts. The outer button is labeled **Review**; the destination panel remains titled **Your action**.
- Added the same direct crane links to the Strategy **Ready to offer** grid.
- Added Strategy-only **Review** and **Don't transfer – send to sale instead** buttons to the crane page header when those actions are available.
- Replaced the collapsed send-to-sale `<details>` control with a visible red section anchored at `#send-to-sale`; **Your action** remains anchored at `#your-action`.
- Preserved the existing offer, award, decline, reason, confirmation, and workflow behavior.

## Requests handled without production code changes

### Demo-data deletion instructions

Provided server reset instructions for the embedded database, PostgreSQL, uploaded files, and Docker volumes. No repository code was changed for that request.

### Application study

Reviewed the architecture, workflow, security, tests, and production readiness. This was investigative work and did not itself require a code change.

## Verification performed

- `npm run typecheck` — passed.
- `npm test` — **95/95 tests passed across 13 test files**, including the new active/inactive, Marketable + Deployable routing, NOC, Sales forecast, Excel, welcome-email, password-reset, Entra app-password, Entra OAuth2, role-based action alerts, dedupe, need-to-know, one-click approval links and green / red result screen tests.
- `npm run build` — production build passed.
- `git diff --check` — passed.
- Checked that no root-layout revalidation calls remain.
- Checked that mandatory-load-chart wording and validation were removed.
- Checked that the old Domestic Sales display name was removed.
- Checked that NOC upload validation, hypothecation enforcement, hold reasons, and bulk/Excel paths are covered by tests.
- Checked that Marketable Sales reviews require and save expected yield/utilisation without changing fleet metrics.
- Checked that the Maintenance review grid receives all `IN_REVIEW` rows while its default filter remains Not reviewed.
- Checked that inactive cranes are restricted to FP&A and Maintenance and activate after either Maintenance outcome.
- Checked that Old Fleet and young NRG Marketable + Deployable cranes close as `NOT_IN_FIRM` in either review order, while `EXIT_OUTCOMES` remains unchanged.
- Checked that Treasury Issue NOC / Reject NOC labels, responsive actions, focus states, and hold messaging are consistent across the approval list and crane detail.
- Checked that Crane Sales quote, approval, and scrap actions are separate visible sections while the existing SCM path remains intact.
- Checked that MD Approve/Reject actions use the prominent responsive button treatment without changing approval behavior.
- Checked that the Business Team shortcut targets the Your action anchor only for available review, rental SO, or claim-back actions.
- Checked that the admin Add a person form retains its existing field names and user actions while using the new structured layout.
- Checked that Strategy outer buttons are labeled **Review**, target the crane Your action and send-to-sale anchors, and that the send-to-sale form is visible rather than collapsed.
- Checked that new people receive an email with the temporary password and single-use 48-hour reset link, that the reset link cannot be reused and invalidates the temporary password, and that SMTP failure still creates the person with a clear admin warning.
- Checked that multi-role users can act as each assigned role and that demo admin and real invited users share the same database and workflow data.
- Checked Microsoft 365 / Entra app-password SMTP defaults (no extra auth-mode variable needed), actionable Microsoft 365 auth error hints, and automatic Entra OAuth2 / XOAUTH2 detection, token request and transport path.
- Checked that every role handoff has a matching action email template, that a multi-role user receives one email per matching role template, that dedupe prevents spam on unrelated actions, and that no price / MPP / other-BU / inactive-crane facts leak into emails.
- Checked that approval emails carry single-use Approve / Reject links, that Approve completes in one click to a green screen, that Reject opens a comment box and records the rejection with comment to a red screen, and that used / stale / expired tokens are refused.
