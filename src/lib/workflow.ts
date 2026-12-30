// Every state change in FIRM goes through this file. Each action checks: who you are, the crane's stage,
// the business rule, and then moves the crane with a guarded update (so double clicks / two people acting
// at once can't move it twice). Every action writes one line to the crane's timeline.
import { and, eq, inArray, ne, or, sql, desc } from "drizzle-orm";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { getDb, schema } from "@/db";
import type { Actor } from "./actor";
import { AccessDenied, RuleError } from "./actor";
import type { Role } from "./roles";
import { BUS, ROLES, buName, activeBus } from "./roles";
import { loadBus, invalidateBusCache } from "./bus";
import type { Stage, Outcome } from "./stages";
import { EXIT_OUTCOMES, OUTCOME_LABEL, STAGE_LABEL } from "./stages";
import { getSettings, DEFAULT_SETTINGS, CURRENCIES } from "./settings";
import {
  approverForVariance, awardNeedsCso, cleanText, isNotInFirm, monthlyYieldPct, proposeRoute, toInr, variancePct,
  SO_PATTERN, TRANSFER_PATTERN,
} from "./rules";
import { addDays, todayIST, inr, signedPct, fmtDate, quoteMoney } from "./format";
import { benchmarkFor, availableOn } from "./rules";
import { checkFile, storeBytes } from "./files";
import { mailErrorHint, sendWelcomeEmail, smtpConfig } from "./email";
import { hashResetToken, isResetToken, newResetToken, resetExpiry } from "./reset-token";
import { parseWorkbook, type ParsedRow } from "./importer";
import { offeredTo } from "./access";
import { notifyActions } from "./alerts";
import * as sap from "./sap";

type Crane = typeof schema.cranes.$inferSelect;
const { cranes, bids, quotes, claims, files, events, cycles } = schema;

// ---------- helpers ----------
const SYSTEM = (a: Actor): Actor => ({ ...a, id: 0, name: "FIRM (automatic)", role: "SYSTEM" as Role });
function needRole(a: Actor, ...roles: Role[]) {
  if (!roles.includes(a.role)) throw new AccessDenied(`Only ${roles.join(" / ")} can do this.`);
}
function needStage(c: Crane, ...stages: Stage[]) {
  if (!stages.includes(c.stage as Stage)) {
    throw new RuleError(`${c.equipmentId} is "${STAGE_LABEL[c.stage as Stage] ?? c.stage}" – this action isn't available now. Refresh the page.`);
  }
}
function needText(v: unknown, label: string, min = 1, max = 500): string {
  const s = cleanText(v, max);
  if (s.length < min) throw new RuleError(min > 1 ? `${label}: at least ${min} characters.` : `${label} is required.`);
  return s;
}
function needNumber(v: unknown, label: string, opts: { min?: number; max?: number; gt?: number; int?: boolean } = {}): number {
  const s = String(v ?? "").replace(/,/g, "").trim();
  const n = Number(s);
  if (s === "" || !Number.isFinite(n)) throw new RuleError(`${label} must be a number.`);
  if (opts.int && !Number.isInteger(n)) throw new RuleError(`${label} must be a whole number.`);
  if (opts.min !== undefined && n < opts.min) throw new RuleError(`${label} must be ${opts.min} or more.`);
  if (opts.max !== undefined && n > opts.max) throw new RuleError(`${label} must be ${opts.max} or less.`);
  if (opts.gt !== undefined && n <= opts.gt) throw new RuleError(`${label} must be more than ${opts.gt}.`);
  return n;
}
function needDate(v: unknown, label: string): string {
  const s = String(v ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s))) throw new RuleError(`${label} is required (date).`);
  return s;
}

async function loadCrane(id: number): Promise<Crane> {
  const db = await getDb();
  const [c] = await db.select().from(cranes).where(eq(cranes.id, id));
  if (!c) throw new RuleError("Crane not found.");
  return c;
}

async function log(c: { id: number; cycleId: number } | null, a: Actor, action: string, detail?: string, cycleId?: number) {
  const db = await getDb();
  await db.insert(events).values({
    craneId: c?.id ?? null, cycleId: c?.cycleId ?? cycleId ?? null, actorId: a.id, actorName: a.name,
    role: a.role, action, detail: detail ?? null,
  });
}

/** Guarded move: only succeeds if the crane is still in the stage we read. */
async function move(c: Crane, patch: Partial<Crane>, opts: { stage?: Stage } = {}) {
  const db = await getDb();
  const set: Record<string, unknown> = { ...patch, updatedAt: new Date(), version: c.version + 1 };
  if (opts.stage && opts.stage !== c.stage) { set.stage = opts.stage; set.stageSince = new Date(); }
  const res = await db.update(cranes).set(set)
    .where(and(eq(cranes.id, c.id), eq(cranes.stage, c.stage), eq(cranes.version, c.version)))
    .returning({ id: cranes.id });
  if (res.length === 0) throw new RuleError(`${c.equipmentId} was just changed by someone else. Refresh and try again.`);
}

async function docState(craneId: number) {
  const db = await getDb();
  const fs = await db.select({ kind: files.kind }).from(files).where(eq(files.craneId, craneId));
  const [c] = await db.select({ noc: cranes.nocStatus }).from(cranes).where(eq(cranes.id, craneId));
  return { catalogue: fs.some((f) => f.kind === "CATALOGUE"), rc: fs.some((f) => f.kind === "RC"), noc: c?.noc ?? null };
}

async function saveFile(craneId: number | null, kind: "LOAD_CHART" | "CATALOGUE" | "RC" | "NOC" | "QUOTE", f: { name: string; bytes: Buffer }, a: Actor) {
  const { ext, mime } = checkFile(kind, f.name, f.bytes);
  const storedAs = storeBytes(ext, f.bytes);
  const db = await getDb();
  const [row] = await db.insert(files).values({
    craneId, kind, name: cleanText(f.name, 120), mime, size: f.bytes.length, storedAs, uploadedBy: a.name,
  }).returning();
  return row;
}

// ---------- cycles ----------
export async function createCycle(a: Actor, input: { name: string; startDate: string; endDate: string }) {
  needRole(a, "FPNA");
  const name = needText(input.name, "Cycle name", 3, 80);
  const start = needDate(input.startDate, "Start date");
  const end = needDate(input.endDate, "End date");
  if (end < start) throw new RuleError("End date can't be before start date.");
  const db = await getDb();
  const open = await db.select().from(cycles).where(eq(cycles.status, "OPEN"));
  if (open.length) throw new RuleError(`"${open[0].name}" is still open. Close it before starting a new cycle.`);
  const ym = start.slice(0, 7);
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(cycles).where(sql`${cycles.code} like ${"FC-" + ym + "%"}`);
  const code = `FC-${ym}-${String(Number(n) + 1).padStart(2, "0")}`;
  const [cy] = await db.insert(cycles).values({ code, name, startDate: start, endDate: end, createdBy: a.id }).returning();
  await log(null, a, "Cycle created", `${code} · ${name} · ${fmtDate(start)} to ${fmtDate(end)}`, cy.id);
  return cy;
}

export async function closeCycle(a: Actor, cycleId: number) {
  needRole(a, "FPNA");
  const db = await getDb();
  const [cy] = await db.select().from(cycles).where(eq(cycles.id, cycleId));
  if (!cy || cy.status !== "OPEN") throw new RuleError("This cycle is not open.");
  const open = await db.select().from(cranes).where(and(eq(cranes.cycleId, cycleId), ne(cranes.stage, "CLOSED")));
  for (const c of open) {
    await db.update(cranes).set({ stage: "CLOSED", outcome: "CARRIED_FORWARD", stageSince: new Date(), updatedAt: new Date() }).where(eq(cranes.id, c.id));
    await log(c, a, "Carried forward", `Open at cycle close (was ${STAGE_LABEL[c.stage as Stage]})`);
  }
  await db.update(cycles).set({ status: "CLOSED", closedAt: new Date() }).where(eq(cycles.id, cycleId));
  await log(null, a, "Cycle closed", `${open.length} crane(s) carried forward`, cycleId);
  return open.length;
}

// ---------- import ----------
export async function previewImport(a: Actor, cycleId: number, file: { name: string; bytes: Buffer }) {
  needRole(a, "FPNA");
  const db = await getDb();
  const [cy] = await db.select().from(cycles).where(eq(cycles.id, cycleId));
  if (!cy || cy.status !== "OPEN") throw new RuleError("Cranes can only be added to an open cycle.");
  checkFile("FLEET", file.name, file.bytes);
  const s = await getSettings();
  const parsed = await parseWorkbook(file.bytes, s);
  if (parsed.fatal) throw new RuleError(parsed.fatal);
  const rows = parsed.rows;

  // Cross-check against everything already in FIRM.
  const ids = rows.map((r) => r.equipmentId).filter(Boolean);
  const existing = ids.length ? await db.select({
    equipmentId: cranes.equipmentId, cycleId: cranes.cycleId, outcome: cranes.outcome, stage: cranes.stage,
    serialNo: cranes.serialNo, registrationNo: cranes.registrationNo,
  }).from(cranes).where(inArray(cranes.equipmentId, ids)) : [];
  const serials = rows.map((r) => r.data?.serialNo).filter(Boolean) as string[];
  const regs = rows.map((r) => r.data?.registrationNo).filter(Boolean) as string[];
  const clash = serials.length || regs.length ? await db.select({ equipmentId: cranes.equipmentId, serialNo: cranes.serialNo, registrationNo: cranes.registrationNo })
    .from(cranes).where(or(serials.length ? inArray(cranes.serialNo, serials) : sql`false`, regs.length ? inArray(cranes.registrationNo, regs) : sql`false`)) : [];
  const cycleNames = new Map((await db.select().from(cycles)).map((c) => [c.id, c.name]));

  for (const r of rows) {
    if (!r.equipmentId) continue;
    for (const e of existing.filter((x) => x.equipmentId === r.equipmentId)) {
      if (e.cycleId === cycleId) r.errors.push("Already in this cycle.");
      else if (e.outcome && EXIT_OUTCOMES.includes(e.outcome as Outcome)) r.errors.push(`Already exited in ${cycleNames.get(e.cycleId)} (${OUTCOME_LABEL[e.outcome as Outcome]}).`);
      else if (e.stage !== "CLOSED") r.errors.push(`Still active in ${cycleNames.get(e.cycleId)}.`);
    }
    if (r.data?.serialNo) for (const x of clash.filter((x) => x.serialNo === r.data!.serialNo && x.equipmentId !== r.equipmentId)) r.errors.push(`Serial No. already belongs to ${x.equipmentId}.`);
    if (r.data?.registrationNo) for (const x of clash.filter((x) => x.registrationNo === r.data!.registrationNo && x.equipmentId !== r.equipmentId)) r.errors.push(`Registration No. already belongs to ${x.equipmentId}.`);
    r.errors = [...new Set(r.errors)];
    if (r.errors.length) r.data = null;
  }
  const token = crypto.randomUUID();
  await db.insert(schema.imports).values({ token, cycleId, fileName: cleanText(file.name, 120), payload: JSON.stringify(rows), createdBy: a.id });
  return { token, rows };
}

export async function getImport(a: Actor, token: string) {
  needRole(a, "FPNA");
  const db = await getDb();
  const [imp] = await db.select().from(schema.imports).where(eq(schema.imports.token, token));
  if (!imp) throw new RuleError("Upload not found. Upload the file again.");
  return { ...imp, rows: JSON.parse(imp.payload) as ParsedRow[] };
}

export async function commitImport(a: Actor, token: string) {
  needRole(a, "FPNA");
  const db = await getDb();
  const claimed = await db.update(schema.imports).set({ usedAt: new Date() })
    .where(and(eq(schema.imports.token, token), sql`${schema.imports.usedAt} is null`)).returning();
  if (claimed.length === 0) throw new RuleError("This upload was already imported.");
  const imp = claimed[0];
  const [cy] = await db.select().from(cycles).where(eq(cycles.id, imp.cycleId));
  if (!cy || cy.status !== "OPEN") throw new RuleError("The cycle is no longer open.");
  const rows = (JSON.parse(imp.payload) as ParsedRow[]).filter((r) => r.data && r.errors.length === 0);
  let inReview = 0;
  for (const r of rows) {
    const d = r.data!;
    try {
      const [c] = await db.insert(cranes).values({
        cycleId: imp.cycleId, equipmentId: d.equipmentId, make: d.make, model: d.model, craneType: d.craneType,
        capacityT: String(d.capacityT), configuration: d.configuration, serialNo: d.serialNo, registrationNo: d.registrationNo,
        yom: d.yom, yieldPct: String(d.yieldPct),
        mrp: d.mrp === null ? null : String(d.mrp), wdv: d.wdv === null ? null : String(d.wdv), capCost: d.capCost === null ? null : String(d.capCost),
        minScrap: d.minScrap === null ? null : String(d.minScrap), maxScrap: d.maxScrap === null ? null : String(d.maxScrap),
        utilPct: String(d.utilPct), sapStatus: d.sapStatus, active: d.active, soNumber: d.soNumber, soStart: d.soStart, soEnd: d.soEnd, availableFrom: d.availableFrom,
        mpp: d.mpp === null ? null : String(d.mpp), rg: d.rg, oldFleet: d.oldFleet,
        stage: "IN_REVIEW", outcome: null,
      }).returning();
      await log(c, a, "Added to cycle", `${d.active ? "" : "Inactive · "}${d.rg ? "RG" : "NRG"}${d.oldFleet ? " · Old Fleet" : ""} · age ${d.age}`);
      await notifyActions(c.id);
      inReview++;
    } catch {
      // unique (cycle, equipment) – skip silently, it was added meanwhile
    }
  }
  await log(null, a, "Cranes imported", `${inReview} from ${imp.fileName}`, imp.cycleId);
  // Young RG outcomes are decided only after Maintenance review.
  return { inReview, notInFirm: 0 };
}

// ---------- reviews ----------
const ROUTE_TEXT = { BU: "Offer to international BUs", SALE: "Sale / scrap", KEEP: "Retain in fleet" } as const;
export type Route = keyof typeof ROUTE_TEXT;
// BU and sale routes both collect documents before their next stage.
const stageFor = (r: Route): Stage => (r === "KEEP" ? "CLOSED" : "DOCUMENTS");

/** As soon as Sales (NRG only) and Maintenance are done, the route is applied automatically. FP&A can change it later with a reason. */
async function afterReview(c0: Crane, a: Actor) {
  const c = await loadCrane(c0.id);
  if (c.stage !== "IN_REVIEW" || c.active === false) return;
  const salesDone = c.rg || c.salesMarketable !== null;
  if (!salesDone || c.maintDeployable === null) return;
  const route = proposeRoute(c);
  const notInFirm = isNotInFirm(c);
  await move(c, {
    proposedRoute: route, route, routeReason: null,
    outcome: notInFirm ? "NOT_IN_FIRM" : route === "KEEP" ? "KEPT" : null,
  }, { stage: stageFor(route) });
  await log(c, SYSTEM(a), "Route set automatically",
    notInFirm ? `Not in FIRM – ${c.salesMarketable === true ? "Marketable and deployable" : "RG, not old, deployable"}` : `${ROUTE_TEXT[route]} – ${routeWhy(c)}`);
}
function routeWhy(c: Crane) {
  if (c.maintDeployable === false) return "Non-Deployable";
  if (c.oldFleet) return `Old Fleet (${new Date().getFullYear() - c.yom} y)`;
  if (!c.rg) return c.salesMarketable ? `NRG, Sales can rent it (${c.salesMonths} months)` : "NRG, not marketable";
  return "RG";
}

/** FP&A changes the route of a crane after the automatic routing (only while nothing irreversible has happened). */
export async function changeRoute(a: Actor, craneId: number, route: Route, reason: unknown) {
  needRole(a, "FPNA");
  if (!(route in ROUTE_TEXT)) throw new RuleError("Choose a route.");
  const c = await loadCrane(craneId);
  const r = needText(reason, "Reason for changing the route", 5);
  const db = await getDb();
  const [cy] = await db.select().from(cycles).where(eq(cycles.id, c.cycleId));
  if (cy?.status !== "OPEN") throw new RuleError("The cycle is closed.");
  const active = await db.select().from(bids).where(and(eq(bids.craneId, c.id), eq(bids.status, "ACTIVE"), eq(bids.interested, true)));
  const sent = await db.select().from(quotes).where(and(eq(quotes.craneId, c.id), eq(quotes.status, "SENT")));
  const ok = (c.stage === "OFFERED" && active.length === 0) || c.stage === "DOCUMENTS" || (c.stage === "FOR_SALE" && sent.length === 0) || (c.stage === "CLOSED" && c.outcome === "KEPT");
  if (!ok) throw new RuleError(c.stage === "OFFERED" ? "A BU has already bid. Strategy can decline the offer instead." : "The route can't be changed at this step.");
  if (c.route === route) throw new RuleError(`Already routed to ${ROUTE_TEXT[route]}.`);
  await move(c, {
    route, routeReason: r, outcome: route === "KEEP" ? "KEPT" : null, offerBus: route === "BU" ? null : c.offerBus, offerEnds: route === "BU" ? null : c.offerEnds,
  }, { stage: stageFor(route) });
  if (route !== "BU") await db.update(bids).set({ status: "CLOSED" }).where(and(eq(bids.craneId, c.id), eq(bids.status, "ACTIVE")));
  if (route !== "SALE") await db.update(quotes).set({ status: "CLOSED" }).where(and(eq(quotes.craneId, c.id), eq(quotes.status, "OPEN")));
  await log(c, a, "Route changed by FP&A", `${ROUTE_TEXT[(c.route ?? "BU") as Route]} → ${ROUTE_TEXT[route]} · ${r}`);
  if (route !== "KEEP") await afterDocs(c.id, a);
  await notifyActions(c.id);
}

export async function salesReview(a: Actor, craneId: number, input: { marketable: boolean; months?: unknown; expectedYieldPct?: unknown; expectedUtilPct?: unknown; note?: unknown }) {
  needRole(a, "SALES");
  const c = await loadCrane(craneId);
  needStage(c, "IN_REVIEW");
  if (c.rg) throw new RuleError("Sales reviews NRG cranes only.");
  if (c.active === false) throw new RuleError("Inactive cranes must be reviewed by Maintenance before Business Team review.");
  const changing = c.salesMarketable !== null;
  const note = cleanText(input.note, 300);
  if (changing && note.length < 5) throw new RuleError("You already reviewed this crane. Give a reason for the change.");
  const months = input.marketable ? needNumber(input.months, "Expected rental (months)", { min: 1, int: true }) : null;
  const expectedYieldPct = input.marketable ? needNumber(input.expectedYieldPct, "Expected yield (%)", { min: 0, max: 100 }) : null;
  const expectedUtilPct = input.marketable ? needNumber(input.expectedUtilPct, "Expected utilisation (%)", { min: 0, max: 100 }) : null;
  await move(c, {
    salesMarketable: input.marketable, salesMonths: months,
    salesExpectedYieldPct: expectedYieldPct === null ? null : String(expectedYieldPct),
    salesExpectedUtilPct: expectedUtilPct === null ? null : String(expectedUtilPct),
    salesNote: note || null, salesBy: a.name, salesAt: new Date(),
  });
  const detail = input.marketable
    ? `Marketable · ${months} months · expected yield ${expectedYieldPct}% · expected utilisation ${expectedUtilPct}%`
    : "Not marketable";
  await log(c, a, changing ? "Sales review changed" : "Sales review", detail + (note ? ` · ${note}` : ""));
  await afterReview(c, a);
  await notifyActions(craneId);
}

export async function salesBulkNotMarketable(a: Actor, ids: number[]) {
  needRole(a, "SALES");
  let n = 0;
  for (const id of ids) {
    const c = await loadCrane(id);
    if (c.stage === "IN_REVIEW" && !c.rg && c.salesMarketable === null) { await salesReview(a, id, { marketable: false }); n++; }
  }
  return n;
}

export const LOCATION_TYPES = ["Yard", "Site", "Workshop", "In transit"] as const;
export const WORKING_STATUS = ["Working", "Idle", "Breakdown", "Under maintenance"] as const;

export async function maintReview(a: Actor, craneId: number, input: {
  deployable: boolean; reason?: unknown; hours: unknown; km?: unknown; readingDate: unknown; location: unknown;
  state: unknown; locationType: unknown; workingStatus: unknown; loadChart?: { name: string; bytes: Buffer } | null; changeNote?: unknown;
}) {
  needRole(a, "MAINTENANCE");
  const c = await loadCrane(craneId);
  needStage(c, "IN_REVIEW");
  const changing = c.maintDeployable !== null;
  const activating = c.active === false;
  if (changing && cleanText(input.changeNote).length < 5) throw new RuleError("You already reviewed this crane. Give a reason for the change.");
  const reason = input.deployable ? null : needText(input.reason, "Reason for Non-Deployable", 5);
  const hours = needNumber(input.hours, "Hours (HMR)", { min: 0 });
  const isCrawler = /crawler/i.test(c.craneType);
  const km = isCrawler && (input.km === undefined || input.km === null || input.km === "") ? null : needNumber(input.km, "KM reading", { min: 0 });
  const readingDate = needDate(input.readingDate, "Reading date");
  if (readingDate > todayIST()) throw new RuleError("Reading date can't be in the future.");
  if (Number(readingDate.slice(0, 4)) < c.yom) throw new RuleError("Reading date is before the year of manufacture.");
  const location = needText(input.location, "Location", 2, 80);
  const state = needText(input.state, "State", 2, 40);
  const locationType = String(input.locationType ?? "");
  if (!(LOCATION_TYPES as readonly string[]).includes(locationType)) throw new RuleError("Choose a location type.");
  const workingStatus = String(input.workingStatus ?? "");
  if (!(WORKING_STATUS as readonly string[]).includes(workingStatus)) throw new RuleError("Choose a working status.");

  if (input.loadChart && input.loadChart.bytes.length) await saveFile(c.id, "LOAD_CHART", input.loadChart, a);

  await move(c, {
    maintDeployable: input.deployable, maintReason: reason, hours: String(hours), km: km === null ? null : String(km),
    readingDate, location, state, locationType, workingStatus, maintBy: a.name, maintAt: new Date(), active: true,
  });
  await log(c, a, changing ? "Maintenance review changed" : "Maintenance review",
    `${input.deployable ? "Deployable" : "Non-Deployable – " + reason} · ${hours} h${km !== null ? ` · ${km} km` : ""} · ${location}`
      + (activating ? " · Activated after Maintenance review" : "") + (changing ? ` · ${cleanText(input.changeNote)}` : ""));
  await afterReview(c, a);
  await notifyActions(craneId);
}

/** Maintenance can attach load charts ahead of the review (e.g. bulk upload by file name). Kept for future cycles. */
export async function addLoadChart(a: Actor, craneId: number, f: { name: string; bytes: Buffer }) {
  needRole(a, "MAINTENANCE");
  const c = await loadCrane(craneId);
  if (c.stage === "CLOSED") throw new RuleError("This crane is closed.");
  if (!f.bytes.length) throw new RuleError("Empty file.");
  await saveFile(c.id, "LOAD_CHART", f, a);
  await log(c, a, "Load chart added", f.name);
}

// ---------- BU offer ----------
export async function offerToBus(a: Actor, craneId: number, bus: string[], windowDays?: number) {
  needRole(a, "STRATEGY");
  const c = await loadCrane(craneId);
  needStage(c, "OFFERED");
  const valid = bus.filter((b) => activeBus().some((x) => x.code === b));
  if (valid.length === 0) throw new RuleError("Choose at least one BU.");
  const already = offeredTo(c);
  const all = [...new Set([...already, ...valid])];
  const s = await getSettings();
  const days = windowDays && windowDays > 0 ? Math.min(windowDays, 90) : s.offerWindowDays;
  const ends = c.offerEnds && already.length ? c.offerEnds : addDays(todayIST(), days);
  await move(c, { offerBus: all.join(","), offerEnds: ends });
  const added = all.filter((b) => !already.includes(b));
  await log(c, a, already.length ? "BUs added to offer" : "Offered to BUs", `${added.map(buName).join(", ")} · replies by ${fmtDate(ends)}`);
  await notifyActions(craneId);
}

export async function declineOffer(a: Actor, craneId: number, reason: unknown) {
  needRole(a, "STRATEGY");
  const c = await loadCrane(craneId);
  needStage(c, "OFFERED");
  const r = needText(reason, "Reason", 5);
  const db = await getDb();
  await move(c, { route: "SALE", routeReason: r, awardBidId: null }, { stage: "DOCUMENTS" });
  await db.update(bids).set({ status: "CLOSED" }).where(and(eq(bids.craneId, c.id), eq(bids.status, "ACTIVE")));
  await log(c, a, "Not offered / declined by Strategy", `${r} → Sale route`);
  await afterDocs(craneId, a);
  await notifyActions(craneId);
}

export async function submitBid(a: Actor, craneId: number, input: {
  interested: boolean; currency?: unknown; rate?: unknown; months?: unknown; startDate?: unknown; customer?: unknown; note?: unknown;
}) {
  needRole(a, "BU");
  if (!a.buCode) throw new AccessDenied("Your account isn't linked to a BU.");
  const c = await loadCrane(craneId);
  if (!offeredTo(c).includes(a.buCode)) throw new AccessDenied("This crane wasn't offered to your BU.");
  needStage(c, "OFFERED");
  if (c.offerEnds && c.offerEnds < todayIST()) throw new RuleError("The offer window has closed.");
  const s = await getSettings();
  const db = await getDb();
  let row: typeof schema.bids.$inferInsert = { craneId, bu: a.buCode, interested: input.interested, createdBy: a.name };
  if (input.interested) {
    const currency = String(input.currency ?? "");
    if (!(CURRENCIES as readonly string[]).includes(currency)) throw new RuleError("Choose a currency.");
    const rate = needNumber(input.rate, "Monthly rate", { gt: 0 });
    const months = needNumber(input.months, "Duration (months)", { min: 1, int: true });
    const start = needDate(input.startDate, "Earliest start");
    const avail = availableOn(c);
    const earliest = [todayIST(), avail ?? ""].sort().pop()!;
    if (start < earliest) throw new RuleError(`Earliest start can't be before ${fmtDate(earliest)}${avail && earliest === avail ? " (crane available from then)" : ""}.`);
    const customer = needText(input.customer, "Customer / project", 2, 120);
    const rateInr = toInr(rate, currency, s);
    const y = monthlyYieldPct(rateInr, c.mpp ? Number(c.mpp) : null);
    row = { ...row, currency, rate: String(rate), rateInr: String(rateInr), months, startDate: start, customer,
      country: BUS.find((b) => b.code === a.buCode)!.country, yieldPct: y === null ? null : String(y), note: cleanText(input.note, 300) || null };
  } else {
    row.note = needText(input.note, "Reason for not interested", 3);
  }
  await db.update(bids).set({ status: "REPLACED" }).where(and(eq(bids.craneId, craneId), eq(bids.bu, a.buCode), eq(bids.status, "ACTIVE")));
  await db.insert(bids).values(row);
  await log(c, a, input.interested ? "BU bid" : "BU not interested",
    input.interested ? `${buName(a.buCode)} · ${row.currency} ${Number(row.rate).toLocaleString("en-IN")}/month (${inr(row.rateInr as string)}) · ${row.months} months` : `${buName(a.buCode)} · ${row.note}`);

  // Everyone said no -> apply the sale route; completed documents move it forward.
  const active = await db.select().from(bids).where(and(eq(bids.craneId, craneId), eq(bids.status, "ACTIVE")));
  const invited = offeredTo(c);
  const replied = new Set(active.map((b) => b.bu));
  if (invited.every((b) => replied.has(b)) && active.every((b) => !b.interested)) {
    const fresh = await loadCrane(craneId);
    await move(fresh, { route: "SALE", routeReason: "No BU interested" }, { stage: "DOCUMENTS" });
    await db.update(bids).set({ status: "CLOSED" }).where(and(eq(bids.craneId, craneId), eq(bids.status, "ACTIVE")));
    await log(c, SYSTEM(a), "No BU interested", "All invited BUs declined → Sale route");
    await afterDocs(craneId, a);
  }
  await notifyActions(craneId);
}

export async function awardBid(a: Actor, craneId: number, bidId: number, reason: unknown) {
  needRole(a, "STRATEGY");
  const c = await loadCrane(craneId);
  needStage(c, "OFFERED");
  const r = needText(reason, "Reason for the award", 10);
  const db = await getDb();
  const active = await db.select().from(bids).where(and(eq(bids.craneId, craneId), eq(bids.status, "ACTIVE"), eq(bids.interested, true)));
  const bid = active.find((b) => b.id === bidId);
  if (!bid) throw new RuleError("That bid can't be awarded (it was rejected, replaced or withdrawn). Pick an active bid.");
  if (!bid.rate || !bid.months || !bid.startDate || !bid.customer) throw new RuleError("This bid has no complete terms.");
  const s = await getSettings();
  const yields = active.map((b) => (b.yieldPct === null ? null : Number(b.yieldPct))).filter((x): x is number => x !== null);
  const best = yields.length ? Math.max(...yields) : null;
  const needsCso = awardNeedsCso(bid.yieldPct === null ? null : Number(bid.yieldPct), best, s);
  if (needsCso) {
    await move(c, { awardBidId: bid.id, awardReason: r, approverRole: "CSO", approvalKind: "AWARD", csoComment: null }, { stage: "AWAITING_APPROVAL" });
    await log(c, a, "Award proposed – CSO approval needed", `${buName(bid.bu)} · ${r}`);
  } else {
    await move(c, { awardBidId: bid.id, awardReason: r }, { stage: "CLOSING" });
    await db.update(bids).set({ status: "AWARDED" }).where(eq(bids.id, bid.id));
    await log(c, a, "Awarded", `${buName(bid.bu)} · ${r} (best bid, above yield threshold – no CSO step)`);
  }
  await notifyActions(craneId);
}

export async function csoDecide(a: Actor, craneId: number, approve: boolean, comment?: unknown) {
  needRole(a, "CSO");
  const c = await loadCrane(craneId);
  needStage(c, "AWAITING_APPROVAL");
  if (c.approvalKind === "CLAIM") {
    await decideClaim(a, c, approve, comment);
    await notifyActions(craneId);
    return;
  }
  if (c.approvalKind !== "AWARD" || !c.awardBidId) throw new RuleError("No BU award is waiting for CSO.");
  const db = await getDb();
  const [bid] = await db.select().from(bids).where(eq(bids.id, c.awardBidId));
  if (approve) {
    const note = cleanText(comment, 300);
    await move(c, { approverRole: null, approvalKind: null, csoComment: note || null }, { stage: "CLOSING" });
    await db.update(bids).set({ status: "AWARDED" }).where(eq(bids.id, c.awardBidId));
    await log(c, a, "CSO approved award", `${buName(bid?.bu)}${note ? " · " + note : ""}`);
  } else {
    const r = needText(comment, "Reason for rejecting", 5);
    await move(c, { approverRole: null, approvalKind: null, awardBidId: null, csoComment: r }, { stage: "OFFERED" });
    await db.update(bids).set({ status: "REJECTED_BY_CSO" }).where(eq(bids.id, c.awardBidId));
    await log(c, a, "CSO rejected award", `${buName(bid?.bu)} · ${r}. The BU can send a revised bid.`);
  }
  await notifyActions(craneId);
}

export async function recordTransfer(a: Actor, craneId: number, transferNo: unknown) {
  needRole(a, "STRATEGY");
  const c = await loadCrane(craneId);
  needStage(c, "CLOSING");
  if (!c.awardBidId || c.claimId) throw new RuleError("This crane isn't awaiting a BU transfer.");
  { const av = availableOn(c); if (av && todayIST() < av) throw new RuleError(`Crane is available from ${fmtDate(av)}. Transfer is possible from that date.`); }
  const no = String(transferNo ?? "").trim().toUpperCase();
  if (!TRANSFER_PATTERN.test(no)) throw new RuleError("Transfer no. must look like AT-2026-0001.");
  const db = await getDb();
  const dup = await db.select({ id: cranes.id }).from(cranes).where(eq(cranes.transferNo, no));
  if (dup.length) throw new RuleError(`${no} is already used on another crane.`);
  await move(c, { transferNo: no, outcome: "TRANSFERRED", lockedAt: new Date() }, { stage: "CLOSED" });
  await db.update(bids).set({ status: "CLOSED" }).where(and(eq(bids.craneId, c.id), eq(bids.status, "ACTIVE")));
  await log(c, a, "Transferred to BU", no);
  await notifyActions(craneId);
}

// ---------- documents ----------
async function afterDocs(id: number, a: Actor) {
  const c = await loadCrane(id);
  if (c.stage !== "DOCUMENTS") return;
  const d = await docState(id);
  if (d.catalogue && d.rc && d.noc === "APPROVED") {
    const nextStage: Stage = c.route === "BU" ? "OFFERED" : "FOR_SALE";
    await move(c, {}, { stage: nextStage });
    await log(c, SYSTEM(a), "Documents complete", `Catalogue, RC and NOC done → ${nextStage === "OFFERED" ? "Strategy / BU offer" : "For sale"}`);
  }
}

export async function addCatalogue(a: Actor, craneId: number, fl: { name: string; bytes: Buffer }[]) {
  needRole(a, "MARKETING");
  const c = await loadCrane(craneId);
  needStage(c, "DOCUMENTS", "FOR_SALE");
  const real = fl.filter((f) => f.bytes.length);
  if (real.length === 0) throw new RuleError("Attach at least one photo or spec sheet.");
  for (const f of real) checkFile("CATALOGUE", f.name, f.bytes); // check all before saving any
  for (const f of real) await saveFile(c.id, "CATALOGUE", f, a);
  await log(c, a, "Catalogue added", real.map((f) => f.name).join(", "));
  await afterDocs(craneId, a);
  await notifyActions(craneId);
}

export async function addRc(a: Actor, craneId: number, f: { name: string; bytes: Buffer }) {
  needRole(a, "INSURANCE");
  const c = await loadCrane(craneId);
  needStage(c, "DOCUMENTS");
  if (!f.bytes.length) throw new RuleError("Attach the RC.");
  await saveFile(c.id, "RC", f, a);
  await log(c, a, "RC uploaded", f.name);
  await afterDocs(craneId, a);
  await notifyActions(craneId);
}

export interface NocDecisionInput {
  hypothecated?: string;
  nocFile?: { name: string; bytes: Buffer } | null;
}

export async function addNoc(a: Actor, craneId: number, f: { name: string; bytes: Buffer }) {
  needRole(a, "TREASURY");
  const c = await loadCrane(craneId);
  needStage(c, "DOCUMENTS");
  if (!f.bytes.length) throw new RuleError("Attach the NOC document.");
  await saveFile(c.id, "NOC", f, a);
  await log(c, a, "NOC uploaded", f.name);
}

export async function nocDecide(a: Actor, craneId: number, approve: boolean, comment?: unknown, input?: NocDecisionInput) {
  needRole(a, "TREASURY");
  const c = await loadCrane(craneId);
  needStage(c, "DOCUMENTS");
  const hypothecated = input?.hypothecated ?? "no";
  if (input && !input.hypothecated) throw new RuleError("Select whether the crane is hypothecated.");
  if (hypothecated !== "yes" && hypothecated !== "no") throw new RuleError("Select whether the crane is hypothecated: yes or no.");
  const nocFile = input?.nocFile ?? null;
  if (nocFile) checkFile("NOC", nocFile.name, nocFile.bytes);
  if (approve && c.nocStatus !== "APPROVED" && hypothecated === "yes" && !nocFile) {
    const db = await getDb();
    const [existing] = await db.select({ id: files.id }).from(files)
      .where(and(eq(files.craneId, c.id), eq(files.kind, "NOC")))
      .orderBy(desc(files.id)).limit(1);
    if (!existing) throw new RuleError("Upload the NOC document before issuing NOC for a hypothecated crane.");
  }
  const hypDetail = input ? `Hypothecated: ${hypothecated}` : "";
  if (approve) {
    if (c.nocStatus === "APPROVED") return;
    if (nocFile) await saveFile(c.id, "NOC", nocFile, a);
    await move(c, { nocStatus: "APPROVED", nocComment: cleanText(comment, 300) || null });
    await log(c, a, "NOC approved", [cleanText(comment, 300), hypDetail].filter(Boolean).join(" · ") || undefined);
    await afterDocs(craneId, a);
  } else {
    const r = needText(comment, "Reason (what must be cleared)", 5);
    if (nocFile) await saveFile(c.id, "NOC", nocFile, a);
    await move(c, { nocStatus: "REJECTED", nocComment: r });
    await log(c, a, "NOC on hold", `${r}${hypDetail ? ` · ${hypDetail}` : ""}. Treasury approves once cleared; FP&A sees it in Exceptions.`);
  }
  await notifyActions(craneId);
}

export async function nocBulkApprove(a: Actor, ids: number[], inputs: Record<number, NocDecisionInput> = {}) {
  needRole(a, "TREASURY");
  let n = 0;
  for (const id of ids) {
    const c = await loadCrane(id);
    if (c.stage === "DOCUMENTS" && c.nocStatus !== "APPROVED") {
      const input = inputs[id];
      if (!input) throw new RuleError(`Select whether ${c.equipmentId} is hypothecated before issuing NOC.`);
      await nocDecide(a, id, true, undefined, input);
      n++;
    }
  }
  return n;
}

// ---------- sale / scrap ----------
/** Crane Sales sells cranes; SCM handles scrap only. */
export const sellerFor = (c: { saleMode: string }): Role => (c.saleMode === "SCRAP" ? "SCM" : "CRANE_SALES");
function needSeller(a: Actor, c: Crane) {
  const who = sellerFor(c);
  if (a.role !== who) throw new AccessDenied(c.saleMode === "SCRAP" ? "Scrap is handled by SCM." : "Crane sales are handled by the Crane Sales team.");
}

export async function addQuote(a: Actor, craneId: number, input: { buyer: unknown; market: unknown; value: unknown; quoteDate: unknown; currency?: unknown; file?: { name: string; bytes: Buffer } | null }) {
  const c = await loadCrane(craneId);
  needSeller(a, c);
  needStage(c, "FOR_SALE");
  const buyer = needText(input.buyer, "Buyer", 2, 120);
  const market = String(input.market ?? "");
  if (!["Domestic", "International"].includes(market)) throw new RuleError("Choose Domestic or International.");
  const currency = String(input.currency ?? "").trim().toUpperCase() || "INR";
  if (market === "Domestic" && currency !== "INR") throw new RuleError("Domestic quotes are in ₹. Choose INR, or set Market to International.");
  if (!(CURRENCIES as readonly string[]).includes(currency)) throw new RuleError(`Choose a currency (${CURRENCIES.join(", ")}).`);
  const amount = needNumber(input.value, currency === "INR" ? "Quoted value (₹)" : `Quoted value (${currency})`, { gt: 0 });
  const quoteDate = needDate(input.quoteDate, "Quote date");
  if (quoteDate > todayIST()) throw new RuleError("Quote date can't be in the future.");
  const s = await getSettings();
  const fx = currency === "INR" ? 1 : (s as unknown as Record<string, number>)["fx_" + currency];
  if (!fx) throw new RuleError(`No FX rate for ${currency}. Ask the administrator to add it in Settings.`);
  const value = Math.round(currency === "INR" ? amount : toInr(amount, currency, s));
  let fileId: number | null = null;
  if (input.file && input.file.bytes.length) fileId = (await saveFile(c.id, "QUOTE", input.file, a)).id;
  const db = await getDb();
  const [q] = await db.insert(quotes).values({ craneId, kind: c.saleMode, buyer, market, value: String(value), currency,
    amount: currency === "INR" ? null : String(amount), fxRate: currency === "INR" ? null : String(fx), quoteDate, fileId, createdBy: a.name }).returning();
  await log(c, a, c.saleMode === "SCRAP" ? "Scrap quote added" : "Quote added",
    `${buyer} · ${market} · ${quoteMoney(q)}${currency === "INR" ? "" : ` at ₹${fx}/${currency}`}`);
  return q;
}

export async function moveToScrap(a: Actor, craneId: number, reason: unknown) {
  needRole(a, "CRANE_SALES");
  const c = await loadCrane(craneId);
  needStage(c, "FOR_SALE");
  if (c.saleMode === "SCRAP") throw new RuleError("Already in scrap.");
  const r = needText(reason, "Why scrap (e.g. no buyer since …)", 10);
  const db = await getDb();
  await move(c, { saleMode: "SCRAP", scrapReason: r });
  await db.update(quotes).set({ status: "CLOSED" }).where(and(eq(quotes.craneId, c.id), eq(quotes.status, "OPEN")));
  await log(c, a, "Moved to scrap", `${r} → SCM`);
  await notifyActions(craneId);
}

export async function sendForApproval(a: Actor, craneId: number, quoteId: number, waiver?: unknown) {
  const c = await loadCrane(craneId);
  needSeller(a, c);
  needStage(c, "FOR_SALE");
  const db = await getDb();
  const open = await db.select().from(quotes).where(and(eq(quotes.craneId, craneId), eq(quotes.kind, c.saleMode), eq(quotes.status, "OPEN")));
  const q = open.find((x) => x.id === quoteId);
  if (!q) throw new RuleError("Pick an open quote. Rejected quotes can't be sent again – add a new one.");
  const benchmark = benchmarkFor(c, c.saleMode);
  if (!benchmark) throw new RuleError(c.saleMode === "SCRAP" ? "No Max scrap value on record. FP&A must add it first." : "No MPP or MRP on record. FP&A must add one first.");
  const s = await getSettings();
  const w = cleanText(waiver, 300);
  if (open.length < s.minQuotes && w.length < 10) throw new RuleError(`Only ${open.length} quote(s). Add more, or write why (waiver).`);
  const v = variancePct(Number(q.value), benchmark);
  const approver = approverForVariance(v, s);
  await move(c, { approvalQuoteId: q.id, approverRole: approver, approvalKind: "SALE" }, { stage: "AWAITING_APPROVAL" });
  await db.update(quotes).set({ status: "SENT", waiver: w || null }).where(eq(quotes.id, q.id));
  await log(c, a, "Sent for approval", `${q.buyer} · ${quoteMoney(q)} · ${signedPct(v)} vs ${c.saleMode === "SCRAP" ? "Max scrap value" : "higher of MPP and MRP"} ${inr(benchmark)} → ${approver === "SCM_HEAD" ? "SCM Head" : approver}`);
  await notifyActions(craneId);
}

export async function priceDecide(a: Actor, craneId: number, approve: boolean, comment?: unknown) {
  const c = await loadCrane(craneId);
  needStage(c, "AWAITING_APPROVAL");
  if (c.approvalKind !== "SALE" || !c.approvalQuoteId) throw new RuleError("No price is waiting for approval.");
  if (a.role !== c.approverRole) throw new AccessDenied(`This price is for ${c.approverRole === "SCM_HEAD" ? "SCM Head" : c.approverRole} to approve.`);
  const db = await getDb();
  const [q] = await db.select().from(quotes).where(eq(quotes.id, c.approvalQuoteId));
  if (approve) {
    await move(c, { approverRole: null, approvalKind: null }, { stage: "CLOSING" });
    await db.update(quotes).set({ status: "APPROVED" }).where(eq(quotes.id, q.id));
    await db.update(quotes).set({ status: "CLOSED" }).where(and(eq(quotes.craneId, c.id), inArray(quotes.status, ["OPEN"])));
    await log(c, a, `${c.saleMode === "SCRAP" ? "Scrap" : "Sale"} price approved`, `${q.buyer} · ${quoteMoney(q)}${cleanText(comment) ? " · " + cleanText(comment, 300) : ""}`);
  } else {
    const r = needText(comment, "Reason for rejecting", 5);
    await move(c, { approverRole: null, approvalKind: null, approvalQuoteId: null }, { stage: "FOR_SALE" });
    await db.update(quotes).set({ status: "REJECTED", rejectReason: r, rejectedBy: a.role }).where(eq(quotes.id, q.id));
    await log(c, a, "Price rejected", `${q.buyer} · ${quoteMoney(q)} · ${r}`);
  }
  await notifyActions(craneId);
}

/** Records the SAP asset retirement document for an approved sale / scrap and closes the crane. */
export async function recordRetirement(a: Actor, craneId: number, docNo: unknown) {
  const c = await loadCrane(craneId);
  needSeller(a, c);
  needStage(c, "CLOSING");
  if (c.awardBidId || c.claimId || !c.approvalQuoteId) throw new RuleError("No approved sale or scrap is waiting for retirement.");
  const no = String(docNo ?? "").trim().toUpperCase();
  if (!/^AR-[A-Z0-9][A-Z0-9-]{2,29}$/.test(no)) throw new RuleError("Retirement document must look like AR-2026-00012.");
  const db = await getDb();
  if ((await db.select({ id: cranes.id }).from(cranes).where(eq(cranes.retirementNo, no))).length) throw new RuleError(`${no} is already used on another crane.`);
  await move(c, { retirementNo: no, outcome: c.saleMode === "SCRAP" ? "SCRAPPED" : "SOLD", lockedAt: new Date() }, { stage: "CLOSED" });
  await log(c, a, c.saleMode === "SCRAP" ? "Scrapped – asset retired in SAP" : "Sold – asset retired in SAP", no);
  await notifyActions(craneId);
}

async function uniqueSo(v: unknown): Promise<string> {
  const no = String(v ?? "").trim().toUpperCase();
  if (!SO_PATTERN.test(no)) throw new RuleError("SO number must look like SO-2026-0142.");
  const db = await getDb();
  const dup = await db.select({ id: cranes.id }).from(cranes).where(or(eq(cranes.soNo, no), eq(cranes.rentalSoNo, no)));
  if (dup.length) throw new RuleError(`${no} is already used on another crane.`);
  return no;
}

// ---------- claim-back ----------
export const CLAIMABLE: Stage[] = ["OFFERED", "DOCUMENTS", "FOR_SALE", "AWAITING_APPROVAL"];

export async function claimBack(a: Actor, craneId: number, input: { customer: unknown; rate: unknown; months: unknown; expectedSoDate: unknown; reason: unknown }) {
  needRole(a, "SALES");
  const c = await loadCrane(craneId);
  needStage(c, ...CLAIMABLE);
  if (c.approvalKind === "CLAIM" || c.claimId) throw new RuleError("A claim-back is already open on this crane.");
  if (c.lockedAt) throw new RuleError("This crane is locked.");
  const customer = needText(input.customer, "Customer", 2, 120);
  const rate = needNumber(input.rate, "Monthly rate (₹)", { gt: 0 });
  const months = needNumber(input.months, "Duration (months)", { min: 1, int: true });
  const exp = needDate(input.expectedSoDate, "Expected SO date");
  if (exp < todayIST()) throw new RuleError("Expected SO date can't be in the past.");
  const reason = needText(input.reason, "Reason", 10);
  const db = await getDb();
  const liveBids = await db.select().from(bids).where(and(eq(bids.craneId, c.id), eq(bids.status, "ACTIVE"), eq(bids.interested, true)));
  const sent = await db.select().from(quotes).where(and(eq(quotes.craneId, c.id), eq(quotes.status, "SENT")));
  const conflict = [
    ...liveBids.map((b) => `${buName(b.bu)} bid ${b.currency} ${Number(b.rate).toLocaleString("en-IN")}/month (${inr(b.rateInr)})`),
    ...sent.map((q) => `Sale quote ${q.buyer} ${quoteMoney(q)} waiting for approval`),
  ].join("; ") || null;
  // A live BU bid or a BU award waiting for the CSO means the international side has a stake → CBO and CSO decide jointly.
  const needsCso = liveBids.length > 0 || c.approvalKind === "AWARD";
  const [cl] = await db.insert(claims).values({
    craneId, kind: "DOMESTIC", customer, rate: String(rate), rateInr: String(rate), months, expectedSoDate: exp, reason, conflict, needsCso,
    fromStage: c.stage, fromApproverRole: c.approverRole, fromApprovalKind: c.approvalKind, createdBy: a.name,
  }).returning();
  await move(c, { approverRole: needsCso ? "CBO,CSO" : "CBO", approvalKind: "CLAIM" }, { stage: "AWAITING_APPROVAL" });
  await log(c, a, "Claim-back requested", `${customer} · ${inr(rate)}/month · ${months} months` + (conflict ? ` · Competes with: ${conflict}` : "") + (needsCso ? " · Needs CBO and CSO (BU bid involved)" : ""));
  await notifyActions(craneId);
  return cl;
}

/** Stages where a BU (or Strategy for a BU) can claim a crane back. During "BU offer" the BU simply bids. */
export const INTL_CLAIMABLE: Stage[] = ["DOCUMENTS", "FOR_SALE", "AWAITING_APPROVAL"];

/** International claim-back: a BU wants a crane that is on its way to sale or scrap. CSO decides; approved → transfer to that BU. */
export async function intlClaimBack(a: Actor, craneId: number, input: { bu?: unknown; currency: unknown; rate: unknown; months: unknown; startDate: unknown; customer: unknown; reason: unknown }) {
  needRole(a, "BU", "STRATEGY");
  const c = await loadCrane(craneId);
  needStage(c, ...INTL_CLAIMABLE);
  if (c.approvalKind === "CLAIM" || c.claimId) throw new RuleError("A claim-back is already open on this crane.");
  if (c.lockedAt) throw new RuleError("This crane is locked.");
  const bu = a.role === "BU" ? a.buCode! : String(input.bu ?? "");
  const b = activeBus().find((x) => x.code === bu);
  if (!b) throw new RuleError("Choose which BU (an active one).");
  if (a.role === "BU" && !offeredTo(c).includes(bu)) throw new RuleError("Your BU can claim back only cranes that were offered to it. Ask Strategy to raise it.");
  const s = await getSettings();
  const currency = String(input.currency ?? "");
  if (!(CURRENCIES as readonly string[]).includes(currency)) throw new RuleError("Choose a currency.");
  const rate = needNumber(input.rate, "Monthly rate", { gt: 0 });
  const months = needNumber(input.months, "Duration (months)", { min: 1, int: true });
  const start = needDate(input.startDate, "Earliest start");
  const avail = availableOn(c);
  const earliest = [todayIST(), avail ?? ""].sort().pop()!;
  if (start < earliest) throw new RuleError(`Earliest start can't be before ${fmtDate(earliest)}${avail && earliest === avail ? " (crane available from then)" : ""}.`);
  const customer = needText(input.customer, "Customer / project", 2, 120);
  const reason = needText(input.reason, "Reason", 10);
  const rateInr = toInr(rate, currency, s);
  const db = await getDb();
  const sent = await db.select().from(quotes).where(and(eq(quotes.craneId, c.id), eq(quotes.status, "SENT")));
  const conflict = sent.map((q) => `${q.kind === "SCRAP" ? "Scrap" : "Sale"} quote ${q.buyer} ${quoteMoney(q)} waiting for approval`).join("; ") || null;
  const [cl] = await db.insert(claims).values({
    craneId, kind: "INTERNATIONAL", bu, currency, customer, rate: String(rate), rateInr: String(Math.round(rateInr)), months, startDate: start, expectedSoDate: start, reason, conflict,
    fromStage: c.stage, fromApproverRole: c.approverRole, fromApprovalKind: c.approvalKind, createdBy: a.name,
  }).returning();
  await move(c, { approverRole: "CSO", approvalKind: "CLAIM" }, { stage: "AWAITING_APPROVAL" });
  await log(c, a, "International claim-back requested", `${buName(bu)} · ${currency} ${rate.toLocaleString("en-IN")}/month (${inr(rateInr)}) · ${months} months · ${customer}` + (conflict ? ` · Competes with: ${conflict}` : ""));
  await notifyActions(craneId);
  return cl;
}

/** Remaining approvers of a crane waiting for a decision ("CBO,CSO" → both). */
export const approversOf = (c: { approverRole: string | null }) => (c.approverRole ? c.approverRole.split(",") as Role[] : []);

/** CBO or CSO decides a claim-back. Joint claims need both; either rejecting ends it. */
async function decideClaim(a: Actor, c: Crane, approve: boolean, comment?: unknown) {
  const who = a.role as "CBO" | "CSO";
  if (!approversOf(c).includes(who)) throw new RuleError(`This claim-back isn't waiting for ${who}.`);
  const db = await getDb();
  const [cl] = await db.select().from(claims).where(and(eq(claims.craneId, c.id), eq(claims.status, "PENDING"))).orderBy(desc(claims.id));
  if (!cl) throw new RuleError("Claim not found.");
  const label = cl.kind === "INTERNATIONAL" ? "International claim-back" : "Claim-back";
  const decisionCol = who === "CBO" ? { cboDecision: approve ? "APPROVED" : "REJECTED" } : { csoDecision: approve ? "APPROVED" : "REJECTED" };
  if (!approve) {
    const r = needText(comment, "Reason for rejecting", 5);
    await db.update(claims).set({ ...decisionCol, status: "REJECTED", decidedBy: a.name, decisionComment: r }).where(eq(claims.id, cl.id));
    await move(c, { approverRole: cl.fromApproverRole, approvalKind: cl.fromApprovalKind }, { stage: cl.fromStage as Stage });
    await log(c, a, `${label} rejected`, `${who}: ${r} · back to ${STAGE_LABEL[cl.fromStage as Stage]}`);
    return;
  }
  const note = cleanText(comment, 300);
  const remaining = approversOf(c).filter((r) => r !== who);
  if (remaining.length) {
    await db.update(claims).set({ ...decisionCol, decisionComment: note || cl.decisionComment }).where(eq(claims.id, cl.id));
    await move(c, { approverRole: remaining.join(",") });
    await log(c, a, `${label} approved by ${who}`, `Waiting for ${remaining.join(" and ")}${note ? ` · ${note}` : ""}`);
    return;
  }
  if (cl.kind === "INTERNATIONAL") {
    const b = BUS.find((x) => x.code === cl.bu);
    const yieldPct = monthlyYieldPct(Number(cl.rateInr), c.mpp ? Number(c.mpp) : null);
    const [bid] = await db.insert(bids).values({ craneId: c.id, bu: cl.bu!, interested: true, currency: cl.currency, rate: cl.rate, rateInr: cl.rateInr, months: cl.months,
      startDate: cl.startDate, customer: cl.customer, country: b?.country ?? null, yieldPct: yieldPct === null ? null : String(yieldPct), note: "International claim-back", status: "AWARDED", createdBy: cl.createdBy }).returning();
    await db.update(claims).set({ ...decisionCol, status: "APPROVED", decidedBy: a.name, decisionComment: note || null }).where(eq(claims.id, cl.id));
    await move(c, { approverRole: null, approvalKind: null, awardBidId: bid.id, awardReason: `International claim-back: ${cl.reason}`, approvalQuoteId: null, route: "BU" }, { stage: "CLOSING" });
    await db.update(quotes).set({ status: "CLOSED" }).where(and(eq(quotes.craneId, c.id), inArray(quotes.status, ["OPEN", "SENT"])));
    await log(c, a, "International claim-back approved", `${buName(cl.bu)} · Strategy to transfer in SAP` + (cl.conflict ? " · Open quotes closed" : "") + (note ? ` · ${note}` : ""));
    return;
  }
  const s = await getSettings();
  const due = addDays(todayIST(), s.rentalSoDays);
  await db.update(claims).set({ ...decisionCol, status: "APPROVED", decidedBy: a.name, decisionComment: note || null, dueDate: due }).where(eq(claims.id, cl.id));
  await move(c, { approverRole: null, approvalKind: null, claimId: cl.id, awardBidId: null, approvalQuoteId: null }, { stage: "CLOSING" });
  await db.update(bids).set({ status: "CLOSED" }).where(and(eq(bids.craneId, c.id), eq(bids.status, "ACTIVE")));
  await db.update(quotes).set({ status: "CLOSED" }).where(and(eq(quotes.craneId, c.id), inArray(quotes.status, ["OPEN", "SENT"])));
  await log(c, a, "Claim-back approved", `Rental SO due by ${fmtDate(due)}` + (cl.needsCso ? " · approved by CBO and CSO" : "") + (cl.conflict ? " · Open BU bids / quotes closed" : "") + (note ? ` · ${note}` : ""));
}

export async function cboDecide(a: Actor, craneId: number, approve: boolean, comment?: unknown) {
  needRole(a, "CBO");
  const c = await loadCrane(craneId);
  needStage(c, "AWAITING_APPROVAL");
  if (c.approvalKind !== "CLAIM") throw new RuleError("No claim-back is waiting for CBO.");
  await decideClaim(a, c, approve, comment);
  await notifyActions(craneId);
}

export async function recordRentalSo(a: Actor, craneId: number, input: { soNo: unknown; start: unknown; end: unknown }) {
  needRole(a, "SALES");
  const c = await loadCrane(craneId);
  needStage(c, "CLOSING");
  if (!c.claimId) throw new RuleError("No approved claim-back on this crane.");
  const start = needDate(input.start, "Rental start");
  const end = needDate(input.end, "Rental end");
  if (end < start) throw new RuleError("Rental end can't be before rental start.");
  const no = await uniqueSo(input.soNo);
  await move(c, { rentalSoNo: no, rentalStart: start, rentalEnd: end, outcome: "RENTED", lockedAt: new Date() }, { stage: "CLOSED" });
  await log(c, a, "Rented – SO recorded", `${no} · ${fmtDate(start)} to ${fmtDate(end)}`);
  await notifyActions(craneId);
}

// ---------- FP&A data fixes ----------
export const VALUE_FIELDS = [
  ["capCost", "Capitalisation cost (₹)"], ["wdv", "WDV (₹)"], ["mpp", "MPP (₹)"], ["mrp", "MRP (₹)"],
  ["minScrap", "Min scrap value (₹)"], ["maxScrap", "Max scrap value (₹)"],
] as const;
export type ValueKey = (typeof VALUE_FIELDS)[number][0];

export async function updateValues(a: Actor, craneId: number, input: Partial<Record<ValueKey, unknown>> & { reason: unknown }) {
  needRole(a, "FPNA");
  const c = await loadCrane(craneId);
  if (c.lockedAt || c.stage === "CLOSED") throw new RuleError("Closed cranes can't be changed.");
  if (c.stage === "AWAITING_APPROVAL" && c.approvalKind === "SALE") throw new RuleError("A price is waiting for approval – change values after the decision.");
  const reason = needText(input.reason, "Reason", 5);
  const patch: Partial<Crane> = {};
  const changes: string[] = [];
  for (const [k, label] of VALUE_FIELDS) {
    const v = input[k];
    if (v === undefined || v === null || v === "") continue;
    const n = needNumber(v, label, { gt: 0 });
    (patch as Record<string, string>)[k] = String(n);
    changes.push(`${label.replace(" (₹)", "")} ${inr(c[k])} → ${inr(n)}`);
  }
  if (!changes.length) throw new RuleError("Nothing to change.");
  const minS = Number(patch.minScrap ?? c.minScrap ?? 0), maxS = Number(patch.maxScrap ?? c.maxScrap ?? 0);
  if (minS && maxS && minS > maxS) throw new RuleError("Min scrap value can't be above Max scrap value.");
  await move(c, patch);
  await log(c, a, "Values changed", `${changes.join(" · ")} · ${reason}`);
}

// ---------- users & settings (Administrator) ----------
export type SaveUserResult = { id: number; emailSent: boolean; emailError?: string };
export type ResetResult = { id: number; name: string; email: string };

export async function saveUser(a: Actor, input: {
  id?: number; name: unknown; email: unknown; roles: string[];
  buCode?: unknown; designation?: unknown; password?: unknown; appUrl?: string;
}): Promise<SaveUserResult> {
  needRole(a, "ADMIN");
  const name = needText(input.name, "Name", 2, 80);
  const email = String(input.email ?? "").trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new RuleError("Enter a valid email.");
  const roles = input.roles.filter((r) => (ROLES as readonly string[]).includes(r)) as Role[];
  if (roles.length === 0) throw new RuleError("Give the person at least one role.");
  const buCode = roles.includes("BU") ? String(input.buCode ?? "") : null;
  if (roles.includes("BU") && !activeBus().some((b) => b.code === buCode)) throw new RuleError("Choose which BU (an active one).");
  const db = await getDb();
  const dupe = await db.select().from(schema.users).where(eq(schema.users.email, email));
  if (dupe.length && dupe[0].id !== input.id) throw new RuleError(`${email} already has an account.`);
  let id = input.id;
  let token: string | null = null;
  let tempPassword = "";
  if (id) {
    if (id === a.id && !roles.includes("ADMIN")) throw new RuleError("You can't remove your own Administrator role.");
    await db.update(schema.users).set({ name, email, buCode, designation: cleanText(input.designation, 80) || null }).where(eq(schema.users.id, id));
  } else {
    tempPassword = String(input.password ?? "");
    if (tempPassword.length < 10) throw new RuleError("Temporary password: at least 10 characters.");
    token = newResetToken();
    const [u] = await db.insert(schema.users).values({
      name, email, buCode, designation: cleanText(input.designation, 80) || null,
      passwordHash: await bcrypt.hash(tempPassword, 10),
      resetTokenHash: hashResetToken(token), resetExpiresAt: resetExpiry(),
    }).returning();
    id = u.id;
  }
  await db.delete(schema.userRoles).where(eq(schema.userRoles.userId, id!));
  await db.insert(schema.userRoles).values(roles.map((role) => ({ userId: id!, role })));
  await log(null, a, input.id ? "User updated" : "User added", `${name} · ${roles.join(", ")}`);

  if (!token) return { id: id!, emailSent: false };
  if (!smtpConfig()) return { id: id!, emailSent: false, emailError: "Email is not configured (set SMTP_HOST, SMTP_USER, SMTP_PASS in .env)." };
  const origin = (input.appUrl ?? process.env.APP_URL ?? "http://localhost:3100").replace(/\/+$/, "");
  const resetUrl = `${origin}/reset-password?token=${encodeURIComponent(token)}`;
  try {
    await sendWelcomeEmail({ name, email, password: tempPassword, resetUrl, roles });
    await log(null, a, "Welcome email sent", email);
    return { id: id!, emailSent: true };
  } catch (e) {
    const msg = mailErrorHint(e);
    await log(null, a, "Welcome email failed", `${email} · ${msg.slice(0, 300)}`);
    return { id: id!, emailSent: false, emailError: msg };
  }
}

/** Check a single-use password reset link before showing the form. */
export async function validateResetToken(token: unknown): Promise<ResetResult | null> {
  if (!isResetToken(token)) return null;
  const db = await getDb();
  const [u] = await db.select().from(schema.users).where(eq(schema.users.resetTokenHash, hashResetToken(token)));
  if (!u || !u.active || !u.resetExpiresAt || u.resetExpiresAt.getTime() <= Date.now()) return null;
  return { id: u.id, name: u.name, email: u.email };
}

/** User follows the link from the welcome email and sets their own password. Token is single-use. */
export async function completePasswordReset(token: unknown, password: unknown): Promise<void> {
  const user = await validateResetToken(token);
  if (!user) throw new RuleError("This password reset link is invalid or has expired. Ask the administrator for a new one.");
  const pw = String(password ?? "");
  if (pw.length < 10 || pw.length > 200) throw new RuleError("Password: at least 10 characters.");
  const db = await getDb();
  await db.update(schema.users).set({
    passwordHash: await bcrypt.hash(pw, 10),
    resetTokenHash: null,
    resetExpiresAt: null,
  }).where(eq(schema.users.id, user.id));
  await log(null, SYSTEM({ ...user, roles: [], role: "SYSTEM" as Role, buCode: null }), "Password set by user", user.email);
}

export async function setUserActive(a: Actor, userId: number, active: boolean) {
  needRole(a, "ADMIN");
  if (userId === a.id) throw new RuleError("You can't deactivate yourself.");
  const db = await getDb();
  await db.update(schema.users).set({ active }).where(eq(schema.users.id, userId));
  await log(null, a, active ? "User reactivated" : "User deactivated", String(userId));
}

export async function resetPassword(a: Actor, userId: number, password: unknown) {
  needRole(a, "ADMIN");
  const pw = String(password ?? "");
  if (pw.length < 10) throw new RuleError("Password: at least 10 characters.");
  const db = await getDb();
  await db.update(schema.users).set({ passwordHash: await bcrypt.hash(pw, 10) }).where(eq(schema.users.id, userId));
  await log(null, a, "Password reset", String(userId));
}

export async function saveSettings(a: Actor, values: Record<string, unknown>) {
  needRole(a, "ADMIN");
  const db = await getDb();
  for (const key of Object.keys(DEFAULT_SETTINGS)) {
    if (values[key] === undefined || values[key] === "") continue;
    const n = needNumber(values[key], key, { min: 0 });
    await db.insert(schema.settings).values({ key, value: String(n) }).onConflictDoUpdate({ target: schema.settings.key, set: { value: String(n) } });
  }
  await log(null, a, "Settings changed");
}

// ---------- SAP buttons (fetch SO / transfer) ----------
const sapTag = () => (sap.sapMode() === "demo" ? " (SAP demo)" : " (SAP)");

/** Strategy: post the asset transfer to the awarded BU in SAP, then close the crane. */
export async function transferInSap(a: Actor, craneId: number) {
  needRole(a, "STRATEGY");
  const c = await loadCrane(craneId);
  needStage(c, "CLOSING");
  if (!c.awardBidId || c.claimId) throw new RuleError("This crane isn't awaiting a BU transfer.");
  { const av = availableOn(c); if (av && todayIST() < av) throw new RuleError(`Crane is available from ${fmtDate(av)}. Transfer is possible from that date.`); }
  const db = await getDb();
  const [bid] = await db.select().from(bids).where(eq(bids.id, c.awardBidId));
  const bu = BUS.find((b) => b.code === bid?.bu);
  if (!bu) throw new RuleError("Awarded BU not found.");
  const t = await sap.createAssetTransfer(c, bu);
  await recordTransfer(a, craneId, t.transferNo);
  return t.transferNo + sapTag();
}

/** Crane Sales (sale) or SCM (scrap): post the asset retirement to SAP for the approved quote, then close the crane. */
export async function retireInSap(a: Actor, craneId: number) {
  const c = await loadCrane(craneId);
  needSeller(a, c);
  needStage(c, "CLOSING");
  if (c.awardBidId || c.claimId || !c.approvalQuoteId) throw new RuleError("No approved sale or scrap is waiting for retirement.");
  const db = await getDb();
  const [q] = await db.select().from(quotes).where(eq(quotes.id, c.approvalQuoteId));
  const r = await sap.retireAsset(c, { buyer: q.buyer, value: Number(q.value), currency: q.currency, amount: q.amount === null ? null : Number(q.amount), kind: q.kind, wdv: c.wdv === null ? null : Number(c.wdv) });
  await recordRetirement(a, craneId, r.documentNo);
  return r.documentNo + sapTag();
}

/** Sales: fetch the rental SO for an approved claim-back from SAP, then close the crane as retained. */
export async function fetchRentalSoFromSap(a: Actor, craneId: number) {
  needRole(a, "SALES");
  const c = await loadCrane(craneId);
  needStage(c, "CLOSING");
  if (!c.claimId) throw new RuleError("No approved claim-back on this crane.");
  const db = await getDb();
  const [cl] = await db.select().from(claims).where(eq(claims.id, c.claimId));
  const so = await sap.fetchRentalSo(c, { customer: cl.customer, months: cl.months, expectedSoDate: cl.expectedSoDate });
  await recordRentalSo(a, craneId, { soNo: so.soNo, start: so.start, end: so.end });
  return so.soNo + sapTag();
}

// ---------- business units (administrator) ----------
/** Administrator: add a BU. The code (BU4, BU5 …) is given automatically and never reused. */
export async function createBu(a: Actor, input: { name: unknown; country: unknown; currency: unknown }) {
  needRole(a, "ADMIN");
  const all = await loadBus();
  const name = needText(input.name, "BU name", 2, 60);
  const country = needText(input.country, "Country", 2, 60);
  const currency = String(input.currency ?? "").trim().toUpperCase();
  if (!(CURRENCIES as readonly string[]).includes(currency)) throw new RuleError(`Choose a currency (${CURRENCIES.join(", ")}). Add the FX rate in Settings if needed.`);
  if (all.some((b) => b.name.toLowerCase() === name.toLowerCase())) throw new RuleError(`A BU called ${name} already exists.`);
  const next = Math.max(0, ...all.map((b) => Number(b.code.replace(/\D/g, "")) || 0)) + 1;
  const code = `BU${next}`;
  const db = await getDb();
  await db.insert(schema.businessUnits).values({ code, name, country, currency });
  invalidateBusCache();
  await log(null, a, "BU added", `${code} – ${name} · ${country} · ${currency}`);
  await loadBus();
  return code;
}

/** Administrator: rename / change country or currency / activate or deactivate. Bids already made keep their own currency. */
export async function updateBu(a: Actor, code: string, input: { name: unknown; country: unknown; currency: unknown; active: boolean }) {
  needRole(a, "ADMIN");
  const all = await loadBus();
  const cur = all.find((b) => b.code === code);
  if (!cur) throw new RuleError("BU not found.");
  const name = needText(input.name, "BU name", 2, 60);
  const country = needText(input.country, "Country", 2, 60);
  const currency = String(input.currency ?? "").trim().toUpperCase();
  if (!(CURRENCIES as readonly string[]).includes(currency)) throw new RuleError("Choose a currency.");
  if (all.some((b) => b.code !== code && b.name.toLowerCase() === name.toLowerCase())) throw new RuleError(`A BU called ${name} already exists.`);
  const db = await getDb();
  if (!input.active && cur.active) {
    const open = await db.select({ id: cranes.id }).from(cranes).innerJoin(bids, eq(bids.craneId, cranes.id))
      .where(and(eq(bids.bu, code), eq(bids.status, "ACTIVE"), ne(cranes.stage, "CLOSED")));
    if (open.length) throw new RuleError(`${code} – ${cur.name} has ${open.length} live bid(s). Let those finish before deactivating.`);
  }
  await db.update(schema.businessUnits).set({ name, country, currency, active: input.active }).where(eq(schema.businessUnits.code, code));
  invalidateBusCache();
  const changes = [cur.name !== name && `name ${cur.name} → ${name}`, cur.country !== country && `country ${cur.country} → ${country}`,
    cur.currency !== currency && `currency ${cur.currency} → ${currency}`, cur.active !== input.active && (input.active ? "activated" : "deactivated")].filter(Boolean);
  await log(null, a, "BU changed", `${code} · ${changes.join(", ") || "no change"}`);
  await loadBus();
}
