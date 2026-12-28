// Who sees what, and who acts next. Used by every page AND enforced again inside every workflow action.
import type { Actor } from "./actor";
import { AccessDenied } from "./actor";
import type { Role } from "./roles";
import { BID_ROLES, MPP_ROLES, QUOTE_ROLES, buName } from "./roles";
import type { Stage } from "./stages";
import { FULL_STATUS } from "./visibility";
import { fmtDate, todayIST, daysBetween } from "./format";

export type CraneRow = {
  id: number; equipmentId: string; stage: string; outcome: string | null; rg: boolean; oldFleet: boolean;
  route: string | null; proposedRoute: string | null; saleMode: string; approverRole: string | null; approvalKind: string | null;
  active?: boolean; salesMarketable: boolean | null; maintDeployable: boolean | null; offerBus: string | null; offerEnds: string | null;
  awardBidId: number | null; nocStatus: string | null; lockedAt: Date | null; soEnd: string | null; availableFrom?: string | null; claimId: number | null;
};

export const canSeeInactive = (a: Actor) => a.role === "FPNA" || a.role === "MAINTENANCE";
export const canSeeMpp = (a: Actor) => MPP_ROLES.includes(a.role);
export const canSeeQuotes = (a: Actor) => QUOTE_ROLES.includes(a.role);
export const canSeeAllBids = (a: Actor) => BID_ROLES.includes(a.role);
export const isBu = (a: Actor) => a.role === "BU";

export function offeredTo(c: Pick<CraneRow, "offerBus">): string[] {
  return (c.offerBus ?? "").split(",").map((s) => s.trim()).filter(Boolean);
}

/** Can this person open this crane at all? BUs: cranes offered to their BU (live offer, or later while it can still be
 *  claimed back – no prices or quotes are shown to BUs) and cranes awarded to their BU. */
export function canViewCrane(a: Actor, c: CraneRow, awardedBu?: string | null): boolean {
  if (c.active === false && !canSeeInactive(a)) return false;
  if (!isBu(a)) return true;
  if (!a.buCode) return false;
  if (awardedBu === a.buCode) return true;
  if (!offeredTo(c).includes(a.buCode) || c.lockedAt) return false;
  return ["OFFERED", "DOCUMENTS", "FOR_SALE", "AWAITING_APPROVAL"].includes(c.stage);
}
/** Approvers still to decide ("CBO,CSO" = both). */
export const approverRoles = (c: { approverRole: string | null }) => (c.approverRole ? c.approverRole.split(",") as Role[] : []);
export function assertView(a: Actor, c: CraneRow, awardedBu?: string | null) {
  if (!canViewCrane(a, c, awardedBu)) throw new AccessDenied();
}

export interface PendingDoc { catalogue: boolean; rc: boolean; noc: string | null }

/** Roles that must act next on this crane – drives every inbox. */
export function pendingWith(c: CraneRow, docs?: PendingDoc, bidsIn?: Set<string>): Role[] {
  switch (c.stage as Stage) {
    case "IN_REVIEW": {
      const r: Role[] = [];
      if (c.active !== false && !c.rg && c.salesMarketable === null) r.push("SALES");
      if (c.maintDeployable === null) r.push("MAINTENANCE");
      return r;
    }
    case "OFFERED": {
      if (!c.offerBus) return ["STRATEGY"];
      const waiting = offeredTo(c).filter((b) => !bidsIn?.has(b));
      return waiting.length ? ["BU", "STRATEGY"] : ["STRATEGY"];
    }
    case "DOCUMENTS": {
      const r: Role[] = [];
      if (docs && !docs.catalogue) r.push("MARKETING");
      if (docs && !docs.rc) r.push("INSURANCE");
      if (docs && docs.noc !== "APPROVED") r.push("TREASURY");
      return r;
    }
    case "FOR_SALE": return [c.saleMode === "SCRAP" ? "SCM" : "CRANE_SALES"];
    case "AWAITING_APPROVAL": return approverRoles(c);
    case "CLOSING":
      if (c.claimId) return ["SALES"];
      if (c.awardBidId) return ["STRATEGY"];
      return [c.saleMode === "SCRAP" ? "SCM" : "CRANE_SALES"];
    default: return [];
  }
}

/** Does this actor have something to do on this crane right now? */
export function isMyAction(a: Actor, c: CraneRow, docs?: PendingDoc, bidsIn?: Set<string>): boolean {
  const roles = pendingWith(c, docs, bidsIn);
  if (!roles.includes(a.role)) return false;
  if (a.role === "BU") return !!a.buCode && offeredTo(c).includes(a.buCode) && !bidsIn?.has(a.buCode);
  if (a.role === "SALES" && c.stage === "IN_REVIEW") return !c.rg && c.active !== false;
  return true;
}

export interface StatusCtx {
  docs?: PendingDoc; replies?: Set<string>; awardedBu?: string | null; rentalDue?: string | null;
  claimKind?: string | null; claimBu?: string | null; claimOwnBu?: boolean;
  quoteCount?: number; sentQuote?: { value: number; variance: number | null } | null; nocComment?: string | null; canSeeVariance?: boolean;
  role?: Role;
}
const who = (r: string | null) => (r === "SCM_HEAD" ? "SCM Head" : r ?? "");
const money = (n: number) => "₹" + Math.round(n).toLocaleString("en-IN");

/** Plain-language status: what is happening and who it is waiting for. */
export function subStatus(c: CraneRow & { rentalDue?: string | null }, docs?: PendingDoc, bidsIn?: Set<string>, awardedBu?: string | null, ctx: StatusCtx = {}): string {
  // Need-to-know: roles outside the commercial process get a neutral line outside their own step.
  const r = ctx.role;
  if (r && !FULL_STATUS.includes(r)) {
    const docTeam = r === "MARKETING" || r === "INSURANCE" || r === "TREASURY";
    const ownClaim = r === "SALES" && ctx.claimKind !== "INTERNATIONAL" && (c.approvalKind === "CLAIM" || !!c.claimId);
    if (r === "BU" && c.approvalKind === "CLAIM" && ctx.claimKind === "INTERNATIONAL" && ctx.claimOwnBu) return "Your claim-back is with CSO";
    if (r === "BU" && ["DOCUMENTS", "FOR_SALE", "AWAITING_APPROVAL"].includes(c.stage)) return "Going to sale – you can claim it back";
    switch (c.stage as Stage) {
      case "OFFERED": return r === "BU" ? "Offer open" : "With Strategy – offer to international BUs";
      case "DOCUMENTS": if (!docTeam) return "Collecting documents"; break;
      case "FOR_SALE": return c.saleMode === "SCRAP" ? "With SCM – scrap" : "With Crane Sales – finding a buyer";
      case "AWAITING_APPROVAL": if (!ownClaim) return "Pending management approval"; break;
      case "CLOSING": if (!ownClaim) return r === "BU" ? "Transfer being recorded" : "Being closed"; break;
    }
  }
  switch (c.stage as Stage) {
    case "IN_REVIEW": {
      const w: string[] = [];
      if (c.active !== false && !c.rg && c.salesMarketable === null) w.push("Sales");
      if (c.maintDeployable === null) w.push("Maintenance");
      return w.length ? `Waiting for ${w.join(" and ")} review` : "Review complete";
    }
    case "OFFERED": {
      if (!c.offerBus) return "Ready to offer – waiting for Strategy";
      const n = offeredTo(c).length, got = offeredTo(c).filter((b) => bidsIn?.has(b)).length;
      if (!c.offerEnds) return `${got} of ${n} BUs replied`;
      const left = daysBetween(todayIST(), c.offerEnds);
      if (left < 0 || got === n) return `${got} of ${n} BUs replied – Strategy to award`;
      return `${got} of ${n} BUs replied · closes in ${left} day${left === 1 ? "" : "s"}`;
    }
    case "DOCUMENTS": {
      if (!docs) return "Collecting documents";
      if (docs.noc === "REJECTED") return `NOC on hold${ctx.nocComment ? ` – ${ctx.nocComment}` : ""}`;
      const missing = [!docs.catalogue && "catalogue", !docs.rc && "RC", docs.noc !== "APPROVED" && "NOC"].filter(Boolean) as string[];
      return missing.length ? `Waiting for ${missing.join(", ")}` : "Documents complete";
    }
    case "FOR_SALE": {
      const n = ctx.quoteCount ?? 0;
      const kind = c.saleMode === "SCRAP" ? "scrap quote" : "quote";
      const team = c.saleMode === "SCRAP" ? "SCM" : "Crane Sales";
      return n ? `${n} ${kind}${n > 1 ? "s" : ""} received – ${team} to send for approval` : `Ready for ${c.saleMode === "SCRAP" ? "scrap" : "sale"} – ${team} to get quotes`;
    }
    case "AWAITING_APPROVAL": {
      if (c.approvalKind === "AWARD") return `CSO to approve award to ${buName(awardedBu ?? null) || "BU"}`;
      if (c.approvalKind === "CLAIM") {
        const left = approverRoles(c);
        if (ctx.claimKind === "INTERNATIONAL") return `CSO to decide international claim-back${ctx.claimBu ? ` by ${buName(ctx.claimBu)}` : ""}`;
        if (left.length === 2) return "CBO and CSO to decide claim-back for domestic rental (BU bid involved)";
        return `${who(left[0] ?? "CBO")} to decide claim-back for domestic rental${ctx.claimKind === "DOMESTIC_JOINT" ? ` (${left[0] === "CSO" ? "CBO" : "CSO"} approved)` : ""}`;
      }
      const q = ctx.sentQuote;
      const v = q && ctx.canSeeVariance && q.variance !== null ? ` at ${q.variance >= 0 ? "+" : ""}${q.variance.toFixed(1)}% vs ${c.saleMode === "SCRAP" ? "max scrap value" : "benchmark"}` : "";
      return `${who(c.approverRole)} to approve ${c.saleMode === "SCRAP" ? "scrap" : "sale"}${q ? ` of ${money(q.value)}` : ""}${v}`;
    }
    case "CLOSING":
      if (c.claimId) return `Claim-back approved – Sales to fetch rental SO from SAP${c.rentalDue ? ` by ${fmtDate(c.rentalDue)}` : ""}`;
      if (c.awardBidId) {
        const av = c.availableFrom ?? c.soEnd;
        const wait = av && av > todayIST() ? ` from ${fmtDate(av)} (available from)` : "";
        return `Awarded to ${buName(awardedBu) || "BU"} – Strategy to transfer in SAP${wait}`;
      }
      return `${c.saleMode === "SCRAP" ? "Scrap approved – SCM" : "Sale approved – Crane Sales"} to retire the asset in SAP`;
    default: return "";
  }
}
