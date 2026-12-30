import { beforeEach, describe, expect, it, vi } from "vitest";
import crypto from "node:crypto";
import React from "react";
import { renderToReadableStream } from "react-dom/server";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import * as wf from "@/lib/workflow";
import { notifyActions } from "@/lib/alerts";
import {
  ALERT_TEMPLATES, APPROVAL_TEMPLATE_KEYS, approvalNeedsComment,
  resolveActionTemplates, type AlertCrane,
} from "@/lib/alert-templates";
import { approvalLinkState, executeApprovalLink, lookupApprovalToken } from "@/lib/approval-links";
import ApprovalLinkPage from "@/app/approval/[token]/page";
import { as, craneByEq, freshDb, maintOk, oldNrg, pdf, plusDays, png, today, workbook } from "./helpers";

type Mail = { from?: string; to?: string; subject?: string; text?: string; html?: string };
const sent: Mail[] = [];
let failMail = false;

vi.mock("nodemailer", () => ({
  default: {
    createTransport: () => ({
      sendMail: async (m: Mail) => {
        if (failMail) throw new Error("535 5.7.3 Authentication unsuccessful");
        sent.push(m);
        return { messageId: "test-message" };
      },
    }),
  },
}));

vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) =>
    React.createElement("a", { href }, children),
}));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw new Error(`redirect:${url}`); } }));

function setSmtp(on: boolean) {
  process.env.SMTP_HOST = on ? "smtp.office365.com" : "";
  process.env.SMTP_PORT = "587";
  process.env.SMTP_USER = on ? "firm@sanghvimovers.com" : "";
  process.env.SMTP_PASS = on ? "entra-app-password" : "";
  process.env.SMTP_FROM = on ? "FIRM <firm@sanghvimovers.com>" : "";
  process.env.APP_URL = "https://firm.sanghvimovers.com";
  delete process.env.AZURE_TENANT_ID;
  delete process.env.AZURE_CLIENT_ID;
  delete process.env.AZURE_CLIENT_SECRET;
}

let db: Awaited<ReturnType<typeof freshDb>>;

async function seedAndImport(rows: Parameters<typeof workbook>[0]) {
  const cy = await wf.createCycle(await as(db, "FPNA"), { name: "FY27", startDate: today(), endDate: plusDays(180) });
  const p = await wf.previewImport(await as(db, "FPNA"), cy.id, await workbook(rows));
  await wf.commitImport(await as(db, "FPNA"), p.token);
  return cy;
}

async function toDocuments(eqId: string, deployable = true) {
  const c = await craneByEq(db, eqId);
  await wf.salesReview(await as(db, "SALES"), c.id, { marketable: false, months: 6, expectedYieldPct: 2, expectedUtilPct: 60 });
  await wf.maintReview(await as(db, "MAINTENANCE"), c.id, maintOk({
    deployable, reason: deployable ? undefined : "Boom cracked, engine seized",
  }) as never);
  return craneByEq(db, eqId);
}

async function completeDocs(id: number) {
  await wf.addCatalogue(await as(db, "MARKETING"), id, [png()]);
  await wf.addRc(await as(db, "INSURANCE"), id, pdf("rc.pdf"));
  await wf.nocDecide(await as(db, "TREASURY"), id, true);
}

async function quoteAndSend(id: number, value: number) {
  const [c] = await db.select().from(schema.cranes).where(eq(schema.cranes.id, id));
  const seller = await as(db, c.saleMode === "SCRAP" ? "SCM" : "CRANE_SALES");
  const q = await wf.addQuote(seller, id, { buyer: "ABC Cranes", market: "Domestic", value, quoteDate: today() });
  await wf.sendForApproval(seller, id, q.id);
  return (await db.select().from(schema.cranes).where(eq(schema.cranes.id, id)))[0];
}

async function htmlOf(node: React.ReactNode): Promise<string> {
  const stream = await renderToReadableStream(node as React.ReactElement);
  return new Response(stream).text();
}

function linkFrom(mail: Mail | undefined, kind: "APPROVE" | "REJECT"): string {
  const body = mail?.text ?? "";
  const m = body.match(new RegExp(`^${kind}[^\\n]*: (https://[^\\s]+)`, "m"));
  expect(m, `expected ${kind} link in email`).toBeTruthy();
  return m![1];
}

const tokenFrom = (url: string) => url.split("/approval/")[1];

beforeEach(async () => {
  sent.length = 0;
  failMail = false;
  process.env.SESSION_SECRET = "test-session-secret-0123456789abcdef";
  setSmtp(true);
  vi.unstubAllGlobals();
  db = await freshDb();
});

describe("role-based action email templates", () => {
  it("catalogue covers exactly the actionable role handoffs in pendingWith()", () => {
    expect(ALERT_TEMPLATES.length).toBe(20);
    expect(new Set(ALERT_TEMPLATES.map((t) => t.key)).size).toBe(ALERT_TEMPLATES.length);
    expect(APPROVAL_TEMPLATE_KEYS.size).toBe(6);
    expect(approvalNeedsComment("APPROVE")).toBe(false);
    expect(approvalNeedsComment("REJECT")).toBe(true);
  });

  it("sends each role the exact action needed when a crane lands in their My actions bin", async () => {
    await seedAndImport([oldNrg("A1")]);
    const c = await craneByEq(db, "A1");
    // Import puts the crane in Under review: Sales + Maintenance get their own templates.
    expect(sent).toHaveLength(2);
    expect(sent.map((m) => m.subject).sort()).toEqual([
      "FIRM action needed (Business Team): A1 – Record your Sales review",
      "FIRM action needed (Maintenance): A1 – Record your Maintenance review",
    ]);
    expect(sent.every((m) => m.text?.includes(`https://firm.sanghvimovers.com/cranes/${c.id}`))).toBe(true);
    expect(sent.every((m) => m.text?.includes("Action needed:"))).toBe(true);
    expect(sent.every((m) => m.html?.includes("Action needed:"))).toBe(true);

    // Maintainer reviews -> crane goes to Documents: Marketing, Insurance and Treasury are alerted.
    sent.length = 0;
    await toDocuments("A1", false);
    expect(sent).toHaveLength(3);
    expect(sent.map((m) => m.subject).sort()).toEqual([
      "FIRM action needed (Insurance): A1 – Upload the Registration Certificate (RC)",
      "FIRM action needed (Marketing): A1 – Upload catalogue photos and spec sheets",
      "FIRM action needed (Treasury): A1 – Decide the NOC",
    ].sort());
  });

  it("a user holding several roles receives one email per matching role template", async () => {
    const admin = await as(db, "ADMIN");
    await wf.saveUser(admin, {
      name: "Multi Role", email: "multi.role@sanghvimovers.com", roles: ["MARKETING", "INSURANCE"],
      designation: "Documents", password: "temp-password-123",
    });
    sent.length = 0;

    await seedAndImport([oldNrg("M1")]);
    sent.length = 0;
    await toDocuments("M1", false);

    const mine = sent.filter((m) => m.to === "multi.role@sanghvimovers.com");
    expect(mine).toHaveLength(2);
    expect(mine.map((m) => m.subject).sort()).toEqual([
      "FIRM action needed (Insurance): M1 – Upload the Registration Certificate (RC)",
      "FIRM action needed (Marketing): M1 – Upload catalogue photos and spec sheets",
    ]);
    expect(mine[0].html).toContain("You have multiple roles in FIRM");
    expect(mine[0].html).toContain("Act as");
  });

  it("respects need-to-know: no prices, MPP or other BUs' cranes in alert emails", async () => {
    const admin = await as(db, "ADMIN");
    await wf.saveUser(admin, {
      name: "BU1 Rep", email: "bu1@sanghvimovers.com", roles: ["BU"], buCode: "BU1", password: "temp-password-123",
    });
    sent.length = 0;

    await seedAndImport([oldNrg("N1")]);
    const c = await toDocuments("N1");
    await completeDocs(c.id);
    sent.length = 0;
    await wf.offerToBus(await as(db, "STRATEGY"), c.id, ["BU1", "BU2"]);

    const bu1Mail = sent.filter((m) => m.to === "bu1@sanghvimovers.com");
    expect(bu1Mail).toHaveLength(1);
    expect(bu1Mail[0].subject).toContain("Submit your BU bid or decline");
    expect(bu1Mail[0].text).toContain("submit your bid");
    expect(bu1Mail[0].text).not.toMatch(/MPP|WDV|25,00,000|BU2/);
    expect(sent.some((m) => m.text?.includes("Offer closes:"))).toBe(true);

    // Inactive cranes are visible only to FP&A and Maintenance.
    sent.length = 0;
    await db.update(schema.cranes).set({ active: false }).where(eq(schema.cranes.id, c.id));
    await notifyActions(c.id);
    expect(sent.map((m) => m.subject)).toEqual([]);
  });

  it("deduplicates per crane + role + stage entry, so unrelated actions never spam", async () => {
    await seedAndImport([oldNrg("D1")]);
    const c = await toDocuments("D1");
    await completeDocs(c.id);
    sent.length = 0;

    await wf.offerToBus(await as(db, "STRATEGY"), c.id, ["BU1"]);
    const first = sent.length;
    expect(first).toBeGreaterThan(0);

    // Re-dispatching the same stage entry (unrelated update) sends nothing.
    await notifyActions(c.id);
    await wf.submitBid(await as(db, "BU", "BU1"), c.id, {
      interested: true, currency: "USD", rate: 900, months: 6, startDate: plusDays(5), customer: "Port project",
    });
    expect(sent).toHaveLength(first);

    // Returning to FOR_SALE and adding a quote does not re-alert the seller in the same stage.
    await wf.declineOffer(await as(db, "STRATEGY"), c.id, "No demand");
    sent.length = 0;
    await wf.addQuote(await as(db, "CRANE_SALES"), c.id, { buyer: "ABC Cranes", market: "Domestic", value: 2000000, quoteDate: today() });
    expect(sent).toHaveLength(0);

    const ledger = await db.select().from(schema.emailAlerts).where(eq(schema.emailAlerts.craneId, c.id));
    expect(ledger.length).toBeGreaterThan(0);
    expect(new Set(ledger.map((r) => `${r.role}@${r.actionKey}`)).size).toBe(ledger.length);
  });

  it("never fails a workflow action when SMTP is down", async () => {
    setSmtp(false);
    await seedAndImport([oldNrg("S1")]);
    expect(sent).toHaveLength(0);
    const c = await craneByEq(db, "S1");
    expect(c.stage).toBe("IN_REVIEW");
    setSmtp(true);
    failMail = true;
    await notifyActions(c.id);
    expect(sent).toHaveLength(0);
    expect((await db.select().from(schema.emailAlerts).where(eq(schema.emailAlerts.craneId, c.id))).length).toBe(0);
  });
});

describe("one-click Approve / Reject buttons in approval emails", () => {
  async function toPriceApproval(value = 2125000) {
    await seedAndImport([oldNrg("P1")]);
    const c = await toDocuments("P1", false);
    await completeDocs(c.id);
    sent.length = 0;
    const cr = await quoteAndSend(c.id, value);
    return cr;
  }

  function approvalMail(roleLabel: string) {
    return sent.find((m) => (m.subject ?? "").startsWith(`FIRM action needed (${roleLabel}): P1`));
  }

  it("puts Approve and Reject links in price approval emails and completes approval on one click", async () => {
    const cr = await toPriceApproval(); // -15% -> CEO
    expect(cr.approverRole).toBe("CEO");
    const mail = approvalMail("CEO");
    expect(mail?.html).toContain(">Approve</a>");
    expect(mail?.html).toContain("Reject (comment required)");
    const approveUrl = linkFrom(mail, "APPROVE");
    const rejectUrl = linkFrom(mail, "REJECT");
    expect(approveUrl).toMatch(/^https:\/\/firm\.sanghvimovers\.com\/approval\/[A-Za-z0-9_-]+$/);

    const looked = await lookupApprovalToken(tokenFrom(approveUrl));
    expect(looked).toMatchObject({ decision: "APPROVE", templateKey: "PRICE_APPROVAL_CEO", crane: { equipmentId: "P1" } });
    expect(approvalLinkState(looked!)).toBe("valid");
    // Only the SHA-256 hash is stored in the database.
    const stored = await db.select().from(schema.approvalTokens);
    expect(stored).toHaveLength(2);
    expect(stored.map((t) => t.tokenHash)).toContain(crypto.createHash("sha256").update(tokenFrom(approveUrl)).digest("hex"));
    expect(stored.every((t) => /^[a-f0-9]{64}$/.test(t.tokenHash))).toBe(true);

    const res = await executeApprovalLink(tokenFrom(approveUrl));
    expect(res).toMatchObject({ ok: true, decision: "APPROVE" });
    expect((await craneByEq(db, "P1")).stage).toBe("CLOSING");
    // Token is single-use; the sibling Reject link is stale once the decision is made.
    expect(approvalLinkState((await lookupApprovalToken(tokenFrom(approveUrl)))!)).toBe("used");
    expect(approvalLinkState((await lookupApprovalToken(tokenFrom(rejectUrl)))!)).toBe("stale");
    expect((await executeApprovalLink(tokenFrom(rejectUrl))).ok).toBe(false);
  });

  it("asks for a comment on Reject and records the rejection only after the reason is given", async () => {
    const cr = await toPriceApproval();
    const rejectUrl = linkFrom(approvalMail("CEO"), "REJECT");
    const token = tokenFrom(rejectUrl);

    const missing = await executeApprovalLink(token);
    expect(missing).toMatchObject({ ok: false, state: "valid" });
    expect(missing.ok === false && missing.message).toMatch(/reason/i);
    expect((await craneByEq(db, "P1")).stage).toBe("AWAITING_APPROVAL");

    const done = await executeApprovalLink(token, "Quote is far below the scrap benchmark");
    expect(done).toMatchObject({ ok: true, decision: "REJECT" });
    expect((await craneByEq(db, "P1")).stage).toBe("FOR_SALE");
    const events = await db.select().from(schema.events).where(eq(schema.events.craneId, cr.id));
    expect(events.some((e) => e.action === "Decision via email link" && e.detail?.includes("below the scrap benchmark"))).toBe(true);
  });

  it("works for CBO / CSO claim-back approvals, including joint claims", async () => {
    await seedAndImport([oldNrg("C1")]);
    const c = await toDocuments("C1", false);
    sent.length = 0;
    await wf.claimBack(await as(db, "SALES"), c.id, {
      customer: "Reliance", rate: 900000, months: 12, expectedSoDate: plusDays(10), reason: "Customer needs the crane back on rent",
    });
    const cboMail = sent.find((m) => (m.subject ?? "").includes("(CBO): C1"));
    expect(cboMail?.text).toContain("Claim: Domestic");
    const approveUrl = linkFrom(cboMail, "APPROVE");
    const rejectUrl = linkFrom(cboMail, "REJECT");

    expect(await executeApprovalLink(tokenFrom(rejectUrl))).toMatchObject({ ok: false, state: "valid" });
    expect((await executeApprovalLink(tokenFrom(approveUrl))).ok).toBe(true);
    expect((await craneByEq(db, "C1")).stage).toBe("CLOSING");
    expect(await lookupApprovalToken(tokenFrom(approveUrl))).toBeTruthy();
    expect(approvalLinkState((await lookupApprovalToken(tokenFrom(approveUrl)))!)).toBe("used");
  });

  it("shows a green / red result screen and asks for a comment when the workflow requires one", async () => {
    await toPriceApproval();
    const approveUrl = linkFrom(approvalMail("CEO"), "APPROVE");
    const rejectUrl = linkFrom(approvalMail("CEO"), "REJECT");

    // Reject opens the comment form first (no silent rejection).
    const commentHtml = await htmlOf(await ApprovalLinkPage({
      params: Promise.resolve({ token: tokenFrom(rejectUrl) }),
      searchParams: Promise.resolve({}),
    }));
    expect(commentHtml).toContain("Reject this crane?");
    expect(commentHtml).toContain("Reason for rejecting");
    expect(commentHtml).toContain("<textarea");
    expect(commentHtml).not.toContain("You have rejected");

    // One-click approve records the decision and redirects to the green "You have approved" screen.
    await expect(ApprovalLinkPage({
      params: Promise.resolve({ token: tokenFrom(approveUrl) }),
      searchParams: Promise.resolve({}),
    })).rejects.toThrow(/redirect:\/approval\/.*done=approved/);
    const approvedHtml = await htmlOf(await ApprovalLinkPage({
      params: Promise.resolve({ token: tokenFrom(approveUrl) }),
      searchParams: Promise.resolve({ done: "approved" }),
    }));
    expect(approvedHtml).toContain("You have approved");
    expect(approvedHtml).toContain("Approval recorded");
    expect(approvedHtml).toContain("P1");

    // Sibling reject link is stale once the crane has moved on.
    expect((await executeApprovalLink(tokenFrom(rejectUrl))).ok).toBe(false);
    const staleHtml = await htmlOf(await ApprovalLinkPage({
      params: Promise.resolve({ token: tokenFrom(rejectUrl) }),
      searchParams: Promise.resolve({}),
    }));
    expect(staleHtml).toContain("Link no longer active");
  });

  it("lands on the red 'You have rejected' screen after the comment form submits", async () => {
    await toPriceApproval();
    const rejectToken = tokenFrom(linkFrom(approvalMail("CEO"), "REJECT"));
    expect((await executeApprovalLink(rejectToken, "Too far below the benchmark")).ok).toBe(true);
    const html = await htmlOf(await ApprovalLinkPage({
      params: Promise.resolve({ token: rejectToken }),
      searchParams: Promise.resolve({ done: "rejected" }),
    }));
    expect(html).toContain("You have rejected");
    expect(html).toContain("Rejection recorded");
    expect(html).toContain("P1");
  });

  it("ignores modified, expired or unassigned tokens", async () => {
    const cr = await toPriceApproval();
    const token = tokenFrom(linkFrom(approvalMail("CEO"), "APPROVE"));
    expect(await executeApprovalLink("not-a-valid-token")).toEqual({ ok: false, state: "invalid" });

    const [t] = await db.select().from(schema.approvalTokens);
    await db.update(schema.approvalTokens).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(schema.approvalTokens.id, t.id));
    expect(await executeApprovalLink(token)).toEqual({ ok: false, state: "expired" });
    expect((await craneByEq(db, "P1")).stage).toBe("AWAITING_APPROVAL");
    void cr;
  });
});
