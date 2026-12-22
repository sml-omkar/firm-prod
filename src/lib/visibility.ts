// Need-to-know rules for history and status text. Prices, bids, claim-backs and approval details are confidential:
// each role sees only the kinds of history that belong to its part of the process.
import type { Role } from "./roles";
import { MPP_ROLES } from "./roles";

export type EventKind = "REVIEW" | "BU" | "DOCS" | "SALE" | "CLAIM" | "VALUES";

const KIND: Record<string, EventKind> = {
  "Added to cycle": "REVIEW", "Sales review": "REVIEW", "Sales review changed": "REVIEW", "Maintenance review": "REVIEW",
  "Maintenance review changed": "REVIEW", "Load chart added": "REVIEW", "Route set automatically": "REVIEW", "Route changed by FP&A": "REVIEW",
  "Carried forward": "REVIEW",
  "Offered to BUs": "BU", "BUs added to offer": "BU", "BU bid": "BU", "BU not interested": "BU", "No BU interested": "BU",
  "Award proposed – CSO approval needed": "BU", "Awarded": "BU", "CSO approved award": "BU", "CSO rejected award": "BU",
  "Transferred to BU": "BU", "Not offered / declined by Strategy": "BU",
  "Catalogue added": "DOCS", "RC uploaded": "DOCS", "NOC approved": "DOCS", "NOC on hold": "DOCS", "Documents complete": "DOCS",
  "Quote added": "SALE", "Scrap quote added": "SALE", "Moved to scrap": "SALE", "Sent for approval": "SALE", "Sale price approved": "SALE",
  "Scrap price approved": "SALE", "Price rejected": "SALE", "Sold – SO recorded": "SALE", "Scrapped – SO recorded": "SALE",
  "Sold – asset retired in SAP": "SALE", "Scrapped – asset retired in SAP": "SALE",
  "Claim-back requested": "CLAIM", "Claim-back approved": "CLAIM", "Claim-back rejected": "CLAIM", "Claim-back approved by CBO": "CLAIM", "Claim-back approved by CSO": "CLAIM",
  "International claim-back requested": "CLAIM", "International claim-back approved": "CLAIM", "International claim-back rejected": "CLAIM",
  "International claim-back approved by CSO": "CLAIM", "Rented – SO recorded": "CLAIM",
  "Values changed": "VALUES",
};

const ALL: EventKind[] = ["REVIEW", "BU", "DOCS", "SALE", "CLAIM", "VALUES"];
export const HISTORY_ACCESS: Record<Role, EventKind[]> = {
  // CXOs and Strategy see everything.
  CEO: ALL, MD: ALL, CBO: ALL, CSO: ALL, STRATEGY: ALL, FPNA: ALL,
  SCM_HEAD: ["REVIEW", "DOCS", "SALE", "VALUES"],
  SALES: ["REVIEW", "CLAIM"],
  MAINTENANCE: ["REVIEW"],
  SCM: ["DOCS", "SALE"], CRANE_SALES: ["DOCS", "SALE"],
  MARKETING: ["DOCS"], INSURANCE: ["DOCS"], TREASURY: ["DOCS"],
  BU: [], ADMIN: [],
};

export const eventKind = (action: string): EventKind | null => KIND[action] ?? null;

/** Which quotes a role may see. SCM (scrap) never sees sale prices; Crane Sales never sees scrap prices. Others: all. */
export function quoteKindsFor(role: Role): ("SALE" | "SCRAP")[] {
  if (role === "SCM") return ["SCRAP"];
  if (role === "CRANE_SALES") return ["SALE"];
  return ["SALE", "SCRAP"];
}

const SALE_ONLY = new Set(["Quote added", "Sale price approved", "Sold – SO recorded", "Sold – asset retired in SAP"]);
const SCRAP_ONLY = new Set(["Scrap quote added", "Scrap price approved", "Scrapped – SO recorded", "Scrapped – asset retired in SAP"]);
/** "Sent for approval" and "Price rejected" belong to the sale or the scrap phase depending on when they happened. */
function salePhaseFilter<T extends { action: string }>(role: Role, events: T[]): T[] {
  const kinds = quoteKindsFor(role);
  if (kinds.length === 2) return events;
  // events are newest first; everything newer than "Moved to scrap" is the scrap phase
  const moved = events.findIndex((e) => e.action === "Moved to scrap");
  return events.filter((e, i) => {
    if (SALE_ONLY.has(e.action)) return kinds.includes("SALE");
    if (SCRAP_ONLY.has(e.action)) return kinds.includes("SCRAP");
    if (e.action === "Sent for approval" || e.action === "Price rejected") {
      const scrapPhase = moved !== -1 && i < moved;
      return kinds.includes(scrapPhase ? "SCRAP" : "SALE");
    }
    return true;
  });
}

/** History lines this role may see; price comparisons against MPP / scrap value are removed for roles that can't see MPP. */
export function visibleHistory<T extends { action: string; detail: string | null }>(role: Role, events: T[]): T[] {
  const allowed = HISTORY_ACCESS[role] ?? [];
  const seeMpp = MPP_ROLES.includes(role);
  return salePhaseFilter(role, events)
    .filter((e) => { const k = eventKind(e.action); return k !== null && allowed.includes(k); })
    .map((e) => (seeMpp || !e.detail ? e : { ...e, detail: e.detail.replace(/ · [^·]*%\s*vs [^→·]*/g, " ") }));
}

/** Roles that follow the commercial process and see the full status line. Others see a neutral one outside their own step. */
export const FULL_STATUS: Role[] = ["FPNA", "CEO", "MD", "CBO", "CSO", "STRATEGY", "CRANE_SALES", "SCM", "SCM_HEAD"];
/** Who may see claim-back details (customer, rate, reason). */
export const CLAIM_ROLES: Role[] = ["SALES", "CBO", "CSO", "STRATEGY", "FPNA", "CEO", "MD"];
