// 8 user-facing stages (replaces the old 21 statuses) + an outcome once closed.
export const STAGES = [
  "IN_REVIEW", "OFFERED", "DOCUMENTS",
  "FOR_SALE", "AWAITING_APPROVAL", "CLOSING", "CLOSED",
] as const;
export type Stage = (typeof STAGES)[number];

export const STAGE_LABEL: Record<Stage, string> = {
  IN_REVIEW: "Under review",
  OFFERED: "BU offer",
  DOCUMENTS: "Sale documents",
  FOR_SALE: "Finding buyer",
  AWAITING_APPROVAL: "Pending approval",
  CLOSING: "Closing",
  CLOSED: "Closed",
};
/** One line on what happens in each stage – shown as help text. */
export const STAGE_HELP: Record<Stage, string> = {
  IN_REVIEW: "Sales reviews NRG cranes; Maintenance reviews every crane. Routing is set automatically when the required reviews are complete.",
  OFFERED: "Strategy offers the crane to international BUs, BUs bid, Strategy awards.",
  DOCUMENTS: "Marketing catalogue, Insurance RC and Treasury NOC are collected before the crane can be sold.",
  FOR_SALE: "SCM collects buyer quotes (or scrap quotes) and sends the best one for approval.",
  AWAITING_APPROVAL: "Waiting for a decision: price (SCM Head / CEO / MD), BU award (CSO) or claim-back (CBO).",
  CLOSING: "Approved – FIRM posts the asset retirement or transfer to SAP (claim-backs: fetch the rental SO) to close the crane.",
  CLOSED: "Finished for this cycle.",
};

export const OUTCOMES = ["TRANSFERRED", "SOLD", "SCRAPPED", "RENTED", "NOT_IN_FIRM", "KEPT", "CARRIED_FORWARD"] as const;
export type Outcome = (typeof OUTCOMES)[number];
export const OUTCOME_LABEL: Record<Outcome, string> = {
  TRANSFERRED: "Transferred to BU",
  SOLD: "Sold",
  SCRAPPED: "Scrapped",
  RENTED: "Retained – rented domestically",
  NOT_IN_FIRM: "Out of scope (RG)",
  KEPT: "Retained in fleet",
  CARRIED_FORWARD: "Carried to next cycle",
};
/** Outcomes that mean the crane has left the fleet – it can never enter a cycle again. */
export const EXIT_OUTCOMES: Outcome[] = ["TRANSFERRED", "SOLD", "SCRAPPED"];

export const ROUTE_LABEL: Record<string, string> = {
  BU: "Offer to international BUs",
  SALE: "Sale / scrap",
  KEEP: "Retain in fleet",
};

export const STAGE_TONE: Record<Stage, string> = {
  IN_REVIEW: "bg-slate-50 text-slate-700 ring-slate-200",
  OFFERED: "bg-sky-50 text-sky-700 ring-sky-200",
  DOCUMENTS: "bg-violet-50 text-violet-700 ring-violet-200",
  FOR_SALE: "bg-indigo-50 text-indigo-700 ring-indigo-200",
  AWAITING_APPROVAL: "bg-amber-50 text-amber-800 ring-amber-200",
  CLOSING: "bg-teal-50 text-teal-700 ring-teal-200",
  CLOSED: "bg-emerald-50 text-emerald-700 ring-emerald-200",
};
export const STAGE_DOT: Record<Stage, string> = {
  IN_REVIEW: "bg-slate-400", OFFERED: "bg-sky-500", DOCUMENTS: "bg-violet-500", FOR_SALE: "bg-indigo-500",
  AWAITING_APPROVAL: "bg-amber-500", CLOSING: "bg-teal-500", CLOSED: "bg-emerald-500",
};
