#!/usr/bin/env python3
"""Generate EMAIL_TRIGGER_TEMPLATES.pdf directly from src/lib/alert-templates.ts.

Keeps the PDF in sync with the actual code that sends the emails.
Run: python3 scripts/alert-templates-pdf.py
"""
import json
import subprocess
from pathlib import Path
from fpdf import FPDF

ROOT = Path(__file__).resolve().parent.parent
FONT = "/System/Library/Fonts/SFNS.ttf"
APPROVAL_KEYS = {
    "PRICE_APPROVAL_SCM_HEAD", "PRICE_APPROVAL_CEO", "PRICE_APPROVAL_MD",
    "CSO_AWARD", "CBO_CLAIM", "CSO_CLAIM",
}
STAGE_ORDER = ["IN_REVIEW", "OFFERED", "DOCUMENTS", "FOR_SALE", "AWAITING_APPROVAL", "CLOSING"]
STAGE_LABEL = {
    "IN_REVIEW": "Under review",
    "OFFERED": "BU offer",
    "DOCUMENTS": "Documents",
    "FOR_SALE": "Finding buyer",
    "AWAITING_APPROVAL": "Pending approval",
    "CLOSING": "Closing",
}

# Read the live catalogue from TypeScript (pure module, no DB / server-only imports).
raw = subprocess.check_output(
    ["npx", "tsx", "-e", 'import { ALERT_TEMPLATES, ROLE_LABEL, APPROVAL_TEMPLATE_KEYS } from "./src/lib/alert-templates";'
     'import { ROLE_LABEL as RL } from "./src/lib/roles";'
     'console.log(JSON.stringify({ templates: ALERT_TEMPLATES, labels: RL, approvalKeys: [...APPROVAL_TEMPLATE_KEYS] }))'],
    cwd=ROOT, text=True,
)
data = json.loads(raw)
templates = data["templates"]
role_label = data["labels"]
approval_keys = set(data["approvalKeys"])


def safe(text: str) -> str:
    # SFNS has no ✕ glyph; PDF text uses ASCII / symbols supported by the font.
    return str(text).replace("✕", "x")


class Pdf(FPDF):
    def header(self):
        if self.page_no() == 1:
            return
        self.set_font("SF", "", 8)
        self.set_text_color(100, 116, 139)
        self.cell(0, 8, "FIRM — Email Trigger Templates  |  Sanghvi Movers Limited", new_x="LMARGIN", new_y="NEXT")
        self.set_draw_color(226, 232, 240)
        self.line(self.l_margin, self.get_y(), self.w - self.r_margin, self.get_y())
        self.ln(3)

    def footer(self):
        self.set_y(-14)
        self.set_font("SF", "", 8)
        self.set_text_color(100, 116, 139)
        self.cell(0, 8, f"Generated from src/lib/alert-templates.ts  ·  Page {self.page_no()}", align="R")

    def heading(self, text, size=14, color=(15, 23, 42), space_before=6):
        self.ln(space_before)
        self.set_font("SF", "B", size)
        self.set_text_color(*color)
        self.multi_cell(0, size * 0.55, safe(text), new_x="LMARGIN", new_y="NEXT")
        self.ln(1)

    def body(self, text, size=9.5):
        self.set_font("SF", "", size)
        self.set_text_color(51, 65, 85)
        self.multi_cell(0, size * 0.52, safe(text), new_x="LMARGIN", new_y="NEXT")
        self.ln(1)


pdf = Pdf()
pdf.add_font("SF", "", FONT)
pdf.add_font("SF", "B", FONT)  # SFNS.ttf is a single regular face; weight is conveyed by size and colour.
pdf.set_auto_page_break(auto=True, margin=18)
pdf.set_margins(16, 16, 16)
pdf.add_page()

# Cover / overview
pdf.set_fill_color(15, 118, 110)
pdf.rect(0, 0, pdf.w, 46, "F")
pdf.set_xy(16, 12)
pdf.set_font("SF", "B", 21)
pdf.set_text_color(255, 255, 255)
pdf.cell(0, 11, "FIRM — Email Trigger Templates", new_x="LMARGIN", new_y="NEXT")
pdf.set_font("SF", "", 10)
pdf.set_text_color(224, 242, 240)
pdf.cell(0, 7, "Sanghvi Movers Limited  ·  Fleet Exit Cycle  ·  Role-based “My actions” alerts", new_x="LMARGIN", new_y="NEXT")
pdf.set_y(56)

pdf.heading("1. How the triggers work", 13)
pdf.body(
    "A trigger fires whenever a crane lands in a role's “My actions” bin (after import, review, document, "
    "offer, quote, approval or SAP closing steps). The email states the exact action to take on that crane and "
    "links to its universal action page: /cranes/<id>. Role routing uses the same pendingWith() rules as the "
    "in-app inbox, so email and screen never disagree."
)
pdf.body(
    "• One email is sent per applicable template per active user holding that role. A person with several roles "
    "receives one email for EVERY role whose bin the crane entered (for example, a user with Marketing + Insurance "
    "gets both the catalogue and RC templates), with an “Act as” reminder in the email."
)
pdf.body(
    "• Deduplication: each (crane, role, user, template, stage entry) is sent once. Unrelated actions while the "
    "crane stays in the same stage do not spam the recipient; a new handoff into a stage can send a fresh alert."
)
pdf.body(
    "• Need-to-know: content is gated by canViewCrane and the visibility rules. BUs only get cranes offered to "
    "their BU and never see MPP, WDV, quotes, prices or other BUs' bids. Inactive cranes are emailed only to FP&A "
    "and Maintenance. Claim, quote and status details appear only for permitted roles."
)
pdf.body(
    "• Approval emails (marked “Yes” below) carry one-click Approve and Reject buttons with single-use, 72-hour "
    "signed links. Approve completes on one click and shows a green “You have approved” screen; Reject opens a "
    "comment form because the workflow requires a rejection reason, then shows a red “You have rejected” screen. "
    "Only SHA-256 token hashes are stored; links become stale once the decision is handled."
)
pdf.body(
    "• Delivery uses Microsoft 365 / Entra SMTP from .env (smtp.office365.com:587, STARTTLS, app password or "
    "optional Entra OAuth2). Mail failures are logged on the crane timeline and never fail a workflow action."
)

pdf.heading("2. Summary of all 20 templates", 13)
cols = [10, 46, 34, 68, 22]
headers = ["#", "Role", "Stage", "Template / subject", "Approval links"]
pdf.set_font("SF", "B", 8.5)
pdf.set_fill_color(241, 245, 249)
pdf.set_text_color(15, 23, 42)
for w, h in zip(cols, headers):
    pdf.cell(w, 8, h, border=1, fill=True)
pdf.ln()
pdf.set_font("SF", "", 8)
for i, t in enumerate(templates, 1):
    row = [
        str(i),
        role_label.get(t["role"], t["role"]),
        STAGE_LABEL.get(t["stage"], t["stage"]),
        t["name"],
        "Yes" if t["key"] in approval_keys else "No",
    ]
    # Determine row height from wrapped text before printing.
    heights = []
    for w, value in zip(cols, row):
        lines = pdf.multi_cell(w, 4.2, safe(value), border=0, dry_run=True, output="LINES")
        heights.append(len(lines) * 4.2)
    rh = max(7, max(heights) + 2)
    x_start, y_start = pdf.get_x(), pdf.get_y()
    if y_start + rh > pdf.h - 18:
        pdf.add_page()
        pdf.set_font("SF", "B", 8.5)
        pdf.set_fill_color(241, 245, 249)
        for w, h in zip(cols, headers):
            pdf.cell(w, 8, h, border=1, fill=True)
        pdf.ln()
        pdf.set_font("SF", "", 8)
        x_start, y_start = pdf.get_x(), pdf.get_y()
    pdf.set_xy(x_start, y_start)
    for w, value in zip(cols, row):
        x, y = pdf.get_x(), pdf.get_y()
        pdf.rect(x, y, w, rh, "D")
        pdf.set_xy(x + 1.2, y + 1.2)
        pdf.multi_cell(w - 2.4, 4.2, safe(value), border=0)
        pdf.set_xy(x + w, y)
    pdf.set_xy(x_start, y_start + rh)

pdf.heading("3. Full template catalogue", 13)
pdf.body("Ordered by workflow stage. Every template below is a live email sent by src/lib/alerts.ts.")

for stage in STAGE_ORDER:
    group = [t for t in templates if t["stage"] == stage]
    if not group:
        continue
    pdf.heading(f"Stage: {STAGE_LABEL[stage]} ({stage})", 11.5, color=(15, 118, 110), space_before=8)
    for t in group:
        if pdf.get_y() > pdf.h - 70:
            pdf.add_page()
        pdf.set_fill_color(248, 250, 252)
        pdf.set_draw_color(203, 213, 225)
        pdf.set_font("SF", "B", 10)
        pdf.set_text_color(15, 23, 42)
        label = f"{role_label.get(t['role'], t['role'])} — {t['name']}"
        pdf.cell(0, 8, safe(label), border="LT R", fill=True, new_x="LMARGIN", new_y="NEXT")
        pdf.set_font("SF", "", 8.3)
        pdf.set_text_color(71, 85, 105)
        rows = [
            ("Template key", t["key"]),
            ("Trigger", t["trigger"]),
            ("Subject", f"FIRM action needed ({role_label.get(t['role'], t['role'])}): <Equipment ID> – {t['subject']}"),
            ("Action in email", t["action"]),
            ("Where to act", t["where"]),
            ("Allowed facts", t["allowedFacts"]),
            ("Approve / Reject buttons", "Yes — one-click Approve; Reject asks for a comment (72-hour single-use links)" if t["key"] in approval_keys else "No — open the crane in FIRM"),
        ]
        for k, v in rows:
            pdf.set_font("SF", "B", 8.3)
            pdf.set_text_color(15, 23, 42)
            pdf.cell(36, 5.2, safe(k), new_x="RIGHT", new_y="TOP")
            pdf.set_font("SF", "", 8.3)
            pdf.set_text_color(51, 65, 85)
            pdf.multi_cell(0, 4.6, safe(v), new_x="LMARGIN", new_y="NEXT")
        pdf.set_draw_color(226, 232, 240)
        pdf.line(pdf.l_margin, pdf.get_y() + 1, pdf.w - pdf.r_margin, pdf.get_y() + 1)
        pdf.ln(3)

pdf.heading("4. Multi-role delivery & approval-button example", 12)
pdf.body(
    "Example — a crane enters Documents (Marketing catalogue, Insurance RC, Treasury NOC missing). "
    "If one person holds both Marketing and Insurance, they receive two separate emails: "
    "“FIRM action needed (Marketing): <ID> – Upload catalogue photos and spec sheets” and "
    "“FIRM action needed (Insurance): <ID> – Upload the Registration Certificate (RC)”. "
    "The body explains the exact step and links to /cranes/<id>."
)
pdf.body(
    "Example — a sale quote is sent to the CEO for approval. The email shows the quote and benchmark "
    "(only for roles allowed to see them) plus an Approve button and a Reject (comment required) button. "
    "Clicking Approve immediately shows the green “You have approved” screen; clicking Reject first asks "
    "for the mandatory reason and then shows the red “You have rejected” screen."
)

out = ROOT / "EMAIL_TRIGGER_TEMPLATES.pdf"
pdf.output(str(out))
print(f"Wrote {out} ({len(templates)} templates, {pdf.page_no()} pages)")
