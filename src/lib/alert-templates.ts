// Role-based "crane in your My actions bin" email templates. Pure definitions + rendering;
// no DB access here, so the same catalogue drives both the emails and the PDF template list.
import type { Actor } from "./actor";
import type { Role } from "./roles";
import { BID_ROLES, MPP_ROLES, QUOTE_ROLES, ROLE_LABEL, buName } from "./roles";
import type { Stage } from "./stages";
import { STAGE_LABEL } from "./stages";
import { canSeeMpp, canSeeQuotes, offeredTo, pendingWith, subStatus, type CraneRow, type PendingDoc } from "./access";
import { BENCHMARK_LABEL, benchmarkFor, variancePct } from "./rules";
import { CLAIM_ROLES, quoteKindsFor } from "./visibility";
import { fmtDate, inr, quoteMoney } from "./format";

export type AlertTemplate = {
  /** Stable key used in the sent-email dedupe table. */
  key: string;
  role: Role;
  stage: Stage;
  /** Short name shown in the template catalogue PDF. */
  name: string;
  /** Exactly when this crane drops into the role's "My actions" bin. */
  trigger: string;
  /** Subject text after "FIRM action needed (<role>): <Equipment ID> – ". */
  subject: string;
  /** What the recipient must do on that crane (verbatim in the email). */
  action: string;
  /** Where in FIRM the action is performed. */
  where: string;
  /** Which crane facts may be included under need-to-know rules. */
  allowedFacts: string;
};

/** One template per role + actionable handoff. Mirrors pendingWith() in src/lib/access.ts. */
export const ALERT_TEMPLATES: AlertTemplate[] = [
  {
    key: "SALES_REVIEW", role: "SALES", stage: "IN_REVIEW", name: "Sales review",
    trigger: "Active NRG crane enters Under review with no Sales decision yet.",
    subject: "Record your Sales review",
    action: "Record your Sales review: mark the crane Marketable (with expected rental months, expected yield and expected utilisation) or Not marketable.",
    where: "Crane page → Your action, or Bulk actions → Sales review",
    allowedFacts: "Equipment ID, make/model, capacity, type, stage, status",
  },
  {
    key: "MAINT_REVIEW", role: "MAINTENANCE", stage: "IN_REVIEW", name: "Maintenance review",
    trigger: "Any crane (active or inactive) enters Under review with no Maintenance decision yet.",
    subject: "Record your Maintenance review",
    action: "Record your Maintenance review: condition (Deployable or Non-Deployable with reason), HMR / KM readings, reading date, location and load chart.",
    where: "Crane page → Your action, or Bulk actions → Maintenance review",
    allowedFacts: "Equipment ID, make/model, capacity, type, stage, status (inactive cranes included for Maintenance)",
  },
  {
    key: "STRATEGY_OFFER", role: "STRATEGY", stage: "OFFERED", name: "Offer to international BUs",
    trigger: "BU-route crane finishes documents and enters BU offer with no BU invited yet.",
    subject: "Offer to international BUs",
    action: "Offer this crane to international BUs: choose the BUs and the reply-window deadline.",
    where: "Crane page → Your action, or Bulk actions → Offer to BUs",
    allowedFacts: "Equipment ID, make/model, capacity, type, stage, status",
  },
  {
    key: "STRATEGY_MANAGE_OFFER", role: "STRATEGY", stage: "OFFERED", name: "Manage BU offer / award bid",
    trigger: "Cranes have been offered to BUs; replies are open or complete (while still in BU offer).",
    subject: "Review BU replies and decide the offer",
    action: "Review BU replies: add further BUs, decline the offer to the sale route, or award the best bid (give a reason for the award).",
    where: "Crane page → Your action, or Bulk actions → Award BU bids",
    allowedFacts: "Equipment ID, make/model, capacity, type, stage, status, offer close date, number of BU replies and award reason (BID_ROLES)",
  },
  {
    key: "BU_BID", role: "BU", stage: "OFFERED", name: "BU reply to offer",
    trigger: "Crane is offered to your BU and your BU has not replied yet.",
    subject: "Submit your BU bid or decline",
    action: "Reply to the offer before the deadline: submit your bid (currency, monthly rate, duration, earliest start and customer/project) or mark Not interested with a reason.",
    where: "Crane page → Your action, or Bulk actions → Reply to offers",
    allowedFacts: "Equipment ID, make/model, capacity, type, stage, offer close date. Never MPP, WDV, quotes, prices or other BUs' bids",
  },
  {
    key: "MARKETING_CATALOGUE", role: "MARKETING", stage: "DOCUMENTS", name: "Catalogue upload",
    trigger: "Crane is in Documents and no catalogue photo / spec sheet is on file.",
    subject: "Upload catalogue photos and spec sheets",
    action: "Upload the catalogue photos and spec sheets for this crane (name the files with the Equipment ID).",
    where: "Crane page → Documents, or Bulk actions / Document upload → Catalogue",
    allowedFacts: "Equipment ID, make/model, capacity, type, stage, document status",
  },
  {
    key: "INSURANCE_RC", role: "INSURANCE", stage: "DOCUMENTS", name: "Registration Certificate (RC)",
    trigger: "Crane is in Documents and no RC is on file.",
    subject: "Upload the Registration Certificate (RC)",
    action: "Upload the Registration Certificate (RC) for this crane (name the file with the Equipment ID).",
    where: "Crane page → Documents, or Bulk actions / Document upload → RCs",
    allowedFacts: "Equipment ID, make/model, capacity, type, stage, document status",
  },
  {
    key: "TREASURY_NOC", role: "TREASURY", stage: "DOCUMENTS", name: "NOC decision",
    trigger: "Crane is in Documents and NOC is not approved (including NOC on hold).",
    subject: "Decide the NOC",
    action: "Decide the NOC: state whether the crane is hypothecated, upload the NOC document when required, then Give NOC or Put on hold with the reason what must be cleared.",
    where: "Crane page → NOC decision, or Bulk actions → NOC decisions",
    allowedFacts: "Equipment ID, make/model, capacity, type, stage, document status, NOC hold reason (Treasury only)",
  },
  {
    key: "CRANE_SALES_QUOTE", role: "CRANE_SALES", stage: "FOR_SALE", name: "Collect buyer quotes (sale)",
    trigger: "Sale-route crane enters Finding buyer with no price sent for approval.",
    subject: "Collect buyer quotes and send one for approval",
    action: "Collect buyer quotes, send the best quote for approval (with a waiver if fewer than the minimum quotes are available), or move the crane to scrap if there is no buyer.",
    where: "Crane page → Your action, or Bulk actions → Buyer quotes",
    allowedFacts: "Equipment ID, make/model, capacity, type, stage, status; sale quotes and benchmark (QUOTE_ROLES + MPP_ROLES only)",
  },
  {
    key: "SCM_SCRAP_QUOTE", role: "SCM", stage: "FOR_SALE", name: "Collect scrap quotes",
    trigger: "Scrap-route crane enters Finding buyer with no scrap price sent for approval.",
    subject: "Collect scrap quotes and send one for approval",
    action: "Collect scrap quotes and send the best one for approval (with a waiver if fewer than the minimum quotes are available).",
    where: "Crane page → Your action, or Bulk actions → Buyer quotes",
    allowedFacts: "Equipment ID, make/model, capacity, type, stage, status; scrap quotes and Max scrap value (QUOTE_ROLES + MPP_ROLES only)",
  },
  {
    key: "PRICE_APPROVAL_SCM_HEAD", role: "SCM_HEAD", stage: "AWAITING_APPROVAL", name: "Scrap price approval (SCM Head)",
    trigger: "Scrap quote variance is approved-band and is sent to SCM Head.",
    subject: "Approve or reject the scrap price",
    action: "Review the scrap quote against Max scrap value and Approve or Reject the scrap price (a rejection needs a reason).",
    where: "Crane page → Your action, or Bulk actions → Price approvals",
    allowedFacts: "Equipment ID, make/model, capacity, type, stage, quote, benchmark and variance (MPP_ROLES + QUOTE_ROLES, scrap phase only)",
  },
  {
    key: "PRICE_APPROVAL_CEO", role: "CEO", stage: "AWAITING_APPROVAL", name: "Price approval (CEO)",
    trigger: "Sale or scrap quote variance falls in the CEO approval band.",
    subject: "Approve or reject the sale / scrap price",
    action: "Review the quote against the benchmark (higher of MPP and MRP for sale, Max scrap value for scrap) and Approve or Reject the price (a rejection needs a reason).",
    where: "Crane page → Your action, or Bulk actions → Price approvals",
    allowedFacts: "Equipment ID, make/model, capacity, type, stage, quote, benchmark and variance (MPP_ROLES + QUOTE_ROLES)",
  },
  {
    key: "PRICE_APPROVAL_MD", role: "MD", stage: "AWAITING_APPROVAL", name: "Price approval (MD)",
    trigger: "Sale or scrap quote variance is beyond the CEO band and goes to MD.",
    subject: "Approve or reject the sale / scrap price",
    action: "Review the quote against the benchmark (higher of MPP and MRP for sale, Max scrap value for scrap) and Approve or Reject the price (a rejection needs a reason).",
    where: "Crane page → Your action, or Bulk actions → Price approvals",
    allowedFacts: "Equipment ID, make/model, capacity, type, stage, quote, benchmark and variance (MPP_ROLES + QUOTE_ROLES)",
  },
  {
    key: "CSO_AWARD", role: "CSO", stage: "AWAITING_APPROVAL", name: "BU award approval (CSO)",
    trigger: "Strategy proposes a BU award that is not the best yield or is below the CSO threshold.",
    subject: "Approve or reject the proposed BU award",
    action: "Approve or Reject Strategy's proposed BU award (a rejection needs a comment; the BU can then send a revised bid).",
    where: "Crane page → Your action, or Bulk actions → BU award approvals",
    allowedFacts: "Equipment ID, make/model, capacity, type, stage, proposed BU, Strategy's reason, BU bids (BID_ROLES)",
  },
  {
    key: "CBO_CLAIM", role: "CBO", stage: "AWAITING_APPROVAL", name: "Claim-back decision (CBO)",
    trigger: "Domestic claim-back (or joint CBO + CSO claim) is waiting for CBO.",
    subject: "Approve or reject the claim-back",
    action: "Approve or Reject the claim-back (a rejection needs a reason). Joint claims also require the CSO.",
    where: "Crane page → Your action, or Bulk actions → Claim-back decisions",
    allowedFacts: "Equipment ID, make/model, capacity, type, stage, claim details (CLAIM_ROLES only)",
  },
  {
    key: "CSO_CLAIM", role: "CSO", stage: "AWAITING_APPROVAL", name: "Claim-back decision (CSO)",
    trigger: "International claim-back, or a domestic claim competing with a BU bid (joint CBO + CSO), is waiting for CSO.",
    subject: "Approve or reject the international / joint claim-back",
    action: "Approve or Reject the claim-back (a rejection needs a reason). Approving an international claim-back sends the crane to Strategy for BU transfer.",
    where: "Crane page → Your action, or Bulk actions → Claim-back decisions",
    allowedFacts: "Equipment ID, make/model, capacity, type, stage, claim details (CLAIM_ROLES only)",
  },
  {
    key: "SALES_RENTAL_SO", role: "SALES", stage: "CLOSING", name: "Rental SO from SAP",
    trigger: "Claim-back approved and crane is in Closing awaiting the rental SO.",
    subject: "Fetch the rental SO from SAP",
    action: "Fetch the rental SO from SAP and record its SO number, rental start and rental end dates to close the crane.",
    where: "Crane page → Your action (Fetch rental SO from SAP)",
    allowedFacts: "Equipment ID, make/model, capacity, type, stage, claim details (CLAIM_ROLES only)",
  },
  {
    key: "STRATEGY_TRANSFER", role: "STRATEGY", stage: "CLOSING", name: "Asset transfer to BU (SAP)",
    trigger: "BU award approved and crane is in Closing awaiting the SAP asset transfer.",
    subject: "Post the BU asset transfer in SAP",
    action: "Post the asset transfer to the awarded BU in SAP and record the transfer number (from the crane's available-from date).",
    where: "Crane page → Your action (Transfer in SAP)",
    allowedFacts: "Equipment ID, make/model, capacity, type, stage, awarded BU, available-from date",
  },
  {
    key: "CRANE_SALES_RETIREMENT", role: "CRANE_SALES", stage: "CLOSING", name: "Asset retirement for sale (SAP)",
    trigger: "Sale price approved and crane is in Closing awaiting SAP asset retirement.",
    subject: "Post the SAP asset retirement for the approved sale",
    action: "Post the asset retirement document in SAP for the approved sale and record its document number to close the crane.",
    where: "Crane page → Your action (Retire in SAP)",
    allowedFacts: "Equipment ID, make/model, capacity, type, stage, approved quote (QUOTE_ROLES only)",
  },
  {
    key: "SCM_SCRAP_RETIREMENT", role: "SCM", stage: "CLOSING", name: "Asset retirement for scrap (SAP)",
    trigger: "Scrap price approved and crane is in Closing awaiting SAP asset retirement.",
    subject: "Post the SAP asset retirement for approved scrap",
    action: "Post the asset retirement document in SAP for the approved scrap and record its document number to close the crane.",
    where: "Crane page → Your action (Retire in SAP)",
    allowedFacts: "Equipment ID, make/model, capacity, type, stage, approved quote (QUOTE_ROLES only)",
  },
];

export const ALERT_TEMPLATE_BY_KEY = new Map(ALERT_TEMPLATES.map((t) => [t.key, t]));

/** Templates whose email carries one-click Approve / Reject buttons. */
export const APPROVAL_TEMPLATE_KEYS = new Set([
  "PRICE_APPROVAL_SCM_HEAD", "PRICE_APPROVAL_CEO", "PRICE_APPROVAL_MD",
  "CSO_AWARD", "CBO_CLAIM", "CSO_CLAIM",
]);

/** Stable dedupe key: template + the moment the crane entered this stage. */
export function actionKeyFor(c: { stageSince: Date }, templateKey: string): string {
  return `${templateKey}@${new Date(c.stageSince).toISOString()}`;
}
export function templateKeyOf(actionKey: string): string {
  return actionKey.split("@")[0];
}

export type ApprovalDecision = "APPROVE" | "REJECT";
/** Rejections always need a reason in workflow.ts; approvals are one-click. */
export function approvalNeedsComment(decision: ApprovalDecision): boolean {
  return decision === "REJECT";
}

export interface AlertContext {
  docs?: PendingDoc;
  bidsIn?: Set<string>;
  awardedBu?: string | null;
  activeBids?: { bu: string; interested: boolean }[];
  sentQuote?: { buyer: string; value: number; currency: string; amount: number | null; kind: "SALE" | "SCRAP" } | null;
  claim?: { kind: string; customer: string; rate: string; months: number; currency?: string | null } | null;
  nocComment?: string | null;
  availableFrom?: string | null;
  awardReason?: string | null;
}

/** Crane fields needed to render a human-readable alert, beyond the access-rule subset. */
export type AlertCrane = CraneRow & {
  make: string; model: string; capacityT: string | number; craneType: string;
  mpp?: string | null; mrp?: string | null; maxScrap?: string | null; scrapValueLakh?: string | null;
};

export interface ResolvedAlert {
  role: Role;
  template: AlertTemplate;
  /** Set for BU role: the specific invited BU that must reply. */
  buCode?: string;
}

function templateFor(role: Role, c: CraneRow, ctx: AlertContext): AlertTemplate | null {
  const stage = c.stage as Stage;
  switch (stage) {
    case "IN_REVIEW":
      return ALERT_TEMPLATE_BY_KEY.get(role === "SALES" ? "SALES_REVIEW" : "MAINT_REVIEW") ?? null;
    case "OFFERED":
      if (role === "BU") return ALERT_TEMPLATE_BY_KEY.get("BU_BID")!;
      if (role === "STRATEGY") return ALERT_TEMPLATE_BY_KEY.get(c.offerBus ? "STRATEGY_MANAGE_OFFER" : "STRATEGY_OFFER")!;
      return null;
    case "DOCUMENTS":
      if (role === "MARKETING") return ALERT_TEMPLATE_BY_KEY.get("MARKETING_CATALOGUE")!;
      if (role === "INSURANCE") return ALERT_TEMPLATE_BY_KEY.get("INSURANCE_RC")!;
      if (role === "TREASURY") return ALERT_TEMPLATE_BY_KEY.get("TREASURY_NOC")!;
      return null;
    case "FOR_SALE":
      if (role === "CRANE_SALES") return ALERT_TEMPLATE_BY_KEY.get("CRANE_SALES_QUOTE")!;
      if (role === "SCM") return ALERT_TEMPLATE_BY_KEY.get("SCM_SCRAP_QUOTE")!;
      return null;
    case "AWAITING_APPROVAL": {
      if (c.approvalKind === "AWARD") return role === "CSO" ? ALERT_TEMPLATE_BY_KEY.get("CSO_AWARD")! : null;
      if (c.approvalKind === "CLAIM") {
        if (role === "CBO") return ALERT_TEMPLATE_BY_KEY.get("CBO_CLAIM")!;
        if (role === "CSO") return ALERT_TEMPLATE_BY_KEY.get("CSO_CLAIM")!;
        return null;
      }
      if (c.approvalKind === "SALE" && (role === "SCM_HEAD" || role === "CEO" || role === "MD")) {
        return ALERT_TEMPLATE_BY_KEY.get(`PRICE_APPROVAL_${role}`)!;
      }
      return null;
    }
    case "CLOSING":
      if (c.claimId && role === "SALES") return ALERT_TEMPLATE_BY_KEY.get("SALES_RENTAL_SO")!;
      if (c.awardBidId && role === "STRATEGY") return ALERT_TEMPLATE_BY_KEY.get("STRATEGY_TRANSFER")!;
      if (!c.claimId && !c.awardBidId) {
        if (role === "CRANE_SALES" && c.saleMode !== "SCRAP") return ALERT_TEMPLATE_BY_KEY.get("CRANE_SALES_RETIREMENT")!;
        if (role === "SCM" && c.saleMode === "SCRAP") return ALERT_TEMPLATE_BY_KEY.get("SCM_SCRAP_RETIREMENT")!;
      }
      return null;
    default: return null;
  }
}

/** Exact role-to-template mapping for a crane, built from the same pendingWith() that drives "My actions". */
export function resolveActionTemplates(c: CraneRow, ctx: AlertContext = {}): ResolvedAlert[] {
  const roles = pendingWith(c, ctx.docs, ctx.bidsIn);
  const out: ResolvedAlert[] = [];
  for (const role of roles) {
    const template = templateFor(role, c, ctx);
    if (!template) continue;
    if (role === "BU") {
      for (const bu of offeredTo(c)) {
        if (!ctx.bidsIn?.has(bu)) out.push({ role, template, buCode: bu });
      }
    } else out.push({ role, template });
  }
  return out;
}

/** Need-to-know text for one crane / role / template. Reused by the email and the approval result screen. */
export function alertFacts(c: AlertCrane, role: Role, template: AlertTemplate, ctx: AlertContext): { status: string; facts: string[] } {
  // subStatus already switches to neutral wording for roles that do not follow the full commercial process.
  const actor = { role } as Actor;
  const status = subStatus({ ...c }, ctx.docs, ctx.bidsIn, ctx.awardedBu, {
    role,
    nocComment: ctx.nocComment ?? null,
    canSeeVariance: canSeeMpp(actor),
  });
  const facts: string[] = [];
  const seeMpp = MPP_ROLES.includes(role);
  const seeQuotes = canSeeQuotes(actor) && quoteKindsFor(role).includes(c.saleMode as "SALE" | "SCRAP");
  const seeBids = BID_ROLES.includes(role);
  const seeClaim = CLAIM_ROLES.includes(role);

  if (template.key === "BU_BID" && c.offerEnds) facts.push(`Offer closes: ${fmtDate(c.offerEnds)}`);
  if (template.key === "STRATEGY_MANAGE_OFFER") {
    if (c.offerEnds) facts.push(`Offer closes: ${fmtDate(c.offerEnds)}`);
    const invited = offeredTo(c);
    facts.push(`BUs invited: ${invited.length} · replies received: ${ctx.bidsIn?.size ?? 0}`);
  }
  if (template.key === "TREASURY_NOC" && c.nocStatus === "REJECTED" && ctx.nocComment) {
    facts.push(`Current hold reason: ${ctx.nocComment}`);
  }
  if (["MARKETING_CATALOGUE", "INSURANCE_RC", "TREASURY_NOC"].includes(template.key) && ctx.docs) {
    facts.push(`Documents on file – catalogue: ${ctx.docs.catalogue ? "yes" : "no"} · RC: ${ctx.docs.rc ? "yes" : "no"} · NOC: ${ctx.docs.noc === "APPROVED" ? "approved" : ctx.docs.noc === "REJECTED" ? "on hold" : "pending"}`);
  }
  if (seeBids && template.key === "CSO_AWARD") {
    facts.push(`Proposed BU: ${buName(ctx.awardedBu ?? null)}${ctx.awardReason ? ` · Strategy's reason: ${ctx.awardReason}` : ""}`);
    if (ctx.activeBids?.length) {
      facts.push(`Active BU bids: ${ctx.activeBids.map((b) => buName(b.bu)).join(", ")}`);
    }
  }
  if (seeMpp && seeQuotes && ctx.sentQuote && ["AWAITING_APPROVAL", "CLOSING"].includes(c.stage)) {
    const b = benchmarkFor(c, ctx.sentQuote.kind);
    const v = b ? variancePct(Number(ctx.sentQuote.value), b).toFixed(1) : null;
    facts.push(`Quote: ${ctx.sentQuote.buyer} · ${quoteMoney(ctx.sentQuote)}`
      + (b ? ` · ${v}% vs ${BENCHMARK_LABEL(ctx.sentQuote.kind)} ${inr(b)}` : ""));
  }
  if (seeClaim && ctx.claim && (template.key === "CBO_CLAIM" || template.key === "CSO_CLAIM" || template.key === "SALES_RENTAL_SO")) {
    facts.push(`Claim: ${ctx.claim.kind === "INTERNATIONAL" ? "International" : "Domestic"} · ${ctx.claim.customer} · ${ctx.claim.currency && ctx.claim.kind === "INTERNATIONAL" ? `${ctx.claim.currency} ` : "₹"}${Number(ctx.claim.rate).toLocaleString("en-IN")}/month · ${ctx.claim.months} months`);
  }
  if (template.key === "STRATEGY_TRANSFER") {
    facts.push(`Awarded BU: ${buName(ctx.awardedBu ?? null)}`);
    if (ctx.availableFrom && ctx.availableFrom > new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10)) {
      facts.push(`Available from: ${fmtDate(ctx.availableFrom)}`);
    }
  }
  return { status, facts };
}

export interface RenderInput {
  template: AlertTemplate;
  crane: AlertCrane;
  role: Role;
  user: { name: string; roles: Role[] };
  origin: string;
  ctx: AlertContext;
  /** One-click Approve / Reject links, generated for approval templates only. */
  approvalUrls?: { approve: string; reject: string };
}

const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);

/** Render the plain-text and HTML email for one role's template. Sensitive facts are gated by need-to-know rules. */
export function renderActionEmail(input: RenderInput): { subject: string; text: string; html: string } {
  const { template, crane: c, role, user, origin, ctx, approvalUrls } = input;
  const roleLabel = ROLE_LABEL[role];
  const subject = `FIRM action needed (${roleLabel}): ${c.equipmentId} – ${template.subject}`;
  const { status, facts } = alertFacts(c, role, template, ctx);
  const craneTitle = `${c.equipmentId} (${c.make} ${c.model} · ${Number(c.capacityT)} T ${c.craneType})`;
  const craneUrl = `${origin}/cranes/${c.id}`;

  const lines: string[] = [
    `Hello ${user.name},`,
    "",
    `${craneTitle} has landed in your "My actions" bin for the ${roleLabel} role.`,
    "",
    `Action needed: ${template.action}`,
  ];
  if (status) lines.push(`Status: ${status}`);
  if (facts.length) lines.push("", ...facts.map((f) => `- ${f}`));
  if (approvalUrls) {
    lines.push(
      "",
      "Decide from your email:",
      `APPROVE: ${approvalUrls.approve}`,
      `REJECT (comment required): ${approvalUrls.reject}`,
    );
  }
  lines.push(
    "",
    `Open the crane in FIRM: ${craneUrl}`,
    ...(user.roles.length > 1
      ? ["", `You have multiple roles in FIRM. This email is for your ${roleLabel} actions – use "Act as" in the user menu to switch dashboards.`]
      : []),
    "",
    "No reply is needed to this email. Take the action in FIRM.",
    "— FIRM (Fleet Exit Cycle), Sanghvi Movers Limited",
  );

  const html = [
    '<!doctype html><html><body style="margin:0;padding:24px;background:#f8fafc;font-family:Arial,Helvetica,sans-serif;color:#0f172a">',
    '<div style="max-width:640px;margin:0 auto;background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:28px">',
    `<p style="font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#64748b;margin:0 0 6px">FIRM · Fleet Exit Cycle</p>`,
    `<h1 style="font-size:20px;margin:0 0 16px">Action needed · ${esc(roleLabel)}</h1>`,
    `<p>Hello ${esc(user.name)},</p>`,
    `<p><strong>${esc(craneTitle)}</strong> has landed in your &ldquo;My actions&rdquo; bin for the <strong>${esc(roleLabel)}</strong> role.</p>`,
    `<div style="background:#f1f5f9;border-left:4px solid #0f766e;padding:14px 16px;border-radius:6px;margin:18px 0"><strong>Action needed:</strong> ${esc(template.action)}</div>`,
    status ? `<p style="color:#475569;font-size:14px">Status: ${esc(status)}</p>` : "",
    facts.length ? `<ul style="color:#334155;font-size:14px;padding-left:20px">${facts.map((f) => `<li>${esc(f)}</li>`).join("")}</ul>` : "",
    approvalUrls ? [
      '<p style="margin:22px 0 10px;font-weight:600">Decide directly from this email:</p>',
      '<p style="margin:0 0 18px">',
      `<a href="${esc(approvalUrls.approve)}" style="display:inline-block;background:#15803d;color:#fff;text-decoration:none;padding:12px 22px;border-radius:8px;font-weight:bold;margin-right:12px">Approve</a>`,
      `<a href="${esc(approvalUrls.reject)}" style="display:inline-block;background:#b91c1c;color:#fff;text-decoration:none;padding:12px 22px;border-radius:8px;font-weight:bold">Reject (comment required)</a>`,
      "</p>",
    ].join("") : "",
    `<p style="margin:20px 0"><a href="${esc(craneUrl)}" style="color:#0f766e;font-weight:600">Open the crane in FIRM &rarr;</a></p>`,
    user.roles.length > 1
      ? `<p style="font-size:13px;color:#475569">You have multiple roles in FIRM. This email is for your ${esc(roleLabel)} actions – use &ldquo;Act as&rdquo; in the user menu to switch dashboards.</p>`
      : "",
    '<p style="font-size:12px;color:#64748b;border-top:1px solid #e2e8f0;padding-top:14px;margin-top:22px">No reply is needed to this email. Take the action in FIRM.<br>FIRM (Fleet Exit Cycle), Sanghvi Movers Limited</p>',
    "</div></body></html>",
  ].filter(Boolean).join("");
  return { subject, text: lines.join("\n"), html };
}
