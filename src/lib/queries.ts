// Read side: what each page shows, already filtered for the person looking at it.
import { and, desc, eq, inArray, sql, ne } from "drizzle-orm";
import { getDb, schema } from "@/db";
import type { Actor } from "./actor";
import { AccessDenied } from "./actor";
import {
  canSeeAllBids, canSeeInactive, canSeeMpp, canSeeQuotes, canViewCrane, isBu, isMyAction, offeredTo, pendingWith, subStatus,
  type CraneRow, type PendingDoc,
} from "./access";
import type { Stage } from "./stages";
import type { Role } from "./roles";
import { STAGES } from "./stages";
import { getSettings } from "./settings";
import { availableOn, approverForVariance, variancePct, benchmarkFor, saleBenchmark, scrapBenchmark } from "./rules";
import { quoteKindsFor, visibleHistory, CLAIM_ROLES, FULL_STATUS } from "./visibility";
import { daysBetween, todayIST } from "./format";

const { cranes, bids, quotes, claims, files, events, cycles } = schema;
type Crane = typeof schema.cranes.$inferSelect;

export async function listCycles(a?: Actor) {
  const db = await getDb();
  const cy = await db.select().from(cycles).orderBy(desc(cycles.id));
  const visible = a && !canSeeInactive(a) ? [eq(cranes.active, true)] : [];
  const counts = await db.select({ cycleId: cranes.cycleId, stage: cranes.stage, outcome: cranes.outcome, n: sql<number>`count(*)::int` })
    .from(cranes).where(visible.length ? and(...visible) : undefined).groupBy(cranes.cycleId, cranes.stage, cranes.outcome);
  return cy.map((c) => {
    const mine = counts.filter((x) => x.cycleId === c.id);
    const total = mine.reduce((s, x) => s + Number(x.n), 0);
    const exited = mine.filter((x) => ["TRANSFERRED", "SOLD", "SCRAPPED", "RENTED"].includes(x.outcome ?? "")).reduce((s, x) => s + Number(x.n), 0);
    const open = mine.filter((x) => x.stage !== "CLOSED").reduce((s, x) => s + Number(x.n), 0);
    return { ...c, total, exited, open };
  });
}

export async function activeCycle() {
  const db = await getDb();
  const [c] = await db.select().from(cycles).where(eq(cycles.status, "OPEN")).orderBy(desc(cycles.id));
  return c ?? null;
}

async function extras(ids: number[]) {
  const db = await getDb();
  const docs = new Map<number, PendingDoc>();
  const replies = new Map<number, Set<string>>();
  const awarded = new Map<number, string>();
  const rentalDue = new Map<number, string | null>();
  if (!ids.length) return { docs, replies, awarded, rentalDue };
  const fs = await db.select({ craneId: files.craneId, kind: files.kind }).from(files).where(inArray(files.craneId, ids));
  const cs = await db.select({ id: cranes.id, noc: cranes.nocStatus }).from(cranes).where(inArray(cranes.id, ids));
  for (const c of cs) docs.set(c.id, { catalogue: fs.some((f) => f.craneId === c.id && f.kind === "CATALOGUE"), rc: fs.some((f) => f.craneId === c.id && f.kind === "RC"), noc: c.noc });
  const bs = await db.select().from(bids).where(and(inArray(bids.craneId, ids), inArray(bids.status, ["ACTIVE", "AWARDED"])));
  for (const b of bs) {
    if (b.status === "ACTIVE") { if (!replies.has(b.craneId)) replies.set(b.craneId, new Set()); replies.get(b.craneId)!.add(b.bu); }
  }
  const aw = await db.select({ id: cranes.id, bu: bids.bu }).from(cranes).innerJoin(bids, eq(cranes.awardBidId, bids.id)).where(inArray(cranes.id, ids));
  for (const x of aw) awarded.set(x.id, x.bu);
  const cl = await db.select().from(claims).where(and(inArray(claims.craneId, ids), eq(claims.status, "APPROVED")));
  for (const x of cl) rentalDue.set(x.craneId, x.dueDate);
  return { docs, replies, awarded, rentalDue };
}

export interface RegisterRow {
  id: number; equipmentId: string; title: string; yom: number; age: number; stage: Stage; outcome: string | null; active?: boolean;
  sub: string; route: string | null; pending: Role[]; mine: boolean; daysInStage: number; flags: string[];
  location: string | null; cycleId: number;
  x: RowExtra;
}

/** Extra fields for role-specific columns and worklists. Already filtered: null when this role may not see it. */
export interface RowExtra {
  make: string; model: string; craneType: string; capacityT: number; rg: boolean; oldFleet: boolean;
  yieldPct: number | null; utilPct: number | null; mpp: number | null; scrapValueLakh: number | null;
  mrp: number | null; wdv: number | null; capCost: number | null; minScrap: number | null; maxScrap: number | null;
  saleBenchmark: number | null; scrapBenchmark: number | null;
  salesMarketable: boolean | null; salesMonths: number | null;
  salesExpectedYieldPct: number | null; salesExpectedUtilPct: number | null;
  maintDeployable: boolean | null; maintReason: string | null; hours: number | null; km: number | null; readingDate: string | null;
  state: string | null; locationType: string | null; workingStatus: string | null; hasLoadChart: boolean;
  soEnd: string | null; available: string | null; offerBus: string[]; offerEnds: string | null; replies: string[];
  docs: { catalogue: boolean; rc: boolean; noc: string | null } | null; nocComment: string | null;
  approvalKind: string | null; approverRole: string | null; saleMode: string;
  quote: { buyer: string; value: number; currency: string; amount: number | null; market: string; variance: number | null } | null;
  quoteCount: number; bestQuote: { buyer: string; value: number; currency: string; amount: number | null; market: string; variance: number | null } | null;
  bids: { id: number; bu: string; interested: boolean; currency: string | null; rate: number | null; rateInr: number | null; months: number | null;
    startDate: string | null; customer: string | null; yieldPct: number | null; status: string; note: string | null }[];
  awardBu: string | null; awardReason: string | null;
  claim: { customer: string; rate: number; months: number; expectedSoDate: string; reason: string; conflict: string | null; createdBy: string | null; dueDate: string | null; status: string;
    kind: string; bu: string | null; currency: string | null; rateInr: number | null; startDate: string | null; needsCso: boolean; cboDecision: string | null; csoDecision: string | null } | null;
  claimed: boolean; retirementNo: string | null;
  routeReason: string | null; soNo: string | null; transferNo: string | null; rentalSoNo: string | null; scrapReason: string | null;
  serialNo: string | null; registrationNo: string | null;
}

export async function listCranes(a: Actor, opts: { cycleId?: number | "all"; view?: "mine" | "open" | "all" | "closed"; q?: string; stage?: string; cls?: string; old?: string; deploy?: string; ids?: number[] } = {}) {
  const db = await getDb();
  const cy = opts.cycleId === "all" || opts.ids ? null : opts.cycleId ?? (await activeCycle())?.id ?? null;
  const conds = [];
  if (opts.ids) conds.push(inArray(cranes.id, opts.ids.length ? opts.ids : [-1]));
  if (cy) conds.push(eq(cranes.cycleId, cy));
  if (opts.view === "closed") conds.push(eq(cranes.stage, "CLOSED"));
  else if (opts.view === "open" || opts.view === "mine" || !opts.view) conds.push(ne(cranes.stage, "CLOSED"));
  if (opts.stage && (STAGES as readonly string[]).includes(opts.stage)) conds.push(eq(cranes.stage, opts.stage));
  if (opts.q) {
    const like = `%${opts.q.trim().toLowerCase()}%`;
    conds.push(sql`(lower(${cranes.equipmentId}) like ${like} or lower(${cranes.make} || ' ' || ${cranes.model}) like ${like} or lower(coalesce(${cranes.location},'')) like ${like} or lower(coalesce(${cranes.state},'')) like ${like})`);
  }
  if (!isBu(a)) {
    if (opts.cls === "RG") conds.push(eq(cranes.rg, true));
    if (opts.cls === "NRG") conds.push(eq(cranes.rg, false));
    if (opts.old === "yes") conds.push(eq(cranes.oldFleet, true));
    if (opts.deploy === "yes") conds.push(eq(cranes.maintDeployable, true));
    if (opts.deploy === "no") conds.push(eq(cranes.maintDeployable, false));
    if (opts.deploy === "pending") conds.push(sql`${cranes.maintDeployable} is null`);
  }
  const rows = await db.select().from(cranes).where(conds.length ? and(...conds) : undefined).orderBy(cranes.equipmentId);
  const ex = await extras(rows.map((r) => r.id));
  const ids = rows.map((r) => r.id);
  const allQuotes = ids.length && canSeeQuotes(a) ? await db.select().from(quotes).where(inArray(quotes.craneId, ids)) : [];
  const sentQuotes = allQuotes.filter((q) => q.status === "SENT");
  const allBids = ids.length ? await db.select().from(bids).where(and(inArray(bids.craneId, ids), inArray(bids.status, ["ACTIVE", "AWARDED", "REJECTED_BY_CSO"]))) : [];
  const anyClaims = ids.length ? await db.select().from(claims).where(and(inArray(claims.craneId, ids), inArray(claims.status, ["PENDING", "APPROVED"]))) : [];
  const allClaims = CLAIM_ROLES.includes(a.role) ? anyClaims : [];
  const pendingClaim = (id: number) => anyClaims.filter((x) => x.craneId === id && x.status === "PENDING").sort((p, q2) => q2.id - p.id)[0];
  const chartEq = new Set((ids.length ? await db.select({ eq: cranes.equipmentId }).from(files).innerJoin(cranes, eq(files.craneId, cranes.id)).where(eq(files.kind, "LOAD_CHART")) : []).map((r) => r.eq));
  const seeMpp = canSeeMpp(a), bu = isBu(a);
  const year = new Date().getFullYear();
  const out: RegisterRow[] = [];
  for (const c of rows) {
    const awardedBu = ex.awarded.get(c.id) ?? null;
    if (!canViewCrane(a, c as unknown as CraneRow, awardedBu)) continue;
    const row = c as unknown as CraneRow;
    const docs = ex.docs.get(c.id), rep = ex.replies.get(c.id) ?? new Set<string>();
    const mine = isMyAction(a, row, docs, rep);
    if (opts.view === "mine" && !mine) continue;
    const flags = isBu(a) ? [] : [c.rg ? "RG" : "NRG", ...(c.oldFleet ? ["Old Fleet"] : []), ...(c.maintDeployable === false ? ["Non-Deployable"] : []), ...(c.active === false ? ["Inactive"] : [])];
    out.push({
      id: c.id, equipmentId: c.equipmentId, title: `${c.make} ${c.model} · ${Number(c.capacityT)} T ${c.craneType}`,
      yom: c.yom, age: year - c.yom, stage: c.stage as Stage, outcome: c.outcome, active: c.active,
      sub: subStatus({ ...row, rentalDue: ex.rentalDue.get(c.id) }, docs, rep, awardedBu, {
        quoteCount: allQuotes.filter((q) => q.craneId === c.id && q.status === "OPEN" && q.kind === c.saleMode).length,
        sentQuote: (() => { const q = sentQuotes.find((x) => x.craneId === c.id && (quoteKindsFor(a.role) as string[]).includes(x.kind)); if (!q) return null;
          const b = benchmarkFor(c, q.kind);
          return { value: Number(q.value), variance: b ? variancePct(Number(q.value), b) : null }; })(),
        nocComment: c.nocComment, canSeeVariance: canSeeMpp(a), role: a.role,
        ...(() => { const pc = pendingClaim(c.id); return pc ? { claimKind: pc.kind === "DOMESTIC" && pc.needsCso ? "DOMESTIC_JOINT" : pc.kind, claimBu: pc.bu, claimOwnBu: !!a.buCode && pc.bu === a.buCode } : {}; })(),
      }),
      route: c.route, pending: pendingWith(row, docs, rep), mine, daysInStage: daysBetween(new Date(c.stageSince).toISOString().slice(0, 10), todayIST()),
      flags, location: isBu(a) ? null : c.location, cycleId: c.cycleId,
      x: (() => {
        const q = sentQuotes.find((x) => x.craneId === c.id && (quoteKindsFor(a.role) as string[]).includes(x.kind));
        const bench = q ? benchmarkFor(c, q.kind) : null;
        const n = (v: string | null) => (v === null ? null : Number(v));
        return {
          make: c.make, model: c.model, craneType: c.craneType, capacityT: Number(c.capacityT), rg: c.rg, oldFleet: c.oldFleet,
          yieldPct: bu ? null : n(c.yieldPct), utilPct: bu ? null : n(c.utilPct), mpp: seeMpp ? n(c.mpp) : null,
          scrapValueLakh: null,
          mrp: seeMpp ? n(c.mrp) : null, wdv: seeMpp ? n(c.wdv) : null, capCost: seeMpp ? n(c.capCost) : null,
          minScrap: seeMpp || a.role === "SCM" ? n(c.minScrap) : null, maxScrap: seeMpp || a.role === "SCM" ? n(c.maxScrap) : null,
          saleBenchmark: seeMpp ? saleBenchmark(c) : null, scrapBenchmark: seeMpp || a.role === "SCM" ? scrapBenchmark(c) : null,
          salesMarketable: bu ? null : c.salesMarketable, salesMonths: bu ? null : c.salesMonths,
          salesExpectedYieldPct: bu ? null : n(c.salesExpectedYieldPct), salesExpectedUtilPct: bu ? null : n(c.salesExpectedUtilPct),
          maintDeployable: c.maintDeployable, maintReason: bu ? null : c.maintReason, hours: n(c.hours), km: n(c.km), readingDate: c.readingDate,
          state: c.state, locationType: bu ? null : c.locationType, workingStatus: bu ? null : c.workingStatus, hasLoadChart: chartEq.has(c.equipmentId),
          soEnd: c.soEnd, available: availableOn(c), offerBus: bu ? [] : offeredTo(row), offerEnds: c.offerEnds, replies: bu ? [] : [...rep],
          docs: bu ? null : docs ?? null, nocComment: bu ? null : c.nocStatus === "REJECTED" ? c.nocComment : null,
          approvalKind: c.approvalKind, approverRole: c.approverRole, saleMode: c.saleMode,
          quote: q ? { buyer: q.buyer, value: Number(q.value), currency: q.currency, amount: n(q.amount), market: q.market, variance: seeMpp && bench ? variancePct(Number(q.value), bench) : null } : null,
          quoteCount: allQuotes.filter((x) => x.craneId === c.id && x.status === "OPEN" && x.kind === c.saleMode && (quoteKindsFor(a.role) as string[]).includes(x.kind)).length,
          bestQuote: (() => {
            const open = allQuotes.filter((x) => x.craneId === c.id && ["OPEN", "SENT"].includes(x.status) && x.kind === c.saleMode && (quoteKindsFor(a.role) as string[]).includes(x.kind)).sort((p, q2) => Number(q2.value) - Number(p.value))[0];
            if (!open) return null;
            const b = benchmarkFor(c, open.kind);
            return { buyer: open.buyer, value: Number(open.value), currency: open.currency, amount: n(open.amount), market: open.market, variance: seeMpp && b ? variancePct(Number(open.value), b) : null };
          })(),
          bids: allBids.filter((b) => b.craneId === c.id && (canSeeAllBids(a) || (bu && b.bu === a.buCode))).map((b) => ({
            id: b.id, bu: b.bu, interested: b.interested, currency: b.currency, rate: n(b.rate), rateInr: bu ? null : n(b.rateInr), months: b.months,
            startDate: b.startDate, customer: b.customer, yieldPct: bu ? null : n(b.yieldPct), status: b.status, note: b.note })),
          awardBu: awardedBu, awardReason: bu ? null : c.awardReason,
          claim: (() => { const cl = allClaims.filter((x) => x.craneId === c.id).sort((p, q2) => q2.id - p.id)[0]; return cl ? {
            customer: cl.customer, rate: Number(cl.rate), months: cl.months, expectedSoDate: cl.expectedSoDate, reason: cl.reason, conflict: cl.conflict,
            createdBy: cl.createdBy, dueDate: cl.dueDate, status: cl.status, kind: cl.kind, bu: cl.bu, currency: cl.currency, rateInr: n(cl.rateInr),
            startDate: cl.startDate, needsCso: cl.needsCso, cboDecision: cl.cboDecision, csoDecision: cl.csoDecision } : null; })(),
          claimed: c.claimId !== null || c.approvalKind === "CLAIM", retirementNo: c.retirementNo,
          routeReason: bu ? null : c.routeReason, soNo: c.soNo, transferNo: c.transferNo, rentalSoNo: c.rentalSoNo, scrapReason: bu ? null : c.scrapReason,
          serialNo: c.serialNo, registrationNo: bu ? null : c.registrationNo,
        };
      })(),
    });
  }
  return out;
}

export async function stageCounts(cycleId: number, a?: Actor) {
  const db = await getDb();
  const visible = [eq(cranes.cycleId, cycleId), ...((a && !canSeeInactive(a)) ? [eq(cranes.active, true)] : [])];
  const rows = await db.select({ stage: cranes.stage, outcome: cranes.outcome, n: sql<number>`count(*)::int` }).from(cranes)
    .where(and(...visible)).groupBy(cranes.stage, cranes.outcome);
  return rows.map((r) => ({ ...r, n: Number(r.n) }));
}

export async function craneDetail(a: Actor, id: number) {
  const db = await getDb();
  const [c] = await db.select().from(cranes).where(eq(cranes.id, id));
  if (!c) return null;
  const ex = await extras([id]);
  const awardedBu = ex.awarded.get(id) ?? null;
  if (!canViewCrane(a, c as unknown as CraneRow, awardedBu)) throw new AccessDenied();
  const s = await getSettings();
  const [cycle] = await db.select().from(cycles).where(eq(cycles.id, c.cycleId));
  const cr = c as unknown as CraneRow;
  const docs = ex.docs.get(id)!;
  const rep = ex.replies.get(id) ?? new Set<string>();

  const allBids = await db.select().from(bids).where(eq(bids.craneId, id)).orderBy(desc(bids.id));
  const visibleBids = canSeeAllBids(a) ? allBids : isBu(a) ? allBids.filter((b) => b.bu === a.buCode) : [];
  const allQuotes = canSeeQuotes(a) ? (await db.select().from(quotes).where(eq(quotes.craneId, id)).orderBy(desc(quotes.id))).filter((q) => (quoteKindsFor(a.role) as string[]).includes(q.kind)) : [];
  const fileList = await db.select().from(files).where(eq(files.craneId, id)).orderBy(desc(files.id));
  // Load chart from earlier cycles of the same crane is reused.
  const earlierCharts = await db.select({ f: files }).from(files).innerJoin(cranes, eq(files.craneId, cranes.id))
    .where(and(eq(cranes.equipmentId, c.equipmentId), eq(files.kind, "LOAD_CHART"), ne(cranes.id, id)));
  const visibleFiles = [...fileList, ...earlierCharts.map((x) => x.f)].filter((f) => {
    if (isBu(a)) return f.kind === "CATALOGUE" || f.kind === "LOAD_CHART";
    if (f.kind === "QUOTE") return canSeeQuotes(a) && allQuotes.some((q) => q.fileId === f.id);
    return true;
  });
  const claimAll = await db.select().from(claims).where(eq(claims.craneId, id)).orderBy(desc(claims.id));
  const claimRows = CLAIM_ROLES.includes(a.role) ? claimAll : isBu(a) ? claimAll.filter((x) => x.kind === "INTERNATIONAL" && x.bu === a.buCode) : [];
  const timeline = visibleHistory(a.role, await db.select().from(events).where(eq(events.craneId, id)).orderBy(desc(events.id)));
  // Previous decisions on the same bid (e.g. CSO rejected before) – shown to the decider.
  const history = timeline.filter((e) => /rejected|on hold/i.test(e.action)).slice(0, 5);
  const [row] = await listCranes(a, { ids: [id], view: "all" });

  let approval: null | { quote: typeof schema.quotes.$inferSelect; benchmark: number | null; variance: number | null; band: string; kind: string } = null;
  if (c.approvalKind === "SALE" && c.approvalQuoteId && canSeeQuotes(a)) {
    const q = allQuotes.find((x) => x.id === c.approvalQuoteId);
    if (q) {
    const benchmark = benchmarkFor(c, c.saleMode);
    const v = benchmark ? variancePct(Number(q.value), benchmark) : null;
    approval = { quote: q, benchmark: canSeeMpp(a) ? benchmark : null, variance: canSeeMpp(a) ? v : null, band: v === null ? "" : approverForVariance(v, s), kind: c.saleMode };
    }
  }

  return {
    crane: {
      ...c,
      mpp: canSeeMpp(a) ? c.mpp : null,
      scrapValueLakh: null,
      mrp: canSeeMpp(a) ? c.mrp : null, wdv: canSeeMpp(a) ? c.wdv : null, capCost: canSeeMpp(a) ? c.capCost : null,
      minScrap: canSeeMpp(a) || a.role === "SCM" ? c.minScrap : null, maxScrap: canSeeMpp(a) || a.role === "SCM" ? c.maxScrap : null,
      yieldPct: isBu(a) ? null : c.yieldPct,
      utilPct: isBu(a) ? null : c.utilPct,
      salesExpectedYieldPct: isBu(a) ? null : c.salesExpectedYieldPct,
      salesExpectedUtilPct: isBu(a) ? null : c.salesExpectedUtilPct,
    },
    cycle,
    sub: row?.sub ?? "", row,
    pending: pendingWith(cr, docs, rep),
    mine: isMyAction(a, cr, docs, rep),
    docs, bids: visibleBids, quotes: allQuotes, files: visibleFiles, claims: claimRows, timeline, history,
    awardedBu, replies: [...rep], offered: offeredTo(cr), approval, settings: s,
    buStake: allBids.some((b) => b.interested && b.status === "ACTIVE") || c.approvalKind === "AWARD",
    showMpp: canSeeMpp(a), showQuotes: canSeeQuotes(a), showBids: canSeeAllBids(a) || isBu(a), fullStatus: FULL_STATUS.includes(a.role),
  };
}

/** Lightweight badge count: evaluate the same access rules without building full crane rows. */
export async function inboxCount(a: Actor) {
  const db = await getDb();
  const cy = (await activeCycle())?.id ?? null;
  const conds = [];
  if (cy) conds.push(eq(cranes.cycleId, cy));
  conds.push(ne(cranes.stage, "CLOSED"));
  const rows = await db.select({
    id: cranes.id,
    stage: cranes.stage,
    rg: cranes.rg,
    active: cranes.active,
    salesMarketable: cranes.salesMarketable,
    maintDeployable: cranes.maintDeployable,
    offerBus: cranes.offerBus,
    lockedAt: cranes.lockedAt,
    saleMode: cranes.saleMode,
    approverRole: cranes.approverRole,
    claimId: cranes.claimId,
    awardBidId: cranes.awardBidId,
  }).from(cranes).where(and(...conds));
  const ex = await extras(rows.map((r) => r.id));
  let total = 0;
  for (const c of rows) {
    const row = c as unknown as CraneRow;
    const awardedBu = ex.awarded.get(c.id) ?? null;
    if (!canViewCrane(a, row, awardedBu)) continue;
    const docs = ex.docs.get(c.id);
    const replies = ex.replies.get(c.id) ?? new Set<string>();
    if (isMyAction(a, row, docs, replies)) total++;
  }
  return total;
}

export async function inboxCounts(a: Actor) {
  const rows = await listCranes(a, { view: "mine" });
  const byStage = new Map<string, number>();
  for (const r of rows) byStage.set(r.stage, (byStage.get(r.stage) ?? 0) + 1);
  return { total: rows.length, rows, byStage };
}

export async function dashboard(cycleId: number | null, a?: Actor) {
  const db = await getDb();
  const s = await getSettings();
  const rows = cycleId ? await db.select().from(cranes).where(eq(cranes.cycleId, cycleId)) : await db.select().from(cranes);
  const all = a && !canSeeInactive(a) ? rows.filter((c) => c.active) : rows;
  const ids = all.map((c) => c.id);
  const approved = ids.length ? await db.select().from(quotes).where(and(inArray(quotes.craneId, ids), eq(quotes.status, "APPROVED"))) : [];
  const realised = approved.reduce((sum, q) => sum + Number(q.value), 0);
  const benchmark = approved.reduce((sum, q) => {
    const c = all.find((x) => x.id === q.craneId)!;
    const b = benchmarkFor(c, q.kind) ?? 0;
    return sum + b;
  }, 0);
  const sla: Record<string, number> = { DOCUMENTS: s.documentsWindowDays, AWAITING_APPROVAL: s.approvalSlaDays, OFFERED: s.offerWindowDays, READY_TO_FINALISE: 3, IN_REVIEW: 7, FOR_SALE: 30, CLOSING: s.rentalSoDays };
  const today = todayIST();
  const overdue = all.filter((c) => c.stage !== "CLOSED" && daysBetween(new Date(c.stageSince).toISOString().slice(0, 10), today) > (sla[c.stage] ?? 30));
  const exceptions = all.filter((c) => c.stage === "DOCUMENTS" && c.nocStatus === "REJECTED");
  const byStage = STAGES.map((st) => ({ stage: st, n: all.filter((c) => c.stage === st).length }));
  const byOutcome = ["TRANSFERRED", "SOLD", "SCRAPPED", "RENTED", "KEPT", "NOT_IN_FIRM", "CARRIED_FORWARD"].map((o) => ({ outcome: o, n: all.filter((c) => c.outcome === o).length }));
  return { total: all.length, byStage, byOutcome, realised, benchmark, overdue, exceptions };
}

export async function cycleEvents(cycleId: number) {
  const db = await getDb();
  return db.select().from(events).where(and(eq(events.cycleId, cycleId), sql`${events.craneId} is null`)).orderBy(desc(events.id)).limit(30);
}

export async function listUsers() {
  const db = await getDb();
  const us = await db.select().from(schema.users).orderBy(schema.users.name);
  const rs = await db.select().from(schema.userRoles);
  return us.map((u) => ({ ...u, passwordHash: undefined, roles: rs.filter((r) => r.userId === u.id).map((r) => r.role) }));
}

export type Detail = NonNullable<Awaited<ReturnType<typeof craneDetail>>>;
export type CraneT = Crane;
