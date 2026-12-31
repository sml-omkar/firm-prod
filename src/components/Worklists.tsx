"use client";
// Bulk worklists: one table per role, fill many rows (or select rows and apply one value), save once.
// Every row is still checked on the server on its own; rows with problems are reported by crane ID.
import Link from "next/link";
import { useActionState, useEffect, useMemo, useState } from "react";
import { useFormStatus } from "react-dom";
import type { FormState } from "@/app/actions";
import * as act from "@/app/actions";
import type { RegisterRow } from "@/lib/queries";
import { SelectionBar } from "./SelectionBar";
import { ConfirmDialog } from "./ConfirmDialog";
import { fmtDate, inr, pct, signedPct } from "@/lib/format";

type Action = (s: FormState, f: FormData) => Promise<FormState>;
type Vals = Record<string, string>;
const today = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);

function useGrid(rows: RegisterRow[], init: (r: RegisterRow) => Vals) {
  const [sel, setSel] = useState<Set<number>>(new Set());
  const start = () => Object.fromEntries(rows.map((r) => [r.id, init(r)])) as Record<number, Vals>;
  const [base, setBase] = useState<Record<number, Vals>>(start);
  const [vals, setVals] = useState<Record<number, Vals>>(start);
  // keep in sync when the server sends fresh rows after saving
  const key = JSON.stringify(rows.map((r) => [r.id, r.active, r.x.salesMarketable, r.x.salesMonths, r.x.salesExpectedYieldPct, r.x.salesExpectedUtilPct, r.x.maintDeployable, r.stage, r.x.docs]));
  useEffect(() => { const s0 = start(); setBase(s0); setVals(s0); setSel(new Set()); }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const changed = (id: number) => JSON.stringify(vals[id]) !== JSON.stringify(base[id]);
  const set = (id: number, k: string, v: string) => setVals((p) => ({ ...p, [id]: { ...p[id], [k]: v } }));
  const applySel = (patch: Vals) => setVals((p) => { const n = { ...p }; for (const id of sel) n[id] = { ...n[id], ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== "")) }; return n; });
  const toggle = (id: number) => setSel((p) => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const all = sel.size === rows.length && rows.length > 0;
  const toggleAll = () => setSel(all ? new Set() : new Set(rows.map((r) => r.id)));
  const nChanged = rows.filter((r) => changed(r.id)).length;
  const clear = () => setSel(new Set());
  return { sel, vals, set, applySel, toggle, all, toggleAll, changed, nChanged, clear, v: (id: number, k: string) => vals[id]?.[k] ?? "" };
}

function Shell({ action, title, sub, count, toolbar, children, submit, confirm, excel, docs, bar, hideSave, validate }: {
  action: Action; title: React.ReactNode; sub?: React.ReactNode; count: number; toolbar?: React.ReactNode; children: React.ReactNode; submit: string; confirm?: string;
  excel?: string; docs?: boolean; bar?: React.ReactNode; hideSave?: boolean; validate?: () => string | null;
}) {
  const [state, formAction] = useActionState(action, null);
  const [asking, setAsking] = useState(false);
  const [local, setLocal] = useState<string | null>(null);
  useEffect(() => setAsking(false), [state]);
  return (
    <form action={formAction} encType="multipart/form-data" className="card overflow-hidden"
      onSubmit={(e) => {
        const err = validate?.() ?? null; setLocal(err);
        if (err) { e.preventDefault(); return; }
        if (confirm && !asking) { e.preventDefault(); setAsking(true); }
      }}>
      {confirm && <ConfirmDialog open={asking} title={`${submit}?`} message={confirm} confirmLabel={submit} onCancel={() => setAsking(false)} />}
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 pb-3 pt-5">
        <div className="min-w-0"><h2 className="text-[15px] font-semibold">{title}</h2>{sub && <p className="mt-0.5 text-xs text-slate-500">{sub}</p>}</div>
        <div className="flex flex-wrap items-center gap-2">
          {docs && <Link href="/bulk#docs" className="btn-ghost">Upload files by name</Link>}
          {excel && <Link href={`/bulk/${excel}`} className="btn-ghost">Use Excel</Link>}
          {!hideSave && <Save label={submit} />}
        </div>
      </div>
      {toolbar && <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 px-5 py-2.5 text-sm">{toolbar}</div>}
      {(local || state?.error) && <p role="alert" className="border-b border-red-100 bg-red-50 px-5 py-2.5 text-sm text-red-700">{local ?? state?.error}</p>}
      <p className="border-b border-slate-100 bg-slate-50 px-5 py-1.5 text-[11px] text-slate-500 md:hidden">Swipe the table sideways to see and fill all columns.</p>
      <div className="max-h-[68vh] overflow-auto">{children}</div>
      <div className="flex items-center justify-between border-t border-slate-100 px-5 py-3 text-xs text-slate-500">
        <span>{count} crane{count === 1 ? "" : "s"}{hideSave ? "" : " · rows left blank are not changed"}</span>{!hideSave && <Save label={submit} />}
      </div>
      {bar}
    </form>
  );
}
function Save({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return <button type="submit" disabled={pending} className="btn-primary">{pending ? "Saving…" : label}</button>;
}
function SelHead({ g }: { g: ReturnType<typeof useGrid> }) {
  return <th className="sticky left-0 z-[2] w-10 !bg-slate-50"><input type="checkbox" checked={g.all} onChange={g.toggleAll} aria-label="Select all" className="chk" /></th>;
}
function SelCell({ g, r }: { g: ReturnType<typeof useGrid>; r: RegisterRow }) {
  return <td className="sticky left-0 z-[1] w-10 bg-white">{g.changed(r.id) && <input type="hidden" name="row" value={r.id} />}<input type="checkbox" checked={g.sel.has(r.id)} onChange={() => g.toggle(r.id)} aria-label={`Select ${r.equipmentId}`} className="chk" /></td>;
}
function CraneCell({ r, extra, first }: { r: RegisterRow; extra?: React.ReactNode; first?: boolean }) {
  return (
    <td className={`sticky ${first ? "left-0" : "left-10"} z-[1] min-w-[180px] bg-white shadow-[1px_0_0_#f1f5f9]`}>
      <Link href={`/cranes/${r.id}`} className="font-mono text-[13.5px] font-semibold tracking-tight text-slate-900 hover:text-brand">{r.equipmentId}</Link>
      <div className="text-xs text-slate-500">{r.x.make} {r.x.model} · {r.x.capacityT} T</div>
      <div className="text-xs text-slate-500">{r.x.craneType} · YOM {r.yom} ({r.age} y){r.active === false ? " · Inactive" : ""}{extra}</div>
    </td>
  );
}
function Filter({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: [string, string][] }) {
  return (
    <div className="ml-auto flex rounded-md bg-slate-100 p-0.5">
      {options.map(([k, l]) => <button type="button" key={k} onClick={() => onChange(k)} className={`rounded px-2.5 py-1 text-xs ${value === k ? "bg-white font-medium text-slate-900 shadow-sm" : "text-slate-600"}`}>{l}</button>)}
    </div>
  );
}

// ---------------- Sales: marketable / not marketable ----------------
export function SalesGrid({ rows }: { rows: RegisterRow[] }) {
  const g = useGrid(rows, (r) => ({
    m: r.x.salesMarketable === null ? "" : r.x.salesMarketable ? "yes" : "no",
    months: r.x.salesMonths ? String(r.x.salesMonths) : "",
    expectedYield: r.x.salesExpectedYieldPct === null ? "" : String(r.x.salesExpectedYieldPct),
    expectedUtil: r.x.salesExpectedUtilPct === null ? "" : String(r.x.salesExpectedUtilPct), note: "",
  }));
  const [bmo, setBmo] = useState("6");
  const [by, setBy] = useState("");
  const [bu, setBu] = useState("");
  const [flt, setFlt] = useState(rows.some((r) => r.x.salesMarketable === null) ? "todo" : "all");
  const shown = rows.filter((r) => flt === "all" || (flt === "old" ? r.x.oldFleet : flt === "young" ? !r.x.oldFleet : flt === "done" ? r.x.salesMarketable !== null : r.x.salesMarketable === null));
  const [bnote, setBnote] = useState("");
  /** A reviewed crane whose decision or forecast changed needs a reason. */
  const needsReason = (r: RegisterRow) => {
    if (r.x.salesMarketable === null || !g.v(r.id, "m")) return false;
    const m = g.v(r.id, "m") === "yes";
    return m !== r.x.salesMarketable || (m && (
      Number(g.v(r.id, "months")) !== r.x.salesMonths ||
      Number(g.v(r.id, "expectedYield")) !== r.x.salesExpectedYieldPct ||
      Number(g.v(r.id, "expectedUtil")) !== r.x.salesExpectedUtilPct
    ));
  };
  const missingValues = rows.filter((r) => g.v(r.id, "m") === "yes" && ["months", "expectedYield", "expectedUtil"].some((k) => !g.v(r.id, k).trim()));
  const missing = rows.filter((r) => needsReason(r) && g.v(r.id, "note").trim().length < 5);
  const validate = () => {
    if (missingValues.length) return `Enter expected rental months, yield and utilisation for ${missingValues.map((r) => r.equipmentId).join(", ")}.`;
    if (missing.length) return `Give a reason (5+ characters) for changing ${missing.map((r) => r.equipmentId).join(", ")}. Use the reason box on each row, or tick the rows and fill "Reason for change" in the bar.`;
    return null;
  };
  return (
    <Shell excel="sales-review" action={act.salesGridAction} validate={validate} title="Sales review – NRG cranes" sub="Marketable reviews need expected rental months, expected yield and expected utilisation. The route is set automatically once Maintenance has also reviewed." count={rows.length} submit={`Save reviews${g.nChanged ? ` (${g.nChanged})` : ""}`}
      bar={<SelectionBar count={g.sel.size} onClear={g.clear}>
        <button type="button" className="bar-btn" onClick={() => { g.applySel({ m: "no", months: "", expectedYield: "", expectedUtil: "", note: bnote }); g.clear(); setBnote(""); }}>Not marketable</button>
        <span className="flex items-center gap-1.5 rounded-lg bg-white/10 py-1 pl-3 pr-1">
          <button type="button" className="font-medium" disabled={!bmo || !by || !bu} onClick={() => { g.applySel({ m: "yes", months: bmo, expectedYield: by, expectedUtil: bu, note: bnote }); g.clear(); setBnote(""); }}>Marketable</button>
          <input className="bar-input w-14" type="number" min={1} value={bmo} onChange={(e) => setBmo(e.target.value)} aria-label="Bulk expected months" /><span className="text-xs text-slate-300">months</span>
          <input className="bar-input w-20" type="number" min={0} max={100} step="any" placeholder="Yield %" value={by} onChange={(e) => setBy(e.target.value)} aria-label="Bulk expected yield" />
          <input className="bar-input w-20" type="number" min={0} max={100} step="any" placeholder="Util. %" value={bu} onChange={(e) => setBu(e.target.value)} aria-label="Bulk expected utilisation" />
        </span>
        <span className="flex items-center gap-1.5">
          <input className="bar-input w-56" placeholder="Reason for change" value={bnote} onChange={(e) => setBnote(e.target.value)} aria-label="Reason for change" />
          <button type="button" className="bar-btn" disabled={!bnote.trim()} onClick={() => { g.applySel({ note: bnote }); setBnote(""); }}>Add reason</button>
        </span>
      </SelectionBar>}
      toolbar={<>
        <span className="text-xs text-slate-500">Choose per row, or tick rows to set many at once. Then save.</span>
        <Filter value={flt} onChange={setFlt} options={[["todo", `Not reviewed (${rows.filter((r) => r.x.salesMarketable === null).length})`], ["done", "Reviewed"], ["old", "Old fleet"], ["young", "Under 15 y"], ["all", "All"]]} />
      </>}>
      <table className="tbl">
        <thead><tr><SelHead g={g} /><th className="sticky left-10 z-[2] !bg-slate-50">Crane</th><th className="text-right">Fleet yield</th><th className="text-right">Fleet util.</th><th>Location</th><th>Maintenance</th><th className="min-w-[170px]">Your review</th><th className="min-w-[90px]">Months</th><th className="min-w-[110px]">Expected yield</th><th className="min-w-[110px]">Expected util.</th><th className="min-w-[220px]">Note / reason for change</th></tr></thead>
        <tbody>{shown.map((r) => {
          const m = g.v(r.id, "m");
          return (
            <tr key={r.id} className={g.sel.has(r.id) ? "sel" : g.changed(r.id) ? "chg" : ""}>
              <SelCell g={g} r={r} /><CraneCell r={r} extra={r.x.oldFleet ? " · Old" : ""} />
              <td className="num text-right">{pct(r.x.yieldPct)}</td><td className="num text-right">{pct(r.x.utilPct)}</td>
              <td className="text-xs">{r.location ?? "—"}</td>
              <td className="text-xs">{r.x.maintDeployable === null ? <span className="text-amber-700">Pending</span> : r.x.maintDeployable ? "Deployable" : <span className="text-red-700">Non-Deployable</span>}</td>
              <td>
                <select name={`m_${r.id}`} className={`ci ${m === "yes" ? "ci-ok" : m === "no" ? "ci-neutral" : ""}`} value={m} onChange={(e) => g.set(r.id, "m", e.target.value)}>
                  <option value="">—</option><option value="yes">Marketable</option><option value="no">Not marketable</option>
                </select>
              </td>
              <td><input name={`months_${r.id}`} className="ci" type="number" min={1} step={1} required={m === "yes"} disabled={m !== "yes"} value={g.v(r.id, "months")} onChange={(e) => g.set(r.id, "months", e.target.value)} /></td>
              <td><input name={`expectedYield_${r.id}`} className="ci" type="number" min={0} max={100} step="any" required={m === "yes"} disabled={m !== "yes"} value={g.v(r.id, "expectedYield")} onChange={(e) => g.set(r.id, "expectedYield", e.target.value)} /></td>
              <td><input name={`expectedUtil_${r.id}`} className="ci" type="number" min={0} max={100} step="any" required={m === "yes"} disabled={m !== "yes"} value={g.v(r.id, "expectedUtil")} onChange={(e) => g.set(r.id, "expectedUtil", e.target.value)} /></td>
              <td><input name={`note_${r.id}`} className={`ci ${needsReason(r) && g.v(r.id, "note").trim().length < 5 ? "ci-need" : ""}`} maxLength={300}
                placeholder={needsReason(r) ? "Reason required" : r.x.salesMarketable !== null ? "Reason, if changed" : "Optional note"} value={g.v(r.id, "note")} onChange={(e) => g.set(r.id, "note", e.target.value)} /></td>
            </tr>);
        })}</tbody>
      </table>
    </Shell>
  );
}

// ---------------- Maintenance ----------------
const LT = ["Yard", "Site", "Workshop", "In transit"], WS = ["Working", "Idle", "Breakdown", "Under maintenance"];
export function MaintGrid({ rows }: { rows: RegisterRow[] }) {
  const g = useGrid(rows, (r) => ({
    d: r.x.maintDeployable === null ? "" : r.x.maintDeployable ? "yes" : "no", reason: r.x.maintReason ?? "", hours: r.x.hours?.toString() ?? "", km: r.x.km?.toString() ?? "",
    date: r.x.readingDate ?? today(), loc: r.location ?? "", state: r.x.state ?? "", lt: r.x.locationType ?? "", ws: r.x.workingStatus ?? "", change: "",
  }));
  const [b, setB] = useState<Vals>({ d: "", date: "", loc: "", state: "", lt: "", ws: "" });
  const [flt, setFlt] = useState(rows.some((r) => r.x.maintDeployable === null) ? "todo" : "all");
  const shown = rows.filter((r) => flt === "all" || (flt === "todo" ? r.x.maintDeployable === null : r.x.maintDeployable !== null));
  const [bchange, setBchange] = useState("");
  const needsReason = (r: RegisterRow) => r.x.maintDeployable !== null && g.changed(r.id) && !!g.v(r.id, "d");
  const missing = rows.filter((r) => needsReason(r) && g.v(r.id, "change").trim().length < 5);
  const anyDone = shown.some((r) => r.x.maintDeployable !== null);
  return (
    <Shell excel="maint-review" docs action={act.maintGridAction}
      validate={() => (missing.length ? `Give a reason (5+ characters) for changing ${missing.map((r) => r.equipmentId).join(", ")}. Use the "Reason for change" column, or tick the rows and fill it in the bar.` : null)} title="Maintenance review" sub="Condition and readings. Load chart is optional; an existing chart remains available for reference." count={rows.length} submit={`Save reviews${g.nChanged ? ` (${g.nChanged})` : ""}`}
      bar={<SelectionBar count={g.sel.size} onClear={g.clear}>
        <select className="bar-input" value={b.d} onChange={(e) => setB({ ...b, d: e.target.value })} aria-label="Condition"><option value="">Condition</option><option value="yes">Deployable</option><option value="no">Non-Deployable</option></select>
        <input className="bar-input" type="date" max={today()} value={b.date} onChange={(e) => setB({ ...b, date: e.target.value })} aria-label="Reading date" />
        <input className="bar-input w-28" placeholder="Location" value={b.loc} onChange={(e) => setB({ ...b, loc: e.target.value })} aria-label="Location" />
        <input className="bar-input w-24" placeholder="State" value={b.state} onChange={(e) => setB({ ...b, state: e.target.value })} aria-label="State" />
        <select className="bar-input" value={b.lt} onChange={(e) => setB({ ...b, lt: e.target.value })} aria-label="Location type"><option value="">Location type</option>{LT.map((x) => <option key={x}>{x}</option>)}</select>
        <select className="bar-input" value={b.ws} onChange={(e) => setB({ ...b, ws: e.target.value })} aria-label="Working status"><option value="">Working status</option>{WS.map((x) => <option key={x}>{x}</option>)}</select>
        <input className="bar-input w-52" placeholder="Reason for change" value={bchange} onChange={(e) => setBchange(e.target.value)} aria-label="Reason for change" />
        <button type="button" className="bar-btn bar-btn-primary" onClick={() => { g.applySel({ ...b, change: bchange }); g.clear(); setBchange(""); }}>Fill selected</button>
      </SelectionBar>}
      toolbar={<>
        <span className="text-xs text-slate-500">Fill per row, or tick rows to fill shared values at once. Then save.</span>
        <Filter value={flt} onChange={setFlt} options={[["todo", `Not reviewed (${rows.filter((r) => r.x.maintDeployable === null).length})`], ["done", "Reviewed"], ["all", "All"]]} />
      </>}>
      <table className="tbl">
        <thead><tr><SelHead g={g} /><th className="sticky left-10 z-[2] !bg-slate-50">Crane</th><th className="min-w-[180px]">Condition</th>{anyDone && <th className="min-w-[210px]">Reason for change</th>}<th className="min-w-[200px]">Reason (if non-deployable)</th><th className="min-w-[100px]">Hours</th><th className="min-w-[100px]">KM</th><th className="min-w-[150px]">Reading date</th><th className="min-w-[150px]">Location</th><th className="min-w-[130px]">State</th><th className="min-w-[130px]">Type</th><th className="min-w-[160px]">Working</th><th className="min-w-[200px]">Load chart</th></tr></thead>
        <tbody>{shown.map((r) => {
          const d = g.v(r.id, "d"); const crawler = /crawler/i.test(r.x.craneType); const done = r.x.maintDeployable !== null;
          const inp = (k: string, extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => <input name={`${k}_${r.id}`} className="ci" value={g.v(r.id, k)} onChange={(e) => g.set(r.id, k, e.target.value)} {...extra} />;
          return (
            <tr key={r.id} className={g.sel.has(r.id) ? "sel" : g.changed(r.id) ? "chg" : ""}>
              <SelCell g={g} r={r} /><CraneCell r={r} />
              <td><select name={`d_${r.id}`} className={`ci ${d === "yes" ? "ci-ok" : d === "no" ? "ci-bad" : ""}`} value={d} onChange={(e) => g.set(r.id, "d", e.target.value)}>
                <option value="">—</option><option value="yes">Deployable</option><option value="no">Non-Deployable</option></select></td>
              {anyDone && <td>{done ? <input name={`change_${r.id}`} className={`ci ${needsReason(r) && g.v(r.id, "change").trim().length < 5 ? "ci-need" : ""}`} maxLength={300}
                placeholder={needsReason(r) ? "Reason required" : "Only if changed"} value={g.v(r.id, "change")} onChange={(e) => g.set(r.id, "change", e.target.value)} /> : <span className="text-xs text-slate-500">New review</span>}</td>}
              <td>{inp("reason", { disabled: d !== "no", maxLength: 300 })}</td>
              <td>{inp("hours", { type: "number", min: 0, step: "any" })}</td>
              <td>{inp("km", { type: "number", min: 0, step: "any", placeholder: crawler ? "–" : "" })}</td>
              <td>{inp("date", { type: "date", max: today() })}</td>
              <td>{inp("loc", { maxLength: 80 })}</td><td>{inp("state", { maxLength: 40 })}</td>
              <td><select name={`lt_${r.id}`} className="ci" value={g.v(r.id, "lt")} onChange={(e) => g.set(r.id, "lt", e.target.value)}><option value="">—</option>{LT.map((x) => <option key={x}>{x}</option>)}</select></td>
              <td><select name={`ws_${r.id}`} className="ci" value={g.v(r.id, "ws")} onChange={(e) => g.set(r.id, "ws", e.target.value)}><option value="">—</option>{WS.map((x) => <option key={x}>{x}</option>)}</select></td>
              <td>{r.x.hasLoadChart && <div className="mb-1 text-xs text-emerald-700">✓ On file</div>}<input name={`chart_${r.id}`} type="file" accept=".pdf,.png,.jpg,.jpeg" className="ci-file" /></td>
            </tr>);
        })}</tbody>
      </table>
    </Shell>
  );
}

// ---------------- Strategy: offer to BUs ----------------
export function OfferGrid({ rows, bus }: { rows: RegisterRow[]; bus: { code: string; name: string }[] }) {
  const g = useGrid(rows, () => ({}));
  return (
    <Shell excel="offer" action={act.offerBulkAction} title="Ready to offer to international BUs" sub="Tick cranes, then choose BUs and the reply window in the bar that appears." count={rows.length} submit="Offer selected"
      confirm="Send the offer for the selected cranes to the chosen BUs?"
      hideSave
      bar={<SelectionBar count={g.sel.size} onClear={g.clear}>
        {bus.map((b) => <label key={b.code} className="flex items-center gap-1.5"><input type="checkbox" name="bus" value={b.code} defaultChecked className="chk" />{b.name}</label>)}
        <label className="flex items-center gap-1.5 text-slate-300">window <input name="days" type="number" min={1} max={90} defaultValue={20} className="bar-input w-16" /> days</label>
        <button type="submit" className="bar-btn bar-btn-primary">Offer {g.sel.size}</button>
      </SelectionBar>}>
      <table className="tbl">
        <thead><tr><SelHead g={g} /><th className="sticky left-10 z-[2] !bg-slate-50">Crane</th><th>Class</th><th className="text-right">Yield</th><th className="text-right">Util.</th><th>Condition</th><th>Hours</th><th>Available from</th><th>Actions</th></tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.id} className={g.sel.has(r.id) ? "sel" : g.changed(r.id) ? "chg" : ""}>
            <td className="sticky left-0 z-[1] w-10 bg-white"><input type="checkbox" name="ids" value={r.id} checked={g.sel.has(r.id)} onChange={() => g.toggle(r.id)} className="chk" aria-label={`Select ${r.equipmentId}`} /></td>
            <CraneCell r={r} />
            <td className="text-xs">{r.x.rg ? "RG" : "NRG"}{r.x.oldFleet ? " · Old" : ""}</td>
            <td className="num text-right">{pct(r.x.yieldPct)}</td><td className="num text-right">{pct(r.x.utilPct)}</td>
            <td className="text-xs">{r.x.maintDeployable ? "Deployable" : "—"}</td>
            <td className="num text-xs">{r.x.hours?.toLocaleString("en-IN") ?? "—"}</td>
            <td className="text-xs">{r.x.available && r.x.available > today() ? fmtDate(r.x.available) : "Now"}</td>
            <td>{r.stage === "OFFERED" && <div className="flex flex-wrap gap-2">
              <Link href={`/cranes/${r.id}#your-action`} className="btn-primary min-h-9 px-3 py-1.5 text-xs" aria-label={`Go to ${r.equipmentId} Your action`}>Your action</Link>
              <Link href={`/cranes/${r.id}#send-to-sale`} className="btn-danger-outline min-h-9 px-3 py-1.5 text-xs" aria-label={`Send ${r.equipmentId} to sale`}>Send to sale</Link>
            </div>}</td>
          </tr>))}</tbody>
      </table>
    </Shell>
  );
}

// ---------------- Marketing / Insurance: files per row ----------------
export function FileGrid({ rows, kind }: { rows: RegisterRow[]; kind: "cat" | "rc" }) {
  const cat = kind === "cat";
  return (
    <Shell docs action={cat ? act.catalogueGridAction : act.rcGridAction} title={cat ? "Catalogue – photos and spec sheets" : "RC upload"}
      sub={cat ? "Attach files for as many cranes as you like, then save once. PDF, PNG or JPG, up to 20 MB each." : "Attach the RC for each crane, then save once. PDF, PNG or JPG."}
      count={rows.length} submit={cat ? "Upload catalogues" : "Upload RCs"}>
      <table className="tbl">
        <thead><tr><th className="sticky left-0 z-[2] !bg-slate-50">Crane</th><th>Location</th><th>Documents so far</th><th className="min-w-[260px]">{cat ? "Catalogue files" : "RC file"}</th></tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.id}><td className="hidden"><input type="hidden" name="row" value={r.id} /></td><CraneCell r={r} first />
            <td className="text-xs">{r.location ?? "—"}</td>
            <td className="text-xs">{r.x.docs ? `Catalogue ${r.x.docs.catalogue ? "✓" : "–"} · RC ${r.x.docs.rc ? "✓" : "–"} · NOC ${r.x.docs.noc === "APPROVED" ? "✓" : r.x.docs.noc === "REJECTED" ? "on hold" : "–"}` : "—"}</td>
            <td><input name={`${kind}_${r.id}`} type="file" multiple={cat} accept=".pdf,.png,.jpg,.jpeg" className="ci-file" /></td>
          </tr>))}</tbody>
      </table>
    </Shell>
  );
}

