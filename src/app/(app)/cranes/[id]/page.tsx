import { notFound } from "next/navigation";
import { requireActor } from "@/lib/auth";
import { craneDetail, type Detail } from "@/lib/queries";
import { AccessDenied } from "@/lib/actor";
import type { Actor } from "@/lib/actor";
import { Card, KV, PageHead, StageChip, Empty } from "@/components/ui";
import { ActionForm, Decision } from "@/components/ActionForm";
import { NocDecision } from "@/components/NocDecision";
import { SalesReviewForm } from "@/components/SalesReviewForm";
import * as act from "@/app/actions";
import { BUS, ROLE_LABEL, buName, activeBus } from "@/lib/roles";
import { CURRENCIES } from "@/lib/settings";
import { LOCATION_TYPES, WORKING_STATUS, VALUE_FIELDS, INTL_CLAIMABLE } from "@/lib/workflow";
import { approverRoles } from "@/lib/access";
import { ROUTE_LABEL, STAGE_LABEL, STAGE_HELP, type Stage } from "@/lib/stages";
import { fmtDate, fmtDateTime, inr, pct, signedPct, todayIST, quoteMoney } from "@/lib/format";
import { variancePct, benchmarkFor, saleBenchmark, availableOn } from "@/lib/rules";

const STEPS: Stage[] = ["IN_REVIEW", "OFFERED", "DOCUMENTS", "FOR_SALE", "AWAITING_APPROVAL", "CLOSING", "CLOSED"];
const CLAIMABLE: Stage[] = ["OFFERED", "DOCUMENTS", "FOR_SALE", "AWAITING_APPROVAL"];

export default async function CranePage({ params }: { params: Promise<{ id: string }> }) {
  const a = await requireActor();
  const { id } = await params;
  let d: Detail | null;
  try { d = await craneDetail(a, Number(id)); } catch (e) { if (e instanceof AccessDenied) notFound(); throw e; }
  if (!d) notFound();
  const c = d.crane;
  const stage = c.stage as Stage;
  const bu = a.role === "BU";
  const businessAction = hasBusinessTeamAction(a, d);
  const strategyAction = hasStrategyAction(a, d);
  const strategySale = a.role === "STRATEGY" && stage === "OFFERED";

  const days = d.row?.daysInStage ?? 0;
  const waiting = d.fullStatus || ["IN_REVIEW", "DOCUMENTS"].includes(d.crane.stage) ? d.pending.map((p) => (p === "BU" ? "BUs" : ROLE_LABEL[p])).join(", ") : "";
  return (
    <>
      <PageHead back={{ href: "/cranes", label: "Back" }} eyebrow={`Crane · ${c.equipmentId}`}
        title={<span className="flex flex-wrap items-center gap-3">{`${c.make} ${c.model}`}<StageChip stage={stage} outcome={c.outcome} /></span>}
        sub={`${c.equipmentId} · ${Number(c.capacityT)} T ${c.craneType}${bu ? "" : ` · ${d.cycle.name}`}`}
        actions={businessAction || strategyAction || strategySale ? <div className="flex flex-wrap gap-2">
          {businessAction && <a href="#your-action" className="btn-primary">Go to Your action</a>}
          {strategyAction && <a href="#your-action" className="btn-primary">Your action</a>}
          {strategySale && <a href="#send-to-sale" className="btn-danger-outline">Don&apos;t transfer – send to sale instead</a>}
        </div> : undefined} />

      <p className={`-mt-3 mb-5 text-sm ${d.mine ? "font-medium text-brand" : "text-slate-600"}`}>
        {stage === "CLOSED" ? closedText(d) : d.sub}
        {stage !== "CLOSED" && !bu && <span className="text-slate-500">{waiting ? ` · waiting for ${waiting}` : ""} · {days} day{days === 1 ? "" : "s"} in this stage</span>}
      </p>
      {!bu && <Tracker d={d} />}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="min-w-0 space-y-6 lg:col-span-2">
          <ActionPanel a={a} d={d} />
          {d.showBids && (d.bids.length > 0 || stage === "OFFERED") && <Bids a={a} d={d} />}
          {d.showQuotes && d.quotes.length > 0 && <Quotes d={d} />}
          {d.claims.length > 0 && <Claims d={d} />}
          <Details a={a} d={d} />
        </div>
        <div className="min-w-0 space-y-6">
          <Files d={d} />
          {!bu && d.timeline.length > 0 && <Timeline d={d} />}
        </div>
      </div>
    </>
  );
}

// Keep this in sync with ActionPanel so the shortcut never points to an empty panel.
function hasBusinessTeamAction(a: Actor, d: Detail): boolean {
  if (a.role !== "SALES") return false;
  const c = d.crane;
  const stage = c.stage as Stage;
  if (stage === "IN_REVIEW") return !c.rg && c.active !== false;
  if (stage === "CLOSING" && c.claimId) return true;
  const claimOpen = c.approvalKind === "CLAIM" || !!c.claimId;
  return CLAIMABLE.includes(stage) && !claimOpen && !c.lockedAt;
}

// Strategy can offer/award, transfer an awarded crane, or start an international claim-back.
function hasStrategyAction(a: Actor, d: Detail): boolean {
  if (a.role !== "STRATEGY") return false;
  const c = d.crane;
  const stage = c.stage as Stage;
  if (stage === "OFFERED") return true;
  if (stage === "CLOSING" && c.awardBidId && !c.claimId) return true;
  const claimOpen = c.approvalKind === "CLAIM" || !!c.claimId;
  return INTL_CLAIMABLE.includes(stage) && !claimOpen && !c.lockedAt;
}

function Tracker({ d }: { d: Detail }) {
  const c = d.crane;
  const steps = STEPS.filter((s) => !(c.route === "SALE" && s === "OFFERED") && !(c.route === "BU" && ["DOCUMENTS", "FOR_SALE"].includes(s) && !["DOCUMENTS", "FOR_SALE"].includes(c.stage)));
  const at = steps.indexOf(c.stage as Stage);
  return (
    <ol className="mb-6 flex gap-1 overflow-x-auto pb-1 text-xs">
      {steps.map((s, i) => (
        <li key={s} className={`flex flex-none items-center gap-1 rounded-full px-3 py-1 ${i < at ? "bg-emerald-50 text-emerald-700" : i === at ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-500"}`}>
          {i < at ? "✓ " : ""}{STAGE_LABEL[s]}
        </li>
      ))}
    </ol>
  );
}

function ActionPanel({ a, d }: { a: Actor; d: Detail }) {
  const c = d.crane;
  const stage = c.stage as Stage;
  const h = { craneId: c.id };
  const forms: React.ReactNode[] = [];
  const today = todayIST();
  if (c.active === false) forms.push(
    <p key="inactive" className="rounded-md bg-slate-100 px-3 py-2 text-sm text-slate-700">Inactive crane: only FP&A and Maintenance can view it. Saving either Maintenance review activates it; NRG cranes then appear in Business Team review.</p>);

  // Reviews
  if (stage === "IN_REVIEW") {
    if (a.role === "SALES" && !c.rg) forms.push(
      <SalesReviewForm key="sales" action={act.salesReviewAction} hidden={h} submit={c.salesMarketable === null ? "Save review" : "Change review"}
        marketable={c.salesMarketable} months={c.salesMonths} expectedYieldPct={c.salesExpectedYieldPct} expectedUtilPct={c.salesExpectedUtilPct} />);
    if (a.role === "MAINTENANCE") {
      const hasChart = d.files.some((f) => f.kind === "LOAD_CHART");
      forms.push(
        <ActionForm key="maint" action={act.maintReviewAction} hidden={h} submit={c.maintDeployable === null ? "Save review" : "Change review"} resetOnOk={false}>
          <div className="flex gap-4 text-sm">
            <label className="flex items-center gap-2"><input type="radio" name="deployable" value="yes" required defaultChecked={c.maintDeployable === true} /> Deployable</label>
            <label className="flex items-center gap-2"><input type="radio" name="deployable" value="no" defaultChecked={c.maintDeployable === false} /> Non-Deployable</label>
          </div>
          <label className="field"><span>Reason – required if Non-Deployable</span><input name="reason" maxLength={300} defaultValue={c.maintReason ?? ""} /></label>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="field"><span>Hours (HMR)</span><input name="hours" type="number" min={0} step="any" required defaultValue={c.hours ?? ""} /></label>
            <label className="field"><span>KM {/crawler/i.test(c.craneType) ? "(optional for crawler)" : ""}</span><input name="km" type="number" min={0} step="any" required={!/crawler/i.test(c.craneType)} defaultValue={c.km ?? ""} /></label>
            <label className="field"><span>Reading date</span><input name="readingDate" type="date" max={today} required defaultValue={c.readingDate ?? today} /></label>
            <label className="field"><span>Location</span><input name="location" required maxLength={80} defaultValue={c.location ?? ""} /></label>
            <label className="field"><span>State</span><input name="state" required maxLength={40} defaultValue={c.state ?? ""} /></label>
            <label className="field"><span>Location type</span><select name="locationType" required defaultValue={c.locationType ?? ""}><option value="">Choose</option>{LOCATION_TYPES.map((x) => <option key={x}>{x}</option>)}</select></label>
            <label className="field"><span>Working status</span><select name="workingStatus" required defaultValue={c.workingStatus ?? ""}><option value="">Choose</option>{WORKING_STATUS.map((x) => <option key={x}>{x}</option>)}</select></label>
            <label className="field sm:col-span-2"><span>Load chart (PDF / image, optional){hasChart ? " – on file, attach only to replace" : ""}</span><input name="loadChart" type="file" accept=".pdf,.png,.jpg,.jpeg" /></label>
          </div>
          {c.maintDeployable !== null && <label className="field"><span>Reason for change</span><input name="changeNote" required maxLength={300} /></label>}
        </ActionForm>);
    }
  }
  // FP&A: change the automatic route
  const routeChangeable = (stage === "OFFERED" && !d.bids.some((b) => b.status === "ACTIVE" && b.interested)) || stage === "DOCUMENTS" ||
    (stage === "FOR_SALE" && !d.quotes.some((q) => q.status === "SENT")) || (stage === "CLOSED" && c.outcome === "KEPT" && d.cycle.status === "OPEN");
  if (a.role === "FPNA" && routeChangeable) forms.push(
    <details key="route" className="text-sm"><summary className="cursor-pointer font-medium text-slate-700">Change route (now: {ROUTE_LABEL[c.route ?? ""] ?? "—"})</summary>
      <ActionForm className="mt-3" action={act.changeRouteAction} hidden={h} submit="Change route" confirm="Change this crane's route? Open bids or quotes on the old route are closed.">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="field"><span>New route</span><select name="route" required defaultValue="">
            <option value="" disabled>Choose</option>{Object.entries(ROUTE_LABEL).filter(([k]) => k !== c.route).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label className="field"><span>Reason</span><input name="reason" required minLength={5} maxLength={300} /></label>
        </div>
      </ActionForm></details>);

  // Offer to BUs
  if (stage === "OFFERED" && a.role === "STRATEGY") {
    const notYet = activeBus().filter((b) => !d.offered.includes(b.code));
    if (notYet.length) forms.push(
      <ActionForm key="offer" action={act.offerAction} hidden={h} submit={d.offered.length ? "Add BUs to offer" : "Offer to BUs"}>
        <div className="flex flex-wrap gap-4 text-sm">{notYet.map((b) => <label key={b.code} className="flex items-center gap-2"><input type="checkbox" name="bus" value={b.code} defaultChecked /> {b.name} ({b.country})</label>)}</div>
        {!d.offered.length && <label className="field max-w-xs"><span>Reply window (days)</span><input name="days" type="number" min={1} max={90} defaultValue={d.settings.offerWindowDays} /></label>}
      </ActionForm>);
    const live = d.bids.filter((b) => b.status === "ACTIVE" && b.interested);
    if (live.length) forms.push(
      <ActionForm key="award" action={act.awardAction} hidden={h} submit="Award" confirm="Award this crane to the selected BU? If it isn't the best bid or is below the yield threshold, it goes to CSO first.">
        <label className="field"><span>Bid to award</span>
          <select name="bidId" required>{live.map((b) => <option key={b.id} value={b.id}>{buName(b.bu)} – {b.currency} {Number(b.rate).toLocaleString("en-IN")}/month · {pct(b.yieldPct)} yield · {b.months} months</option>)}</select></label>
        <label className="field"><span>Reason for the award</span><textarea name="reason" rows={2} required minLength={10} maxLength={300} /></label>
      </ActionForm>);
    forms.push(
      <section key="decline" id="send-to-sale" className="scroll-mt-24 rounded-xl border border-red-200 bg-red-50 p-4">
        <div className="mb-3">
          <h3 className="text-sm font-semibold text-slate-900">Don&apos;t transfer – send to sale instead</h3>
          <p className="mt-1 text-xs text-slate-500">Close the BU offer and apply the sale route. Open bids will be closed.</p>
        </div>
        <ActionForm action={act.declineOfferAction} hidden={h} submit="Send to sale" tone="danger" confirm="Close the BU offer and apply the sale route? Open bids will be closed.">
          <label className="field"><span>Reason</span><input name="reason" required minLength={5} maxLength={300} /></label>
        </ActionForm>
      </section>);
  }
  if (stage === "OFFERED" && a.role === "BU" && a.buCode && d.offered.includes(a.buCode)) {
    const mine = d.bids.find((b) => b.bu === a.buCode && b.status === "ACTIVE");
    const closed = c.offerEnds && c.offerEnds < today;
    const cur = BUS.find((b) => b.code === a.buCode)?.currency ?? "USD";
    const avail = availableOn(c);
    const earliest = [today, avail ?? ""].sort().pop()!;
    if (closed) forms.push(<p key="closed" className="text-sm text-slate-600">The reply window closed on {fmtDate(c.offerEnds)}.</p>);
    else forms.push(
      <ActionForm key="bid" action={act.bidAction} hidden={h} submit={mine ? "Update reply" : "Send reply"}>
        <p className="text-sm text-slate-600">Reply by <b>{fmtDate(c.offerEnds)}</b>. You can change your reply until then.{avail && avail > today ? ` Crane available from ${fmtDate(avail)}.` : " Crane available now."}</p>
        <div className="flex gap-4 text-sm">
          <label className="flex items-center gap-2"><input type="radio" name="interested" value="yes" required defaultChecked={mine?.interested === true} /> Interested</label>
          <label className="flex items-center gap-2"><input type="radio" name="interested" value="no" defaultChecked={mine?.interested === false} /> Not interested</label>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="field"><span>Currency</span><select name="currency" defaultValue={mine?.currency ?? cur}>{CURRENCIES.map((x) => <option key={x}>{x}</option>)}</select></label>
          <label className="field"><span>Monthly rate</span><input name="rate" type="number" min={0} step="any" defaultValue={mine?.rate ?? ""} /></label>
          <label className="field"><span>Duration (months)</span><input name="months" type="number" min={1} step={1} defaultValue={mine?.months ?? ""} /></label>
          <label className="field"><span>Earliest start</span><input name="startDate" type="date" min={earliest} defaultValue={mine?.startDate ?? ""} /></label>
          <label className="field sm:col-span-2"><span>Customer / project</span><input name="customer" maxLength={120} defaultValue={mine?.customer ?? ""} /></label>
        </div>
        <label className="field"><span>Note (reason, if not interested)</span><input name="note" maxLength={300} defaultValue={mine?.note ?? ""} /></label>
      </ActionForm>);
  }

  // Approvals
  if (stage === "AWAITING_APPROVAL" && approverRoles(c).includes(a.role as never)) {
    if (c.approvalKind === "AWARD") {
      const b = d.bids.find((x) => x.id === c.awardBidId);
      forms.push(<div key="cso" className="space-y-3">
        <p className="text-sm">Strategy proposes <b>{buName(b?.bu)}</b> – {b?.currency} {Number(b?.rate).toLocaleString("en-IN")}/month ({inr(b?.rateInr)}), {b?.months} months, yield {pct(b?.yieldPct)}. Reason: “{c.awardReason}”.</p>
        <Decision action={act.csoAction} hidden={h} approveLabel="Approve award" rejectLabel="Reject award" />
      </div>);
    }
    if (c.approvalKind === "SALE" && d.approval) {
      const ap = d.approval;
      forms.push(<div key="price" className="space-y-3">
        <KV items={[["Buyer", ap.quote.buyer], ["Market", ap.quote.market], ["Quote", quoteMoney(ap.quote)], ["FX rate", ap.quote.currency !== "INR" && ap.quote.fxRate ? `₹${Number(ap.quote.fxRate)} per ${ap.quote.currency} (on quote date)` : ""], [ap.kind === "SCRAP" ? "Max scrap value" : "Benchmark (higher of MPP, MRP)", inr(ap.benchmark)], ["WDV", inr(c.wdv)],
          ["Gain / loss vs WDV", c.wdv ? `${Number(ap.quote.value) - Number(c.wdv) < 0 ? "Loss " : "Gain "}${inr(Math.abs(Number(ap.quote.value) - Number(c.wdv)))}` : ""],
          ["Variance", ap.variance === null ? "—" : signedPct(ap.variance)], ["Quote date", fmtDate(ap.quote.quoteDate)], ["Waiver", ap.quote.waiver ?? ""]]} />
        <Decision action={act.priceAction} hidden={h} approveLabel={`Approve ${ap.kind === "SCRAP" ? "scrap" : "sale"}`} rejectLabel="Reject price" />
      </div>);
    }
    if (c.approvalKind === "CLAIM") {
      const cl = d.claims.find((x) => x.status === "PENDING");
      const intl = cl?.kind === "INTERNATIONAL";
      const left = approverRoles(c);
      forms.push(<div key="claim" className="space-y-3">
        {cl && (intl
          ? <KV items={[["Type", `International claim-back · ${buName(cl.bu)}`], ["Customer / project", cl.customer], ["Rate / month", `${cl.currency} ${Number(cl.rate).toLocaleString("en-IN")} (${inr(cl.rateInr)})`], ["Months", cl.months], ["Earliest start", fmtDate(cl.startDate)], ["Raised by", cl.createdBy ?? ""], ["Was at", STAGE_LABEL[cl.fromStage as Stage]], ["Reason", cl.reason]]} />
          : <KV items={[["Type", cl.needsCso ? "Domestic rental · joint CBO + CSO" : "Domestic rental"], ["Customer", cl.customer], ["Rate / month", inr(cl.rate)], ["Months", cl.months], ["Expected SO", fmtDate(cl.expectedSoDate)], ["Was at", STAGE_LABEL[cl.fromStage as Stage]], ["Reason", cl.reason]]} />)}
        {cl?.needsCso && <p className="rounded-md bg-violet-50 p-3 text-sm text-violet-700">Joint decision – a BU bid competes with this claim. CBO: {cl.cboDecision === "APPROVED" ? "approved ✓" : left.includes("CBO") ? "to decide" : "—"} · CSO: {cl.csoDecision === "APPROVED" ? "approved ✓" : left.includes("CSO") ? "to decide" : "—"}. Either one rejecting ends it.</p>}
        {cl?.conflict && <p className="rounded-md bg-amber-50 p-3 text-sm text-amber-900">Competes with: {cl.conflict}. Approving closes these.</p>}
        {intl && <p className="text-xs text-slate-500">Approving sends the crane to {buName(cl?.bu)}; Strategy then transfers it in SAP.</p>}
        <Decision action={a.role === "CSO" ? act.csoAction : act.cboAction} hidden={h} approveLabel="Approve claim-back" rejectLabel="Reject claim-back" />
      </div>);
    }
  }

  // Documents
  if (["DOCUMENTS", "FOR_SALE"].includes(stage) && a.role === "MARKETING") forms.push(
    <ActionForm key="cat" action={act.catalogueAction} hidden={h} submit="Upload catalogue">
      <label className="field"><span>Photos / spec sheet (PDF, PNG, JPG · up to 20 MB each)</span><input name="files" type="file" multiple required accept=".pdf,.png,.jpg,.jpeg" /></label>
    </ActionForm>);
  if (stage === "DOCUMENTS" && a.role === "INSURANCE" && !d.docs.rc) forms.push(
    <ActionForm key="rc" action={act.rcAction} hidden={h} submit="Upload RC">
      <label className="field"><span>RC (PDF / image)</span><input name="file" type="file" required accept=".pdf,.png,.jpg,.jpeg" /></label>
    </ActionForm>);
  if (stage === "DOCUMENTS" && a.role === "TREASURY" && d.docs.noc !== "APPROVED") forms.push(
    <div key="noc" className="space-y-2">{c.nocStatus === "REJECTED" && <p className="text-sm text-amber-800">On hold: {c.nocComment}</p>}
      <NocDecision action={act.nocAction} hidden={h} /></div>);

  // Sale
  const seller = c.saleMode === "SCRAP" ? "SCM" : "CRANE_SALES";
  if (stage === "FOR_SALE" && a.role === seller) {
    const open = d.quotes.filter((q) => q.status === "OPEN" && q.kind === c.saleMode);
    const quoteForm = (
      <ActionForm key="quote" action={act.quoteAction} hidden={h} submit={`Add ${c.saleMode === "SCRAP" ? "scrap " : ""}quote`}>
        <div className="grid gap-3 sm:grid-cols-4">
          <label className="field sm:col-span-2"><span>Buyer</span><input name="buyer" required maxLength={120} /></label>
          <label className="field"><span>Market</span><select name="market" required><option>Domestic</option><option>International</option></select></label>
          <label className="field"><span>Currency</span><select name="currency" defaultValue="INR">{CURRENCIES.map((cur) => <option key={cur} value={cur}>{cur === "INR" ? "INR (₹)" : cur}</option>)}</select><small className="text-xs text-slate-500">Domestic is always ₹</small></label>
          <label className="field"><span>Quoted value</span><input name="value" type="number" min={1} step="any" required /><small className="text-xs text-slate-500">In the currency chosen; converted to ₹ at today&apos;s FX for approval</small></label>
          <label className="field"><span>Quote date</span><input name="quoteDate" type="date" max={today} defaultValue={today} required /></label>
          <label className="field sm:col-span-2"><span>Quote document (optional)</span><input name="file" type="file" accept=".pdf,.png,.jpg,.jpeg" /></label>
        </div>
      </ActionForm>
    );
    const sendForm = open.length ? (
      <ActionForm key="send" action={act.sendApprovalAction} hidden={h} submit="Send for approval" confirm="Send this quote for approval? The system picks the approver from the price vs benchmark.">
        <label className="field"><span>Quote to send</span><select name="quoteId" required>{open.map((q) => <option key={q.id} value={q.id}>{q.buyer} – {quoteMoney(q)} ({fmtDate(q.quoteDate)})</option>)}</select></label>
        {open.length < d.settings.minQuotes && <label className="field"><span>Why fewer than {d.settings.minQuotes} quotes (waiver)</span><input name="waiver" required minLength={10} maxLength={300} /></label>}
      </ActionForm>
    ) : null;
    const scrapForm = c.saleMode !== "SCRAP" ? (
      <ActionForm action={act.scrapAction} hidden={h} submit="Move to scrap" tone="danger" confirm="Move this crane to scrap? Open sale quotes are closed and SCM takes over.">
        <label className="field"><span>Why scrap</span><input name="reason" required minLength={10} maxLength={300} /></label>
      </ActionForm>
    ) : null;

    if (a.role === "CRANE_SALES") {
      forms.push(
        <div key="crane-sales-actions" className="space-y-4">
          <section className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div className="mb-3">
              <h3 className="text-sm font-semibold text-slate-900">Add quote</h3>
              <p className="mt-1 text-xs text-slate-500">Enter the buyer and quoted value, then save the quote. You can send it for approval next.</p>
            </div>
            {quoteForm}
          </section>
          {sendForm && <section className="rounded-xl border border-emerald-200 bg-emerald-50 p-4">
            <div className="mb-3">
              <h3 className="text-sm font-semibold text-slate-900">Send quote for approval</h3>
              <p className="mt-1 text-xs text-slate-500">Choose an open quote to send. FIRM selects the approver from the price versus benchmark.</p>
            </div>
            {sendForm}
          </section>}
          {scrapForm && <section className="rounded-xl border border-red-200 bg-red-50 p-4">
            <div className="mb-3">
              <h3 className="text-sm font-semibold text-slate-900">No buyer? Move to scrap (goes to SCM)</h3>
              <p className="mt-1 text-xs text-slate-500">Open sale quotes will be closed and SCM will take over.</p>
            </div>
            {scrapForm}
          </section>}
        </div>
      );
    } else {
      forms.push(quoteForm);
      if (sendForm) forms.push(sendForm);
      if (scrapForm) forms.push(
        <details key="scrap" className="text-sm"><summary className="cursor-pointer text-slate-600">No buyer? Move to scrap (goes to SCM)</summary><div className="mt-3">{scrapForm}</div></details>
      );
    }
  }

  // Closing – documents come from SAP
  const sapNote = <p className="text-xs text-slate-500">The SAP document number is saved on the crane and the crane is closed. This can&apos;t be undone.</p>;
  if (stage === "CLOSING") {
    if (a.role === "STRATEGY" && c.awardBidId && !c.claimId) forms.push(
      <ActionForm key="tr" action={act.sapOneAction} hidden={{ ...h, kind: "transfer" }} submit="Transfer in SAP" confirm={`Post the asset transfer to ${buName(d.awardedBu)} in SAP and close this crane?`}>
        {availableOn(c) && today < availableOn(c)! ? <p className="text-sm text-amber-800">Crane is available from {fmtDate(availableOn(c))}. Transfer is possible from then.</p> : sapNote}
      </ActionForm>);
    if (a.role === seller && !c.awardBidId && !c.claimId) forms.push(
      <ActionForm key="so" action={act.sapOneAction} hidden={{ ...h, kind: "retire" }} submit="Retire asset in SAP" confirm={`Post the asset retirement (${c.saleMode === "SCRAP" ? "scrap" : "sale"}) to SAP and close this crane as ${c.saleMode === "SCRAP" ? "Scrapped" : "Sold"}?`}>
        <p className="text-sm text-slate-600">FIRM posts the retirement to SAP with the approved buyer and price.</p>{sapNote}
      </ActionForm>);
    if (a.role === "SALES" && c.claimId) forms.push(
      <ActionForm key="rso" action={act.sapOneAction} hidden={{ ...h, kind: "rental-so" }} submit="Fetch SO from SAP" confirm="Fetch the rental SO from SAP and close this crane as retained?">
        <p className="text-sm text-slate-600">Create the rental SO in SAP for the claim-back customer, then fetch it here.</p>{sapNote}
      </ActionForm>);
  }

  // Claim-back (Sales, any time before lock)
  const claimOpen = c.approvalKind === "CLAIM" || !!c.claimId;
  if (a.role === "SALES" && CLAIMABLE.includes(stage) && !claimOpen && !c.lockedAt) forms.push(
    <details key="claim" className="text-sm"><summary className="cursor-pointer font-medium text-brand">Claim back for domestic rental</summary>
      <ActionForm className="mt-3" action={act.claimAction} hidden={h} submit="Send claim-back" confirm={d.buStake ? "A BU bid is involved, so this goes to CBO and CSO for a joint decision. It pauses the current step until both decide. Send?" : "Send this claim-back to CBO? It pauses the current step until CBO decides."}>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="field"><span>Customer</span><input name="customer" required maxLength={120} /></label>
          <label className="field"><span>Monthly rate (₹)</span><input name="rate" type="number" min={1} step="any" required /></label>
          <label className="field"><span>Duration (months)</span><input name="months" type="number" min={1} step={1} required /></label>
          <label className="field"><span>Expected SO date</span><input name="expectedSoDate" type="date" min={today} required /></label>
        </div>
        <label className="field"><span>Reason</span><textarea name="reason" rows={2} required minLength={10} maxLength={500} /></label>
      </ActionForm></details>);

  // International claim-back (BU for itself – only cranes once offered to it – or Strategy for any BU), decided by CSO
  const buDefault = a.role === "BU" ? BUS.find((b) => b.code === a.buCode) : undefined;
  const canIntl = (a.role === "STRATEGY" || (a.role === "BU" && !!a.buCode && d.offered.includes(a.buCode))) && INTL_CLAIMABLE.includes(stage) && !claimOpen && !c.lockedAt;
  if (canIntl) {
    const avail = availableOn(c);
    const earliest = [today, avail ?? ""].sort().pop()!;
    forms.push(
    <details key="iclaim" className="text-sm"><summary className="cursor-pointer font-medium text-brand">{a.role === "BU" ? "Claim back for your BU" : "Claim back for an international BU"}</summary>
      <ActionForm className="mt-3" action={act.intlClaimAction} hidden={h} submit="Send claim-back to CSO" confirm="Send this claim-back to CSO? It pauses the sale until CSO decides.">
        <div className="grid gap-3 sm:grid-cols-2">
          {a.role === "STRATEGY" && <label className="field"><span>BU</span><select name="bu" required defaultValue="">{[<option key="" value="" disabled>Choose…</option>, ...activeBus().map((b) => <option key={b.code} value={b.code}>{b.code} – {b.name}</option>)]}</select></label>}
          <label className="field"><span>Currency</span><select name="currency" defaultValue={buDefault?.currency ?? "USD"}>{CURRENCIES.map((cur) => <option key={cur}>{cur}</option>)}</select></label>
          <label className="field"><span>Monthly rate</span><input name="rate" type="number" min={1} step="any" required /></label>
          <label className="field"><span>Duration (months)</span><input name="months" type="number" min={1} step={1} required /></label>
          <label className="field"><span>Earliest start</span><input name="startDate" type="date" min={earliest} defaultValue={earliest} required /></label>
          <label className="field"><span>Customer / project</span><input name="customer" required maxLength={120} /></label>
        </div>
        <label className="field"><span>Reason</span><textarea name="reason" rows={2} required minLength={10} maxLength={500} placeholder="Why the BU needs this crane rather than it being sold" /></label>
      </ActionForm></details>);
  }

  // FP&A value fixes
  if (a.role === "FPNA" && stage !== "CLOSED") forms.push(
    <details key="vals" className="text-sm"><summary className="cursor-pointer text-slate-600">Correct financial values</summary>
      <ActionForm className="mt-3" action={act.updateValuesAction} hidden={h} submit="Save values">
        <p className="text-xs text-slate-500">Fill only what changes. Current values are shown greyed.</p>
        <div className="grid gap-3 sm:grid-cols-3">
          {VALUE_FIELDS.map(([k, label]) => <label key={k} className="field"><span>{label}</span><input name={k} type="number" min={1} step="any" placeholder={c[k] ? Number(c[k]).toLocaleString("en-IN") : "—"} /></label>)}
          <label className="field sm:col-span-3"><span>Reason</span><input name="reason" required minLength={5} maxLength={300} /></label>
        </div>
      </ActionForm></details>);

  const waiting = d.pending.filter((r) => r !== a.role).map((r) => (r === "BU" ? "BUs" : ROLE_LABEL[r]));
  return (
    forms.length ? (
      <div id="your-action" className="scroll-mt-24">
        <Card title="Your action">
          <div className="space-y-6 divide-y divide-slate-100 [&>*:not(:first-child)]:pt-5">{forms}</div>
        </Card>
      </div>
    ) : null
  );
}

function closedText(d: Detail) {
  const c = d.crane;
  switch (c.outcome) {
    case "TRANSFERRED": return `Transferred to ${buName(d.awardedBu)} · ${c.transferNo}`;
    case "SOLD": case "SCRAPPED": return `${c.outcome === "SOLD" ? "Sold" : "Scrapped"} · asset retired in SAP ${c.retirementNo ?? c.soNo ?? ""}`;
    case "RENTED": return `Retained – rented domestically · ${c.rentalSoNo} · ${fmtDate(c.rentalStart)} to ${fmtDate(c.rentalEnd)}`;
    case "KEPT": return `Retained in fleet${c.routeReason ? ` – ${c.routeReason}` : " – NRG that Sales can rent"}`;
    case "NOT_IN_FIRM": return "Out of scope – Not in FIRM after the required reviews";
    case "CARRIED_FORWARD": return "Carried to next cycle – still open when the cycle closed";
    default: return "Closed";
  }
}

function Details({ a, d }: { a: Actor; d: Detail }) {
  const c = d.crane;
  const bu = a.role === "BU";
  return (
    <Card title="Crane">
      <KV items={[
        ["Make / model", `${c.make} ${c.model}`], ["Type", c.craneType], ["Capacity", `${Number(c.capacityT)} T`], ["Configuration", c.configuration ?? ""],
        ["YOM", `${c.yom} (${new Date().getFullYear() - c.yom} y)`], ["Serial no.", c.serialNo ?? ""], ["Registration", bu ? "" : c.registrationNo ?? ""],
        ["Class", bu ? "" : `${c.rg ? "RG" : "NRG"}${c.oldFleet ? " · Old Fleet" : ""}`], ["Crane status", c.active ? "Active" : "Inactive"], ["Yield", bu ? "" : pct(c.yieldPct)], ["Utilisation", bu ? "" : pct(c.utilPct)],
        ["Capitalisation cost", d.showMpp ? inr(c.capCost) : ""], ["WDV", d.showMpp ? inr(c.wdv) : ""],
        ["MPP", d.showMpp ? inr(c.mpp) : ""], ["MRP", d.showMpp ? inr(c.mrp) : ""],
        ["Sale benchmark", d.showMpp ? `${inr(saleBenchmark(c))} (higher of MPP, MRP)` : ""],
        ["Scrap value (min – max)", c.maxScrap ? `${inr(c.minScrap)} – ${inr(c.maxScrap)}` : ""],
        ["Available from", c.stage === "CLOSED" ? "" : availableOn(c) && availableOn(c)! > todayIST() ? fmtDate(availableOn(c)) : "Now"],
        ["Current SO", bu ? (c.soEnd ? `ends ${fmtDate(c.soEnd)}` : "") : c.soNumber ? `${c.soNumber} · ${fmtDate(c.soStart)} – ${fmtDate(c.soEnd)}` : ""],
        ["Route", bu ? "" : c.route ? ROUTE_LABEL[c.route] + (c.routeReason ? ` – ${c.routeReason}` : "") : ""],
        ["Sales review", bu || c.rg ? "" : c.salesMarketable === null ? "Pending" : c.salesMarketable ? `Marketable · ${c.salesMonths} months · expected ${pct(c.salesExpectedYieldPct)} yield / ${pct(c.salesExpectedUtilPct)} utilisation` : "Not marketable"],
        ["Maintenance", c.maintDeployable === null ? (bu ? "" : "Pending") : c.maintDeployable ? "Deployable" : `Non-Deployable – ${c.maintReason}`],
        ["Hours / KM", c.hours ? `${Number(c.hours).toLocaleString("en-IN")} h${c.km ? ` · ${Number(c.km).toLocaleString("en-IN")} km` : ""} (${fmtDate(c.readingDate)})` : ""],
        ["Location", c.location ? `${c.location}, ${c.state}${bu ? "" : ` · ${c.locationType} · ${c.workingStatus}`}` : ""],
        ["Documents", bu || !["DOCUMENTS", "FOR_SALE"].includes(c.stage) ? "" : `Catalogue ${d.docs.catalogue ? "✓" : "–"} · RC ${d.docs.rc ? "✓" : "–"} · NOC ${d.docs.noc === "APPROVED" ? "✓" : d.docs.noc === "REJECTED" ? "on hold" : "–"}`],
        ["Sale mode", c.saleMode === "SCRAP" && d.fullStatus ? `Scrap – ${c.scrapReason}` : ""],
      ]} />
    </Card>
  );
}

function Bids({ a, d }: { a: Actor; d: Detail }) {
  const bu = a.role === "BU";
  const best = Math.max(...d.bids.filter((b) => b.status === "ACTIVE" && b.yieldPct).map((b) => Number(b.yieldPct)), -Infinity);
  return (
    <Card title={bu ? "Your reply" : "BU replies"}>
      {!bu && d.offered.length > 0 && <p className="mb-3 text-xs text-slate-500">Offered to {d.offered.map(buName).join(", ")} · replies by {fmtDate(d.crane.offerEnds)} · replied: {d.replies.map(buName).join(", ") || "none yet"}</p>}
      {d.bids.length === 0 ? <Empty>No replies yet.</Empty> : (
        <table className="tbl"><thead><tr><th>BU</th><th>Reply</th><th>Rate / month</th>{!bu && <th>Yield</th>}<th>Months</th><th>Start</th><th>Customer</th><th>Status</th></tr></thead>
          <tbody>{d.bids.map((b) => (
            <tr key={b.id} className={b.status === "REPLACED" ? "text-slate-500" : ""}>
              <td>{buName(b.bu)}</td><td>{b.interested ? "Interested" : `Not interested – ${b.note}`}</td>
              <td>{b.interested ? <>{b.currency} {Number(b.rate).toLocaleString("en-IN")}{!bu && <div className="text-xs text-slate-500">{inr(b.rateInr)}</div>}</> : "—"}</td>
              {!bu && <td>{b.yieldPct ? <span className={Number(b.yieldPct) === best ? "font-semibold text-emerald-700" : ""}>{pct(b.yieldPct, 2)}</span> : "—"}</td>}
              <td>{b.months ?? "—"}</td><td>{fmtDate(b.startDate)}</td><td>{b.customer ?? "—"}</td>
              <td className="text-xs">{(b.status === "ACTIVE" && !b.interested) ? "Replied" : ({ ACTIVE: "Active", REPLACED: "Replaced", AWARDED: "Awarded", REJECTED_BY_CSO: "Rejected by CSO", CLOSED: "Closed" } as Record<string, string>)[b.status]}</td>
            </tr>))}</tbody></table>
      )}
    </Card>
  );
}

function Quotes({ d }: { d: Detail }) {
  const bench = (kind: string) => benchmarkFor(d.crane, kind);
  return (
    <Card title="Quotes">
      <table className="tbl"><thead><tr><th>Buyer</th><th>Type</th><th>Value</th>{d.showMpp && <th>vs benchmark</th>}<th>Date</th><th>Status</th></tr></thead>
        <tbody>{d.quotes.map((q) => { const b = bench(q.kind); return (
          <tr key={q.id}><td>{q.buyer}<div className="text-xs text-slate-500">{q.market}</div></td><td>{q.kind === "SCRAP" ? "Scrap" : "Sale"}</td><td>{quoteMoney(q)}</td>
            {d.showMpp && <td>{b ? signedPct(variancePct(Number(q.value), b)) : "—"}</td>}
            <td>{fmtDate(q.quoteDate)}</td>
            <td className="text-xs">{({ OPEN: "Open", SENT: "Waiting for approval", APPROVED: "Approved", REJECTED: `Rejected – ${q.rejectReason}`, CLOSED: "Closed" } as Record<string, string>)[q.status]}</td></tr>); })}
        </tbody></table>
    </Card>
  );
}

function Claims({ d }: { d: Detail }) {
  return (
    <Card title="Claim-backs">
      <table className="tbl"><thead><tr><th>Customer</th><th>Rate</th><th>Months</th><th>By</th><th>Decision</th></tr></thead>
        <tbody>{d.claims.map((c) => (
          <tr key={c.id}><td>{c.customer}<div className="text-xs text-slate-500">{c.reason}</div></td><td>{inr(c.rate)}</td><td>{c.months}</td><td>{c.createdBy}</td>
            <td className="text-xs">{c.status === "PENDING" ? "With CBO" : `${c.status === "APPROVED" ? "Approved" : "Rejected"} by ${c.decidedBy}${c.decisionComment ? ` – ${c.decisionComment}` : ""}${c.dueDate ? ` · SO due ${fmtDate(c.dueDate)}` : ""}`}</td></tr>))}
        </tbody></table>
    </Card>
  );
}

const KIND: Record<string, string> = { LOAD_CHART: "Load chart", CATALOGUE: "Catalogue", RC: "RC", NOC: "NOC document", QUOTE: "Quote" };
function Files({ d }: { d: Detail }) {
  return (
    <Card title="Documents">
      {d.files.length === 0 ? <p className="text-sm text-slate-500">None yet.</p> : (
        <ul className="space-y-2 text-sm">{d.files.map((f) => (
          <li key={f.id} className="flex items-start justify-between gap-2">
            <a href={`/api/files/${f.id}`} className="truncate text-slate-900 underline decoration-slate-300 hover:text-brand">{f.name}</a>
            <span className="whitespace-nowrap text-xs text-slate-500">{KIND[f.kind]} · {fmtDate(f.createdAt)}</span>
          </li>))}</ul>
      )}
    </Card>
  );
}

function Timeline({ d }: { d: Detail }) {
  return (
    <Card title="History" sub="Only the steps relevant to your role are shown.">
      <ol className="space-y-3 text-sm">{d.timeline.map((e) => (
        <li key={e.id} className="border-l-2 border-slate-200 pl-3">
          <div className="font-medium">{e.action}</div>
          {e.detail && <div className="text-slate-600">{e.detail}</div>}
          <div className="text-xs text-slate-500">{e.actorName}{e.role && e.role !== "SYSTEM" ? ` (${ROLE_LABEL[e.role as keyof typeof ROLE_LABEL] ?? e.role})` : ""} · {fmtDateTime(e.createdAt)}</div>
        </li>))}</ol>
    </Card>
  );
}
