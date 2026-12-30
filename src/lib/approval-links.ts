import "server-only";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import type { Actor } from "./actor";
import { RuleError } from "./actor";
import { canViewCrane, type CraneRow } from "./access";
import type { Role } from "./roles";
import { ROLE_LABEL } from "./roles";
import { appOrigin } from "./email";
import { hashResetToken as hashLinkToken, isResetToken as isLinkToken, newResetToken as newLinkToken } from "./reset-token";
import { ALERT_TEMPLATE_BY_KEY, APPROVAL_TEMPLATE_KEYS, actionKeyFor, approvalNeedsComment, templateKeyOf, type ApprovalDecision } from "./alert-templates";

type Crane = typeof schema.cranes.$inferSelect;
type Token = typeof schema.approvalTokens.$inferSelect;
const { approvalTokens, users, userRoles, cranes, events } = schema;

/** How long an emailed Approve / Reject button stays usable. */
export const APPROVAL_LINK_HOURS = 72;

export type ApprovalLookup = {
  token: Token;
  user: typeof schema.users.$inferSelect;
  actor: Actor;
  crane: Crane;
  decision: ApprovalDecision;
  templateKey: string;
};
export type ApprovalLinkState = "valid" | "used" | "expired" | "stale" | "invalid";

/** Create a pair of single-use links for one recipient / role / pending action. Only hashes are stored. */
export async function createApprovalUrls(input: {
  craneId: number; userId: number; role: Role; actionKey: string; origin?: string;
}): Promise<{ approve: string; reject: string }> {
  const db = await getDb();
  const origin = (input.origin ?? appOrigin()).replace(/\/+$/, "");
  const expiresAt = new Date(Date.now() + APPROVAL_LINK_HOURS * 3600 * 1000);
  const make = async (decision: ApprovalDecision) => {
    const raw = newLinkToken();
    await db.insert(approvalTokens).values({
      tokenHash: hashLinkToken(raw), craneId: input.craneId, userId: input.userId,
      role: input.role, actionKey: input.actionKey, decision, expiresAt,
    });
    return `${origin}/approval/${raw}`;
  };
  return { approve: await make("APPROVE"), reject: await make("REJECT") };
}

/** Resolve a raw token from the email. Never exposes the hash or other users' data. */
export async function lookupApprovalToken(raw: unknown): Promise<ApprovalLookup | null> {
  if (!isLinkToken(raw)) return null;
  const db = await getDb();
  const [t] = await db.select().from(approvalTokens).where(eq(approvalTokens.tokenHash, hashLinkToken(raw)));
  if (!t) return null;
  const [u] = await db.select().from(users).where(eq(users.id, t.userId));
  if (!u || !u.active) return null;
  const assigned = (await db.select().from(userRoles).where(eq(userRoles.userId, u.id))).map((r) => r.role as Role);
  const role = t.role as Role;
  if (!assigned.includes(role)) return null;
  const [c] = await db.select().from(cranes).where(eq(cranes.id, t.craneId));
  if (!c) return null;
  const actor: Actor = { id: u.id, name: u.name, email: u.email, roles: assigned, role, buCode: u.buCode };
  if (!canViewCrane(actor, c as unknown as CraneRow, null)) return null;
  return { token: t, user: u, actor, crane: c, decision: t.decision as ApprovalDecision, templateKey: templateKeyOf(t.actionKey) };
}

/** Is this link still the current pending decision for its recipient? */
export function approvalLinkState(l: ApprovalLookup): ApprovalLinkState {
  if (l.token.usedAt) return "used";
  if (l.token.expiresAt.getTime() <= Date.now()) return "expired";
  if (!APPROVAL_TEMPLATE_KEYS.has(l.templateKey)) return "stale";
  const c = l.crane;
  if (c.stage !== "AWAITING_APPROVAL") return "stale";
  const waiting = (c.approverRole ?? "").split(",");
  if (!waiting.includes(l.token.role)) return "stale";
  if (actionKeyFor(c, l.templateKey) !== l.token.actionKey) return "stale";
  // The decision must still match the kind of approval on the crane.
  const kind = c.approvalKind;
  const ok = kind === "SALE" && l.templateKey.startsWith("PRICE_APPROVAL_")
    || kind === "AWARD" && l.templateKey === "CSO_AWARD"
    || kind === "CLAIM" && (l.templateKey === "CBO_CLAIM" || l.templateKey === "CSO_CLAIM");
  return ok ? "valid" : "stale";
}

export type ApprovalOutcome =
  | { ok: true; decision: ApprovalDecision; crane: Crane; actor: Actor; templateKey: string }
  | { ok: false; state: ApprovalLinkState; message?: string };

/**
 * Complete an emailed Approve / Reject decision through the normal workflow checks
 * (role, stage, business rules, guarded version update) and mark the token used.
 */
export async function executeApprovalLink(raw: unknown, comment?: unknown): Promise<ApprovalOutcome> {
  const lookup = await lookupApprovalToken(raw);
  if (!lookup) return { ok: false, state: "invalid" };
  const state = approvalLinkState(lookup);
  if (state !== "valid") return { ok: false, state };

  const { token, actor, crane: c, decision, templateKey } = lookup;
  if (approvalNeedsComment(decision) && String(comment ?? "").trim().length === 0) {
    return { ok: false, state: "valid", message: "Write a reason for rejecting this crane (at least 5 characters)." };
  }

  // Dynamic import avoids a static cycle: alerts.ts -> approval-links.ts -> workflow.ts -> alerts.ts.
  const wf = await import("./workflow");
  try {
    if (c.approvalKind === "SALE") {
      await wf.priceDecide(actor, c.id, decision === "APPROVE", comment);
    } else if (c.approvalKind === "AWARD") {
      await wf.csoDecide(actor, c.id, decision === "APPROVE", comment);
    } else if (c.approvalKind === "CLAIM") {
      if (actor.role === "CBO") await wf.cboDecide(actor, c.id, decision === "APPROVE", comment);
      else await wf.csoDecide(actor, c.id, decision === "APPROVE", comment);
    } else throw new RuleError("No approval is waiting on this crane.");

    const db = await getDb();
    await db.update(approvalTokens).set({ usedAt: new Date() }).where(eq(approvalTokens.id, token.id));
    await db.insert(events).values({
      craneId: c.id, cycleId: c.cycleId, actorId: actor.id, actorName: actor.name,
      role: "SYSTEM", action: "Decision via email link",
      detail: `${decision === "APPROVE" ? "Approved" : "Rejected"} by ${actor.name} (${ROLE_LABEL[actor.role]})${String(comment ?? "").trim() ? ` · ${String(comment).trim().slice(0, 200)}` : ""}`,
    });
    const [fresh] = await db.select().from(cranes).where(eq(cranes.id, c.id));
    return { ok: true, decision, crane: fresh, actor, templateKey };
  } catch (e) {
    return { ok: false, state: "valid", message: e instanceof Error ? e.message : "This decision could not be recorded." };
  }
}
