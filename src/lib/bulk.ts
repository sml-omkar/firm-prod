// Bulk actions by Excel: every action has a spec – which cranes it applies to, the facts shown for context,
// the columns the person fills, and how one row is applied (always through workflow.ts, so all rules still apply).
import crypto from "node:crypto";
import ExcelJS from "exceljs";
import { and, eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import type { Actor } from "./actor";
import { AccessDenied, RuleError } from "./actor";
import type { Role } from "./roles";
import { BUS, buName, activeBus } from "./roles";
import { CURRENCIES } from "./settings";
import { listCranes, type RegisterRow } from "./queries";
import * as wf from "./workflow";
import { fmtDate, todayIST } from "./format";
import { STAGE_LABEL } from "./stages";

type Kind = "text" | "number" | "date" | "choice";
export interface InCol { key: string; header: string; kind: Kind; options?: string[]; required?: boolean; help: string; width?: number }
interface InfoCol { header: string; value: (r: RegisterRow) => string | number | null; width?: number }
export interface Spec {
  key: string; roles: Role[]; title: string; verb: string; description: string;
  eligible: (a: Actor) => Promise<RegisterRow[]>;
  info: InfoCol[]; inputs: InCol[];
  prefill?: (r: RegisterRow) => Record<string, string | number | null | undefined>;
  /** returns a short result text; throw RuleError for a row problem */
  apply: (a: Actor, r: RegisterRow, v: Record<string, string>) => Promise<string>;
  /** a row with all inputs blank is skipped, unless the spec says otherwise */
}

const yesNo = ["Yes", "No"];
const BU_NAMES = () => activeBus().map((b) => b.name);
const buCode = (name: string) => BUS.find((b) => b.name.toLowerCase() === name.trim().toLowerCase() || b.code.toLowerCase() === name.trim().toLowerCase())?.code;
const open = (a: Actor) => listCranes(a, { view: "open" });
const pctS = (n: number | null) => (n === null ? "" : `${n.toFixed(1)}%`);

const INFO = {
  model: { header: "Make / model", value: (r: RegisterRow) => `${r.x.make} ${r.x.model}`, width: 24 },
  type: { header: "Type · capacity", value: (r: RegisterRow) => `${r.x.craneType} · ${r.x.capacityT} T`, width: 20 },
  yom: { header: "YOM (age)", value: (r: RegisterRow) => `${r.yom} (${r.age} y)`, width: 12 },
  cls: { header: "Class", value: (r: RegisterRow) => `${r.x.rg ? "RG" : "NRG"}${r.x.oldFleet ? " · Old Fleet" : ""}`, width: 14 },
  yld: { header: "Yield %", value: (r: RegisterRow) => pctS(r.x.yieldPct), width: 9 },
  util: { header: "Util. %", value: (r: RegisterRow) => pctS(r.x.utilPct), width: 9 },
  loc: { header: "Location", value: (r: RegisterRow) => (r.location ? `${r.location}${r.x.state ? ", " + r.x.state : ""}` : ""), width: 22 },
  hours: { header: "Hours", value: (r: RegisterRow) => r.x.hours, width: 10 },
  maint: { header: "Maintenance", value: (r: RegisterRow) => (r.x.maintDeployable === null ? "Pending" : r.x.maintDeployable ? "Deployable" : `Non-Deployable – ${r.x.maintReason ?? ""}`), width: 22 },
  status: { header: "Status now", value: (r: RegisterRow) => r.sub, width: 36 },
  soEnd: { header: "Available from", value: (r: RegisterRow) => (r.x.available && r.x.available > todayIST() ? fmtDate(r.x.available) : "Now"), width: 14 },
};

export const SPECS: Spec[] = [
  {
    key: "sales-review", roles: ["SALES"], title: "Sales review", verb: "Review",
    description: "Mark each NRG crane Marketable with expected rental months, expected yield and expected utilisation (0–100%), or Not marketable. Cranes you already reviewed are listed pre-filled: change the review and give a reason, or leave the row as it is.",
    eligible: async (a) => (await open(a)).filter((r) => r.stage === "IN_REVIEW" && !r.x.rg),
    info: [INFO.model, INFO.type, INFO.yom, INFO.yld, INFO.util, INFO.loc, INFO.maint, { header: "Reviewed already?", value: (r) => (r.x.salesMarketable === null ? "No" : "Yes"), width: 12 }],
    inputs: [
      { key: "decision", header: "Marketable?", kind: "choice", options: ["Marketable", "Not marketable"], required: true, help: "Can Business Team rent it in the coming months?" },
      { key: "months", header: "Expected rental (months)", kind: "number", help: "Needed if Marketable" },
      { key: "expectedYield", header: "Expected yield (%)", kind: "number", help: "Needed if Marketable; 0–100" },
      { key: "expectedUtil", header: "Expected utilisation (%)", kind: "number", help: "Needed if Marketable; 0–100" },
      { key: "note", header: "Note / reason for change", kind: "text", help: "Required when you change a crane you already reviewed", width: 34 },
    ],
    prefill: (r) => (r.x.salesMarketable === null ? {} : {
      decision: r.x.salesMarketable ? "Marketable" : "Not marketable", months: r.x.salesMonths,
      expectedYield: r.x.salesExpectedYieldPct, expectedUtil: r.x.salesExpectedUtilPct,
    }),
    apply: async (a, r, v) => {
      const m = v.decision === "Marketable";
      const same = r.x.salesMarketable !== null && r.x.salesMarketable === m && (!m || (
        Number(v.months) === r.x.salesMonths && Number(v.expectedYield) === r.x.salesExpectedYieldPct && Number(v.expectedUtil) === r.x.salesExpectedUtilPct
      ));
      if (same) return "No change";
      await wf.salesReview(a, r.id, {
        marketable: m, months: v.months, expectedYieldPct: v.expectedYield, expectedUtilPct: v.expectedUtil, note: v.note,
      });
      return r.x.salesMarketable === null ? v.decision : `Changed to ${v.decision}`;
    },
  },
  {
    key: "maint-review", roles: ["MAINTENANCE"], title: "Maintenance review", verb: "Review",
    description: "Condition, readings and location per crane. Load charts are optional and can be uploaded separately as bulk documents. Cranes you already reviewed are listed pre-filled: change what is needed and give a reason, or leave the row as it is.",
    eligible: async (a) => (await open(a)).filter((r) => r.stage === "IN_REVIEW"),
    info: [INFO.model, INFO.type, INFO.yom, { header: "Load chart on file", value: (r) => (r.x.hasLoadChart ? "Yes" : "No"), width: 16 }, { header: "Reviewed already?", value: (r) => (r.x.maintDeployable === null ? "No" : "Yes"), width: 12 }],
    inputs: [
      { key: "condition", header: "Condition", kind: "choice", options: ["Deployable", "Non-Deployable"], required: true, help: "" },
      { key: "reason", header: "Reason (if Non-Deployable)", kind: "text", help: "Required for Non-Deployable", width: 30 },
      { key: "hours", header: "Hours (HMR)", kind: "number", required: true, help: "" },
      { key: "km", header: "KM", kind: "number", help: "Optional for crawlers" },
      { key: "date", header: "Reading date", kind: "date", required: true, help: "Not in the future" },
      { key: "location", header: "Location", kind: "text", required: true, help: "Yard / site name" },
      { key: "state", header: "State", kind: "text", required: true, help: "" },
      { key: "ltype", header: "Location type", kind: "choice", options: [...wf.LOCATION_TYPES], required: true, help: "" },
      { key: "working", header: "Working status", kind: "choice", options: [...wf.WORKING_STATUS], required: true, help: "" },
      { key: "change", header: "Reason for change", kind: "text", help: "Required when you change a crane you already reviewed", width: 34 },
    ],
    prefill: (r) => (r.x.maintDeployable === null ? {} : {
      condition: r.x.maintDeployable ? "Deployable" : "Non-Deployable", reason: r.x.maintReason, hours: r.x.hours, km: r.x.km, date: r.x.readingDate,
      location: r.location, state: r.x.state, ltype: r.x.locationType, working: r.x.workingStatus }),
    apply: async (a, r, v) => {
      if (r.x.maintDeployable !== null) {
        const same = (v.condition === "Deployable") === r.x.maintDeployable && (v.reason || "") === (r.x.maintReason ?? "") && Number(v.hours) === r.x.hours
          && (v.km ? Number(v.km) : null) === r.x.km && v.date === r.x.readingDate && v.location === (r.location ?? "") && v.state === (r.x.state ?? "")
          && v.ltype === (r.x.locationType ?? "") && v.working === (r.x.workingStatus ?? "");
        if (same) return "No change";
      }
      await wf.maintReview(a, r.id, { deployable: v.condition === "Deployable", reason: v.reason, hours: v.hours, km: v.km, readingDate: v.date, location: v.location, state: v.state, locationType: v.ltype, workingStatus: v.working, loadChart: null, changeNote: v.change });
      return r.x.maintDeployable === null ? v.condition : "Changed";
    },
  },
  {
    key: "change-route", roles: ["FPNA"], title: "Change route", verb: "Change route",
    description: "Change the automatic route of cranes (only before a BU bid or a price is sent). A reason is required for each.",
    eligible: async (a) => (await listCranes(a, { view: "all" })).filter((r) => ["OFFERED", "DOCUMENTS", "FOR_SALE"].includes(r.stage) || r.outcome === "KEPT"),
    info: [INFO.model, INFO.yom, INFO.cls, INFO.maint, { header: "Route now", value: (r) => ({ BU: "Offer to BUs", SALE: "Sale / scrap", KEEP: "Retain" } as Record<string, string>)[r.route ?? ""] ?? "", width: 16 }, INFO.status],
    inputs: [
      { key: "route", header: "New route", kind: "choice", options: ["Offer to BUs", "Sale / scrap", "Retain"], required: true, help: "" },
      { key: "reason", header: "Reason", kind: "text", required: true, help: "Recorded in the history", width: 36 },
    ],
    apply: async (a, r, v) => { await wf.changeRoute(a, r.id, v.route === "Offer to BUs" ? "BU" : v.route === "Sale / scrap" ? "SALE" : "KEEP", v.reason); return v.route; },
  },
  {
    key: "values", roles: ["FPNA"], title: "Financial values", verb: "Update",
    description: "Capitalisation cost, WDV, MPP, MRP and Min / Max scrap value for open cranes. Fill only what changes.",
    eligible: async (a) => (await open(a)).filter((r) => !(r.stage === "AWAITING_APPROVAL" && r.x.approvalKind === "SALE")),
    info: [INFO.model, INFO.yom, INFO.cls, INFO.status],
    inputs: [
      ...wf.VALUE_FIELDS.map(([key, header]) => ({ key, header, kind: "number" as const, help: "Pre-filled with today's value" })),
      { key: "reason", header: "Reason", kind: "text", required: true, help: "Recorded in the history", width: 30 },
    ],
    prefill: (r) => ({ capCost: r.x.capCost, wdv: r.x.wdv, mpp: r.x.mpp, mrp: r.x.mrp, minScrap: r.x.minScrap, maxScrap: r.x.maxScrap }),
    apply: async (a, r, v) => {
      const changed = Object.fromEntries(wf.VALUE_FIELDS.map(([k]) => [k, v[k] && Number(v[k]) !== (r.x[k] ?? null) ? v[k] : ""]));
      await wf.updateValues(a, r.id, { ...changed, reason: v.reason });
      return "Updated";
    },
  },

  {
    key: "offer", roles: ["STRATEGY"], title: "Offer to BUs", verb: "Offer",
    description: "Offer cranes to international BUs. Write All, or BU names separated by commas.",
    eligible: async (a) => (await open(a)).filter((r) => r.stage === "OFFERED" && r.x.offerBus.length === 0),
    info: [INFO.model, INFO.type, INFO.yom, INFO.cls, INFO.yld, INFO.util, INFO.hours, INFO.soEnd],
    inputs: [
      { key: "bus", header: "Offer to", kind: "text", required: true, get help() { return `All, or e.g. ${BU_NAMES().slice(0, 2).join(", ")}`; }, width: 22 },
      { key: "days", header: "Reply window (days)", kind: "number", help: "Default from settings" },
    ],
    prefill: () => ({ bus: "All" }),
    apply: async (a, r, v) => {
      const codes = v.bus.trim().toLowerCase() === "all" ? activeBus().map((b) => b.code) : v.bus.split(/[,;/]/).map((x) => buCode(x)).filter(Boolean) as string[];
      if (!codes.length) throw new RuleError(`Unknown BU "${v.bus}". Use ${BU_NAMES().join(", ")} or All.`);
      await wf.offerToBus(a, r.id, codes, Number(v.days) || undefined);
      return `Offered to ${codes.map(buName).join(", ")}`;
    },
  },
  {
    key: "award", roles: ["STRATEGY"], title: "Award BU bids", verb: "Decide",
    description: "Award a crane to a BU that bid, or send it to sale. Awards that aren't the best bid go to CSO.",
    eligible: async (a) => (await open(a)).filter((r) => r.stage === "OFFERED" && r.x.bids.some((b) => b.status === "ACTIVE" && b.interested)),
    info: [INFO.model, INFO.yom, { header: "Bids (rate · yield · months)", value: (r) => r.x.bids.filter((b) => b.status === "ACTIVE" && b.interested).map((b) => `${buName(b.bu)}: ${b.currency} ${b.rate} · ${pctS(b.yieldPct)} · ${b.months}m`).join(" | "), width: 60 }, INFO.status],
    inputs: [
      { key: "decision", header: "Decision", kind: "choice", get options() { return [...BUS.map((b) => `Award to ${b.name}`), "Send to sale"]; }, required: true, help: "" },
      { key: "reason", header: "Reason", kind: "text", required: true, help: "At least 10 characters for an award", width: 36 },
    ],
    apply: async (a, r, v) => {
      if (v.decision === "Send to sale") { await wf.declineOffer(a, r.id, v.reason); return "Sent to sale"; }
      const code = buCode(v.decision.replace(/^Award to /, ""));
      const bid = r.x.bids.find((b) => b.bu === code && b.status === "ACTIVE" && b.interested);
      if (!bid) throw new RuleError(`${v.decision.replace("Award to ", "")} has no active bid on this crane.`);
      await wf.awardBid(a, r.id, bid.id, v.reason);
      return v.decision;
    },
  },

  {
    key: "bu-reply", roles: ["BU"], title: "Reply to offers", verb: "Reply",
    description: "Bid or decline for each crane offered to your BU. You can update a reply until the window closes.",
    eligible: async (a) => (await open(a)).filter((r) => r.stage === "OFFERED"),
    info: [INFO.model, INFO.type, INFO.yom, INFO.hours, INFO.soEnd, { header: "Reply by", value: (r) => fmtDate(r.x.offerEnds), width: 12 }],
    inputs: [
      { key: "interested", header: "Interested?", kind: "choice", options: yesNo, required: true, help: "" },
      { key: "currency", header: "Currency", kind: "choice", options: [...CURRENCIES], help: "" },
      { key: "rate", header: "Monthly rate", kind: "number", help: "In the currency chosen" },
      { key: "months", header: "Months", kind: "number", help: "" },
      { key: "start", header: "Earliest start", kind: "date", help: "Not before 'Available from'" },
      { key: "customer", header: "Customer / project", kind: "text", help: "", width: 24 },
      { key: "note", header: "Note (reason if not interested)", kind: "text", help: "", width: 28 },
    ],
    prefill: (r) => { const b = r.x.bids.find((x) => x.status === "ACTIVE"); return b ? { interested: b.interested ? "Yes" : "No", currency: b.currency, rate: b.rate, months: b.months, start: b.startDate, customer: b.customer, note: b.note } : {}; },
    apply: async (a, r, v) => {
      await wf.submitBid(a, r.id, { interested: v.interested === "Yes", currency: v.currency, rate: v.rate, months: v.months, startDate: v.start, customer: v.customer, note: v.note });
      return v.interested === "Yes" ? `Bid ${v.currency} ${v.rate}` : "Not interested";
    },
  },
  {
    key: "noc", roles: ["TREASURY"], title: "NOC decisions", verb: "Decide",
    description: "Answer whether the crane is hypothecated first. For a hypothecated crane, upload its NOC by file name before Give NOC; a non-hypothecated crane can be issued directly. Holding needs a reason.",
    eligible: async (a) => (await open(a)).filter((r) => r.stage === "DOCUMENTS" && r.x.docs?.noc !== "APPROVED"),
    info: [INFO.model, { header: "Registration", value: (r) => r.x.registrationNo, width: 16 }, { header: "Serial no.", value: (r) => r.x.serialNo, width: 16 }, INFO.status],
    inputs: [
      { key: "hypothecation", header: "Hypothecated?", kind: "choice", options: yesNo, required: true, help: "Yes requires an existing NOC file when issuing; No allows direct issue." },
      { key: "decision", header: "Decision", kind: "choice", options: ["Give NOC", "Put on hold"], required: true, help: "" },
      { key: "comment", header: "What must be cleared (if on hold)", kind: "text", help: "Required when putting on hold", width: 36 },
    ],
    apply: async (a, r, v) => {
      const hypothecated = v.hypothecation === "Yes" ? "yes" : v.hypothecation === "No" ? "no" : "";
      await wf.nocDecide(a, r.id, v.decision === "Give NOC", v.comment, { hypothecated });
      return v.decision;
    },
  },
  {
    key: "quotes", roles: ["CRANE_SALES", "SCM"], title: "Buyer quotes", verb: "Add",
    description: "One quote per row (repeat the Equipment ID for more quotes). Set 'Send for approval' to Yes on the quote to send – the approver is picked from the price.",
    eligible: async (a) => (await open(a)).filter((r) => r.stage === "FOR_SALE" && r.x.saleMode === (a.role === "SCM" ? "SCRAP" : "SALE")),
    info: [INFO.model, INFO.yom, INFO.loc, { header: "Mode", value: (r) => (r.x.saleMode === "SCRAP" ? "Scrap" : "Sale"), width: 8 }, { header: "Min – max scrap (₹)", value: (r) => (r.x.maxScrap === null ? "" : `${r.x.minScrap ?? "—"} – ${r.x.maxScrap}`), width: 18 }, { header: "Quotes so far", value: (r) => r.x.quoteCount, width: 10 }],
    inputs: [
      { key: "buyer", header: "Buyer", kind: "text", required: true, help: "", width: 22 },
      { key: "market", header: "Market", kind: "choice", options: ["Domestic", "International"], required: true, help: "" },
      { key: "currency", header: "Currency", kind: "choice", options: [...CURRENCIES], help: "INR for domestic. International: buyer's currency – converted to ₹ at the FX rate in Settings" },
      { key: "value", header: "Quoted value", kind: "number", required: true, help: "In the currency chosen" },
      { key: "date", header: "Quote date", kind: "date", required: true, help: "" },
      { key: "send", header: "Send for approval?", kind: "choice", options: yesNo, help: "Yes on one quote per crane" },
      { key: "waiver", header: "Waiver (if fewer quotes than required)", kind: "text", help: "", width: 30 },
    ],
    apply: async (a, r, v) => {
      const q = await wf.addQuote(a, r.id, { buyer: v.buyer, market: v.market, currency: v.currency || "INR", value: v.value, quoteDate: v.date });
      if (v.send === "Yes") { await wf.sendForApproval(a, r.id, q.id, v.waiver); return "Quote added and sent for approval"; }
      return "Quote added";
    },
  },

  {
    key: "prices", roles: ["SCM_HEAD", "CEO", "MD"], title: "Price approvals", verb: "Decide",
    description: "Approve or reject the sale / scrap prices waiting for you. Rejecting needs a reason.",
    eligible: async (a) => (await open(a)).filter((r) => r.stage === "AWAITING_APPROVAL" && r.x.approvalKind === "SALE" && r.x.approverRole === a.role),
    info: [INFO.model, INFO.yom, { header: "Mode", value: (r) => (r.x.saleMode === "SCRAP" ? "Scrap" : "Sale"), width: 8 }, { header: "Buyer", value: (r) => r.x.quote?.buyer ?? "", width: 20 },
      { header: "Benchmark (₹)", value: (r) => (r.x.saleMode === "SCRAP" ? r.x.scrapBenchmark : r.x.saleBenchmark), width: 14 }, { header: "Quote (₹)", value: (r) => r.x.quote?.value ?? null, width: 14 },
      { header: "Quoted in", value: (r) => (r.x.quote && r.x.quote.currency !== "INR" ? `${r.x.quote.currency} ${r.x.quote.amount?.toLocaleString("en-IN")}` : "₹"), width: 16 },
      { header: "WDV (₹)", value: (r) => r.x.wdv, width: 14 },
      { header: "Variance %", value: (r) => (r.x.quote?.variance ?? null) === null ? "" : r.x.quote!.variance!.toFixed(1), width: 10 }],
    inputs: [
      { key: "decision", header: "Decision", kind: "choice", options: ["Approve", "Reject"], required: true, help: "" },
      { key: "reason", header: "Reason (if rejecting)", kind: "text", help: "", width: 30 },
    ],
    apply: async (a, r, v) => { await wf.priceDecide(a, r.id, v.decision === "Approve", v.reason); return v.decision === "Approve" ? "Approved" : "Rejected"; },
  },
  {
    key: "cso", roles: ["CSO"], title: "BU award approvals", verb: "Decide",
    description: "Approve or reject BU awards proposed by Strategy.",
    eligible: async (a) => (await open(a)).filter((r) => r.stage === "AWAITING_APPROVAL" && r.x.approvalKind === "AWARD"),
    info: [INFO.model, INFO.yom, { header: "Proposed BU", value: (r) => buName(r.x.bids.find((b) => b.status === "ACTIVE" && r.x.awardBu === b.bu)?.bu ?? null), width: 14 },
      { header: "All bids", value: (r) => r.x.bids.filter((b) => b.interested && b.status === "ACTIVE").map((b) => `${buName(b.bu)} ${pctS(b.yieldPct)}`).join(" | "), width: 40 }, { header: "Strategy's reason", value: (r) => r.x.awardReason, width: 30 }],
    inputs: [
      { key: "decision", header: "Decision", kind: "choice", options: ["Approve", "Reject"], required: true, help: "" },
      { key: "comment", header: "Comment (needed to reject)", kind: "text", help: "", width: 30 },
    ],
    apply: async (a, r, v) => { await wf.csoDecide(a, r.id, v.decision === "Approve", v.comment); return v.decision; },
  },
  {
    key: "cbo", roles: ["CBO"], title: "Claim-back decisions", verb: "Decide",
    description: "Approve or reject Sales' claim-backs for domestic rental. Joint claims (a BU bid is involved) also need the CSO.",
    eligible: async (a) => (await open(a)).filter((r) => r.stage === "AWAITING_APPROVAL" && r.x.approvalKind === "CLAIM" && (r.x.approverRole ?? "").split(",").includes("CBO")),
    info: [INFO.model, INFO.yom, { header: "Type", value: (r) => (r.x.claim?.kind === "INTERNATIONAL" ? `International – ${buName(r.x.claim.bu)}` : r.x.claim?.needsCso ? "Domestic – joint CBO + CSO" : "Domestic"), width: 26 },
      { header: "Customer", value: (r) => r.x.claim?.customer ?? "", width: 18 },
      { header: "Rate / month", value: (r) => (r.x.claim?.kind === "INTERNATIONAL" ? `${r.x.claim.currency} ${r.x.claim.rate.toLocaleString("en-IN")}` : r.x.claim?.rate ?? null), width: 14 },
      { header: "Rate / month (₹)", value: (r) => r.x.claim?.rateInr ?? r.x.claim?.rate ?? null, width: 14 },
      { header: "Months", value: (r) => r.x.claim?.months ?? null, width: 8 }, { header: "Competes with", value: (r) => r.x.claim?.conflict ?? "", width: 36 }, { header: "Reason", value: (r) => r.x.claim?.reason ?? "", width: 36 }],
    inputs: [
      { key: "decision", header: "Decision", kind: "choice", options: ["Approve", "Reject"], required: true, help: "" },
      { key: "comment", header: "Comment (needed to reject)", kind: "text", help: "", width: 30 },
    ],
    apply: async (a, r, v) => { await wf.cboDecide(a, r.id, v.decision === "Approve", v.comment); return v.decision; },
  },
  {
    key: "claims", roles: ["CSO"], title: "Claim-back decisions", verb: "Decide",
    description: "International claim-backs (BU or Strategy) and domestic claim-backs that compete with a BU bid (joint with CBO).",
    eligible: async (a) => (await open(a)).filter((r) => r.stage === "AWAITING_APPROVAL" && r.x.approvalKind === "CLAIM" && (r.x.approverRole ?? "").split(",").includes("CSO")),
    info: [INFO.model, INFO.yom, { header: "Type", value: (r) => (r.x.claim?.kind === "INTERNATIONAL" ? `International – ${buName(r.x.claim.bu)}` : r.x.claim?.needsCso ? "Domestic – joint CBO + CSO" : "Domestic"), width: 26 },
      { header: "Customer", value: (r) => r.x.claim?.customer ?? "", width: 18 },
      { header: "Rate / month", value: (r) => (r.x.claim?.kind === "INTERNATIONAL" ? `${r.x.claim.currency} ${r.x.claim.rate.toLocaleString("en-IN")}` : r.x.claim?.rate ?? null), width: 14 },
      { header: "Rate / month (₹)", value: (r) => r.x.claim?.rateInr ?? r.x.claim?.rate ?? null, width: 14 },
      { header: "Months", value: (r) => r.x.claim?.months ?? null, width: 8 }, { header: "Competes with", value: (r) => r.x.claim?.conflict ?? "", width: 36 }, { header: "Reason", value: (r) => r.x.claim?.reason ?? "", width: 36 }],
    inputs: [
      { key: "decision", header: "Decision", kind: "choice", options: ["Approve", "Reject"], required: true, help: "" },
      { key: "comment", header: "Comment (needed to reject)", kind: "text", help: "", width: 30 },
    ],
    apply: async (a, r, v) => { await wf.csoDecide(a, r.id, v.decision === "Approve", v.comment); return v.decision; },
  },

];

export const specsFor = (role: Role) => SPECS.filter((s) => s.roles.includes(role));
export function getSpec(a: Actor, key: string) {
  const s = SPECS.find((x) => x.key === key);
  if (!s || !s.roles.includes(a.role)) throw new AccessDenied("This bulk action isn't available for your role.");
  return s;
}

// ---------- Excel ----------
const HEAD_INFO = "FFE2E8F0", HEAD_INPUT = "FFFDE68A", HEAD_REQ = "FFFBBF24";

export async function buildTemplate(a: Actor, key: string) {
  const s = getSpec(a, key);
  const rows = await s.eligible(a);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(s.title.slice(0, 30), { views: [{ state: "frozen", xSplit: 1, ySplit: 1 }] });
  const headers = ["Equipment ID", ...s.info.map((c) => c.header), ...s.inputs.map((c) => c.header + (c.required ? " *" : ""))];
  ws.addRow(headers);
  for (const r of rows) {
    const pre = s.prefill?.(r) ?? {};
    ws.addRow([r.equipmentId, ...s.info.map((c) => c.value(r) ?? ""), ...s.inputs.map((c) => {
      const v = pre[c.key]; if (v === null || v === undefined) return "";
      return c.kind === "date" && typeof v === "string" ? new Date(v + "T00:00:00Z") : v;
    })]);
  }
  const nInfo = 1 + s.info.length;
  ws.getRow(1).height = 32;
  headers.forEach((_, i) => {
    const cell = ws.getCell(1, i + 1);
    const inp = i >= nInfo ? s.inputs[i - nInfo] : null;
    cell.font = { bold: true, size: 10 };
    cell.alignment = { wrapText: true, vertical: "middle" };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: inp ? (inp.required ? HEAD_REQ : HEAD_INPUT) : HEAD_INFO } };
    if (inp?.help) cell.note = inp.help + (inp.options ? `\nOptions: ${inp.options.join(", ")}` : "");
    ws.getColumn(i + 1).width = i === 0 ? 14 : inp ? inp.width ?? Math.max(14, inp.header.length + 2) : s.info[i - 1].width ?? 16;
  });
  const last = Math.max(rows.length + 1, 200);
  s.inputs.forEach((c, j) => {
    const col = nInfo + j + 1;
    for (let r = 2; r <= last; r++) {
      const cell = ws.getCell(r, col);
      if (c.kind === "choice") cell.dataValidation = { type: "list", allowBlank: true, formulae: [`"${c.options!.join(",")}"`], showErrorMessage: true, errorTitle: "Pick from the list", error: c.options!.join(", ") };
      if (c.kind === "date") { cell.numFmt = "dd-mmm-yyyy"; cell.dataValidation = { type: "date", operator: "greaterThan", allowBlank: true, formulae: [new Date("2000-01-01")], showErrorMessage: true, error: "Enter a date" }; }
      if (c.kind === "number") cell.dataValidation = { type: "decimal", operator: "greaterThanOrEqual", allowBlank: true, formulae: [0], showErrorMessage: true, error: "Enter a number" };
    }
  });
  for (let r = 2; r <= rows.length + 1; r++) for (let c = 1; c <= nInfo; c++) ws.getCell(r, c).font = { color: { argb: "FF475569" }, size: 10 };
  const help = wb.addWorksheet("How to fill");
  help.columns = [{ width: 28 }, { width: 80 }];
  help.addRow([s.title]).font = { bold: true, size: 13 };
  help.addRow([s.description]);
  help.addRow([]);
  help.addRow(["Grey columns", "Information only – changes there are ignored."]);
  help.addRow(["Yellow columns", "Fill these. Darker yellow (*) are required. Leave a whole row blank to skip that crane."]);
  help.addRow(["Equipment ID", "Don't change it. FIRM uses it to find the crane."]);
  help.addRow([]);
  for (const c of s.inputs) help.addRow([c.header + (c.required ? " *" : ""), [c.help, c.options ? `Options: ${c.options.join(", ")}` : ""].filter(Boolean).join(" · ")]);
  help.addRow([]);
  help.addRow(["Generated", `${fmtDate(new Date())} for ${a.name} – ${rows.length} crane(s)`]);
  return { bytes: Buffer.from(await wb.xlsx.writeBuffer()), name: `FIRM ${s.title} ${todayIST()}.xlsx`, count: rows.length };
}

function cellText(v: ExcelJS.CellValue): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "object") {
    if ("result" in v) return cellText(v.result as ExcelJS.CellValue);
    if ("text" in v) return String(v.text);
    if ("richText" in v) return v.richText.map((t) => t.text).join("");
  }
  return String(v).trim();
}
function normDate(s: string): string | null {
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const m = s.match(/^(\d{1,2})[-/ ]([A-Za-z]{3}|\d{1,2})[-/ ](\d{4})$/);
  if (m) {
    const mon = isNaN(Number(m[2])) ? ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"].indexOf(m[2].toLowerCase()) + 1 : Number(m[2]);
    if (mon >= 1 && mon <= 12) return `${m[3]}-${String(mon).padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  }
  if (/^\d{5}$/.test(s)) return new Date(Date.UTC(1899, 11, 30) + Number(s) * 86400e3).toISOString().slice(0, 10); // Excel serial
  return null;
}

export interface BulkRow { line: number; equipmentId: string; craneId: number | null; values: Record<string, string>; errors: string[]; summary: string }

export async function previewBulk(a: Actor, key: string, file: { name: string; bytes: Buffer }) {
  const s = getSpec(a, key);
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(file.bytes as unknown as ArrayBuffer); } catch { throw new RuleError("This file can't be read as an Excel workbook (.xlsx)."); }
  const ws = wb.worksheets[0];
  if (!ws) throw new RuleError("The workbook has no sheets.");
  const idx: Record<string, number> = {};
  ws.getRow(1).eachCell((c, i) => { idx[cellText(c.value).replace(/\s*\*$/, "").toLowerCase()] = i; });
  if (!idx["equipment id"]) throw new RuleError("Column 'Equipment ID' is missing. Download the template from this page and fill that.");
  const missing = s.inputs.filter((c) => c.required && !idx[c.header.toLowerCase()]).map((c) => c.header);
  if (missing.length) throw new RuleError(`Missing column(s): ${missing.join(", ")}. Use this page's template.`);
  const eligible = new Map((await s.eligible(a)).map((r) => [r.equipmentId.toLowerCase(), r]));
  const rows: BulkRow[] = [];
  for (let n = 2; n <= ws.rowCount; n++) {
    const row = ws.getRow(n);
    const eq = cellText(row.getCell(idx["equipment id"]).value);
    const values: Record<string, string> = {};
    for (const c of s.inputs) { const i = idx[c.header.toLowerCase()]; values[c.key] = i ? cellText(row.getCell(i).value) : ""; }
    if (!eq && Object.values(values).every((v) => !v)) continue;
    if (Object.values(values).every((v) => !v)) continue; // nothing filled → skip quietly
    const errors: string[] = [];
    const r = eligible.get(eq.toLowerCase());
    if (!eq) errors.push("Equipment ID is empty.");
    else if (!r) errors.push("Not waiting for this action (closed, already done, or not yours).");
    for (const c of s.inputs) {
      const v = values[c.key];
      if (c.required && !v) { errors.push(`${c.header} is required.`); continue; }
      if (!v) continue;
      if (c.kind === "number" && !Number.isFinite(Number(v.replace(/,/g, "")))) errors.push(`${c.header} must be a number.`);
      if (c.kind === "number") values[c.key] = v.replace(/,/g, "");
      if (c.kind === "date") { const d = normDate(v); if (!d) errors.push(`${c.header}: use a date like 21-Dec-2026.`); else values[c.key] = d; }
      if (c.kind === "choice") {
        const hit = c.options!.find((o) => o.toLowerCase() === v.toLowerCase());
        if (!hit) errors.push(`${c.header}: "${v}" – use ${c.options!.join(" / ")}.`); else values[c.key] = hit;
      }
    }
    const summary = s.inputs.filter((c) => values[c.key]).map((c) => (c.kind === "date" ? fmtDate(values[c.key]) : values[c.key])).join(" · ");
    rows.push({ line: n, equipmentId: eq, craneId: r?.id ?? null, values, errors, summary });
  }
  if (!rows.length) throw new RuleError("No filled rows found. Fill the yellow columns and upload again.");
  const token = crypto.randomUUID();
  const db = await getDb();
  await db.insert(schema.bulkUploads).values({ token, kind: key, userId: a.id, role: a.role, fileName: file.name.slice(0, 120), payload: JSON.stringify(rows) });
  return token;
}

export async function getBulk(a: Actor, token: string) {
  const db = await getDb();
  const [u] = await db.select().from(schema.bulkUploads).where(and(eq(schema.bulkUploads.token, token), eq(schema.bulkUploads.userId, a.id)));
  if (!u) return null;
  return { ...u, rows: JSON.parse(u.payload) as BulkRow[], results: u.result ? (JSON.parse(u.result) as { line: number; ok: boolean; text: string }[]) : null };
}

export async function applyBulk(a: Actor, token: string) {
  const db = await getDb();
  const claimed = await db.update(schema.bulkUploads).set({ appliedAt: new Date() })
    .where(and(eq(schema.bulkUploads.token, token), eq(schema.bulkUploads.userId, a.id), eq(schema.bulkUploads.role, a.role))).returning();
  const u = claimed[0];
  if (!u) throw new RuleError("Upload not found. Upload the file again.");
  if (u.result) throw new RuleError("This upload was already applied.");
  const s = getSpec(a, u.kind);
  const rows = JSON.parse(u.payload) as BulkRow[];
  const fresh = new Map((await listCranes(a, { view: "all" })).map((r) => [r.id, r]));
  const results: { line: number; ok: boolean; text: string }[] = [];
  for (const row of rows) {
    if (row.errors.length || !row.craneId) { results.push({ line: row.line, ok: false, text: "Skipped – " + row.errors.join(" ") }); continue; }
    const r = fresh.get(row.craneId);
    if (!r) { results.push({ line: row.line, ok: false, text: "Crane not found." }); continue; }
    try {
      results.push({ line: row.line, ok: true, text: await s.apply(a, r, row.values) });
      // reload this crane: the next row may be the same crane (e.g. several quotes)
      const again = (await listCranes(a, { view: "all", q: r.equipmentId })).find((x) => x.id === r.id);
      if (again) fresh.set(r.id, again);
    } catch (e) {
      results.push({ line: row.line, ok: false, text: e instanceof RuleError || e instanceof AccessDenied ? e.message : "Could not be saved." });
      if (!(e instanceof RuleError || e instanceof AccessDenied)) console.error(e);
    }
  }
  await db.update(schema.bulkUploads).set({ result: JSON.stringify(results) }).where(eq(schema.bulkUploads.token, token));
  return { ok: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length };
}

// ---------- documents matched by file name ----------
export const DOC_KINDS = {
  LOAD_CHART: { role: "MAINTENANCE" as Role, title: "Load charts", stages: ["IN_REVIEW", "OFFERED", "DOCUMENTS", "FOR_SALE"] },
  CATALOGUE: { role: "MARKETING" as Role, title: "Catalogue photos and spec sheets", stages: ["DOCUMENTS", "FOR_SALE"] },
  RC: { role: "INSURANCE" as Role, title: "RCs", stages: ["DOCUMENTS"] },
  NOC: { role: "TREASURY" as Role, title: "NOC documents", stages: ["DOCUMENTS"] },
} as const;
export type DocKind = keyof typeof DOC_KINDS;
export const docKindFor = (role: Role) => (Object.keys(DOC_KINDS) as DocKind[]).find((k) => DOC_KINDS[k].role === role) ?? null;

/** Files are matched to cranes by name: "SML-1001.pdf", "SML-1001 front.jpg", "SML-1001_2.png" all go to SML-1001. */
export async function uploadDocsByName(a: Actor, kind: DocKind, list: { name: string; bytes: Buffer }[]) {
  if (DOC_KINDS[kind].role !== a.role) throw new AccessDenied();
  const rows = (await listCranes(a, { view: "open" })).filter((r) => (DOC_KINDS[kind].stages as readonly string[]).includes(r.stage));
  const ids = rows.map((r) => r.equipmentId).sort((x, y) => y.length - x.length);
  const out: { file: string; crane: string | null; ok: boolean; text: string }[] = [];
  for (const f of list) {
    const base = f.name.replace(/\.[^.]+$/, "").trim().toLowerCase();
    const id = ids.find((e) => base === e.toLowerCase() || (base.startsWith(e.toLowerCase()) && /[^a-z0-9]/.test(base[e.length] ?? "")));
    const r = rows.find((x) => x.equipmentId === id);
    if (!r) { out.push({ file: f.name, crane: null, ok: false, text: "No crane waiting for this document matches the file name." }); continue; }
    try {
      if (kind === "LOAD_CHART") await wf.addLoadChart(a, r.id, f);
      else if (kind === "CATALOGUE") await wf.addCatalogue(a, r.id, [f]);
      else if (kind === "NOC") await wf.addNoc(a, r.id, f);
      else { if (r.x.docs?.rc) throw new RuleError("RC already uploaded."); await wf.addRc(a, r.id, f); r.x.docs = { ...(r.x.docs ?? { catalogue: false, noc: null }), rc: true }; }
      out.push({ file: f.name, crane: r.equipmentId, ok: true, text: `Saved to ${r.equipmentId} (${STAGE_LABEL[r.stage]})` });
    } catch (e) {
      out.push({ file: f.name, crane: r.equipmentId, ok: false, text: e instanceof RuleError || e instanceof AccessDenied ? e.message : "Could not be saved." });
    }
  }
  return out;
}
