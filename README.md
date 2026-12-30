# FIRM – Fleet Exit Cycle

Sanghvi Movers' app for deciding what happens to each crane at the end of its life in the fleet: **review → offer to international BUs → or sell / scrap → or claim back for domestic rental**, with the right approver at every step and a full history.

## Run it on a laptop (5 minutes)

You need **Node.js 20 or 22** (https://nodejs.org). Nothing else – the database is built in.

```bash
npm install
cp .env.example .env          # on Windows: copy .env.example .env
npm run db:setup              # creates the database and 17 demo users
npm run db:demo               # optional: a sample cycle with 24 cranes at different stages
npm run dev                   # open http://localhost:3100
```

On the sign-in page, click any **demo account** (FP&A, Business Team, Maintenance, Strategy, the three BUs, Marketing, Insurance, Treasury, Crane Sales, SCM (scrap), SCM Head, CBO, CSO, MD, CEO, Administrator). All demo users have the password `firm-demo-2026`; the demo administrator is `admin@firm.local`. With `DEMO_MODE=true`, people added by the administrator can sign in with their own email and password through the normal form and work on the same cycles and cranes as the demo accounts.

**A first run through:** sign in as FP&A → Cycles → create a cycle → *Download template*, fill a few cranes, upload → *Check file* → *Import*. Then Sales and Maintenance review; as soon as both are done the route is applied automatically, and each crane appears on the dashboard of whoever must act next.

Start again from empty: `npm run db:reset` (then `npm run db:demo` for sample cranes again).

**Bulk upload (every role):** *Bulk upload* in the menu lists the actions for your role. Download an Excel pre-filled with the cranes waiting for you, fill the yellow columns, upload, check the preview, apply – each row is saved or rejected with the reason. Documents (load charts, catalogues, RCs, and Treasury NOC documents) can be dropped in bulk with files named by Equipment ID, e.g. `SML-1001.pdf`. Treasury NOC decisions first ask whether the crane is hypothecated: a hypothecated issue needs a NOC file, while a non-hypothecated crane can be issued directly; a hold always needs a reason.

**Bulk worklists:** each person's "My actions" page is a table they can fill for many cranes at once – Sales (marketable / not, with expected rental months, expected yield and expected utilisation when Marketable), Maintenance (condition, readings; load chart optional), Strategy (offer to BUs), Marketing (catalogues), Insurance (RCs), Treasury (NOC with hypothecation and upload), SCM Head / CEO / MD (prices). Select rows and use "Apply to selected" to fill the same value; only changed rows are saved, and any row with a problem is listed by crane ID while the others save. Maintenance’s review grid keeps all cranes under review available: “Not reviewed” is the default, while “Reviewed” and “All” include completed reviews for changes.

**Active / inactive cranes:** the FP&A fleet upload includes an **Active/Inactive** column (blank means Active). Inactive cranes are visible only to FP&A and Maintenance. Saving either **Deployable** or **Non-Deployable** in Maintenance activates the crane; NRG cranes then appear in Business Team’s Sales review and continue through the normal workflow.

## Adding people and welcome emails

Administrator → *Users* → *Add a person*: enter a real company email, a temporary password (10+ characters) and one or more roles. FIRM emails the person the temporary password and a single-use **Set your password** link (valid 48 hours); after setting their own password they sign in at `/login` with their email and new password. If more than one role is assigned, **Act as** in the user menu switches between their dashboards (e.g. FP&A and Maintenance).

SMTP is configured in `.env` for Microsoft 365 / Entra (see `.env.example`): `SMTP_HOST=smtp.office365.com`, `SMTP_PORT=587`, `SMTP_USER` (full company mailbox address / UPN), `SMTP_PASS` (the Entra SMTP app password), and optionally `SMTP_FROM` and `APP_URL` (public URL used in the reset link; defaults to the request host). Enable **Authenticated SMTP** on that mailbox in the Entra / Exchange admin center. Administrator → *Settings* shows the email status and has a **Send test email** button to verify the credentials against your own mailbox.

If your tenant disables Basic SMTP AUTH, use Entra OAuth2 instead: set `AZURE_TENANT_ID`, `AZURE_CLIENT_ID` and `AZURE_CLIENT_SECRET` for an Entra app with the `SMTP.SendAsApp` application permission, service principal registration in Exchange, and mailbox permission (steps in `.env.example`); OAuth2 is selected automatically when all three are present. If SMTP is not configured or sending fails, the person is still created and the administrator is told to share the temporary password securely.

## Role-based “My actions” alerts and approval buttons

When a crane lands in a role's **My actions** bin, FIRM emails the exact action needed on that crane to every active user holding that role (a multi-role user gets one email per matching role template). All 20 configured templates are listed in `EMAIL_TRIGGER_TEMPLATES.pdf` (regenerate with `python3 scripts/alert-templates-pdf.py`). Approval emails (SCM Head, CEO, MD, CSO award, CBO / CSO claim) carry **Approve** and **Reject** buttons with 72-hour single-use links: Approve shows a green confirmation; Reject asks for the mandatory comment before showing a red confirmation. Need-to-know rules apply to both recipients and email contents, and sent alerts are deduplicated so unrelated actions do not spam.

## Check it works

```bash
npm test          # 95 automated tests: whole flow, access control, active/inactive cranes, NOC and Sales forecast rules, welcome email / reset, action alerts and email approvals
npm run build     # production build
```

## Put it on a server (production)

1. **Database:** a PostgreSQL 14+ database. Set `DATABASE_URL=postgres://user:pass@host:5432/firm` in `.env`.
2. **Secrets:** set `SESSION_SECRET` to a long random string (`openssl rand -hex 32`).
3. **Demo off:** `DEMO_MODE=false`, and set `ADMIN_EMAIL` / `ADMIN_PASSWORD` for the first administrator. The administrator then adds real people under *Users*.
4. **HTTPS:** run FIRM behind Nginx / IIS / a load balancer with a certificate (e.g. `https://firm.sanghvimovers.com`), and set `COOKIE_SECURE=true`, `ENABLE_HSTS=true`. Don't expose port 3100 directly.
5. **Files:** `UPLOAD_DIR` must be on a disk that is backed up (with the database).
6. Run:
   ```bash
   npm ci && npm run build && npm run db:setup && npm start
   ```
   or with Docker: `docker compose up -d` (includes PostgreSQL; edit the passwords in `docker-compose.yml` and `.env` first).

## SAP

The closing steps are buttons: **Fetch SO** (domestic claim-back rentals only), **Retire in SAP** (sales and scraps) and **Transfer in SAP** (BU awards). Until SAP is connected they run in demo mode (`SAP_MODE=demo`) and produce sample document numbers. Your developer connects SAP in `src/lib/sap.ts` – see HANDOVER.md.

## Settings that matter

Administrator → *Settings*: Old Fleet age (15 y), RG thresholds (util ≥ 45 %, yield ≥ 1.5 %), CEO band (15 %), CSO yield threshold (1.0 %), BU reply window (20 days), rental SO deadline (15 days), minimum quotes, FX rates.

See **HANDOVER.md** for how the code is organised and what to build next (SSO, SAP, e-mail alerts).

## Deploying on AWS

One EC2 server (Node.js 22, pm2) behind an Application Load Balancer with an ACM certificate (HTTPS 443 → port 3100, health check `/login`), Amazon RDS for PostgreSQL 16, and a separate EBS volume for `UPLOAD_DIR`. Keep to one app server, because uploads live on its disk.

RDS needs TLS: download the CA bundle and set `DATABASE_SSL_CA`:

```bash
sudo mkdir -p /etc/firm
sudo curl -o /etc/firm/rds-global-bundle.pem https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem
# .env
DATABASE_URL=postgres://firm:<password>@<rds-endpoint>:5432/firm
DATABASE_SSL_CA=/etc/firm/rds-global-bundle.pem
```

Backups: RDS automated backups + an AWS Backup plan for the uploads volume. Port 3100 must only be reachable from the load balancer.

