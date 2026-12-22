# FIRM – final QA/QC report

Date: 21-Dec-2026 · Build: final (v9)

## Summary

- **Automated tests:** 47 of 47 pass (`npm test`) – workflow rules, approval bands, access control, need-to-know visibility, bulk Excel, SAP buttons, financial values.
- **Browser QA (every role, full lifecycle):** 47 of 47 checks pass.
- **Confirmations:** every approval, rejection, bulk action, SAP step and irreversible action uses the same in-app window. 0 browser-native pop-ups.
- **Errors:** 0 JavaScript errors in the browser, 0 errors in the server log.
- **Phone:** no page wider than a 390 px screen, for all 18 roles (dashboard and crane list).

## Browser QA checks

| # | Area | Check | Result | Evidence |
|---|---|---|---|---|
| 1 | Navigation | FP&A: home page loads | Pass |  |
| 2 | Navigation | Domestic Sales: home page loads | Pass |  |
| 3 | Navigation | Maintenance: home page loads | Pass |  |
| 4 | Navigation | Strategy: home page loads | Pass |  |
| 5 | Navigation | BU – SFRPL: home page loads | Pass |  |
| 6 | Navigation | BU – Botswana: home page loads | Pass |  |
| 7 | Navigation | BU – SMME: home page loads | Pass |  |
| 8 | Navigation | Marketing: home page loads | Pass |  |
| 9 | Navigation | Insurance: home page loads | Pass |  |
| 10 | Navigation | Treasury: home page loads | Pass |  |
| 11 | Navigation | Crane Sales: home page loads | Pass |  |
| 12 | Navigation | SCM (scrap): home page loads | Pass |  |
| 13 | Navigation | SCM Head: home page loads | Pass |  |
| 14 | Navigation | CBO: home page loads | Pass |  |
| 15 | Navigation | CSO: home page loads | Pass |  |
| 16 | Navigation | MD: home page loads | Pass |  |
| 17 | Navigation | CEO: home page loads | Pass |  |
| 18 | Navigation | Administrator: home page loads | Pass |  |
| 19 | Sales review | Bulk: tick all → Not marketable → save | Pass | ✓ Saved 12 cranes. |
| 20 | Maintenance review | Bulk: fill shared values + readings + charts → save | Pass | ✓ Saved 14 cranes. |
| 21 | Auto-routing | No crane left under review after both reviews | Pass | 0 under review |
| 22 | BU offer | Strategy offers all ready cranes (in-app confirm) | Pass | ✓ Saved 17 cranes. |
| 23 | BU bid | SFRPL bids on an offered crane | Pass | ✓ Reply sent to Strategy. |
| 24 | BU award | Strategy awards the best bid from the crane page (in-app confirm) | Pass | ✓ Saved. |
| 25 | Approvals | CSO approves the non-best award (row button + dialog) | Pass | ✓ Saved 1 crane. |
| 26 | SAP | Strategy: Transfer in SAP closes the awarded crane | Pass | ✓ Saved 1 crane. |
| 27 | Approvals | CEO approves the sale via the bulk bar | Pass | ✓ Saved 1 crane. |
| 28 | Approvals | SCM Head reject needs a reason (blocked when empty, saved with reason) | Pass | ✓ Saved 1 crane. |
| 29 | Scrap | SCM adds a new scrap quote and sends it again | Pass | ✓ Sent for approval. |
| 30 | Approvals | SCM Head approves the scrap price | Pass | ✓ Saved 1 crane. |
| 31 | SAP | Crane Sales: Retire in SAP closes the sale | Pass | ✓ Saved 1 crane. |
| 32 | SAP | SCM: Retire in SAP closes the scrap | Pass | ✓ Saved 1 crane. |
| 33 | Approvals | CBO approves the claim-back | Pass | ✓ Saved 1 crane. |
| 34 | SAP | Domestic Sales: Fetch SO closes the claim-back as retained | Pass | ✓ Saved 1 crane. |
| 35 | Approvals | Treasury holds a NOC with a reason | Pass | ✓ Saved 1 crane. |
| 36 | Routing | FP&A changes an automatic route (in-app confirm) | Pass | Route changed to Sale / scrap; crane moved to Sale documents |
| 37 | Dashboard | Pipeline includes Closed | Pass | Closed 6 |
| 38 | SAP | Closed cranes carry their SAP document numbers | Pass | 4 SAP document numbers on closed cranes |
| 39 | Access | A BU can't open a crane not offered to it by URL | Pass | /cranes/1 → Not found |
| 40 | Access | Domestic Sales sees no MPP, WDV or benchmark | Pass | no MPP / WDV / benchmark |
| 41 | Access | Maintenance status lines have no prices | Pass | neutral status lines |
| 42 | Access | Administrator lands on Users (no business actions) | Pass | http://localhost:3100/admin/users |
| 43 | Navigation | Back returns to the filtered list you came from | Pass | http://localhost:3100/cranes?view=all |
| 44 | Bulk | Bulk upload page per action opens | Pass | bulk page ok |
| 45 | Confirmations | No browser-native pop-ups anywhere (all in-app) | Pass | 0 native dialogs |
| 46 | Stability | No JavaScript errors in the browser | Pass |  |
| 47 | Mobile | No page wider than a 390px phone (all roles, dashboard + cranes) | Pass |  |

## What was verified end to end

1. FP&A cycle with sample fleet → Domestic Sales bulk review (12 cranes) → Maintenance bulk review with load charts (14 cranes) → routes applied automatically (0 left under review).
2. Strategy bulk offer (17 cranes) → BU bid → Strategy award → CSO approves the non-best award → Strategy **Transfer in SAP** → closed as Transferred.
3. Crane Sales sale → CEO approves via the bulk bar → Crane Sales **Retire in SAP** → closed as Sold.
4. Scrap → SCM Head rejects (reason required) → SCM re-quotes and resends → SCM Head approves → SCM **Retire in SAP** → closed as Scrapped.
5. Domestic claim-back → CBO approves → Domestic Sales **Fetch SO** → closed as Retained (rented domestically).
6. Treasury holds a NOC with a reason; FP&A changes an automatic route with a reason.
7. Access: BU opening another crane by URL → Not found; Domestic Sales sees no MPP / WDV / benchmark; Maintenance sees neutral status lines; Administrator has no business actions.

## Not in scope of this build (next steps)

- **SAP:** the three buttons run in demo mode (`SAP_MODE=demo`) and create sample document numbers. Connect SAP in `src/lib/sap.ts` (see HANDOVER.md).
- **Company sign-in (SSO)** and **e-mail / Teams alerts** are not built.
- **Go-live settings:** PostgreSQL, HTTPS, `DEMO_MODE=false` (removes one-click demo sign-in), backed-up upload folder.
