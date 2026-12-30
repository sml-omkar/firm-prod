"use server";
// Thin wrappers: read the form, call the workflow, refresh the page. All rules live in src/lib/workflow.ts.
import { revalidatePath } from "next/cache";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { requireActor, signIn, signOut, switchRole } from "@/lib/auth";
import { AccessDenied, RuleError } from "@/lib/actor";
import { appOrigin, mailErrorHint, sendTestEmail } from "@/lib/email";
import * as wf from "@/lib/workflow";
import { inArray as _inArray } from "drizzle-orm";
import * as bulkLib from "@/lib/bulk";
import { getDb as _getDb, schema as _schema } from "@/db";

export type FormState = { error?: string; ok?: string; at?: number } | null;

/** Short-lived message shown by the toast in the app layout – survives the form disappearing after a save. */
async function flash(m: string) {
  (await cookies()).set("firm_flash", encodeURIComponent(JSON.stringify({ m, t: Date.now() })), { maxAge: 15, path: "/", sameSite: "lax", httpOnly: false });
}
/** Revalidate only the current route and the main register views, not the root layout. */
async function revalidateActionPaths() {
  let current = "/";
  try {
    const referer = (await headers()).get("referer");
    if (referer) current = new URL(referer).pathname || "/";
  } catch {
    // Use the dashboard and register fallbacks if request context is unavailable.
  }
  const paths = new Set([current, "/", "/cranes"]);
  for (const path of paths) revalidatePath(path);
}

async function run(fn: () => Promise<string | void>): Promise<FormState> {
  try {
    const ok = await fn();
    await flash(ok || "Saved.");
    await revalidateActionPaths();
    return { ok: ok || "Saved.", at: Date.now() };
  } catch (e) {
    if (e instanceof RuleError || e instanceof AccessDenied) return { error: e.message, at: Date.now() };
    if (e && typeof e === "object" && "digest" in e) throw e; // redirects
    console.error(e);
    return { error: "Something went wrong. Nothing was changed. Try again.", at: Date.now() };
  }
}
const str = (f: FormData, k: string) => (f.get(k) === null ? "" : String(f.get(k)));
const id = (f: FormData) => Number(str(f, "craneId"));
async function fileOf(f: FormData, k: string) {
  const v = f.get(k);
  if (!v || typeof v === "string" || v.size === 0) return null;
  return { name: v.name, bytes: Buffer.from(await v.arrayBuffer()) };
}
async function filesOf(f: FormData, k: string) {
  const out = [];
  for (const v of f.getAll(k)) if (typeof v !== "string" && v.size > 0) out.push({ name: v.name, bytes: Buffer.from(await v.arrayBuffer()) });
  return out;
}
async function nocInput(f: FormData, row?: number): Promise<wf.NocDecisionInput> {
  const suffix = row === undefined ? "" : `_${row}`;
  return { hypothecated: str(f, `hypothecated${suffix}`), nocFile: await fileOf(f, `nocFile${suffix}`) };
}

// ---- session ----
export async function loginAction(_: FormState, f: FormData): Promise<FormState> {
  const err = await signIn(str(f, "email"), str(f, "password"));
  if (err) return { error: err };
  redirect("/");
}
export async function demoLoginAction(f: FormData) {
  if (process.env.DEMO_MODE !== "true") return;
  const err = await signIn(str(f, "email"), "firm-demo-2026");
  if (!err) redirect("/");
}
export async function switchRoleAction(f: FormData) { await switchRole(str(f, "role")); redirect("/"); }
export async function logoutAction() { await signOut(); redirect("/login"); }

// ---- cycles & import ----
export async function createCycleAction(_: FormState, f: FormData) {
  let newId = 0;
  const r = await run(async () => {
    const c = await wf.createCycle(await requireActor(), { name: str(f, "name"), startDate: str(f, "startDate"), endDate: str(f, "endDate") });
    newId = c.id;
  });
  if (newId) redirect(`/cycles/${newId}`);
  return r;
}
export async function closeCycleAction(_: FormState, f: FormData) {
  return run(async () => { const n = await wf.closeCycle(await requireActor(), Number(str(f, "cycleId"))); return `Cycle closed. ${n} crane(s) carried forward.`; });
}
export async function previewImportAction(_: FormState, f: FormData) {
  let token = "";
  const cycleId = Number(str(f, "cycleId"));
  const r = await run(async () => {
    const file = await fileOf(f, "file");
    if (!file) throw new RuleError("Choose the fleet Excel file.");
    token = (await wf.previewImport(await requireActor(), cycleId, file)).token;
  });
  if (token) redirect(`/cycles/${cycleId}?import=${token}`);
  return r;
}
export async function commitImportAction(_: FormState, f: FormData) {
  const cycleId = str(f, "cycleId");
  let done = "";
  const r = await run(async () => {
    const x = await wf.commitImport(await requireActor(), str(f, "token"));
    done = `${x.inReview}-${x.notInFirm}`;
  });
  if (done) redirect(`/cycles/${cycleId}?imported=${done}`);
  return r;
}

// ---- reviews ----
export async function salesReviewAction(_: FormState, f: FormData) {
  return run(async () => { await wf.salesReview(await requireActor(), id(f), {
    marketable: str(f, "marketable") === "yes", months: str(f, "months"),
    expectedYieldPct: str(f, "expectedYieldPct"), expectedUtilPct: str(f, "expectedUtilPct"), note: str(f, "note"),
  }); });
}
export async function salesBulkAction(_: FormState, f: FormData) {
  return run(async () => { const n = await wf.salesBulkNotMarketable(await requireActor(), f.getAll("ids").map(Number)); return `${n} crane(s) marked Not marketable.`; });
}
export async function maintReviewAction(_: FormState, f: FormData) {
  return run(async () => {
    await wf.maintReview(await requireActor(), id(f), {
      deployable: str(f, "deployable") === "yes", reason: str(f, "reason"), hours: str(f, "hours"), km: str(f, "km"),
      readingDate: str(f, "readingDate"), location: str(f, "location"), state: str(f, "state"), locationType: str(f, "locationType"),
      workingStatus: str(f, "workingStatus"), loadChart: await fileOf(f, "loadChart"), changeNote: str(f, "changeNote"),
    });
  });
}
export async function updateValuesAction(_: FormState, f: FormData) {
  return run(async () => { await wf.updateValues(await requireActor(), id(f), { ...Object.fromEntries(wf.VALUE_FIELDS.map(([k]) => [k, str(f, k)])), reason: str(f, "reason") }); });
}

// ---- BU ----
export async function offerAction(_: FormState, f: FormData) {
  return run(async () => { await wf.offerToBus(await requireActor(), id(f), f.getAll("bus").map(String), Number(str(f, "days")) || undefined); return "Offer sent."; });
}
export async function declineOfferAction(_: FormState, f: FormData) {
  return run(async () => { await wf.declineOffer(await requireActor(), id(f), str(f, "reason")); return "Sale route applied."; });
}
export async function bidAction(_: FormState, f: FormData) {
  return run(async () => {
    await wf.submitBid(await requireActor(), id(f), {
      interested: str(f, "interested") === "yes", currency: str(f, "currency"), rate: str(f, "rate"), months: str(f, "months"),
      startDate: str(f, "startDate"), customer: str(f, "customer"), note: str(f, "note"),
    });
    return "Reply sent to Strategy.";
  });
}
export async function awardAction(_: FormState, f: FormData) {
  return run(async () => { await wf.awardBid(await requireActor(), id(f), Number(str(f, "bidId")), str(f, "reason")); });
}
export async function csoAction(_: FormState, f: FormData) {
  return run(async () => { await wf.csoDecide(await requireActor(), id(f), str(f, "decision") === "approve", str(f, "comment")); });
}

// ---- documents ----
export async function catalogueAction(_: FormState, f: FormData) {
  return run(async () => { await wf.addCatalogue(await requireActor(), id(f), await filesOf(f, "files")); });
}
export async function rcAction(_: FormState, f: FormData) {
  return run(async () => {
    const file = await fileOf(f, "file");
    if (!file) throw new RuleError("Attach the RC.");
    await wf.addRc(await requireActor(), id(f), file);
  });
}
export async function nocAction(_: FormState, f: FormData) {
  return run(async () => { await wf.nocDecide(await requireActor(), id(f), str(f, "decision") === "approve", str(f, "comment"), await nocInput(f)); });
}
export async function nocBulkAction(_: FormState, f: FormData) {
  return run(async () => {
    const ids = f.getAll("ids").map(Number).filter(Boolean);
    const inputs: Record<number, wf.NocDecisionInput> = {};
    for (const i of ids) inputs[i] = await nocInput(f, i);
    const n = await wf.nocBulkApprove(await requireActor(), ids, inputs);
    return `${n} NOC(s) approved.`;
  });
}

// ---- sale ----
export async function quoteAction(_: FormState, f: FormData) {
  return run(async () => {
    await wf.addQuote(await requireActor(), id(f), { buyer: str(f, "buyer"), market: str(f, "market"), value: str(f, "value"), currency: str(f, "currency"), quoteDate: str(f, "quoteDate"), file: await fileOf(f, "file") });
    return "Quote added.";
  });
}
export async function scrapAction(_: FormState, f: FormData) {
  return run(async () => { await wf.moveToScrap(await requireActor(), id(f), str(f, "reason")); });
}
export async function sendApprovalAction(_: FormState, f: FormData) {
  return run(async () => { await wf.sendForApproval(await requireActor(), id(f), Number(str(f, "quoteId")), str(f, "waiver")); return "Sent for approval."; });
}
export async function priceAction(_: FormState, f: FormData) {
  return run(async () => { await wf.priceDecide(await requireActor(), id(f), str(f, "decision") === "approve", str(f, "comment")); });
}

// ---- claim-back ----
export async function claimAction(_: FormState, f: FormData) {
  return run(async () => {
    const cl = await wf.claimBack(await requireActor(), id(f), { customer: str(f, "customer"), rate: str(f, "rate"), months: str(f, "months"), expectedSoDate: str(f, "expectedSoDate"), reason: str(f, "reason") });
    return cl.needsCso ? "Claim-back sent to CBO and CSO (a BU bid is involved)." : "Claim-back sent to CBO.";
  });
}
export async function intlClaimAction(_: FormState, f: FormData) {
  return run(async () => {
    await wf.intlClaimBack(await requireActor(), id(f), { bu: str(f, "bu"), currency: str(f, "currency"), rate: str(f, "rate"), months: str(f, "months"), startDate: str(f, "startDate"), customer: str(f, "customer"), reason: str(f, "reason") });
    return "International claim-back sent to CSO.";
  });
}
export async function cboAction(_: FormState, f: FormData) {
  return run(async () => { await wf.cboDecide(await requireActor(), id(f), str(f, "decision") === "approve", str(f, "comment")); });
}

// ---- admin ----
export async function saveBuAction(_: FormState, f: FormData) {
  return run(async () => {
    const a = await requireActor();
    const code = str(f, "code");
    if (code) { await wf.updateBu(a, code, { name: str(f, "name"), country: str(f, "country"), currency: str(f, "currency"), active: str(f, "active") === "yes" }); return "BU saved."; }
    const c = await wf.createBu(a, { name: str(f, "name"), country: str(f, "country"), currency: str(f, "currency") });
    return `${c} added. It can now receive offers and BU users.`;
  });
}
export async function saveUserAction(_: FormState, f: FormData) {
  return run(async () => {
    const creating = !str(f, "userId");
    const r = await wf.saveUser(await requireActor(), {
      id: Number(str(f, "userId")) || undefined, name: str(f, "name"), email: str(f, "email"), roles: f.getAll("roles").map(String),
      buCode: str(f, "buCode"), designation: str(f, "designation"), password: str(f, "password"),
      appUrl: appOrigin(await headers()),
    });
    if (!creating) return "Person updated.";
    if (r.emailSent) return "Person added. Welcome email with the temporary password and password reset link sent.";
    return `Person added, but the welcome email was not sent: ${r.emailError ?? "unknown error"}. Share the temporary password securely.`;
  });
}
export async function resetPasswordWithTokenAction(_: FormState, f: FormData) {
  try {
    await wf.completePasswordReset(str(f, "token"), str(f, "password"));
    return { ok: "Your password has been set. Sign in with your email and new password.", at: Date.now() };
  } catch (e) {
    if (e instanceof RuleError || e instanceof AccessDenied) return { error: e.message, at: Date.now() };
    console.error(e);
    return { error: "Could not set your password. Try again.", at: Date.now() };
  }
}
export async function userActiveAction(_: FormState, f: FormData) {
  return run(async () => { await wf.setUserActive(await requireActor(), Number(str(f, "userId")), str(f, "active") === "true"); });
}
export async function resetPasswordAction(_: FormState, f: FormData) {
  return run(async () => { await wf.resetPassword(await requireActor(), Number(str(f, "userId")), str(f, "password")); return "Password changed."; });
}
export async function saveSettingsAction(_: FormState, f: FormData) {
  return run(async () => { await wf.saveSettings(await requireActor(), Object.fromEntries(f.entries())); });
}
export async function testEmailAction(_: FormState) {
  return run(async () => {
    const a = await requireActor();
    if (a.role !== "ADMIN") throw new AccessDenied("Only Administrator can test email.");
    try { await sendTestEmail(a.email); }
    catch (e) { throw new RuleError(mailErrorHint(e)); }
    return `Test email sent to ${a.email}.`;
  });
}

// ---- bulk worklists: each row is saved on its own; one bad row doesn't block the others ----

async function bulk(ids: number[], fn: (id: number) => Promise<boolean>): Promise<FormState> {
  if (ids.length === 0) return { error: "Nothing filled in. Fill at least one row, or select rows and use “Apply to selected”.", at: Date.now() };
  const db = await _getDb();
  const names = new Map((await db.select({ id: _schema.cranes.id, eq: _schema.cranes.equipmentId }).from(_schema.cranes).where(_inArray(_schema.cranes.id, ids))).map((r) => [r.id, r.eq]));
  let ok = 0;
  const errs: string[] = [];
  for (const id of ids) {
    try { if (await fn(id)) ok++; } catch (e) {
      if (e instanceof RuleError || e instanceof AccessDenied) errs.push(`${names.get(id) ?? id}: ${e.message.replace(new RegExp(`^${names.get(id)}[^ ]* ?`), "")}`);
      else { console.error(e); errs.push(`${names.get(id) ?? id}: could not be saved.`); }
    }
  }
  if (ok) await flash(`Saved ${ok} crane${ok === 1 ? "" : "s"}.${errs.length ? ` ${errs.length} not saved – see the list.` : ""}`);
  await revalidateActionPaths();
  if (errs.length) return { error: `${ok ? `Saved ${ok}. ` : ""}Not saved (${errs.length}): ${errs.join(" · ")}`, ok: undefined, at: Date.now() };
  return { ok: `Saved ${ok} crane${ok === 1 ? "" : "s"}.`, at: Date.now() };
}
const rowIds = (f: FormData) => [...new Set(f.getAll("row").map(Number).filter(Boolean))];

export async function salesGridAction(_: FormState, f: FormData) {
  const a = await requireActor();
  const ids = rowIds(f).filter((i) => str(f, `m_${i}`));
  return bulk(ids, async (i) => {
    await wf.salesReview(a, i, {
      marketable: str(f, `m_${i}`) === "yes", months: str(f, `months_${i}`),
      expectedYieldPct: str(f, `expectedYield_${i}`), expectedUtilPct: str(f, `expectedUtil_${i}`), note: str(f, `note_${i}`),
    });
    return true;
  });
}
export async function maintGridAction(_: FormState, f: FormData) {
  const a = await requireActor();
  const ids = rowIds(f).filter((i) => str(f, `d_${i}`));
  return bulk(ids, async (i) => {
    await wf.maintReview(a, i, {
      deployable: str(f, `d_${i}`) === "yes", reason: str(f, `reason_${i}`), hours: str(f, `hours_${i}`), km: str(f, `km_${i}`),
      readingDate: str(f, `date_${i}`), location: str(f, `loc_${i}`), state: str(f, `state_${i}`), locationType: str(f, `lt_${i}`),
      workingStatus: str(f, `ws_${i}`), loadChart: await fileOf(f, `chart_${i}`), changeNote: str(f, `change_${i}`),
    });
    return true;
  });
}
export async function offerBulkAction(_: FormState, f: FormData) {
  const a = await requireActor();
  const bus = f.getAll("bus").map(String);
  return bulk(f.getAll("ids").map(Number), async (i) => { await wf.offerToBus(a, i, bus, Number(str(f, "days")) || undefined); return true; });
}
export async function catalogueGridAction(_: FormState, f: FormData) {
  const a = await requireActor();
  const ids: number[] = [];
  for (const i of rowIds(f)) if ((await filesOf(f, `cat_${i}`)).length) ids.push(i);
  return bulk(ids, async (i) => { await wf.addCatalogue(a, i, await filesOf(f, `cat_${i}`)); return true; });
}
export async function rcGridAction(_: FormState, f: FormData) {
  const a = await requireActor();
  const ids: number[] = [];
  for (const i of rowIds(f)) if (await fileOf(f, `rc_${i}`)) ids.push(i);
  return bulk(ids, async (i) => { await wf.addRc(a, i, (await fileOf(f, `rc_${i}`))!); return true; });
}
export async function nocGridAction(_: FormState, f: FormData) {
  const a = await requireActor();
  const ids = rowIds(f).filter((i) => str(f, `n_${i}`));
  return bulk(ids, async (i) => { await wf.nocDecide(a, i, str(f, `n_${i}`) === "approve", str(f, `c_${i}`), await nocInput(f, i)); return true; });
}
export async function priceGridAction(_: FormState, f: FormData) {
  const a = await requireActor();
  const ids = rowIds(f).filter((i) => str(f, `p_${i}`));
  return bulk(ids, async (i) => { await wf.priceDecide(a, i, str(f, `p_${i}`) === "approve", str(f, `c_${i}`)); return true; });
}

// ---- bulk by Excel / by file name ----
export async function bulkPreviewAction(_: FormState, f: FormData) {
  const key = str(f, "key");
  let token = "";
  const r = await run(async () => {
    const file = await fileOf(f, "file");
    if (!file) throw new RuleError("Choose the filled Excel file.");
    token = await bulkLib.previewBulk(await requireActor(), key, file);
  });
  if (token) redirect(`/bulk/${key}?u=${token}`);
  return r;
}
export async function bulkApplyAction(_: FormState, f: FormData) {
  const key = str(f, "key"), token = str(f, "token");
  let done = false;
  const r = await run(async () => {
    const x = await bulkLib.applyBulk(await requireActor(), token);
    done = true;
    return `Applied: ${x.ok} saved${x.failed ? `, ${x.failed} not saved` : ""}.`;
  });
  if (done) redirect(`/bulk/${key}?u=${token}`);
  return r;
}
export type DocResult = { file: string; crane: string | null; ok: boolean; text: string }[];
export async function bulkDocsAction(_: (FormState & { results?: DocResult }) | null, f: FormData): Promise<FormState & { results?: DocResult }> {
  try {
    const a = await requireActor();
    const kind = bulkLib.docKindFor(a.role);
    if (!kind) throw new AccessDenied();
    const list = await filesOf(f, "files");
    if (!list.length) throw new RuleError("Choose the files to upload.");
    const results = await bulkLib.uploadDocsByName(a, kind, list);
    const ok = results.filter((x) => x.ok).length;
    if (ok) await flash(`${ok} file${ok === 1 ? "" : "s"} saved.`);
    await revalidateActionPaths();
    return { ok: `${ok} saved, ${results.length - ok} not saved.`, results, at: Date.now() };
  } catch (e) {
    if (e instanceof RuleError || e instanceof AccessDenied) return { error: e.message, at: Date.now() };
    console.error(e); return { error: "Something went wrong. Try again.", at: Date.now() };
  }
}
export async function changeRouteAction(_: FormState, f: FormData) {
  return run(async () => { await wf.changeRoute(await requireActor(), id(f), str(f, "route") as wf.Route, str(f, "reason")); return "Route changed."; });
}

// ---- approvals: approve / reject the selected cranes ----
export type DecisionKind = "noc" | "price" | "cso" | "cbo" | "claim";
export async function decideAction(_: FormState, f: FormData) {
  const a = await requireActor();
  const kind = str(f, "kind") as DecisionKind;
  const approve = str(f, "decision") === "approve";
  const reason = str(f, "reason");
  const ids = f.getAll("ids").map(Number).filter(Boolean);
  if (kind === "noc") {
    return bulk(ids, async (i) => { await wf.nocDecide(a, i, approve, reason, await nocInput(f, i)); return true; });
  }
  const fn = { price: wf.priceDecide, cso: wf.csoDecide, cbo: wf.cboDecide, claim: a.role === "CSO" ? wf.csoDecide : wf.cboDecide }[kind];
  if (!fn) return { error: "Unknown action.", at: Date.now() };
  return bulk(ids, async (i) => { await fn(a, i, approve, reason); return true; });
}

// ---- SAP buttons ----
export type SapKind = "transfer" | "retire" | "rental-so";
export async function sapAction(_: FormState, f: FormData) {
  const a = await requireActor();
  const fn = { transfer: wf.transferInSap, retire: wf.retireInSap, "rental-so": wf.fetchRentalSoFromSap }[str(f, "kind") as SapKind];
  if (!fn) return { error: "Unknown action.", at: Date.now() };
  return bulk(f.getAll("ids").map(Number).filter(Boolean), async (i) => { await fn(a, i); return true; });
}
export async function sapOneAction(_: FormState, f: FormData) {
  return run(async () => {
    const a = await requireActor();
    const fn = { transfer: wf.transferInSap, retire: wf.retireInSap, "rental-so": wf.fetchRentalSoFromSap }[str(f, "kind") as SapKind];
    if (!fn) throw new RuleError("Unknown action.");
    return `Done – ${await fn(a, id(f))}. Crane closed.`;
  });
}
