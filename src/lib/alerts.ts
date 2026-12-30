import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import type { Actor } from "./actor";
import { canViewCrane, type CraneRow, type PendingDoc } from "./access";
import type { Role } from "./roles";
import { ROLE_LABEL } from "./roles";
import { appOrigin, mailErrorHint, sendMail, smtpConfig } from "./email";
import { APPROVAL_TEMPLATE_KEYS, actionKeyFor, resolveActionTemplates, renderActionEmail, type AlertContext, type AlertCrane } from "./alert-templates";
import { createApprovalUrls } from "./approval-links";

type Crane = typeof schema.cranes.$inferSelect;
const { cranes, bids, quotes, claims, files, events, users, userRoles, emailAlerts } = schema;

export async function alertContext(c: Crane): Promise<AlertContext> {
  const db = await getDb();
  const fs = await db.select({ kind: files.kind }).from(files).where(eq(files.craneId, c.id));
  const bs = await db.select({ bu: bids.bu, interested: bids.interested, status: bids.status }).from(bids)
    .where(and(eq(bids.craneId, c.id), eq(bids.status, "ACTIVE")));
  const [awarded] = c.awardBidId ? await db.select({ bu: bids.bu }).from(bids).where(eq(bids.id, c.awardBidId)) : [null];
  const [q] = c.approvalQuoteId ? await db.select({
    buyer: quotes.buyer, value: quotes.value, currency: quotes.currency, amount: quotes.amount, kind: quotes.kind,
  }).from(quotes).where(eq(quotes.id, c.approvalQuoteId)) : [null];
  const [cl] = c.claimId
    ? await db.select({
      kind: claims.kind, customer: claims.customer, rate: claims.rate, months: claims.months, currency: claims.currency,
    }).from(claims).where(eq(claims.id, c.claimId))
    : c.approvalKind === "CLAIM"
      ? await db.select({
        kind: claims.kind, customer: claims.customer, rate: claims.rate, months: claims.months, currency: claims.currency,
      }).from(claims).where(and(eq(claims.craneId, c.id), eq(claims.status, "PENDING"))).orderBy(desc(claims.id)).limit(1)
      : [null];
  const docs: PendingDoc = {
    catalogue: fs.some((f) => f.kind === "CATALOGUE"),
    rc: fs.some((f) => f.kind === "RC"),
    noc: c.nocStatus,
  };
  return {
    docs,
    bidsIn: new Set(bs.map((b) => b.bu)),
    awardedBu: awarded?.bu ?? null,
    activeBids: bs,
    sentQuote: q ? { buyer: q.buyer, value: Number(q.value), currency: q.currency, amount: q.amount === null ? null : Number(q.amount), kind: q.kind as "SALE" | "SCRAP" } : null,
    claim: cl ? { kind: cl.kind, customer: cl.customer, rate: cl.rate, months: cl.months, currency: cl.currency } : null,
    nocComment: c.nocComment,
    availableFrom: c.availableFrom,
    awardReason: c.awardReason,
  };
}

async function logAlert(c: Crane, action: string, detail: string) {
  const db = await getDb();
  await db.insert(events).values({
    craneId: c.id, cycleId: c.cycleId, actorId: 0, actorName: "FIRM (alerts)",
    role: "SYSTEM", action, detail: detail.slice(0, 500),
  });
}

/**
 * Send the role-specific "crane in your My actions bin" emails after a crane changes.
 * One email is sent per applicable template per active user holding that role, so a person
 * with several roles receives one email for each role whose bin the crane entered.
 * A sent-email ledger deduplicates by crane + role + user + template + stage entry, so
 * unrelated actions and retries never spam the same person.
 * Never blocks or fails a workflow action if SMTP is down.
 */
export async function notifyActions(craneId: number): Promise<void> {
  if (!smtpConfig()) return;
  const db = await getDb();
  const [c] = await db.select().from(cranes).where(eq(cranes.id, craneId));
  if (!c || c.stage === "CLOSED") return;
  const ctx = await alertContext(c);
  const resolved = resolveActionTemplates(c as unknown as CraneRow, ctx);
  if (!resolved.length) return;

  const allUsers = await db.select().from(users).where(eq(users.active, true));
  const allRoles = await db.select().from(userRoles);
  const rolesOf = (userId: number) => allRoles.filter((r) => r.userId === userId).map((r) => r.role as Role);
  const origin = appOrigin();
  const sent: string[] = [];
  const failed: string[] = [];

  for (const item of resolved) {
    const actionKey = actionKeyFor(c, item.template.key);
    const candidates = allUsers.filter((u) => {
      if (!rolesOf(u.id).includes(item.role)) return false;
      if (item.role === "BU") return u.buCode === item.buCode;
      return true;
    });
    for (const u of candidates) {
      const userRolesList = rolesOf(u.id);
      const actor: Actor = { id: u.id, name: u.name, email: u.email, roles: userRolesList, role: item.role, buCode: u.buCode };
      if (!canViewCrane(actor, c as unknown as CraneRow, ctx.awardedBu)) continue;
      const claimed = await db.insert(emailAlerts).values({
        craneId: c.id, role: item.role, buCode: item.buCode ?? null, userId: u.id, actionKey,
      }).onConflictDoNothing().returning({ id: emailAlerts.id });
      if (!claimed.length) continue;
      try {
        const approvalUrls = APPROVAL_TEMPLATE_KEYS.has(item.template.key)
          ? await createApprovalUrls({ craneId: c.id, userId: u.id, role: item.role, actionKey, origin })
          : undefined;
        const mail = renderActionEmail({
          template: item.template, crane: c as unknown as AlertCrane, role: item.role,
          user: { name: u.name, roles: userRolesList }, origin, ctx, approvalUrls,
        });
        await sendMail({ to: u.email, subject: mail.subject, text: mail.text, html: mail.html });
        sent.push(`${u.email} (${ROLE_LABEL[item.role]}: ${item.template.name})`);
      } catch (e) {
        await db.delete(emailAlerts).where(eq(emailAlerts.id, claimed[0].id));
        const hint = mailErrorHint(e);
        failed.push(`${u.email}: ${hint.slice(0, 160)}`);
      }
    }
  }
  if (sent.length) await logAlert(c, "Action emails sent", `${sent.length} email(s) · ${sent.join(" | ")}`);
  if (failed.length) await logAlert(c, "Action email failed", failed.join(" | "));
}
